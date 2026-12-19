import { lazy, Suspense } from "react";

const Inscriptions = lazy(() => import("../pages/Inscriptions.jsx"));
const Voies = lazy(() => import("../pages/Voies.jsx"));
const Progression = lazy(() => import("../pages/Progression.jsx"));
const Profil = lazy(() => import("../pages/Profil.jsx"));
const Competences = lazy(() => import("../pages/Competences.jsx"));
const AnalyseVideo = lazy(() => import("../pages/AnalyseVideo.jsx"));
const Chat = lazy(() => import("../pages/Chat.jsx"));
const Parametres = lazy(() => import("../pages/Parametres.jsx"));
const Administration = lazy(() => import("../pages/Administration.jsx"));
const GestionComptes = lazy(() => import("../pages/GestionComptes.jsx"));
const DonneesUtilisateurs = lazy(() => import("../pages/DonneesUtilisateurs.jsx"));
const Logs = lazy(() => import("../pages/Logs.jsx"));
const Statistiques = lazy(() => import("../pages/Statistiques.jsx"));
const WallOfFame = lazy(() => import("../pages/WallOfFame.jsx"));
const FaqSection = lazy(() => import("../sections/FaqSection.jsx"));
import { THEME_OPTIONS } from "../lib/theme.js";
import { APP_VERSION } from "../lib/version.js";

