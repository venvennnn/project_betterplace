import { expect, test } from "@playwright/test";

test.describe("BetterPlace smoke tests", () => {
  test("front page shows the city journey and links to the existing tools", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /Where to live/i })).toBeVisible();
    const tools = page.getByRole("navigation", { name: "BetterPlace tools" });
    await expect(tools.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/home");
    await expect(tools.getByRole("link", { name: "Care" })).toHaveAttribute("href", "/care");
    await expect(tools.getByRole("link", { name: "Explore all products" })).toHaveAttribute("href", "/explore");
  });

  test("product overview loads its map and switches hero tabs", async ({
    page,
  }) => {
    await page.goto("/explore");
    await expect(
      page.getByRole("heading", {
        name: /One map of the city\. Every question about where\./i,
      })
    ).toBeVisible();

    await expect(page.locator("[data-testid='city-map-canvas-host'] canvas")).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("tab", { name: "Open a shop" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: /Where should I open a shop\?/i })
    ).toBeVisible();

    await page.getByRole("tab", { name: "Age well" }).click();
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: /Where do older people struggle to reach care\?/i,
      })
    ).toBeVisible();
  });

  test("all product and documentation routes render with map canvases where expected", async ({
    page,
  }) => {
    for (const route of ["/home", "/shops", "/care", "/access"]) {
      await page.goto(route);
      await expect(
        page.locator("[data-testid='city-map-canvas-host'] canvas")
      ).toBeVisible({ timeout: 15_000 });
    }

    await page.goto("/methodology");
    await expect(
      page.getByRole("heading", {
        name: /Transparent scoring and open data sources/i,
      })
    ).toBeVisible();

    // Product switcher navigation
    await page.getByRole("navigation", { name: "Products" }).getByRole("link", { name: "Shops" }).click();
    await expect(page).toHaveURL(/\/shops$/);
  });

  test("barrier report flow can be filled by hand and submitted", async ({
    page,
  }) => {
    await page.goto("/report");
    await page.selectOption("#barrier-type", "missing_ramp");
    await page.selectOption("#barrier-severity", "blocking");
    await page.fill(
      "#barrier-description",
      "No kerb drop at pedestrian crossing"
    );
    await page.getByRole("button", { name: "Submit for review" }).click();

    await expect(page.getByRole("status")).toContainText(
      /Saved offline|Submitted for review/i
    );
  });

  test("debug=1 shows AI Call Log panel", async ({ page }) => {
    await page.goto("/home?debug=1");
    await expect(page.getByText("AI Call Log (last 20)")).toBeVisible();
  });
});
