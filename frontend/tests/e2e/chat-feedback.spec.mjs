import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { build, normalizePath } from "vite";

const attachment = { name: "fixture.txt", mimeType: "text/plain", buffer: Buffer.from("Attachment body") };
let chatBundle;

test.beforeAll(async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const entry = normalizePath(fileURLToPath(new URL("../../chat-feedback-fixture.jsx", import.meta.url)));
  const [bundle] = await build({
    root,
    configFile: false,
    envFile: false,
    logLevel: "silent",
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.VITE_API_URL": '""',
      "import.meta.env.VITE_API_BASE_URL": '""',
    },
    plugins: [{
      name: "chat-feedback-fixture",
      resolveId(id) {
        if (normalizePath(id) === entry) return entry;
      },
      load(id) {
        if (id === entry) return `
          import React from "react";
          import { createRoot } from "react-dom/client";
          import Chat from "./src/pages/Chat.jsx";
          createRoot(document.getElementById("root")).render(<Chat myParticipantId={1} />);
        `;
      },
    }],
    build: {
      write: false,
      minify: false,
      lib: { entry, name: "ChatFeedbackFixture", formats: ["iife"] },
    },
  });
  chatBundle = bundle.output[0].code;
});

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => route.abort());
  await page.route("**/chat-feedback-fixture", route => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: '<!doctype html><div id="root"></div><script src="/chat-feedback-bundle.js"></script>',
  }));
  await page.route("**/chat-feedback-bundle.js", route => route.fulfill({
    contentType: "application/javascript; charset=utf-8",
    body: chatBundle,
  }));
});

