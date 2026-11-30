import { expect, test } from "@playwright/test";

test.describe("Public navigation", () => {
  test("does not expose admin or calculator links", async ({ page }) => {
    for (const path of ["/", "/directory/", "/compare/", "/guides/"]) {
      await page.goto(path);

      await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);

      await expect(page.locator('a[href^="/workflows"]')).toHaveCount(0);

      await expect(
        page.getByRole("link", {
          name: "Editorial policy",
          exact: true,
        }),
      ).toBeVisible();
    }
  });

  test("preserves primary navigation", async ({ page }) => {
    await page.goto("/");

    const navigation = page.getByRole("navigation", {
      name: "Primary",
    });

    await expect(
      navigation.getByRole("link", { name: "Directory" }),
    ).toBeVisible();

    await expect(
      navigation.getByRole("link", { name: "Compare" }),
    ).toBeVisible();

    await expect(
      navigation.getByRole("link", { name: "Guides" }),
    ).toBeVisible();
  });
});

test.describe("Removed calculator", () => {
  test("legacy calculator route is unavailable", async ({ request }) => {
    const response = await request.get("/workflows/");

    expect(response.status()).toBe(404);
  });

  test("legacy catalog endpoint is unavailable", async ({ request }) => {
    const response = await request.get("/catalog.json");

    expect(response.status()).toBe(404);
  });

  test("legacy comparison parameters do not restore the calculator", async ({
    page,
  }) => {
    await page.goto("/compare/?workflow=1");

    await expect(
      page.getByRole("heading", {
        name: "Compare tools",
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      page.getByRole("heading", {
        name: "No tools selected",
      }),
    ).toBeVisible();

    await expect(page.getByLabel("Pages", { exact: true })).toHaveCount(0);
  });
});

test.describe("Tool comparison", () => {
  test("preserves regular AI tool comparisons", async ({ page }) => {
    await page.goto("/compare/?tools=n8n,groqcloud,replicate");

    await expect(
      page.getByRole("heading", {
        name: "Compare tools",
        exact: true,
      }),
    ).toBeVisible();

    const comparison = page.getByRole("region", {
      name: "Side-by-side comparison",
    });

    await expect(comparison).toBeVisible();

    await expect(
      comparison.getByRole("rowheader", { name: "Pricing", exact: true }),
    ).toBeVisible();

    await expect(
      comparison.getByRole("rowheader", { name: "Capabilities", exact: true }),
    ).toBeVisible();

    await expect(
      comparison.getByRole("rowheader", { name: "Limitations", exact: true }),
    ).toBeVisible();
  });

  test("keeps an empty comparison recoverable", async ({ page }) => {
    await page.goto("/compare/");

    await expect(
      page.getByRole("heading", { name: "No tools selected" }),
    ).toBeVisible();

    await page
      .getByRole("link", {
        name: "Choose tools in the directory",
      })
      .click();

    await expect(page).toHaveURL(/\/directory\//);
  });
});
