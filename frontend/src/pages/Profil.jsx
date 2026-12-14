import React from "react";
import Button from "../components/Button.jsx";
import ClimberProfilePanel from "../components/ClimberProfilePanel.jsx";
import { TeamChallengeProfile } from "../components/TeamChallenge2027.jsx";
import ParticipantBadges from "../components/ParticipantBadges.jsx";
import ProfileGecko from "../components/ProfileGecko.jsx";
import PhysicalProfileCard from "../components/PhysicalProfileCard.jsx";
import ProfileRealisationRecorder from "../components/ProfileRealisationRecorder.jsx";
import ProfileReceivedKudos from "../components/ProfileReceivedKudos.jsx";
import RouteRealisationStatisticsTable from "../components/RouteRealisationStatisticsTable.jsx";
import RealisationVideoAnalysis from "../components/RealisationVideoAnalysis.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import CprDetailsModal from "../components/CprDetailsModal.jsx";
import CprEvolutionChart from "../sections/CprEvolutionChart.jsx";
import { apiFetch } from "../lib/api.js";
import { useProfileRealisations } from "../hooks/useProfileRealisations.js";
import {
  fullName,
  formatPoints,
  formatDateShortFr,
  formatPassportLabel,
  formatRouteForRealisation,
  formatRouteName,
  gradeToIndex,
  getPassportDotLabel,
  getPassportDotStyle,
  getPassportStyle,
  normalizePassport,
  normalizeRopeNumber,
} from "../lib/domain.js";
import {
  REALISATION_CRITERION_LABELS,
  REALISATION_MODE_LABELS,
  getRealisationCriterion,
  getRealisationMode,
} from "../lib/realisation-mode.js";
import { bestRealisationIds, realisationQualityScore } from "../lib/profile-physical.js";
import { buildRouteRealisationStatistics } from "../lib/route-realisation-statistics.js";
import { buildRouteRecommendations } from "../lib/route-recommendations.js";
import {
  BUDDY_DAYS,
  BUDDY_SLOTS,
  buddyPreferenceKey,
  buddyPreferencesFromAvailability,
  formatBuddyPreferences,
} from "../lib/buddy-preferences.js";

function sortParticipantsForProfile(participants, myParticipantId) {
  return [...participants].sort((a, b) => {
    const aIsMe = String(a.id) === String(myParticipantId || "");
    const bIsMe = String(b.id) === String(myParticipantId || "");
    if (aIsMe !== bIsMe) return aIsMe ? -1 : 1;
    return fullName(a).localeCompare(fullName(b), "fr");
  });
}

function sortRealisationsForDisplay(realisations, routesById, sortBy, bestIds = new Set()) {
  return [...realisations].sort((a, b) => {
    const dateOrder = String(b.dateRealisation || "").localeCompare(String(a.dateRealisation || ""));
    if (sortBy === "date") return dateOrder;

    const routeA = routesById[a.voieId];
    const routeB = routesById[b.voieId];

    if (sortBy === "rope") {
      const ropeOrder = normalizeRopeNumber(routeA?.numeroCorde) - normalizeRopeNumber(routeB?.numeroCorde);
      return ropeOrder || dateOrder;
    }

    if (sortBy === "best") {
      const bestOrder = Number(bestIds.has(String(b.id))) - Number(bestIds.has(String(a.id)));
      if (bestOrder) return bestOrder;
      const qualityOrder = realisationQualityScore(b, routeB) - realisationQualityScore(a, routeA);
      return qualityOrder || dateOrder;
    }

    if (sortBy === "difficulty") {
      const gradeA = routeA?.cotationAjustee || routeA?.cotationReference || "";
      const gradeB = routeB?.cotationAjustee || routeB?.cotationReference || "";
      const gradeOrder = gradeToIndex(gradeB) - gradeToIndex(gradeA);
      return gradeOrder || normalizeRopeNumber(routeA?.numeroCorde) - normalizeRopeNumber(routeB?.numeroCorde) || dateOrder;
    }

    return dateOrder;
  });
}


