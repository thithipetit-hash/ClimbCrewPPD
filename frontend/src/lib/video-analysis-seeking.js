function waitForEvent(target, eventName) {
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Délai dépassé pendant la lecture vidéo (${eventName}).`));
    }, 12000);
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("La vidéo ne peut pas être décodée pour l’analyse."));
    };
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      target.removeEventListener(eventName, onEvent);
      target.removeEventListener("error", onError);
    };
    target.addEventListener(eventName, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

export async function ensureMetadata(video) {
  if (video.readyState >= 1 && Number.isFinite(video.duration)) return;
  await waitForEvent(video, "loadedmetadata");
}

export async function seekVideo(video, timeSeconds) {
  if (Math.abs(video.currentTime - timeSeconds) < 0.005) return;
  const waiting = waitForEvent(video, "seeked");
  video.currentTime = timeSeconds;
  await waiting;
}
