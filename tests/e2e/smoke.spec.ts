import { expect, test } from "@playwright/test";

test.describe("BetterPlace smoke tests", () => {
  test("front page shows the city journey and links to the existing tools", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /Where to live/i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore Kuala Lumpur" })).toBeVisible();
    const handle = page.locator("#chapter-city").getByRole("button", { name: "Move card" });
    const before = (await handle.boundingBox())!;
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await handle.boundingBox())!.x).toBeGreaterThan(before.x + 70);
    await handle.press("Home");
    await expect.poll(async () => (await handle.boundingBox())!.x).toBeCloseTo(before.x);
    await expect(page.locator("[data-testid='city-map-canvas-host'] canvas")).toBeVisible();
    const waypoints = page.getByRole("navigation", { name: "Journey waypoints" });
    for (const name of ["Where to stay", "Open a shop", "Walk freely", "Data sources"]) {
      const link = waypoints.getByRole("link", { name: new RegExp(name) });
      await link.click();
      await expect(link).toHaveAttribute("aria-current", "location");
    }
    await waypoints.getByRole("link", { name: /Where to stay/ }).click();
    const homeTabs = page.getByRole("tablist", { name: "Residential cells" });
    const first = homeTabs.getByRole("tab").first();
    await first.focus();
    await first.press("ArrowRight");
    await expect(homeTabs.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: /Cell B/ })).toBeVisible();
    await waypoints.getByRole("link", { name: /Open a shop/ }).click();
    await expect(page.getByRole("tabpanel", { name: "Café heatmap" })).toContainText("More cafés");
    await page.getByRole("tab", { name: "Existing clusters" }).click();
    await expect(page.getByRole("tabpanel", { name: "Existing clusters" })).toBeVisible();
    await expect(page.locator(".journey")).not.toContainText(/data unavailable|not supplied|not yet connected/i);
    const tools = page.getByRole("navigation", { name: "BetterPlace tools" });
    await expect(tools.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/home");
    await expect(tools.getByRole("link", { name: "Care" })).toHaveAttribute("href", "/care");
    await expect(tools.getByRole("link", { name: "Explore all products" })).toHaveAttribute("href", "/explore");
  });

  test("front page product links open the app pages and share their header", async ({ page }) => {
    const products = page.getByRole("navigation", { name: "Products" });
    for (const [label, path] of [
      ["Where to stay", "/home"],
      ["Open a shop", "/shops"],
      ["Care", "/care"],
      ["Walk freely", "/access"],
      ["Data sources", "/methodology"],
    ]) {
      await page.goto("/");
      await products.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(products.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    }
    for (const [chapter, link, path] of [
      ["stay", "Open BetterPlace Home", "/home"],
      ["coffee", "Open BetterPlace Shops", "/shops"],
    ]) {
      await page.goto(`/#chapter-${chapter}`);
      await page.getByRole("link", { name: link, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.locator("[data-testid='city-map-canvas-host'] canvas")).toBeVisible();
    }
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
    await page.getByRole("navigation", { name: "Products" }).getByRole("link", { name: "Open a shop" }).click();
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
