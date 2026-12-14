import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../lib/api.js";
import { inspectPendingRealisations, saveOfflineCapableRealisation, synchronizePendingRealisations } from "../lib/offline-realisations.js";

const OFFLINE_SYNC_MESSAGE = "Connexion internet requise pour synchroniser.";

export function useOfflineRealisations({ authUser, setState }) {
  const accountId = authUser?.id;
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator !== "undefined" && navigator.onLine);
  const retryRef = useRef(() => {});
  const refreshRef = useRef(() => {});

  useEffect(() => {
    setCount(0);
    setError("");
    setSyncing(false);
    setOnline(navigator.onLine);
    if (!accountId) return;
    let active = true;
    let running = false;
    const refresh = () => {
      try {
        const { pending, corrupted } = inspectPendingRealisations(window.localStorage, accountId);
        if (active) {
          setCount(pending.length + corrupted);
          if (corrupted) setError((previous) => previous || "Des r\u00e9alisations locales illisibles sont conserv\u00e9es sur cet appareil.");
        }
      }
      catch { if (active) setError("Stockage local indisponible."); }
    };
    const markOffline = () => {
      if (!active) return;
      setOnline(false);
      setError(OFFLINE_SYNC_MESSAGE);
    };
    const retry = async () => {
      if (!active || running) return;
      if (!navigator.onLine) {
        markOffline();
        return;
      }
      running = true;
      setOnline(true);
      setSyncing(true);
      setError("");
      try {
        await synchronizePendingRealisations({
          storage: window.localStorage, accountId, request: apiFetch, isActive: () => active,
          onSaved: (saved) => setState((previous) => ({
            ...previous, realisations: [...previous.realisations.filter((item) => item.id !== saved.id), saved],
          })),
        });
      } catch (caught) {
        if (active) setError(caught.message || "Synchronisation impossible.");
      } finally {
        running = false;
        if (active) { refresh(); setSyncing(false); }
      }
    };
    retryRef.current = retry;
    refreshRef.current = refresh;
    refresh();
    void retry();
    window.addEventListener("online", retry);
    window.addEventListener("offline", markOffline);
    window.addEventListener("storage", refresh);
    return () => {
      active = false;
      window.removeEventListener("online", retry);
      window.removeEventListener("offline", markOffline);
      window.removeEventListener("storage", refresh);
      retryRef.current = () => {};
      refreshRef.current = () => {};
    };
  }, [accountId, setState]);

  async function save(realisation) {
    if (!accountId) throw new Error("Connexion requise.");
    const result = await saveOfflineCapableRealisation({
      storage: window.localStorage, accountId, realisation, request: apiFetch, online: navigator.onLine,
    });
    refreshRef.current();
    return result;
  }
  return { count, error, syncing, online, save, retry: () => void retryRef.current() };
}
