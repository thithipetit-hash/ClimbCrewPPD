import { test, expect } from "@playwright/test";

const base = "http://127.0.0.1:4173";
const adminEmail = process.env.FIRST_ADMIN_EMAIL;
const adminPassword = process.env.FIRST_ADMIN_PASSWORD;
const memberEmail = "browser-member@integration.test";
const memberPassword = process.env.BROWSER_MEMBER_PASSWORD;

async function login(page, email, password) {
  await page.goto(base);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  const response = page.waitForResponse(r => r.url().endsWith("/auth/login") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  return response;
}
async function menu(page) {
  const button = page.getByRole("button", { name: "Afficher le menu" });
  if (await button.isVisible()) await button.click();
  const sidebar = page.getByLabel("Navigation CristalClimbClub");
  await expect(sidebar).toBeVisible();
  return sidebar;
}
async function api(page, path, method = "GET", data) {
  const cookies = await page.context().cookies();
  const csrf = cookies.find(c => c.name === "climbcrew_csrf")?.value;
  return page.request.fetch("http://127.0.0.1:3100" + path, {
    method, data, headers: csrf ? { "X-CSRF-Token": csrf } : {},
  });
}

test("administrateur : connexion, création et validation d'un compte, export, déconnexion", async ({ page, browser }) => {
  expect((await login(page, adminEmail, adminPassword)).status()).toBe(200);
  const sidebar = await menu(page);
  await expect(sidebar.getByRole("button", { name: "Gestion des comptes", exact: true })).toBeVisible();
  await sidebar.getByRole("button", { name: "Gestion des comptes", exact: true }).click();
  expect((await api(page, "/admin/auth/users")).status()).toBe(200);

  const memberContext = await browser.newContext();
  try {
    const member = await memberContext.newPage();
    await member.goto(base);
    await member.getByRole("button", { name: "Création d’un compte", exact: true }).click();
    await member.getByLabel("Prénom", { exact: true }).fill("Navigateur");
    await member.getByLabel("Nom", { exact: true }).fill("Test");
    await member.getByLabel("Email", { exact: true }).fill(memberEmail);
    await member.getByLabel("Mot de passe fort").fill(memberPassword);
    await member.getByLabel("Confirmation", { exact: true }).fill(memberPassword);
    await member.getByRole("checkbox").check();
    const requested = member.waitForResponse(r => r.url().endsWith("/auth/request-access"));
    await member.getByRole("button", { name: "Création d’un compte", exact: true }).click();
    expect((await requested).status()).toBe(200);
    await expect(member.getByRole("button", { name: "Se connecter", exact: true })).toBeVisible();
    expect((await login(member, memberEmail, memberPassword)).status()).not.toBe(200);

    const list = await (await api(page, "/admin/auth/users")).json();
    const account = list.users.find(u => u.email === memberEmail);
    expect(account?.status).toBe("pending");
    expect((await api(page, "/admin/auth/users/" + account.id + "/approve", "POST")).status()).toBe(409);
    const created = await api(page, "/participants", "POST", {
      nom: "Test", prenom: "Navigateur", email: "browser-participant@integration.test",
      passport: "jaune", sexe: "", cotisation: false, ffme: false, canEncadrer: false,
      canReferer: false, canAdmin: false, avatarId: "gecko", crestId: "cristal", profilePublic: false,
    });
    expect(created.status()).toBe(201);
    const participant = await created.json();
    expect((await api(page, "/admin/auth/users/" + account.id + "/participant", "PUT", { participantId: String(participant.id) })).status()).toBe(200);
    expect((await api(page, "/admin/auth/users/" + account.id + "/approve", "POST")).status()).toBe(200);
    expect((await api(page, "/admin/export-data")).status()).toBe(200);

    expect((await login(member, memberEmail, memberPassword)).status()).toBe(200);
    const memberSidebar = await menu(member);
    await expect(memberSidebar.getByRole("button", { name: "Gestion des comptes", exact: true })).toHaveCount(0);
    await expect(memberSidebar.getByRole("button", { name: "Planning", exact: true })).toBeVisible();
    expect((await api(member, "/admin/export-data")).status()).toBe(403);
    expect((await api(member, "/team-challenge-2027")).status()).toBe(200);
    await memberSidebar.getByRole("button", { name: "Se déconnecter" }).click();
    await expect(member.getByRole("button", { name: "Se connecter", exact: true })).toBeVisible();
    expect((await api(member, "/participants")).status()).toBe(401);
  } finally {
    await memberContext.close();
  }
  await (await menu(page)).getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("button", { name: "Se connecter", exact: true })).toBeVisible();
  expect((await api(page, "/admin/export-data")).status()).toBe(401);
});
