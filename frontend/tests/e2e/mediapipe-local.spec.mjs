import { test, expect } from "@playwright/test";

test("MediaPipe analyse une image en mode vidéo sans accès externe", async ({ page, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "android-standard", "Le moteur est indépendant de la taille de l’écran.");
  const external = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin) return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: {} }));
  await page.goto("/");
  const count = await page.evaluate(async () => {
    const { FilesetResolver, PoseLandmarker } = await import("/mediapipe-local/vision_bundle.mjs");
    const vision = await FilesetResolver.forVisionTasks("/mediapipe-local/wasm");
    const detector = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: "/mediapipe-local/models/pose_landmarker_lite.task" },
      runningMode: "VIDEO",
    });
    try {
      const frame = document.createElement("canvas");
      frame.width = frame.height = 256;
      frame.getContext("2d").fillRect(0, 0, 256, 256);
      return detector.detectForVideo(frame, 1).landmarks.length;
    } finally {
      detector.close();
    }
  });
  expect(count).toBe(0);
  expect(external).toEqual([]);
});
