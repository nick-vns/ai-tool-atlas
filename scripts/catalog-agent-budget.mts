import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const model = "gpt-5.4-mini-2026-03-17";
const inputLimit = 400_000;
export const maxRequestBytes = 75_000;
export class BudgetExhausted extends Error {}
export class DuplicateReservation extends Error {}

function integer(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number,
  max: number,
) {
  const raw = env[key] ?? String(fallback);
  const value = Number(raw);
  if (
    !/^\d+$/.test(raw) ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > max
  ) {
    throw new Error(`Invalid ${key}`);
  }
  return value;
}

function dollars(
  env: Record<string, string | undefined>,
  key: string,
  fallback: string,
) {
  const raw = env[key] ?? fallback;
  const match = /^(\d{1,5})(?:\.(\d{1,6}))?$/.exec(raw);
  if (!match) throw new Error(`Invalid ${key}`);
  return Number(match[1]) * 1_000_000 + Number((match[2] ?? "").padEnd(6, "0"));
}

export function budgetConfig(
  env: Record<string, string | undefined> = process.env,
) {
  for (const key of [
    "ATLAS_AGENT_ENABLED",
    "ATLAS_AGENT_SHUTDOWN",
    "ATLAS_AGENT_WEB_SEARCH_FALLBACK",
  ]) {
    if (!["0", "1"].includes(env[key] ?? "0"))
      throw new Error(`Invalid ${key}`);
  }
  if (
    env.ATLAS_AGENT_MODEL &&
    ![model, "gpt-5.4-mini"].includes(env.ATLAS_AGENT_MODEL)
  )
    throw new Error("Model has no approved cost table");
  return {
    enabled:
      env.ATLAS_AGENT_ENABLED === "1" && env.ATLAS_AGENT_SHUTDOWN !== "1",
    run: integer(env, "ATLAS_AGENT_RUN_REQUEST_LIMIT", 5, 25),
    daily: integer(env, "ATLAS_AGENT_DAILY_REQUEST_LIMIT", 5, 1000),
    monthly: integer(env, "ATLAS_AGENT_MONTHLY_REQUEST_LIMIT", 20, 10000),
    dailyMoney: dollars(env, "ATLAS_AGENT_DAILY_BUDGET_USD", "1"),
    monthlyMoney: dollars(env, "ATLAS_AGENT_MONTHLY_BUDGET_USD", "5"),
    workers: integer(env, "ATLAS_AGENT_CONCURRENCY", 2, 2),
    output: integer(env, "ATLAS_AGENT_MAX_OUTPUT_TOKENS", 5000, 8000),
    fallback: env.ATLAS_AGENT_WEB_SEARCH_FALLBACK === "1",
  };
}

type Limits = ReturnType<typeof budgetConfig>;
type Usage = { input: number; cached: number; output: number; tools: number };

// Rates in millionths of a dollar per million tokens.
const rates = { input: 750_000, cached: 75_000, output: 4_500_000 };
export function estimatedCost({ input, cached, output }: Usage) {
  return Math.ceil(
    ((input - cached) * rates.input +
      cached * rates.cached +
      output * rates.output) /
      1_000_000,
  );
}
export const reservationCost = (output: number, bytes?: number) =>
  estimatedCost({
    input:
      bytes === undefined ? inputLimit : Math.min(inputLimit, bytes + 4096),
    cached: 0,
    output,
    tools: 0,
  });

