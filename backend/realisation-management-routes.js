import express from "express";
import { importTheCragRealisations } from "./thecrag-import-service.js";
import { installRealisationCrudRoutes } from "./realisation-crud-routes.js";
import { installRealisationVideoRoutes } from "./realisation-video-routes.js";

export function installRealisationManagementRoutes(app, { requireAuth, pool }) {
  app.post(
    "/realisations/import-thecrag",
    requireAuth,
    express.raw({ type: ["application/vnd.ms-excel", "application/octet-stream"], limit: "8mb" }),
    async (req, res) => {
      const participantId = req.auth?.user?.participantId;
      if (!participantId) return res.status(403).json({ error: "Compte non relié à un grimpeur" });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: "Fichier theCrag vide." });
      }
      const startDate = String(req.query.startDate || req.headers["x-thecrag-start-date"] || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
        return res.status(400).json({ error: "Date de début theCrag obligatoire (AAAA-MM-JJ)." });
      }

      try {
        const result = await importTheCragRealisations({
          pool,
          participantId,
          buffer: req.body,
          startDate,
        });
        return res.json(result);
      } catch (error) {
        return res.status(error.status || 400).json({
          error: error.message || "Import theCrag impossible.",
        });
      }
    },
  );

  installRealisationCrudRoutes(app, { requireAuth, pool });
  installRealisationVideoRoutes(app, { requireAuth, pool });
}
