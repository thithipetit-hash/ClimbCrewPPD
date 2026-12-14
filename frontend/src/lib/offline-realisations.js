const prefix = (accountId) => `climbcrew:offline-realisation:${encodeURIComponent(accountId)}:`;
export function inspectPendingRealisations(storage, accountId) {
  const start = prefix(accountId);
  const pending = [];
  let corrupted = 0;
  for (const key of Array.from({ length: storage.length }, (_, index) => storage.key(index))) {
    if (!key?.startsWith(start)) continue;
    const raw = storage.getItem(key);
    if (raw == null) continue;
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      corrupted += 1;
      continue;
    }
    if (!payload || typeof payload !== "object" || typeof payload.id !== "string"
      || key !== start + payload.id || payload.offlineAccountId !== String(accountId)) {
      corrupted += 1;
      continue;
    }
    pending.push(payload);
  }
  return { pending, corrupted };
}
export function pendingRealisations(storage, accountId) {
  return inspectPendingRealisations(storage, accountId).pending;
}
export function storePendingRealisation(storage, accountId, payload) {
  storage.setItem(prefix(accountId) + payload.id, JSON.stringify(payload));
}
export function removePendingRealisation(storage, accountId, id) {
  storage.removeItem(prefix(accountId) + id);
}
export async function saveOfflineCapableRealisation({ storage, accountId, realisation, request, online, uuid = () => crypto.randomUUID() }) {
  const payload = { ...realisation, id: `realisation-offline-${uuid()}`, offlineAccountId: String(accountId) };
  storePendingRealisation(storage, accountId, payload);
  if (online) {
    try {
      const saved = await request("/realisations", { method: "POST", body: JSON.stringify(payload) });
      removePendingRealisation(storage, accountId, payload.id);
      return { saved };
    } catch (error) {
      if (!error.isNetworkError) {
        // A definitive validation refusal leaves the original form available for correction.
        if (error.status === 400 || error.status === 422) {
          removePendingRealisation(storage, accountId, payload.id);
          throw error;
        }
        // Other failures may occur after the server has committed the request.
      }
    }
  }
  return { pending: true };
}
export async function synchronizePendingRealisations({ storage, accountId, request, isActive, onSaved }) {
  let validationError;
  const { pending, corrupted } = inspectPendingRealisations(storage, accountId);
  for (const payload of pending) {
    if (!isActive()) return;
    let saved;
    try {
      saved = await request("/realisations", { method: "POST", body: JSON.stringify(payload) });
    } catch (error) {
      // Une erreur de validation ne concerne que cette réalisation. La conserver et signaler le refus après le lot.
      if (error.status !== 400 && error.status !== 422) throw error;
      validationError ??= error;
      continue;
    }
    removePendingRealisation(storage, accountId, payload.id);
    if (isActive()) onSaved(saved);
  }
  if (validationError) throw validationError;
  if (corrupted) throw new Error("Des r\u00e9alisations locales illisibles sont conserv\u00e9es sur cet appareil.");
}
