import { availableCprMonths } from "../shared/monthly-cpr.js";
import { getMonthlyCprRanking, listMonthlyCprBadges } from "./monthly-cpr-service.js";

export function installMonthlyCprRoutes(app, { requireAuth, pool }) {
  app.get("/monthly-cpr/ranking", requireAuth, async (req, res) => {
    try {
      const month = req.query.month ?? availableCprMonths()[0];
      if (!availableCprMonths().includes(month)) return res.status(400).json({ error: "Mois de progression CPR invalide." });
      res.set("Cache-Control", "private, no-store");
      return res.json(await getMonthlyCprRanking(pool, month));
    } catch (error) {
      console.error("Classement mensuel CPR :", error);
      return res.status(500).json({ error: "Classement mensuel CPR indisponible." });
    }
  });
  app.get("/monthly-cpr/badges/:participantId", requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.participantId);
      if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Participant invalide." });
      res.set("Cache-Control", "private, no-store");
      return res.json(await listMonthlyCprBadges(pool, id, req.auth?.user));
    } catch (error) {
      console.error("Badges mensuels CPR :", error);
      return res.status(500).json({ error: "Badges mensuels CPR indisponibles." });
    }
  });
}
