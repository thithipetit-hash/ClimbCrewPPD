import { expect, test } from "@playwright/test";

async function dismissStartupVideo(page) {
  const skipButton = page.getByRole("button", { name: "Passer" });
  if (await skipButton.isVisible().catch(() => false)) {
    await skipButton.click();
  }
  await expect(page.locator(".startup-video")).toHaveCount(0, { timeout: 5_000 });
}

// Les tests responsive non authentifiés ne dépendent pas du DNS Docker.
test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Authentification requise" }) }));
});

function shortElementName(element) {
  const id = element.id ? `#${element.id}` : "";
  const classes = typeof element.className === "string" && element.className.trim()
    ? `.${element.className.trim().split(/\s+/).slice(0, 3).join(".")}`
    : "";
  return `${element.tagName.toLowerCase()}${id}${classes}`;
}

test("l'application est directement disponible sans vidéo d'introduction", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#root")).toBeVisible();
  await expect(page.locator(".startup-video")).toHaveCount(0);
  await expect(page.locator(".startup-video-app")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Passer" })).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveClass(/startup-video-active/);

  await expect(page.locator("button, a, input, select, textarea").first()).toBeVisible();
  expect(pageErrors, `Erreurs JavaScript au chargement: ${pageErrors.join(" | ")}`).toEqual([]);
});

test("l'application tient dans la largeur d'un écran Android", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#root")).toBeVisible();
  await dismissStartupVideo(page);

  await page.waitForTimeout(250);

  const layout = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const documentWidth = Math.max(
      document.documentElement.scrollWidth,
      document.body?.scrollWidth || 0
    );

    const offenders = [...document.querySelectorAll("body *")]
      .filter((element) => {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return false;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        return rect.left < -1 || rect.right > viewportWidth + 1;
      })
      .slice(0, 12)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const id = element.id ? `#${element.id}` : "";
        const classes = typeof element.className === "string" && element.className.trim()
          ? `.${element.className.trim().split(/\s+/).slice(0, 3).join(".")}`
          : "";
        return {
          element: `${element.tagName.toLowerCase()}${id}${classes}`,
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
        };
      });

    return { viewportWidth, documentWidth, offenders };
  });

  expect(pageErrors, `Erreurs JavaScript navigateur: ${pageErrors.join(" | ")}`).toEqual([]);
  expect(
    layout.documentWidth,
    `Débordement horizontal: document=${layout.documentWidth}px, viewport=${layout.viewportWidth}px. Éléments suspects: ${JSON.stringify(layout.offenders)}`
  ).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(
    layout.offenders,
    `Éléments sortant de l'écran: ${JSON.stringify(layout.offenders)}`
  ).toEqual([]);
});

test("les contrôles interactifs visibles restent accessibles", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await dismissStartupVideo(page);

  const inaccessible = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    return [...document.querySelectorAll("button, a, input, select, textarea")]
      .filter((element) => {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return false;
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        return rect.right <= 0 || rect.left >= viewportWidth;
      })
      .slice(0, 12)
      .map((element) => ({
        element: (() => {
          const id = element.id ? `#${element.id}` : "";
          const classes = typeof element.className === "string" && element.className.trim()
            ? `.${element.className.trim().split(/\s+/).slice(0, 3).join(".")}`
            : "";
          return `${element.tagName.toLowerCase()}${id}${classes}`;
        })(),
        text: (element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 80),
      }));
  });

  expect(inaccessible, `Contrôles hors écran: ${JSON.stringify(inaccessible)}`).toEqual([]);
});

for (const scale of [1.25, 1.5, 2]) {
  test("zoom mobile " + Math.round(scale * 100) + " % : connexion utilisable", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await dismissStartupVideo(page);
    const login = page.getByRole("button", { name: "Se connecter", exact: true });
    await expect(login).toBeVisible();
    const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
    const max = viewport.match(/maximum-scale\s*=\s*([\d.]+)/i);
    if (max) expect(Number(max[1])).toBeGreaterThanOrEqual(2);
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: scale });
      await expect.poll(() => page.evaluate(() => window.visualViewport.scale)).toBeCloseTo(scale, 1);
      await page.getByLabel("Email", { exact: true }).fill("zoom@example.invalid");
      await page.getByLabel("Mot de passe", { exact: true }).fill("TestZoom123!");
      await login.scrollIntoViewIfNeeded();
      await expect(login).toBeEnabled();
      // Ne pas soumettre de véritables identifiants : contrôle de la cible tactile.
      await login.click({ trial: true, timeout: 8_000 });
    } finally {
      await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
      await session.detach();
    }
  });
}

test("le geste de pincement natif agrandit la page", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Se connecter", exact: true })).toBeVisible();
  const session = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize();
  const x = Math.round(width / 2), y = Math.round(height / 2);
  try {
    // Deux contacts explicites : le geste synthétique CDP de haut niveau
    // ne déclenchait aucun changement de visualViewport sur les trois profils.
    const points = distance => [
      { x: x - distance, y, id: 1 },
      { x: x + distance, y, id: 2 },
    ];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(25) });
    for (const distance of [35, 45, 60, 80, 100]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(distance) });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => window.visualViewport.scale)).toBeGreaterThan(1.2);
  } finally {
    await session.detach();
  }
});