function AppTabContentInner({ tab, context }) {
  const c = context;

  if (tab === "inscriptions") {
    return (
      <Inscriptions
        viewMode={c.viewMode}
        setViewMode={c.setViewMode}
        selectedDate={c.selectedDate}
        setSelectedDate={c.setSelectedDate}
        ensureSessionsForDate={c.ensureSessionsForDate}
        daySessions={c.daySessions}
        weekSessions={c.weekSessions}
        renderSessionCard={c.renderSessionCard}
      />
    );
  }

  if (tab === "voies") {
    return (
      <Voies
        adminUnlocked={c.adminUnlocked}
        newRoute={c.newRoute}
        setNewRoute={c.setNewRoute}
        addRoute={c.addRoute}
        routeError={c.routeError}
        routeDisplayGroups={c.routeDisplayGroups}
        routeSortMode={c.routeSortMode}
        setRouteSortMode={c.setRouteSortMode}
        routeRatingsById={c.routeRatingsById}
        routeAggregatesById={c.routeAggregatesById}
        allRealisations={c.state.realisations}
        openRealisationModal={c.openRealisationModal}
        selectedParticipantProgress={c.state.selectedParticipantProgress}
        editingRouteId={c.editingRouteId}
        routeEditDraft={c.routeEditDraft}
        setRouteEditDraft={c.setRouteEditDraft}
        startRouteEdition={c.startRouteEdition}
        saveRouteEdition={c.saveRouteEdition}
        cancelRouteEdition={c.cancelRouteEdition}
        deleteRoute={c.deleteRoute}
        savingRouteId={c.savingRouteId}
        participants={c.state.participants}
      />
    );
  }

  if (tab === "progression") {
    return (
      <Progression
        selectedParticipantProgress={c.state.selectedParticipantProgress}
        selectedParticipant={c.participantsById[c.state.selectedParticipantProgress] || null}
        setState={c.setState}
        selectedRouteProgress={c.selectedRouteProgress}
        setSelectedRouteProgress={c.setSelectedRouteProgress}
        alphabeticalParticipants={c.alphabeticalParticipants}
        routes={c.state.routes}
        routesById={c.routesById}
        openRealisationModal={c.openRealisationModal}
        participantProgressStats={c.participantProgressStats}
        pointsByParticipantId={c.pointsByParticipantId}
        selectedParticipantRealisations={c.selectedParticipantRealisations}
        progressViewRealisations={c.progressViewRealisations}
        participantsById={c.participantsById}
        getParticipantSessions={c.getParticipantSessions}
        cprByParticipantId={c.cprByParticipantId}
        deleteRealisation={c.deleteRealisation}
        updateRealisation={c.updateRealisation}
        routeAggregatesById={c.routeAggregatesById}
        expandedRealisationIds={c.expandedRealisationIds}
        setRealisationExpanded={c.setRealisationExpanded}
        allProgressRealisationsExpanded={c.allProgressRealisationsExpanded}
        toggleAllProgressRealisations={c.toggleAllProgressRealisations}
        allRealisations={c.state.realisations}
        myParticipantId={c.myParticipantId}
        isAdmin={c.authUser?.role === "admin"}
        onKudosChanged={() => c.reloadApiState({ isMounted: () => true })}
      />
    );
  }

  if (tab === "mon_profil") {
    return (
      <Profil
        USE_API={c.USE_API}
        authUser={c.authUser}
        myParticipant={c.myParticipant}
        myParticipantId={c.myParticipantId}
        myRealisations={c.myRealisations}
        allRealisations={c.state.realisations}
        myProfileStats={c.myProfileStats}
        cprByParticipantId={c.cprByParticipantId}
        pointsByParticipantId={c.pointsByParticipantId}
        sessionStats={c.sessionStats}
        routesById={c.routesById}
        getParticipantSessions={c.getParticipantSessions}
        getPassportStyle={c.getPassportStyle}
        getPassportDotStyle={c.getPassportDotStyle}
        normalizePassport={c.normalizePassport}
        updateMyProfile={c.updateMyProfile}
        onRecalculateStats={() => c.recalculateOwnStatisticsAndCpr({ participantId: c.myParticipantId, reloadApiState: c.reloadApiState })}
        exportMyRealisationsCsv={c.exportMyRealisationsCsv}
        onTheCragImported={() => c.reloadApiState({ isMounted: () => true })}
        onRealisationsChanged={() => c.reloadApiState({ isMounted: () => true })}
        octoberPumpkinSalt={c.octoberPumpkinSalt}
      />
    );
  }
  if (tab === "competences") return <Competences accountId={c.authUser?.id} />;
  if (tab === "analyse_video") {
    return (
      <AnalyseVideo
        myRealisations={c.myRealisations}
        routesById={c.routesById}
        onUpdate={c.updateRealisation}
        onRefresh={() => c.reloadApiState({ isMounted: () => true })}
      />
    );
  }
  if (tab === "chat") {
    return (
      <Chat
        myParticipantId={c.myParticipantId}
        participants={c.state.participants}
        canPin={c.authUser?.role === "admin"}
        octoberPumpkinSalt={c.octoberPumpkinSalt}
      />
    );
  }
  if (tab === "parametres") {
    return (
      <Parametres
        USE_API={c.USE_API}
        authUser={c.authUser}
        changePassword={c.changePassword}
        requestEmailChange={c.requestEmailChange}
        themePreference={c.themePreference}
        onThemePreferenceChange={c.handleThemePreferenceChange}
        themeOptions={THEME_OPTIONS}
      />
    );
  }
  if (tab === "administration") {
    return (
      <Administration
        adminUnlocked={c.adminUnlocked}
        adminInput={c.adminInput}
        setAdminInput={c.setAdminInput}
        unlockAdmin={c.unlockAdmin}
        adminError={c.adminError}
        newParticipant={c.newParticipant}
        setNewParticipant={c.setNewParticipant}
        addParticipant={c.addParticipant}
        adminParticipants={c.adminParticipants}
        updateParticipant={c.updateParticipant}
        deleteParticipant={c.deleteParticipant}
        publishBroadcastMessage={c.publishBroadcastMessage}
      />
    );
  }
  if (tab === "donnees_utilisateurs") {
    return (
      <DonneesUtilisateurs
        participants={c.adminParticipants}
        sessions={c.state.sessions}
        onSaved={c.reloadApiState}
        newParticipant={c.newParticipant}
        setNewParticipant={c.setNewParticipant}
        addParticipant={c.addParticipant}
      />
    );
  }
  if (tab === "gestion_comptes") {
    return (
      <GestionComptes
        USE_API={c.USE_API}
        canManageAccountsAndLogs={c.canManageAccountsAndLogs}
        loadAdminAccessData={c.loadAdminAccessData}
        generatedResetToken={c.generatedResetToken}
        adminAuthUsers={c.adminAuthUsers}
        approveAccessRequest={c.approveAccessRequest}
        revokeUserAccess={c.revokeUserAccess}
        reactivateUserAccess={c.reactivateUserAccess}
        generatePasswordResetToken={c.generatePasswordResetToken}
        deleteUserAccount={c.deleteUserAccount}
        authUser={c.authUser}
      />
    );
  }
  if (tab === "logs") {
    return (
      <Logs
        USE_API={c.USE_API}
        canManageAccountsAndLogs={c.canManageAccountsAndLogs}
        adminAccessLogs={c.adminAccessLogs}
        onRefreshLogs={c.loadAdminAccessData}
        exportAllData={c.exportAllData}
        importJsonFile={c.importJsonFile}
        importMessage={c.importMessage}
      />
    );
  }
  if (tab === "statistiques") {
    return (
      <Statistiques
        sessionStats={c.sessionStats}
        topRouteRankings={c.topRouteRankings}
        leadRealisationStats={c.leadRealisationStats}
        routes={c.state.routes}
        sessions={c.state.sessions}
        realisations={c.state.realisations}
        formatRouteName={c.formatRouteName}
        statsSortField={c.statsSortField}
        setStatsSortField={c.setStatsSortField}
        statsSortDirection={c.statsSortDirection}
        setStatsSortDirection={c.setStatsSortDirection}
        sortedStatsParticipants={c.sortedStatsParticipants}
        getPassportStyle={c.getPassportStyle}
        getPassportDotStyle={c.getPassportDotStyle}
        normalizePassport={c.normalizePassport}
        cprByParticipantId={c.cprByParticipantId}
        formatPoints={c.formatPoints}
        pointsByParticipantId={c.pointsByParticipantId}
      />
    );
  }
  if (tab === "wall_of_fame") {
    return (
      <WallOfFame
        wallOfFameCategories={c.wallOfFameCategories}
        getPassportStyle={c.getPassportStyle}
        getPassportDotStyle={c.getPassportDotStyle}
        normalizePassport={c.normalizePassport}
        wallOfFameSexFilter={c.wallOfFameSexFilter}
        setWallOfFameSexFilter={c.setWallOfFameSexFilter}
        wallOfFameAgeFilter={c.wallOfFameAgeFilter}
        setWallOfFameAgeFilter={c.setWallOfFameAgeFilter}
      />
    );
  }
  if (tab === "faq") {
    return (
      <FaqSection
        APP_VERSION={APP_VERSION}
        canAccessAdminTabs={c.canAccessAdminTabs}
        USE_API={c.USE_API}
        authUser={c.authUser}
      />
    );
  }
  return null;
}

export default function AppTabContent(props) {
  return (
    <Suspense fallback={<div className="muted-box" role="status">Chargement de la page…</div>}>
      <AppTabContentInner {...props} />
    </Suspense>
  );
}
