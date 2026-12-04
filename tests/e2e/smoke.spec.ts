import { expect, test } from "@playwright/test";

test.describe("BetterPlace smoke tests", () => {
  test("front page shows four compact chapters over one fixed city map", async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Describe your life. See where in the city fits." })).toBeVisible();
    const streetMap = page.getByRole("region", { name: "Kuala Lumpur street map" }).locator("canvas");
    await expect(streetMap).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(".story-map")).toHaveCSS("position", "fixed");
    await expect(page.locator(".story-chapter")).toHaveCount(4);
    await expect(page.getByRole("navigation", { name: "Journey waypoints" })).toHaveCount(0);
    await expect(page.locator("#chapter-sources")).toHaveCount(0);
    await page.getByRole("button", { name: "Young family", exact: true }).click();
    await expect(page.getByLabel("Your life, in a sentence")).toHaveValue(/Two school-age kids/);
    await page.getByRole("link", { name: "Or explore the city" }).click();
    const rail = page.getByRole("navigation", { name: "Chapters" });
    await expect(rail.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "location");
    for (const [name, href] of [["Shops", "/shops"], ["Care", "/care"], ["AccessLens", "/access"]]) {
      await rail.getByRole("link", { name, exact: true }).click();
      await expect(rail.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "location");
      await expect(streetMap).toBeInViewport({ ratio: 0.9 });
      await expect(page.getByRole("link", { name: `Open ${name}`, exact: true })).toHaveAttribute("href", href);
    }
    await expect(page.getByRole("heading", { name: "AI that listens. An engine that counts." })).toBeVisible();
    await expect(page.getByRole("region", { name: "Pricing" }).locator("article")).toHaveCount(2);
    await expect(page.getByRole("navigation", { name: "Attribution" }).getByRole("link", { name: "Methodology" })).toHaveAttribute("href", "/methodology");
  });

  test("neighbourhood intake asks a follow-up before applying fit", async ({ page }) => {
    await page.route("**/api/ai/life_weights", async route => {
      const { input } = route.request().postDataJSON();
      expect(input.sentence).toBe("I need public transport.");
      const clarified = input.clarifications.length > 0;
      if (clarified) {
        expect(input.clarifications).toEqual([{ question: "Do you prefer rail or bus?", answer: "Rail, please." }]);
      }
      await route.fulfill({ json: {
        data: { weights: clarified ? { rail_dist_m: 0.8 } : {}, hardLimits: [],
          followUps: clarified ? [] : ["Do you prefer rail or bus?"] },
        validationPassed: true,
      } });
    });
    await page.goto("/");
    await page.getByLabel("Your life, in a sentence").fill("I need public transport.");
    await page.getByRole("button", { name: "Build my map" }).click();
    await expect(page.getByRole("heading", { name: "A little more detail" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show my fit" })).toHaveCount(0);
    await page.getByLabel("Do you prefer rail or bus?").fill("Rail, please.");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel(/Distance to rail station/).fill("95");
    await page.getByRole("button", { name: "Show my fit" }).click();
    await expect(page.getByRole("heading", { name: "Your best matches" })).toBeVisible();
    const results = page.getByRole("region", { name: "Your best matches" });
    await results.getByText("See source data", { exact: true }).click();
    await expect(results.getByRole("cell", { name: /OpenStreetMap/ })).toBeVisible();
    const nextArea = page.getByRole("button", { name: /^Area 2/ });
    await nextArea.click();
    await expect(nextArea).toHaveAttribute("aria-pressed", "true");
  });

  test("front page product links open the existing app pages", async ({ page }) => {
    test.setTimeout(60_000);
    const products = page.getByRole("navigation", { name: "Products" });
    for (const [label, path] of [
      ["Home", "/home"], ["Shops", "/shops"], ["Care", "/care"], ["AccessLens", "/access"], ["Data", "/methodology"],
    ]) {
      await page.goto("/");
      await products.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(products.locator('[aria-current="page"]')).toHaveAttribute("href", path);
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

  test("photo analysis waits for consent and fills the editable barrier report", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "FaceDetector", {
        value: class { async detect() { return []; } },
      });
    });
    let calls = 0;
    await page.route("**/api/ai/barrier_parse", async route => {
      calls++;
      const request = route.request().postDataJSON();
      expect(request.imageMimeType).toBe("image/jpeg");
      expect(request.imageBase64).toBeTruthy();
      await route.fulfill({ json: {
        data: {
          barrierType: "broken_pavement", severity: "high", description: "Broken paving across the footpath",
          affects: ["wheelchair", "vision"], uncertainFields: ["severity"], confidence: 0.7,
        },
        inferenceSource: "cloud", validationPassed: true,
      } });
    });
    await page.goto("/report");
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    await page.locator("#barrier-photo").setInputFiles({ name: "footpath.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect(page.getByText("footpath.png")).toBeVisible();
    expect(calls).toBe(0);
    await page.getByRole("checkbox", { name: /Analyse attached photos/ }).check();
    await expect(page.getByRole("status")).toContainText("Photo analysed");
    await expect(page.getByLabel("Barrier type")).toHaveValue("broken_pavement");
    await expect(page.getByLabel("Severity", { exact: true })).toHaveValue("high");
    await expect(page.getByRole("button", { name: "People with low vision" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Double-check severity before submitting.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Include the photo/ })).not.toBeChecked();
    await page.getByLabel("Description", { exact: true }).fill("Broken paving with a raised edge");
    await expect(page.getByRole("button", { name: "Submit for review" })).toBeEnabled();
    expect(calls).toBe(1);
  });

  test("debug=1 shows AI Call Log panel", async ({ page }) => {
    await page.goto("/home?debug=1");
    await expect(page.getByText("AI Call Log (last 20)")).toBeVisible();
  });
});
