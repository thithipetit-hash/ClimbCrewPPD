import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const analysisSource = readFileSync(new URL("../src/lib/mediapipe-video-analysis.js", import.meta.url), "utf8");
const nginxConfig = readFileSync(new URL("../nginx.prod.conf", import.meta.url), "utf8");

test("MediaPipe utilise uniquement des URL même origine dans le navigateur", () => {
  assert.match(analysisSource, /MEDIAPIPE_MODULE_URL = "\/mediapipe-local\/vision_bundle\.mjs"/);
  assert.match(analysisSource, /MEDIAPIPE_WASM_URL = "\/mediapipe-local\/wasm"/);
  assert.match(analysisSource, /POSE_MODEL_URL = "\/mediapipe-local\/models\/pose_landmarker_lite\.task"/);
  assert.doesNotMatch(analysisSource, /https:\/\/cdn\.jsdelivr\.net/);
  assert.doesNotMatch(analysisSource, /https:\/\/storage\.googleapis\.com/);
});

test("Nginx sert MediaPipe localement et autorise seulement la compilation WebAssembly", () => {
  assert.match(nginxConfig, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(nginxConfig, /script-src[^;]*'unsafe-eval'/);
  assert.match(nginxConfig, /connect-src 'self'/);
  assert.match(nginxConfig, /location \/mediapipe-local\//);
  assert.match(nginxConfig, /application\/javascript js mjs/);
  assert.match(nginxConfig, /application\/wasm wasm/);
  const css = readFileSync(new URL("../src/styles/climbcrew-enhancements.css", import.meta.url), "utf8");
  assert.doesNotMatch(nginxConfig + css, /jsdelivr|googleapis|gstatic/);
  assert.doesNotMatch(nginxConfig, /proxy_pass https:/);
});