export default function Profil({
  USE_API,
  authUser,
  myParticipant,
  myParticipantId,
  myRealisations,
  allRealisations,
  myProfileStats,
  cprByParticipantId,
  pointsByParticipantId,
  sessionStats,
  routesById,
  getParticipantSessions,
  getPassportStyle,
  getPassportDotStyle,
  normalizePassport,
  updateMyProfile,
  onRecalculateStats,
  exportMyRealisationsCsv,
  onTheCragImported,
  onRealisationsChanged,
  octoberPumpkinSalt = null,
}) {
  const [participants, setParticipants] = React.useState(() => myParticipant ? [myParticipant] : []);
  const [selectedParticipantId, setSelectedParticipantId] = React.useState(() => String(myParticipantId || ""));
  const [realisations, setRealisations] = React.useState(() => Array.isArray(allRealisations) ? allRealisations : []);
  const [realisationSort, setRealisationSort] = React.useState("date");
  const [recommendationMode, setRecommendationMode] = React.useState("consolidation");
  const [savingPrivacy, setSavingPrivacy] = React.useState(false);
  const [profileError, setProfileError] = React.useState("");
  const [theCragImporting, setTheCragImporting] = React.useState(false);
  const [theCragImportStatus, setTheCragImportStatus] = React.useState(null);
  const [theCragStartDate, setTheCragStartDate] = React.useState("");
  const [kudosPendingId, setKudosPendingId] = React.useState("");
  const [buddyAvailability, setBuddyAvailability] = React.useState({ preferences: [], note: "" });
  const [buddyMatches, setBuddyMatches] = React.useState([]);
  const [buddySaving, setBuddySaving] = React.useState(false);
  const [buddySaveStatus, setBuddySaveStatus] = React.useState("");
  const [pendingConfirmation, setPendingConfirmation] = React.useState(null);
  const [cprDetailsOpen, setCprDetailsOpen] = React.useState(false);
  const [statsRecalculating, setStatsRecalculating] = React.useState(false);
  const [statsRecalculateStatus, setStatsRecalculateStatus] = React.useState("");

  const selectedRealisations = React.useMemo(() => realisations
    .filter((realisation) => String(realisation.participantId) === String(selectedParticipantId))
    .sort((a, b) => String(b.dateRealisation || "").localeCompare(String(a.dateRealisation || ""))),
  [realisations, selectedParticipantId]);
  const recommendationPlan = React.useMemo(() => (
    myParticipant && String(selectedParticipantId) === String(myParticipantId)
      ? buildRouteRecommendations({
        routesById,
        realisations: selectedRealisations,
        currentCpr: cprByParticipantId?.[selectedParticipantId] || {},
        resetAt: myParticipant.cprResetAt,
        mode: recommendationMode,
      })
      : null
  ), [myParticipant, myParticipantId, selectedParticipantId, selectedRealisations, routesById, cprByParticipantId, recommendationMode]);

  async function toggleKudo(realisation) {
    if (!myParticipantId || kudosPendingId) return;
    setKudosPendingId(realisation.id);
    try {
      await apiFetch(`/realisations/${encodeURIComponent(realisation.id)}/kudos`, {
        method: realisation.kudosByMe ? "DELETE" : "POST",
      });
      await refreshRealisations();
    } finally {
      setKudosPendingId("");
    }
  }


  React.useEffect(() => {
    setRealisations(Array.isArray(allRealisations) ? allRealisations : []);
  }, [allRealisations]);

  React.useEffect(() => {
    if (!USE_API || !myParticipantId) return;
    Promise.all([apiFetch("/buddy/me"), apiFetch("/buddy")])
      .then(([mine, matches]) => {
        setBuddyAvailability({ preferences: buddyPreferencesFromAvailability(mine), note: mine?.note || "" });
        setBuddyMatches(Array.isArray(matches) ? matches : []);
      })
      .catch((error) => {
        console.error("Impossible de charger les disponibilités Buddy.", error);
        setProfileError(`Disponibilités Buddy indisponibles : ${error.message || error}`);
      });
  }, [USE_API, myParticipantId]);

  React.useEffect(() => {
    if (!selectedParticipantId && myParticipantId) {
      setSelectedParticipantId(String(myParticipantId));
    }
  }, [myParticipantId, selectedParticipantId]);

  React.useEffect(() => {
    if (!myParticipant?.id) return;
    setParticipants((current) => {
      const participantId = String(myParticipant.id);
      const exists = current.some((participant) => String(participant.id) === participantId);
      const next = exists
        ? current.map((participant) => String(participant.id) === participantId ? myParticipant : participant)
        : [myParticipant, ...current];
      return sortParticipantsForProfile(next, myParticipantId);
    });
  }, [myParticipant, myParticipantId]);

  React.useEffect(() => {
    if (!USE_API) return;
    let mounted = true;
    apiFetch("/participants")
      .then((data) => {
        if (!mounted || !Array.isArray(data)) return;
        setParticipants(sortParticipantsForProfile(data, myParticipantId));
      })
      .catch((error) => {
        if (mounted) setProfileError(String(error.message || error));
      });
    return () => { mounted = false; };
  }, [USE_API, myParticipantId]);

  if (!USE_API) return <div className="card"><div className="muted-box">Profil est disponible avec le backend API.</div></div>;

  if (!myParticipant) {
    return <div className="stack"><div className="card"><div className="muted-box">Votre compte n'est pas encore relié à une fiche grimpeur. Demandez à un administrateur de faire l'association pour retrouver votre profil et votre progression ici.</div></div></div>;
  }

  const selectedParticipant = participants.find((participant) => String(participant.id) === String(selectedParticipantId))
    || (String(selectedParticipantId) === String(myParticipantId) ? myParticipant : null);
  const isOwnProfile = Boolean(selectedParticipant && String(selectedParticipant.id) === String(myParticipantId));
  const bestIds = bestRealisationIds(selectedRealisations, routesById);
  const displayedRealisations = sortRealisationsForDisplay(selectedRealisations, routesById, realisationSort, bestIds);
  const selectedRouteRealisationStats = buildRouteRealisationStatistics(Object.values(routesById || {}), selectedRealisations);
  const cpr = cprByParticipantId[selectedParticipantId] || {};
  const points = pointsByParticipantId[selectedParticipantId] || 0;
  const participations = sessionStats.participationCount[selectedParticipantId] || 0;
  const grades = selectedRealisations
    .map((realisation) => routesById[realisation.voieId]?.cotationAjustee || routesById[realisation.voieId]?.cotationReference)
    .filter(Boolean);
  const bestGrade = grades.length
    ? grades.reduce((best, current) => gradeToIndex(current) > gradeToIndex(best) ? current : best)
    : "";
  const profileIsVisible = isOwnProfile || selectedParticipant?.profilePublic !== false;

  const {
    refreshRealisations,
    resetOwnRealisations,
    importTheCragFile,
    updateOwnRealisation,
    deleteOwnRealisation,
  } = useProfileRealisations({
    isOwnProfile,
    myParticipantId,
    selectedRealisations,
    routesById,
    theCragStartDate,
    setRealisations,
    setProfileError,
    setTheCragImportStatus,
    setTheCragImporting,
    setPendingConfirmation,
    onTheCragImported,
    onRealisationsChanged,
  });


  async function savePrivacy(patch) {
    if (savingPrivacy) return;
    setSavingPrivacy(true);
    setProfileError("");
    try {
      const updated = await handleProfileUpdate(patch);
      if (patch.physicalProfilePublic && !updated?.physicalProfilePublic) {
        setProfileError("Le profil physique reste privé. Vérifiez votre année de naissance et la visibilité du profil.");
      }
    } catch (error) {
      setProfileError(error.message || "Enregistrement de la visibilité impossible.");
    } finally {
      setSavingPrivacy(false);
    }
  }

  async function handleProfileUpdate(patch) {
    if (!isOwnProfile) return;
    if (!Object.prototype.hasOwnProperty.call(patch || {}, "sexe")) {
      return updateMyProfile(patch);
    }
    const normalizedSexe = String(patch.sexe || "").trim().toLowerCase() === "m"
      ? "h"
      : String(patch.sexe || "").trim().toLowerCase();
    return updateMyProfile({ ...patch, sexe: normalizedSexe });
  }

  async function handleRecalculateOwnStats() {
    if (!isOwnProfile || statsRecalculating) return;
    setStatsRecalculating(true);
    setStatsRecalculateStatus("");
    setProfileError("");
    try {
      await onRecalculateStats();
      setStatsRecalculateStatus("Vos statistiques et votre CPR ont été recalculés à partir de toutes vos réalisations.");
    } catch (error) {
      setProfileError(`Recalcul des statistiques impossible : ${error.message || error}`);
    } finally {
      setStatsRecalculating(false);
      setPendingConfirmation(null);
    }
  }

  function toggleBuddyPreference(day, slot) {
    const preference = buddyPreferenceKey(day, slot);
    setBuddySaveStatus("");
    setBuddyAvailability((current) => ({
      ...current,
      preferences: current.preferences.includes(preference)
        ? current.preferences.filter((item) => item !== preference)
        : [...current.preferences, preference],
    }));
  }

  async function saveBuddyAvailability() {
    try {
      setBuddySaving(true);
      setBuddySaveStatus("");
      setProfileError("");
      const saved = await apiFetch("/buddy/me", { method: "PUT", body: JSON.stringify(buddyAvailability) });
      setBuddyAvailability({ preferences: buddyPreferencesFromAvailability(saved), note: saved.note || "" });
      const matches = await apiFetch("/buddy");
      setBuddyMatches(Array.isArray(matches) ? matches : []);
      setBuddySaveStatus("Préférences enregistrées.");
    } catch (error) {
      setProfileError(String(error.message || error));
    } finally {
      setBuddySaving(false);
    }
  }


  return (
    <div className="stack unified-profile-page">
      <div className="card profile-selector-card">
        <label htmlFor="profile-climber-select">Grimpeur affiché</label>
        <select
          id="profile-climber-select"
          value={selectedParticipantId}
          onChange={(event) => setSelectedParticipantId(event.target.value)}
        >
          {participants.map((participant) => (
            <option key={participant.id} value={participant.id}>
              {fullName(participant)}{String(participant.id) === String(myParticipantId) ? " — moi" : ""}
            </option>
          ))}
        </select>
      </div>

      {profileError && <div className="muted-box" role="alert">{profileError}</div>}
      <ConfirmDialog
        open={Boolean(pendingConfirmation)}
        title={pendingConfirmation?.title}
        message={pendingConfirmation?.message}
        confirmLabel={pendingConfirmation?.confirmLabel}
        onConfirm={() => void pendingConfirmation?.onConfirm?.()}
        busy={statsRecalculating}
        onCancel={() => setPendingConfirmation(null)}
      />
      <CprDetailsModal
        open={cprDetailsOpen}
        cpr={cpr}
        realisations={selectedRealisations}
        routesById={routesById}
        onClose={() => setCprDetailsOpen(false)}
      />

      {!selectedParticipant ? (
        <div className="card"><div className="muted-box">Choisissez un grimpeur.</div></div>
      ) : (
        <>
          <div className="card" style={getPassportStyle(selectedParticipant)} data-passport={normalizePassport(selectedParticipant.passport)}>
            <div className="card-header">
              <div className="participant-identity">
                <span className="passport-dot" style={getPassportDotStyle(selectedParticipant)} aria-hidden="true">
                  {getPassportDotLabel(selectedParticipant)}
                </span>
                <div>
                  <h2 style={{ margin: 0 }}>{fullName(selectedParticipant)}</h2>
                  {isOwnProfile && <div className="small">{authUser.email}</div>}
                </div>
              </div>
            </div>
            <div className="group" style={{ marginTop: 10 }}>
              {USE_API && profileIsVisible && (
                <TeamChallengeProfile key={selectedParticipant.id} participantId={selectedParticipant.id} />
              )}
              <span className="pill">Couleur de passeport : {formatPassportLabel(selectedParticipant.passport)}</span>
              <span className="pill">Découverte : {selectedParticipant.passportDecouverte ? "Oui" : "Non"}</span>
              <span className="pill">Passeport FFME : {selectedParticipant.passeportFfme ? "Oui" : "Non"}</span>
              <span className="pill">Cotisation : {selectedParticipant.cotisation ? "Oui" : "Non"}</span>
              <span className="pill">Licence FFME : {selectedParticipant.ffme ? "Oui" : "Non"}</span>
              {selectedParticipant.categorieFfme && <span className="pill">Catégorie FFME : {selectedParticipant.categorieFfme}</span>}
              <span className="pill">Sexe : {selectedParticipant.sexe ? String(selectedParticipant.sexe).toUpperCase() : "Non précisé"}</span>
            </div>
          </div>

          {isOwnProfile && (
            <div className="card profile-privacy-card">
              <div>
                <strong>Visibilité du profil</strong>
                <div className="small">Un profil public permet aux autres grimpeurs de consulter votre avatar, vos statistiques et votre progression.</div>
              </div>
              <label className="profile-privacy-toggle">
                <input
                  type="checkbox"
                  checked={myParticipant.profilePublic !== false}
                  disabled={savingPrivacy}
                  onChange={(event) => savePrivacy({ profilePublic: event.target.checked })}
                />
                <span>{myParticipant.profilePublic !== false ? "Public" : "Privé"}</span>
              </label>
            </div>
          )}

          {isOwnProfile && USE_API && (
            <div className="card profile-privacy-card">
              <div>
                <strong>Visibilité du profil physique</strong>
                <div className="small">
                  {myParticipant.profilePublic === false
                    ? "Un profil général privé désactive le partage des mesures physiques."
                    : myParticipant.canSharePhysicalProfile
                      ? "Vous seul voyez vos mesures par défaut. En mode public, les autres membres peuvent les consulter."
                      : "Vos mesures restent privées tant que votre année de naissance ne confirme pas votre majorité."}
                </div>
              </div>
              <label className="profile-privacy-toggle">
                <input
                  type="checkbox"
                  aria-label="Partager mon profil physique avec les membres"
                  checked={myParticipant.profilePublic !== false && myParticipant.physicalProfilePublic === true}
                  disabled={savingPrivacy || !myParticipant.canSharePhysicalProfile}
                  onChange={(event) => savePrivacy({ physicalProfilePublic: event.target.checked })}
                />
                <span>{savingPrivacy ? "Enregistrement…" : myParticipant.physicalProfilePublic && myParticipant.profilePublic !== false ? "Public" : "Privé"}</span>
              </label>
            </div>
          )}

          {isOwnProfile && (
            <details className="card buddy-card">
              <summary className="card-header buddy-summary">
                <div><h3 style={{ margin: 0 }}>Climb buddy</h3><div className="small">Définissez vos préférences habituelles pour chaque jour et chaque séance, sans vous inscrire.</div></div>
                <span className="buddy-count">{buddyMatches.length} disponible{buddyMatches.length > 1 ? "s" : ""}</span>
              </summary>
              <div className="buddy-content">
                <div className="buddy-preference-grid" role="group" aria-label="Préférences par jour et séance">
                  <div className="buddy-preference-header" aria-hidden="true"><span>Jour</span>{BUDDY_SLOTS.map((slot) => <span key={slot.value}>{slot.label}</span>)}</div>
                  {BUDDY_DAYS.map((day) => (
                    <div className="buddy-preference-row" key={day.value}>
                      <strong>{day.label}</strong>
                      {BUDDY_SLOTS.map((slot) => {
                        const preference = buddyPreferenceKey(day.value, slot.value);
                        const selected = buddyAvailability.preferences.includes(preference);
                        return <button type="button" key={preference} className={selected ? "buddy-session-toggle active" : "buddy-session-toggle"} aria-pressed={selected} aria-label={`${day.label} ${slot.label}`} onClick={() => toggleBuddyPreference(day.value, slot.value)}>{selected ? "✓" : "—"}</button>;
                      })}
                    </div>
                  ))}
                </div>
                <label>Précision facultative<input maxLength={240} value={buddyAvailability.note} onChange={(event) => { setBuddySaveStatus(""); setBuddyAvailability((current) => ({ ...current, note: event.target.value })); }} placeholder="Ex. plutôt après 18 h, prévenir la veille…" /></label>
                <div className="buddy-actions"><Button type="button" variant="secondary" disabled={buddySaving} onClick={saveBuddyAvailability}>{buddySaving ? "Enregistrement…" : "Enregistrer mes préférences"}</Button></div>
                {buddySaveStatus && <div className="small success" role="status">{buddySaveStatus}</div>}
                {buddyMatches.length > 0 && <div className="buddy-match-list"><strong>Grimpeurs disponibles</strong>{buddyMatches.map((buddy) => <div className="buddy-match" key={buddy.participantId}><span><strong>{buddy.name}</strong><span className="small"> · {formatBuddyPreferences(buddy)}</span></span>{buddy.note && <span className="small">{buddy.note}</span>}</div>)}</div>}
              </div>
            </details>
          )}

          {(isOwnProfile || (profileIsVisible && selectedParticipant?.physicalProfilePublic === true)) && (
            <details className="card profile-physical-collapsible">
              <summary className="card-header" style={{ cursor: "pointer" }}>
                <h3 style={{ margin: 0 }}>Profil physique</h3>
                <span className="small">Cliquer pour compacter / étendre</span>
              </summary>
              <div style={{ marginTop: 10 }}>
                <PhysicalProfileCard participant={selectedParticipant} editable={isOwnProfile} onUpdate={handleProfileUpdate} />
              </div>
            </details>
          )}
          {!profileIsVisible ? (
            <div className="muted-box private-profile-notice">Ce grimpeur a choisi de conserver son profil privé.</div>
          ) : (
            <>
              <ProfileGecko
                grade={cpr.currentGrade || ""}
                sexe={selectedParticipant.sexe}
                participant={selectedParticipant}
                octoberPumpkinSalt={octoberPumpkinSalt}
                editable={isOwnProfile}
                onProfileUpdate={isOwnProfile ? handleProfileUpdate : undefined}
              />

              <div className="card profile-stats-card" aria-label="Statistiques du grimpeur">
                <div className="stats-grid profile-stats-grid">
                  <div className="stat"><div className="label">Voies réalisées</div><div className="value">{selectedRealisations.length}</div></div>
                  <div className="stat"><div className="label">Meilleure cotation</div><div className="value">{bestGrade || (isOwnProfile ? myProfileStats.bestAll : "-") || "-"}</div></div>
                  <div className="stat">
                    <div className="label">CPR converti</div>
                    <div className="value">
                      <button
                        type="button"
                        className="cpr-stat-button"
                        onClick={() => setCprDetailsOpen(true)}
                        aria-label={`Afficher les voies prises en compte dans le CPR ${cpr.currentGrade || "-"}`}
                      >
                        {cpr.currentGrade || "-"}
                      </button>
                    </div>
                  </div>
                  <div className="stat"><div className="label">CPR brut</div><div className="value">{Number.isFinite(cpr.averageIndex) ? cpr.averageIndex.toFixed(2) : "-"}</div></div>
                  <div className="stat"><div className="label">Points</div><div className="value">{formatPoints(points)}</div></div>
                  <div className="stat"><div className="label">Séances</div><div className="value">{participations}</div></div>
                  <div className="stat"><div className="label">Kudos reçus</div><div className="value">{selectedRealisations.reduce((total, item) => total + Number(item.kudosCount || 0), 0)}</div></div>
                </div>
                {isOwnProfile && (
                  <div className="group" style={{ marginTop: 12, alignItems: "center" }}>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={statsRecalculating}
                      onClick={() => setPendingConfirmation({
                        title: "Recalculer mes statistiques et mon CPR",
                        message: "Toutes vos réalisations déjà enregistrées seront reprises, y compris celles antérieures à une réinitialisation du CPR. Aucune donnée ne sera supprimée.",
                        confirmLabel: "Recalculer",
                        onConfirm: handleRecalculateOwnStats,
                      })}
                    >
                      {statsRecalculating ? "Recalcul en cours…" : "Recalculer mes statistiques et mon CPR"}
                    </Button>
                    {statsRecalculateStatus && <span className="small" role="status">{statsRecalculateStatus}</span>}
                  </div>
                )}
              </div>

              {isOwnProfile && (
                <div className="card">
                  <h3>Mes prochaines voies</h3>
                  <div className="small">Choisis un objectif : cinq voies et un bonus adaptés au CPR récent et au temps depuis la dernière séance.</div>
                  <div className="group profile-recommendation-modes" role="group" aria-label="Objectif des recommandations">
                    <Button type="button" variant={recommendationMode === "consolidation" ? "primary" : "secondary"}
                      aria-pressed={recommendationMode === "consolidation"} onClick={() => setRecommendationMode("consolidation")}>
                      Consolidation
                    </Button>
                    <Button type="button" variant={recommendationMode === "progression" ? "primary" : "secondary"}
                      aria-pressed={recommendationMode === "progression"} onClick={() => setRecommendationMode("progression")}>
                      Progression
                    </Button>
                  </div>
                  {recommendationPlan?.recentCprSessions.length > 0 ? (
                    <div className="small">
                      CPR des dernières séances : {recommendationPlan.recentCprSessions.map((session) =>
                        `${formatDateShortFr(session.date)} : ${session.averageIndex.toFixed(2)}`).join(" · ")}.
                      Référence : {recommendationPlan.referenceIndex.toFixed(2)} ({recommendationPlan.referenceGrade}).
                    </div>
                  ) : (
                    <div className="small">
                      {recommendationPlan?.hasCprReference ? "Référence CPR actuel" : "Référence estimée depuis les réalisations"}
                      {" : "}{recommendationPlan?.referenceIndex.toFixed(2)} ({recommendationPlan?.referenceGrade}).
                    </div>
                  )}
                  <div className="small">
                    {recommendationMode === "consolidation"
                      ? "Consolidation : privilégier la régularité autour du niveau CPR."
                      : "Progression : viser des cotations supérieures au CPR, en privilégiant la tête."}
                  </div>
                  <div className="stack">
                    {recommendationPlan?.recommendations.length ? recommendationPlan.recommendations.map(({ label, route }) => (
                      <div className="subcard" key={route.id}><strong>{label}</strong> · {formatRouteForRealisation(route)}</div>
                    )) : <div className="muted-box">Aucune voie active disponible.</div>}
                  </div>
                </div>
              )}
              <ClimberProfilePanel realisations={selectedRealisations} routesById={routesById} cprGrade={cpr.currentGrade || ""} />
              <ParticipantBadges participant={selectedParticipant} realisations={selectedRealisations} allRealisations={realisations} routesById={routesById} sessions={getParticipantSessions(selectedParticipantId)} />
              <div className="card"><CprEvolutionChart realisations={selectedRealisations} routesById={routesById} resetAt={selectedParticipant.cprResetAt} /></div>

              {isOwnProfile && (
                <ProfileRealisationRecorder
                  myParticipantId={myParticipantId}
                  routesById={routesById}
                  getParticipantSessions={getParticipantSessions}
                  onSaved={refreshRealisations}
                />
              )}

              <details className="card profile-realisations-card">
                <summary className="card-header" style={{ cursor: "pointer" }}>
                  <div className="group">
                    <h3 style={{ margin: 0 }}>Réalisations</h3>
                    <span className="badge">{selectedRealisations.length}</span>
                  </div>
                  <span className="small">Cliquer pour afficher</span>
                </summary>
                <div style={{ marginTop: 10 }}>
                  {isOwnProfile && selectedRealisations.length > 0 && (
                    <div className="group" style={{ justifyContent: "flex-end", marginBottom: 10 }}>
                      <Button type="button" variant="danger" onClick={resetOwnRealisations}>
                        Reset mes réalisations
                      </Button>
                    </div>
                  )}
                  {selectedRealisations.length > 1 && (
                    <div className="group" style={{ justifyContent: "flex-end", marginBottom: 10 }}>
                      <label className="group" htmlFor="profile-realisation-sort">
                        <span className="small">Trier par</span>
                        <select
                          id="profile-realisation-sort"
                          value={realisationSort}
                          onChange={(event) => setRealisationSort(event.target.value)}
                          style={{ width: "auto", maxWidth: "100%" }}
                        >
                          <option value="date">Date</option>
                          <option value="rope">Corde</option>
                          <option value="difficulty">Difficulté</option>
                          <option value="best">Meilleure réalisation</option>
                        </select>
                      </label>
                    </div>
                  )}
                  <div className="stack">
                    {displayedRealisations.length === 0 ? (
                      <div className="muted-box">Aucune réalisation enregistrée.</div>
                    ) : displayedRealisations.map((realisation) => {
                      const route = routesById[realisation.voieId];
                      const modeRealisation = getRealisationMode(realisation, route);
                      const criterionRealisation = getRealisationCriterion(realisation);
                      const modeLabel = REALISATION_MODE_LABELS[modeRealisation] || modeRealisation;
                      const criterionLabel = criterionRealisation
                        ? REALISATION_CRITERION_LABELS[criterionRealisation]
                        : "Critère non précisé (historique)";
                      const forcedMoulinette = Boolean(route?.moulinetteOnly);
                      return (
                        <details className="subcard editable-realisation-card" key={realisation.id} style={bestIds.has(String(realisation.id)) ? { background: "#dff3e4", borderColor: "#5b9b68" } : undefined}>
                          <summary className="card-header realisation-summary">
                            <div>
                              <strong>{route ? formatRouteForRealisation(route) : "Voie inconnue"}</strong>
                              <div className="small">{formatDateShortFr(realisation.dateRealisation?.slice(0, 10))} · {modeLabel} · {criterionLabel}</div>
                              <div className="small">👍 {Number(realisation.kudosCount || 0)} Kudo{Number(realisation.kudosCount || 0) > 1 ? "s" : ""}</div>
                            </div>
                          </summary>
                          {!isOwnProfile && <div className="group" style={{ justifyContent: "flex-end", marginBottom: 8 }}><Button variant="secondary" disabled={!myParticipantId || kudosPendingId === realisation.id} aria-pressed={Boolean(realisation.kudosByMe)} onClick={() => void toggleKudo(realisation)}>👍 {realisation.kudosByMe ? "Kudo donné" : "Kudo"} · {Number(realisation.kudosCount || 0)}</Button></div>}
                          {isOwnProfile && (
                            <div className="group" style={{ justifyContent: "flex-end", marginBottom: 8 }}>
                              <Button variant="danger" onClick={() => deleteOwnRealisation(realisation)}>Supprimer</Button>
                            </div>
                          )}
                          <div className="grid two">
                            <div className="realisation-mode-field" data-context="existing">
                              <label>Mode</label>
                              <select
                                className="realisation-mode-select"
                                aria-label="Mode de réalisation"
                                value={modeRealisation}
                                disabled={!isOwnProfile || forcedMoulinette}
                                onChange={(event) => updateOwnRealisation(realisation.id, { modeRealisation: event.target.value })}
                              >
                                {Object.entries(REALISATION_MODE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                              </select>
                              {forcedMoulinette && <div className="small">Cette voie est configurée en moulinette uniquement.</div>}
                            </div>
                            <div>
                              <label>Critère</label>
                              <select
                                value={criterionRealisation}
                                disabled={!isOwnProfile}
                                onChange={(event) => updateOwnRealisation(realisation.id, { styleRealisation: event.target.value })}
                              >
                                {!criterionRealisation && <option value="" disabled>Non précisé (historique)</option>}
                                {Object.entries(REALISATION_CRITERION_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                              </select>
                            </div>
                            <div>
                              <label>Commentaire</label>
                              <input
                                value={realisation.commentaire || ""}
                                disabled={!isOwnProfile}
                                onChange={(event) => updateOwnRealisation(realisation.id, { commentaire: event.target.value })}
                              />
                            </div>
                          </div>

                          <RealisationVideoAnalysis
                            realisation={realisation}
                            route={route}
                            editable={isOwnProfile}
                            onUpdate={(patch) => updateOwnRealisation(realisation.id, patch)}
                            onRefresh={refreshRealisations}
                          />
                        </details>
                      );
                    })}
                  </div>
                </div>
              </details>

              <RouteRealisationStatisticsTable
                rows={selectedRouteRealisationStats}
                formatRouteName={formatRouteName}
                title="Voies du grimpeur"
                description="Nombre de réalisations par corde, difficulté, mode et critère."
                collapsible
                defaultExpanded={false}
              />

              {isOwnProfile && (
                <div className="card">
                  <div className="card-header">
                    <h3>theCrag</h3>
                    <div className="group">
                      <label className="inline-field">
                        <span>Date de début</span>
                        <input
                          type="date"
                          value={theCragStartDate}
                          onChange={(event) => setTheCragStartDate(event.target.value)}
                        />
                      </label>
                      <input
                        id="thecrag-import-file"
                        type="file"
                        accept=".xls,application/vnd.ms-excel"
                        style={{ display: "none" }}
                        onChange={importTheCragFile}
                        disabled={theCragImporting || !theCragStartDate}
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={theCragImporting || !theCragStartDate}
                        onClick={() => document.getElementById("thecrag-import-file")?.click()}
                      >
                        {theCragImporting ? "Import en cours…" : "Importer depuis theCrag (.xls)"}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => exportMyRealisationsCsv(theCragStartDate)}
                        disabled={myRealisations.length === 0 || !theCragStartDate}
                      >
                        Exporter pour theCrag
                      </Button>
                    </div>
                  </div>
                  <div className="small">La date de début est appliquée à l’import et à l’export. Seules les réalisations à compter de cette date sont prises en compte. Format d’import : feuille « Ascents » au format Excel .xls.</div>
                  {theCragImporting && <div className="muted-box" role="status" style={{ marginTop: 8 }}>Import theCrag en cours…</div>}
                  {theCragImportStatus && (
                    <div
                      className={theCragImportStatus.type === "success" ? "success" : "error"}
                      role={theCragImportStatus.type === "success" ? "status" : "alert"}
                      style={{ marginTop: 8 }}
                    >
                      {theCragImportStatus.type === "success" ? "✅ " : "❌ "}
                      {theCragImportStatus.message}
                    </div>
                  )}
                </div>
              )}

              <ProfileReceivedKudos
                realisations={selectedRealisations}
                routesById={routesById}
                participants={participants}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
