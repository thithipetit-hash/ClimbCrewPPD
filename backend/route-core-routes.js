import { validateRoutePayload } from "./validation.js";
import { routeDbToApi } from "./route-serialization.js";
import { withTransaction } from "./admin-users/database.js";
import { httpError, sendHttpError } from "./http-error.js";
import { setAuthenticatedCache } from "./cache-policy.js";

function ropeDbToApi(row) {
  return {
    numeroCorde: Number(row.numero_corde),
    actif: Boolean(row.actif),
    couleurCorde: row.couleur_corde || "",
  };
}

function normalizeVideoUrls(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    const error = new Error("videoUrls doit être un tableau.");
    error.status = 400;
    throw error;
  }

  const urls = [...new Set(value.map((item) => String(item || "").trim()).filter(Boolean))];
  if (urls.length > 10) {
    const error = new Error("Une voie ne peut avoir que 10 vidéos maximum.");
    error.status = 400;
    throw error;
  }

  for (const url of urls) {
    if (url.length > 1000) {
      const error = new Error("Une URL de vidéo est trop longue.");
      error.status = 400;
      throw error;
    }
    if (/^\/routes\/[^/]+\/videos\/[^/]+$/.test(url)) continue;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      const error = new Error(`URL de vidéo invalide : ${url}`);
      error.status = 400;
      throw error;
    }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      const error = new Error("Les liens vidéo doivent utiliser http ou https.");
      error.status = 400;
      throw error;
    }
  }

  return urls;
}

export function installRouteCoreRoutes(app, { requireAuth, requireAdmin, pool }) {
  app.get("/ropes", requireAuth, async (_req, res) => {
    try {
      const result = await pool.query(`select numero_corde, actif, couleur_corde from ropes order by numero_corde asc`);
      setAuthenticatedCache(res, 300);
      res.json(result.rows.map(ropeDbToApi));
    } catch (error) {
      console.error("GET /ropes", error);
      res.status(500).json({ error: "Erreur chargement cordes" });
    }
  });

  app.get("/routes", requireAuth, async (_req, res) => {
    try {
      const result = await pool.query(`
        select r.*, coalesce(avg(re.rating), 0)::float as rating_average, count(re.rating)::integer as rating_count
        from routes r
        left join realisations re on re.voie_id = r.id
        group by r.id
        order by r.numero_corde asc nulls last, r.numero_voie_unique asc
      `);
      setAuthenticatedCache(res, 300);
      res.json(result.rows.map(routeDbToApi));
    } catch (error) {
      console.error("GET /routes", error);
      res.status(500).json({ error: "Erreur chargement voies" });
    }
  });

  app.post("/routes", requireAuth, requireAdmin, async (req, res) => {
    try {
      const requestedRoute = req.body || {};
      const id = requestedRoute.id || `route-${Date.now()}`;
      const route = validateRoutePayload({ ...requestedRoute, id, numeroVoieUnique: requestedRoute.numeroVoieUnique || id });
      route.videoUrls = normalizeVideoUrls(requestedRoute.videoUrls) || [];
      const result = await pool.query(`
        insert into routes (
          id, numero_voie_unique, numero_corde, couleur_prises, cotation_reference,
          cotation_ajustee, nom_voie, nom_ouvreur, moulinette_only, active, date_creation, tags, video_urls
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *
      `, [
        id,
        String(route.numeroVoieUnique || "").trim(),
        route.numeroCorde === undefined || route.numeroCorde === null || route.numeroCorde === "" ? null : Number(route.numeroCorde),
        String(route.couleurPrises || "").trim(),
        String(route.cotationReference || "").trim(),
        String(route.cotationAjustee || route.cotationReference || "").trim(),
        String(route.nomVoie || "").trim(),
        String(route.nomOuvreur || "").trim(),
        Boolean(route.moulinetteOnly),
        route.active !== false,
        String(route.dateCreation || "").trim(),
        route.tags || [],
        route.videoUrls,
      ]);
      res.status(201).json(routeDbToApi(result.rows[0]));
    } catch (error) {
      console.error("POST /routes", error);
      res.status(error.status || 500).json({ error: error.message || "Erreur création voie", fields: error.fields || undefined });
    }
  });

  app.put("/routes/:id", requireAuth, requireAdmin, async (req, res) => {
    try {
      const route = validateRoutePayload(req.body || {}, { partial: true });
      route.videoUrls = normalizeVideoUrls(req.body?.videoUrls);
      const result = await pool.query(`
        update routes set
          numero_voie_unique = coalesce($2, numero_voie_unique),
          numero_corde = coalesce($3, numero_corde),
          couleur_prises = coalesce($4, couleur_prises),
          cotation_reference = coalesce($5, cotation_reference),
          cotation_ajustee = coalesce($6, cotation_ajustee),
          nom_voie = coalesce($7, nom_voie),
          nom_ouvreur = coalesce($8, nom_ouvreur),
          moulinette_only = coalesce($9, moulinette_only),
          active = coalesce($10, active),
          date_creation = coalesce($11, date_creation),
          tags = coalesce($12, tags),
          video_urls = coalesce($13, video_urls),
          updated_at = now()
        where id = $1 returning *
      `, [
        req.params.id,
        route.numeroVoieUnique ?? null,
        route.numeroCorde === undefined ? null : Number(route.numeroCorde),
        route.couleurPrises ?? null,
        route.cotationReference ?? null,
        route.cotationAjustee ?? null,
        route.nomVoie ?? null,
        route.nomOuvreur ?? null,
        route.moulinetteOnly ?? null,
        route.active ?? null,
        route.dateCreation ?? null,
        route.tags ?? null,
        route.videoUrls ?? null,
      ]);
      if (result.rowCount === 0) return res.status(404).json({ error: "Voie introuvable" });
      res.json(routeDbToApi(result.rows[0]));
    } catch (error) {
      console.error("PUT /routes/:id", error);
      res.status(error.status || 500).json({ error: error.message || "Erreur mise à jour voie", fields: error.fields || undefined });
    }
  });

  app.delete("/routes/:id", requireAuth, requireAdmin, async (req, res) => {
    try {
      const result = await withTransaction(pool, async (client) => {
        const routeResult = await client.query("select * from routes where id = $1 for update", [req.params.id]);
        if (!routeResult.rowCount) throw httpError(404, "Voie introuvable");

        const realisationsResult = await client.query(
          "select count(*)::integer as count from realisations where voie_id = $1",
          [req.params.id],
        );
        const retainedRealisations = Number(realisationsResult.rows[0]?.count || 0);
        if (retainedRealisations > 0) {
          const archived = await client.query(
            "update routes set active = false, updated_at = now() where id = $1 returning *",
            [req.params.id],
          );
          return {
            ok: true,
            archived: true,
            retainedRealisations,
            route: routeDbToApi(archived.rows[0]),
          };
        }

        await client.query("delete from routes where id = $1", [req.params.id]);
        return { ok: true, archived: false, deletedRealisations: 0 };
      });
      return res.json(result);
    } catch (error) {
      return sendHttpError(res, error, "Suppression de la voie impossible");
    }
  });
}
