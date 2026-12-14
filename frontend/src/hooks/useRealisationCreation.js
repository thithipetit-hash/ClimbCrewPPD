import { useRef } from "react";
import { getRealisationWarnings } from "../lib/realisation-mode.js";
import { buildRealisationPayload, resolveSessionIdForRealisation } from "../lib/realisation-workflow.js";

export function useRealisationCreation({ useApi, authUser, myParticipantId, newRealisation, state, routesById, requestConfirmation, realisationSaving, setRealisationSaving, offlineRealisations, persistRealisationToApi, setState, rememberQrBelayer, setNewRealisation, setRealisationModalRouteId, setConfirmationMessage, setSyncMessage }) {
  const realisationSubmitInFlight = useRef(false);

  async function addRealisation(confirmedWarnings = false) {
    if (realisationSubmitInFlight.current || realisationSaving) return;
    if (authUser?.role !== "admin" && (!myParticipantId || String(newRealisation.participantId) !== String(myParticipantId))) {
      setSyncMessage("Erreur : vous pouvez enregistrer uniquement vos propres réalisations.");
      return;
    }
    if (!newRealisation.participantId || !newRealisation.selectedDay || !newRealisation.voieId) {
      setSyncMessage("Erreur : sélectionnez un jour et une voie.");
      return;
    }

    const sessionId = resolveSessionIdForRealisation(state.sessions, newRealisation.participantId, newRealisation.selectedDay);
    if (!sessionId) {
      setSyncMessage("Erreur : vous devez participer à au moins une séance ce jour-là pour enregistrer une réalisation.");
      return;
    }

    const realisation = {
      ...buildRealisationPayload({
        draft: newRealisation,
        sessionId,
        route: routesById[newRealisation.voieId],
      }),
      participantId: String(newRealisation.participantId),
    };

    const warnings = getRealisationWarnings(realisation, state.realisations);
    if (warnings.length && confirmedWarnings !== true) {
      requestConfirmation({
        title: "Vérifier la réalisation",
        message: warnings.join(" ") + " Confirmer l’enregistrement ?",
        onConfirm: () => addRealisation(true),
      });
      return;
    }

    realisationSubmitInFlight.current = true;
    setRealisationSaving(true);
    try {
      const result = useApi
        ? await offlineRealisations.save(realisation)
        : { saved: await persistRealisationToApi(realisation) };
      if (result.saved) setState((prev) => ({ ...prev, realisations: [...prev.realisations.filter((item) => item.id !== result.saved.id), result.saved] }));
      rememberQrBelayer(newRealisation);
      setNewRealisation((prev) => ({
        ...prev,
        participantId: "",
        selectedDay: "",
        sessionId: "",
        commentaire: "",
        cotationProposee: "",
        rating: 0,
        chute: false,
        assureurId: "",
        scanQr: false,
      }));
      setRealisationModalRouteId(null);
      setConfirmationMessage(result.pending ? "Réalisation enregistrée sur cet appareil · synchronisation en attente." : "Réalisation enregistrée.");
    } catch (error) {
      setSyncMessage(`Erreur : ${String(error.message || error)}`);
    } finally {
      realisationSubmitInFlight.current = false;
      setRealisationSaving(false);
    }
  }

  return addRealisation;
}
