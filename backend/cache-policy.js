export function setPrivateCache(res, { maxAge = 0 } = {}) {
  const value = maxAge > 0
    ? `private, max-age=${Math.floor(maxAge)}, must-revalidate`
    : "private, no-store";
  if (typeof res?.set === "function") {
    res.set("Cache-Control", value);
  } else if (typeof res?.setHeader === "function") {
    res.setHeader("Cache-Control", value);
  }
}

export function setAuthenticatedCache(res, maxAge = 300) {
  setPrivateCache(res, { maxAge });
}
