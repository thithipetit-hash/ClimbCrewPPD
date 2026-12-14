import { expect, test } from "@playwright/test";

test("une connexion en cours bloque les doubles envois puis autorise un nouvel essai", async ({ page }) => {
  let attempts = 0;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/login") {
      attempts += 1;
      await pending;
    }
    return route.fulfill({ status: 401, json: { error: "Identifiants invalides" } });
  });
  await page.goto("/");
  const submit = page.getByRole("button", { name: "Se connecter", exact: true });
  await page.locator("#login-email").fill("test@example.invalid");
  await page.locator("#login-password").fill("valeur fictive");
  await submit.click();
  try {
    await expect.poll(() => attempts).toBe(1);
    await page.locator("#login-email").evaluate(input => input.form.requestSubmit());
    await expect(submit).toBeDisabled({ timeout: 2000 });
    await expect(page.getByRole("status")).toContainText("Envoi en cours");
    await expect(page.getByRole("button", { name: "Mot de passe perdu" })).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.locator(".auth-card .error")).toBeVisible();
  await expect(submit).toBeEnabled();
  expect(attempts).toBe(1);
  await submit.click();
  await expect.poll(() => attempts).toBe(2);
});
