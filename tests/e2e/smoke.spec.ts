import { expect, test } from "@playwright/test";

test.describe("BetterPlace smoke tests", () => {
  test("front page shows the city journey and links to the existing tools", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: /Describe the life you want/i })).toBeVisible();
    const streetMap = page.getByRole("region", { name: "Kuala Lumpur street map" }).locator("canvas");
    await expect(streetMap).toHaveCount(1);
    const layers = page.getByRole("group", { name: "Map layer" });
    await expect(layers.getByRole("button", { name: "Street map" })).toHaveAttribute("aria-pressed", "true");
    await layers.getByRole("button", { name: "Rail access", exact: true }).click();
    await expect(layers.getByRole("button", { name: "Rail access" })).toHaveAttribute("aria-pressed", "true");
    for (const title of ["Describe the life you want", "AI that listens", "Every question about where"]) {
      await page.getByRole("heading", { name: new RegExp(title) }).scrollIntoViewIfNeeded();
      await expect(streetMap).toBeInViewport({ ratio: 0.9 });
    }
    await page.goto("/#chapter-stay");
    const handle = page.locator("#chapter-stay").getByRole("button", { name: "Move card" });
    await expect(handle).toBeInViewport();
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
    await expect(page.getByRole("button", { name: "My fit", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: "Neighbourhood map layers and results" }).getByRole("cell", { name: /OpenStreetMap/ })).toBeVisible();
    const nextArea = page.getByRole("button", { name: /^Area 2/ });
    await nextArea.click();
    await expect(nextArea).toHaveAttribute("aria-pressed", "true");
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
