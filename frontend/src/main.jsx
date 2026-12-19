import React from "react";
import ReactDOM from "react-dom/client";
import { APP_VERSION } from "./lib/version.js";
import { FFME_COMPETENCES, getFfmePdfPath } from "./lib/competences-ffme.js";
import App from "./App.jsx";
const Competences = React.lazy(() => import("./pages/Competences.jsx"));
import AppPageOutlet from "./components/AppPageOutlet.jsx";
import ErrorBoundary from "./ErrorBoundary.jsx";
import "./styles/climbcrew-enhancements.css";
import "./styles/index.css";
import "./styles/button-compact.css";
import "./styles/session-status-colors.css";
import "./styles/badges.css";
import "./styles/badges-image-fix.css";
import "./styles/climber-profile.css";
import "./styles/mobile-bottom-nav.css";
import "./styles/mobile-session-compact.css";
import "./styles/user-data-mobile.css";
import "./styles/ui-density.css";
import "./styles/challenges.css";
import "./styles/competences.css";

const preparing = "Préparation de la bibliothèque autonome…";
const incomplete = "Bibliothèque hors ligne incomplète. Restez connecté pour accéder à toutes les fiches.";

async function offlineLibraryStatus() {
  const name = `climbcrew-competences-shell-${APP_VERSION}`;
  if (!await caches.has(name)) return preparing;
  const cache = await caches.open(name);
  const manifest = await cache.match("/assets/competences-ffme/illustrations/manifest.json");
  if (!manifest) return incomplete;
  const { figures } = await manifest.json();
  if (!Array.isArray(figures) || !figures.length) return incomplete;
  const paths = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
  const required = ["/", "/competences-offline.html", ...FFME_COMPETENCES.map(getFfmePdfPath), ...figures];
  return required.every(path => paths.has(path))
    ? "Bibliothèque préparée pour une consultation sans réseau sur cet appareil."
    : incomplete;
}

function OfflineCompetences() {
  const [status, setStatus] = React.useState(preparing);
  const reportOfflineFailure = React.useCallback(() => {
    setStatus(current => current === preparing
      ? "Préparation hors ligne impossible. Les fiches restent accessibles en ligne. Rechargez la page pour réessayer."
      : current);
  }, []);

  React.useEffect(() => {
    if (!("serviceWorker" in navigator) || !("caches" in window)) {
      setStatus("Mode hors ligne indisponible sur cet appareil.");
      return undefined;
    }
    let mounted = true;
    async function checkOfflineCache() {
      if (!navigator.serviceWorker.controller) return;
      try {
        const result = await offlineLibraryStatus();
        if (mounted) setStatus(result);
      } catch (error) {
        console.warn("Vérification de la bibliothèque impossible.", error.name);
        if (mounted) setStatus("Impossible de vérifier la disponibilité hors ligne.");
      }
    }
    navigator.serviceWorker.addEventListener("controllerchange", checkOfflineCache);
    void checkOfflineCache();
    return () => {
      mounted = false;
      navigator.serviceWorker.removeEventListener("controllerchange", checkOfflineCache);
    };
  }, []);

  return (
    <React.Suspense fallback={<main className="card" role="status">Chargement de la bibliothèque…</main>}>
    <>
      <header className="card competences-autonomous-header">
        <strong>ClimbCrew · Bibliothèque de compétences</strong>
        <p className="small" role="status">
          {status}
        </p>
        <a href="/">Retour à l’application (connexion nécessaire)</a>
      </header>
      <main className="competences-autonomous-main">
        <Competences accountId="autonome" standalone onOfflineFailure={reportOfflineFailure} />
      </main>
    </>
    </React.Suspense>
  );
}

const isStandaloneCompetences = window.location.pathname === "/competences/hors-ligne";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      {isStandaloneCompetences ? <OfflineCompetences /> : <><App /><AppPageOutlet /></>}
    </ErrorBoundary>
  </React.StrictMode>
);
