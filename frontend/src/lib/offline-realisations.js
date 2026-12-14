const prefix = (accountId) => `climbcrew:offline-realisation:${encodeURIComponent(accountId)}:`;
export function pendingRealisations(storage, accountId) {
  const start = prefix(accountId);
  return Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key) => key?.startsWith(start))
    .map((key) => JSON.parse(storage.getItem(key)));
}
export function storePendingRealisation(storage, accountId, payload) {
  storage.setItem(prefix(accountId) + payload.id, JSON.stringify(payload));
}
export function removePendingRealisation(storage, accountId, id) {
  storage.removeItem(prefix(accountId) + id);
}
export async function saveOfflineCapableRealisation({ storage, accountId, realisation, request, online, uuid = () => crypto.randomUUID() }) {
  const payload = { ...realisation, id: `realisation-offline-${uuid()}`, offlineAccountId: String(accountId) };
  if (online) {
    try {
      return { saved: await request("/realisations", { method: "POST", body: JSON.stringify(payload) }) };
    } catch (error) {
      if (!error.isNetworkError) throw error;
    }
  }
  storePendingRealisation(storage, accountId, payload);
  return { pending: true };
}
export async function synchronizePendingRealisations({ storage, accountId, request, isActive, onSaved }) {
  let validationError;
  for (const payload of pendingRealisations(storage, accountId)) {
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
}
