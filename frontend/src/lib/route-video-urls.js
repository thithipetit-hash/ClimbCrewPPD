import { API_BASE } from "./api.js";

/** @param {unknown} text @returns {string[]} */
export function parseVideoUrls(text) {
  return [...new Set(String(text || "").split(/\r?\n/).map((value) => value.trim()).filter(Boolean))];
}

export function playableVideoUrl(url) {
  if (String(url || "").startsWith("/")) return `${API_BASE}${url}`;
  return url;
}

/** @param {unknown} url @returns {boolean} */
export function isLocalVideoUrl(url) {
  return /^\/routes\/[^/]+\/videos\/[^/]+$/.test(String(url || ""));
}

/** @param {unknown} url @returns {string} */
export function localVideoId(url) {
  const match = String(url || "").match(/^\/routes\/[^/]+\/videos\/([^/]+)$/);
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function downloadableVideoUrl(url) {
  const videoUrl = playableVideoUrl(url);
  if (!isLocalVideoUrl(url)) return videoUrl;
  return `${videoUrl}${videoUrl.includes("?") ? "&" : "?"}download=1`;
}
