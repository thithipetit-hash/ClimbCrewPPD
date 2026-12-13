import { createHash } from "node:crypto";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const runtime = new URL("../public/mediapipe-local/", import.meta.url);
const vision = new URL("../node_modules/@mediapipe/tasks-vision/", import.meta.url);
const model = new URL("models/pose_landmarker_lite.task", runtime);
const source = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const expected = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a";
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

await mkdir(new URL("models/", runtime), { recursive: true });
const cached = await readFile(model).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
if (!cached || digest(cached) !== expected) {
  const response = await fetch(source, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Modèle MediaPipe indisponible (HTTP ${response.status})`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (digest(bytes) !== expected) throw new Error("Empreinte du modèle MediaPipe incorrecte");
  await writeFile(model, bytes);
}
for (const path of ["vision_bundle.mjs", "wasm"]) {
  await cp(new URL(path, vision), new URL(path, runtime), { recursive: true });
}
