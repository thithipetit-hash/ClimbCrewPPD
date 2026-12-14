import { expect, test } from "@playwright/test";

test("la bibliothèque autonome ouvre les fiches sans API ni lecteur externe", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/competences/hors-ligne", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".competence-resource")).toHaveCount(12);
  await expect(page.locator("iframe, object")).toHaveCount(0);

  await page.getByRole("button", { name: "Lire la fiche intégrée" }).first().click();
  await expect(page.getByText("Préparer un départ en vérifiant mutuellement")).toBeVisible();
  await expect(page.locator(".ffme-native-reader .ffme-html-text").first()).toBeVisible();
  await expect(page.locator(".ffme-native-figure")).toHaveCount(2);
  await page.getByRole("button", { name: /Agrandir le schéma FFME page 1/i }).click();
  await expect(page.getByRole("dialog", { name: "Agrandir une illustration FFME" })).toBeVisible();
  await expect(page.getByRole("dialog").locator("img")).toHaveJSProperty("complete", true);
  await page.getByRole("button", { name: "Fermer", exact: true }).click();
  await page.getByRole("button", { name: "Mise en page originale" }).click();
  await expect(page.locator(".ffme-native-sheet")).toHaveCount(2);
  await expect(page.locator(".ffme-native-span").first()).toBeVisible();
  await expect(page.locator(".competences-source-link, .competences-consulted, .competences-image-details, .competences-videos")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("une fois préparée, la bibliothèque reste consultable sans réseau", async ({ page, context }) => {
  await page.goto("/deployment-version.json");
  const version = await page.evaluate(async () => {
    const old = await caches.open("climbcrew-competences-shell-261027.004");
    await old.put("/", new Response("ancienne version"));
    return (await (await fetch("/deployment-version.json")).json()).version;
  });
  await page.goto("/competences/hors-ligne", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/Bibliothèque préparée pour une consultation sans réseau/i)).toBeVisible({ timeout: 20_000 });
  const cached = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("climbcrew-competences-shell-"));
    const shell = await caches.open(names[0]);
    const keys = (await shell.keys()).map((request) => new URL(request.url).pathname);
    return { names, controlled: Boolean(navigator.serviceWorker.controller), keys };
  });
  expect(cached.names).toEqual([`climbcrew-competences-shell-${version}`]);
  expect(cached.controlled, "Le navigateur doit être contrôlé avant le passage hors-ligne").toBe(true);
  expect(cached.keys).toContain("/");
  expect(cached.keys.filter((key) => key.startsWith("/assets/competences-ffme/illustrations/") && key.endsWith(".webp")).length).toBe(25);
  expect(cached.keys.filter((key) => key.startsWith("/assets/competences-ffme/") && key.endsWith(".pdf")).length).toBe(12);
  await context.setOffline(true);
  try {
    await page.goto("/competences/hors-ligne", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /ClimbCrew · Bibliothèque de compétences/i })).toBeVisible();
    await expect(page.locator(".competence-resource")).toHaveCount(12);
    // Le sommaire de la fiche est parent des contrôles « mise en page originale ».
    await page.locator(".competence-resource").last().locator("details > summary").first().click();
    const officialPages = page.locator(".competence-resource").last().locator(".source-figure img");
    await expect(officialPages).toHaveCount(8);
    const officialPage = officialPages.first();
    await officialPage.scrollIntoViewIfNeeded();
    await expect.poll(() => officialPage.evaluate((img) => img.naturalWidth)).toBeGreaterThan(100);
    await expect(page.getByText("Développer l'observation et l'anticipation")).toBeVisible();
    await expect(page.locator(".competence-resource").last().locator("a[download]")).toHaveAttribute("href", "/assets/competences-ffme/lecture.pdf");

    // Ouvrir le document comme une navigation, sans dépendre du lecteur PDF du navigateur.
    const pdfPath = "/assets/competences-ffme/lecture.pdf";
    const navigation = page.waitForResponse(response =>
      response.request().isNavigationRequest() && new URL(response.url()).pathname === pdfPath
    );
    await page.evaluate(path => {
      const frame = document.createElement("iframe");
      frame.src = path;
      document.body.append(frame);
    }, pdfPath);
    const pdf = await navigation;
    expect(pdf.fromServiceWorker()).toBe(true);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
  } finally {
    if (!page.isClosed()) await context.setOffline(false);
  }
});

