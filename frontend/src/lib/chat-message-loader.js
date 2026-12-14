// Coalesce polling reads and refresh again after any read that predates a confirmed write.
export function createChatMessageLoader(fetchMessages, { timeoutMs = 10000 } = {}) {
  let pending = null;

  async function load({ refreshAfterCurrent = false } = {}) {
    if (pending) {
      const current = pending;
      if (!refreshAfterCurrent) return current.request;
      current.superseded = true;
      try {
        await current.request;
      } catch {
        // The forced refresh must still run after a failed earlier read.
      }
      return load();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const read = { superseded: false };
    read.request = Promise.resolve().then(() => fetchMessages(controller.signal, () => !read.superseded));
    pending = read;
    try {
      return await read.request;
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  }

  return load;
}

// Use the same guarded callback for the initial read, ticks and visibility events.
export function startChatPolling(load, document, window) {
  const refresh = () => {
    if (document.visibilityState !== "hidden") void load();
  };
  refresh();
  const timer = window.setInterval(refresh, 5000);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}