export function openBudget(
  file: string,
  limits: Limits,
  now = () => new Date().toISOString(),
) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  closeSync(openSync(file, "a", 0o600));
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY, run TEXT NOT NULL, at TEXT NOT NULL, cost INTEGER NOT NULL,
      state TEXT NOT NULL, usage TEXT
    );
    CREATE TABLE IF NOT EXISTS request_reservations (
      id TEXT PRIMARY KEY, reserved INTEGER NOT NULL
    );`);
  const sums = (prefix: string) =>
    db
      .prepare(
        `SELECT count(*) AS requests, coalesce(sum(q.cost),0) AS cost,
      coalesce(sum(r.reserved),0) AS recordedReservations, count(r.id) AS reservationsWithOriginalEstimate,
      coalesce(sum(json_extract(q.usage,'$.input')),0) AS inputTokens,
      coalesce(sum(json_extract(q.usage,'$.cached')),0) AS cachedTokens,
      coalesce(sum(json_extract(q.usage,'$.output')),0) AS outputTokens,
      coalesce(sum(CASE WHEN q.state='reserved' THEN q.cost ELSE 0 END),0) AS outstanding
      FROM requests q LEFT JOIN request_reservations r ON q.id=r.id WHERE q.at LIKE ?`,
      )
      .get(prefix + "%") as {
      requests: number;
      cost: number;
      recordedReservations: number;
      outstanding: number;
    };
  return {
    close: () => db.close(),
    report() {
      const at = now();
      const daily = sums(at.slice(0, 10));
      const monthly = sums(at.slice(0, 7));
      return {
        daily,
        monthly,
        maximumPerRequest: reservationCost(limits.output, maxRequestBytes),
        remaining: {
          dailyRequests: Math.max(0, limits.daily - daily.requests),
          monthlyRequests: Math.max(0, limits.monthly - monthly.requests),
          dailyCost: Math.max(0, limits.dailyMoney - daily.cost),
          monthlyCost: Math.max(0, limits.monthlyMoney - monthly.cost),
        },
      };
    },
    reserve(id: string, run: string, bytes?: number) {
      if (
        !limits.enabled ||
        process.env.ATLAS_AGENT_SHUTDOWN === "1" ||
        existsSync(join(dirname(file), "STOP"))
      )
        throw new BudgetExhausted("Research execution disabled");
      const at = now();
      if (
        bytes !== undefined &&
        (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > maxRequestBytes)
      )
        throw new Error("Invalid serialized request size");
      const cost = reservationCost(limits.output, bytes);
      db.exec("BEGIN IMMEDIATE");
      try {
        if (db.prepare("SELECT id FROM requests WHERE id=?").get(id))
          throw new DuplicateReservation("Request already reserved");
        const day = sums(at.slice(0, 10));
        const month = sums(at.slice(0, 7));
        const runCount = Number(
          db.prepare("SELECT count(*) AS n FROM requests WHERE run=?").get(run)
            ?.n,
        );
        if (
          runCount >= limits.run ||
          day.requests >= limits.daily ||
          month.requests >= limits.monthly ||
          day.cost + cost > limits.dailyMoney ||
          month.cost + cost > limits.monthlyMoney
        ) {
          throw new BudgetExhausted("Research budget exhausted");
        }
        db.prepare("INSERT INTO requests VALUES (?,?,?,?,'reserved',NULL)").run(
          id,
          run,
          at,
          cost,
        );
        db.prepare("INSERT INTO request_reservations VALUES (?,?)").run(
          id,
          cost,
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    reconcile(id: string, usage: Usage) {
      const { input, cached, output, tools } = usage;
      if (
        ![input, cached, output, tools].every(
          (value) => Number.isSafeInteger(value) && value >= 0,
        ) ||
        input === 0 ||
        input > inputLimit ||
        cached > input ||
        output > limits.output ||
        tools !== 0
      )
        return false;
      const reservation = db
        .prepare("SELECT cost FROM requests WHERE id=? AND state='reserved'")
        .get(id);
      if (!reservation) return false;
      const actual = estimatedCost(usage);
      if (actual > Number(reservation.cost)) {
        db.prepare(
          "UPDATE requests SET cost=?, state='over-estimate', usage=? WHERE id=? AND state='reserved'",
        ).run(actual, JSON.stringify(usage), id);
        writeFileSync(
          join(dirname(file), "STOP"),
          "Reported usage exceeded the request estimate. Review the ledger.\n",
          { mode: 0o600 },
        );
        throw new BudgetExhausted(
          "Reported usage exceeded the reservation. Research stopped.",
        );
      }
      return (
        db
          .prepare(
            "UPDATE requests SET cost=?, state='reconciled', usage=? WHERE id=? AND state='reserved'",
          )
          .run(actual, JSON.stringify(usage), id).changes === 1
      );
    },
  };
}