test("une lecture partielle en ligne ne pollue pas le cache des ressources complètes", async ({ page }) => {
  await page.goto("/competences/hors-ligne");
  await expect(page.getByText(/Bibliothèque préparée pour une consultation sans réseau/i)).toBeVisible({ timeout: 20_000 });
  const result = await page.evaluate(async () => {
    const path = "/assets/competences-ffme/check-01.jpg";
    const partial = await fetch(path, { headers: { Range: "bytes=0-15" } });
    const bytes = (await partial.arrayBuffer()).byteLength;
    const cached = await caches.match(path);
    const full = await fetch(path);
    return { status: partial.status, bytes, cached: Boolean(cached), full: full.status };
  });
  expect(result).toEqual({ status: 206, bytes: 16, cached: false, full: 200 });
});

test("un cache indisponible ou saturé laisse les ressources en ligne accessibles", async ({ page, context }) => {
  await page.goto("/competences/hors-ligne");
  await expect(page.getByText(/Bibliothèque préparée pour une consultation sans réseau/i)).toBeVisible({ timeout: 20_000 });
  const worker = context.serviceWorkers().find(item => new URL(item.url()).pathname === "/competences-sw.js");
  expect(worker).toBeDefined();

  // Simuler les erreurs uniquement dans le service worker de ce contexte Chromium isolé.
  await worker.evaluate(() => {
    Cache.prototype.put = async () => { throw new DOMException("Cache plein", "QuotaExceededError"); };
  });
  const readImage = path => page.evaluate(async url => {
    const response = await fetch(url);
    return [response.status, response.headers.get("content-type")];
  }, path);
  expect(await readImage("/assets/competences-ffme/check-01.jpg")).toEqual([200, "image/jpeg"]);

  await worker.evaluate(() => {
    CacheStorage.prototype.open = async () => { throw new DOMException("Cache indisponible", "InvalidStateError"); };
  });
  expect(await readImage("/assets/competences-ffme/check-02.jpg")).toEqual([200, "image/jpeg"]);
});

test("la bibliothèque avertit si un PDF manque dans le cache de la version courante", async ({ page }) => {
  await page.goto("/competences/hors-ligne");
  const status = page.locator(".competences-autonomous-header [role=status]");
  await expect(status).toContainText("Bibliothèque préparée", { timeout: 20_000 });
  const removed = await page.evaluate(async () => {
    const { version } = await (await fetch("/deployment-version.json")).json();
    const cache = await caches.open(`climbcrew-competences-shell-${version}`);
    return cache.delete("/assets/competences-ffme/lecture.pdf");
  });
  expect(removed).toBe(true);
  await page.reload();
  await expect(status).toContainText("Bibliothèque hors ligne incomplète");
  await expect(page.locator(".competence-resource")).toHaveCount(12);
});

test("la page de connexion ne précharge pas la bibliothèque hors ligne", async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: {} }));
  await page.addInitScript(() => {
    window.workerRegistrations = [];
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = (url, options) => {
      window.workerRegistrations.push(String(url));
      return register(url, options);
    };
  });
  await page.goto("/", { waitUntil: "load" });
  expect(await page.evaluate(() => window.workerRegistrations)).not.toContain("/competences-sw.js");
  await page.goto("/competences/hors-ligne");
  await expect(page.getByText(/Bibliothèque préparée pour une consultation sans réseau/i)).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => window.workerRegistrations)).toContain("/competences-sw.js");
});

test("un refus du navigateur interrompt le statut de préparation sans masquer les fiches", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = () => Promise.reject(new DOMException("Refus simulé", "SecurityError"));
  });
  await page.goto("/competences/hors-ligne");
  await expect(page.locator(".competences-autonomous-header [role=status]"))
    .toContainText("Préparation hors ligne impossible");
  await expect(page.locator(".competence-resource")).toHaveCount(12);
  await page.getByRole("button", { name: "Lire la fiche intégrée" }).first().click();
  await expect(page.locator(".ffme-native-reader .ffme-html-text").first()).toBeVisible();
});

test("une installation interrompue après enregistrement signale l’échec hors ligne", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = async () => {
      const installing = Object.assign(new EventTarget(), { state: "installing" });
      setTimeout(() => {
        installing.state = "redundant";
        installing.dispatchEvent(new Event("statechange"));
      }, 0);
      return { installing };
    };
  });
  await page.goto("/competences/hors-ligne");
  await expect(page.locator(".competences-autonomous-header [role=status]"))
    .toContainText("Préparation hors ligne impossible");
});