test("chat locks the submitted draft only until each write is confirmed", async ({ page }) => {
  const finishMessage = Promise.withResolvers();
  const failRefresh = Promise.withResolvers();
  const finishUpload = Promise.withResolvers();
  const finishRefresh = Promise.withResolvers();
  const persistedMessages = [];
  const writes = [];
  const uploads = [];
  let refreshes = 0;
  await page.route("**/chat/messages", async (route) => {
    if (route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      writes.push(payload);
      await finishMessage.promise;
      const record = { id: 1, participantId: 1, createdAt: new Date().toISOString(), message: payload.message };
      persistedMessages.push(record);
      return route.fulfill({ status: 201, json: record });
    }
    if (persistedMessages.length > 0) {
      refreshes++;
      if (refreshes === 1) {
        await failRefresh.promise;
        return route.fulfill({ status: 503, json: { error: "Refresh unavailable" } });
      }
      await finishRefresh.promise;
    }
    return route.fulfill({ json: persistedMessages });
  });
  await page.route("**/chat/messages/attachment", async (route) => {
    const request = route.request();
    const upload = {
      method: request.method(),
      filename: request.headers()["x-file-name"],
      caption: request.headers()["x-chat-message"],
      body: request.postData(),
    };
    uploads.push(upload);
    await finishUpload.promise;
    const record = {
      id: 2,
      participantId: 1,
      createdAt: new Date().toISOString(),
      message: decodeURIComponent(upload.caption),
      attachmentName: decodeURIComponent(upload.filename),
      attachmentMimeType: request.headers()["content-type"],
      attachmentSize: request.postDataBuffer().length,
      attachmentUrl: "/chat/messages/2/attachment",
    };
    persistedMessages.push(record);
    return route.fulfill({ status: 201, json: record });
  });

  await page.goto("/chat-feedback-fixture");
  await expect(page.getByText("Aucun message. Lancez la conversation.")).toBeVisible();
  const composer = page.locator(".chat-composer");
  const send = composer.locator('button[type="submit"]');
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  const attach = page.getByRole("button", { name: "Partager une image ou un fichier" });
  const emoji = page.getByRole("button", { name: "Emoji", exact: true });
  const emojiOption = page.locator(".chat-emoji-picker").getByRole("button", { name: "😀", exact: true });
  const messageStatus = page.getByRole("status").filter({ hasText: /Message envoy/ });
  const uploadStatus = page.getByRole("status").filter({ hasText: "Fichier partagé." });
  const refreshError = page.getByRole("alert").filter({ hasText: "Refresh unavailable" });
  const selectionError = page.getByRole("alert").filter({ hasText: "Sélectionnez de nouveau le fichier" });
  const submittedMessage = "Test message";
  const caption = "Légende";

  await emoji.click();
  await message.fill(submittedMessage);
  await send.click();
  await expect.poll(() => writes).toEqual([{ message: submittedMessage, replyToId: null }]);
  await expect(send).toBeDisabled();
  await expect(attach).toBeDisabled();
  await expect(emojiOption).toBeDisabled();
  await expect(message).not.toBeEditable();
  await message.press("End");
  await message.press("x");
  await expect(message).toHaveValue(submittedMessage);
  await composer.evaluate((form) => form.requestSubmit());
  // A picker opened before the submission can return a selection during the write.
  await composer.locator('input[type="file"]').setInputFiles(attachment);
  await expect(selectionError).toBeVisible();
  expect(uploads).toHaveLength(0);
  finishMessage.resolve();

  await expect.poll(() => refreshes).toBe(1);
  await expect(messageStatus).toBeVisible();
  await expect(message).toBeEditable();
  await expect(message).toHaveValue("");
  await expect(selectionError).toBeVisible();
  await expect(refreshError).toHaveCount(0);
  await expect(emojiOption).toBeEnabled();
  await emoji.click();
  await message.fill(caption);
  await expect(send).toBeEnabled();
  await expect(attach).toBeEnabled();
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), attach.click()]);
  await picker.setFiles(attachment);
  await expect.poll(() => uploads).toEqual([{
    method: "POST",
    filename: "fixture.txt",
    caption: encodeURIComponent(caption),
    body: "Attachment body",
  }]);
  await expect(send).toBeDisabled();
  await expect(attach).toBeDisabled();
  await expect(message).not.toBeEditable();
  await message.press("End");
  await message.press("x");
  await expect(message).toHaveValue(caption);

  failRefresh.resolve();
  await expect(refreshError).toBeVisible();
  await expect(messageStatus).toBeVisible();
  expect(writes).toHaveLength(1);
  finishUpload.resolve();

  await expect.poll(() => refreshes).toBeGreaterThanOrEqual(2);
  await expect(uploadStatus).toBeVisible();
  await expect(refreshError).toBeVisible();
  await expect(message).toBeEditable();
  await expect(message).toHaveValue("");
  await message.fill("Brouillon suivant");
  await expect(send).toBeEnabled();
  await expect(attach).toBeEnabled();
  const thread = page.locator(".chat-thread");
  await expect(thread.getByText(submittedMessage, { exact: true })).toHaveCount(0);
  finishRefresh.resolve();
  await expect(refreshError).toHaveCount(0);
  await expect(uploadStatus).toBeVisible();
  await expect(thread.getByText(submittedMessage, { exact: true })).toBeVisible();
  const attachmentRow = thread.locator(".chat-row").filter({ hasText: caption });
  await expect(attachmentRow.getByText(caption, { exact: true })).toBeVisible();
  const attachmentLink = attachmentRow.getByRole("link", { name: /fixture\.txt/ });
  await expect(attachmentLink).toBeVisible();
  await expect(attachmentLink).toHaveAttribute("href", "/chat/messages/2/attachment");
  await expect(message).toHaveValue("Brouillon suivant");
  expect(uploads).toHaveLength(1);
});

test("a failed message or attachment write leaves the draft editable and intact", async ({ page }) => {
  await page.route("**/chat/messages", route => route.request().method() === "GET"
    ? route.fulfill({ json: [] })
    : route.fulfill({ status: 503, json: { error: "Message unavailable" } }));
  await page.route("**/chat/messages/attachment", route =>
    route.fulfill({ status: 503, json: { error: "Attachment unavailable" } }));
  await page.goto("/chat-feedback-fixture");

  const message = page.getByRole("textbox", { name: "Message", exact: true });
  const send = page.getByRole("button", { name: "Envoyer", exact: true });
  const attach = page.getByRole("button", { name: "Partager une image ou un fichier" });
  await message.fill("Message à réessayer");
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: "Message unavailable" })).toBeVisible();
  await expect(message).toHaveValue("Message à réessayer");
  await expect(message).toBeEditable();
  await expect(send).toBeEnabled();

  await message.fill("Légende à réessayer");
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), attach.click()]);
  await picker.setFiles(attachment);
  await expect(page.getByRole("alert").filter({ hasText: "Attachment unavailable" })).toBeVisible();
  await expect(message).toHaveValue("Légende à réessayer");
  await expect(message).toBeEditable();
  await expect(attach).toBeEnabled();
  await expect(page.getByRole("status")).toHaveCount(0);
});
