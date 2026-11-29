#!/usr/bin/env node
/** Post-build checks on the static export in out/. Exits non-zero on failure. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const out = 'out';
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

for (const file of ['index.html', 'compare/index.html', 'catalog.json', '404.html']) {
  check(existsSync(join(out, file)), `missing ${out}/${file}`);
}

if (existsSync(join(out, 'catalog.json'))) {
  try {
    const published = JSON.parse(readFileSync(join(out, 'catalog.json'), 'utf8'));
    const source = JSON.parse(readFileSync('src/data/catalog.json', 'utf8'));
    for (const key of ['sources', 'tools', 'plans', 'operations', 'tasks']) {
      check(
        JSON.stringify(published[key]) === JSON.stringify(source[key]),
        `out/catalog.json "${key}" differs from src/data/catalog.json`,
      );
    }
    check(typeof published.coverage?.reviewedTools === 'number', 'out/catalog.json has no coverage counts');
    const urls = JSON.stringify(published).match(/"(?:url|homepageUrl|setupUrl)":"[^"]*"/g) ?? [];
    check(urls.every((u) => u.includes('"https://')), 'out/catalog.json contains a non-HTTPS link');
  } catch (error) {
    failures.push(`out/catalog.json is not valid JSON: ${error.message}`);
  }
}

if (failures.length) {
  console.error(`Export verification failed:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('Export verified: out/index.html, out/compare/index.html, out/catalog.json, out/404.html');
