import { getPool } from "./database.js";
import { getSchedulerHealthSnapshot } from "../scheduler-health.js";

/**
 * Refuse les jetons de maintenance placés dans l'URL.
 *
 * Un jeton dans une query string peut être copié dans l'historique du navigateur,
 * les journaux du reverse proxy ou un outil de supervision. La seule méthode
 * acceptée devient donc l'en-tête HTTP X-Setup-Token.
 */
export function rejectMaintenanceTokenInQuery(req, res, next) {
  const hasQueryToken = Boolean(
    String(req.query?.setupToken || "").trim()
    || String(req.query?.token || "").trim()
  );

  if (hasQueryToken) {
    return res.status(400).json({
      ok: false,
      error: "Jeton de maintenance refusé dans l'URL. Utilise uniquement l'en-tête X-Setup-Token.",
    });
  }

  next();
}

export function isLoopbackMaintenanceRequest(req) {
  const isLoopback = (value) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
    .includes(String(value || "").trim().toLowerCase());
  return isLoopback(req?.socket?.remoteAddress) && isLoopback(req?.ip);
}

/**
 * Endpoint de santé public : il indique uniquement si l'API et PostgreSQL
 * répondent. Le détail technique reste dans les journaux serveur.
 */
export async function safeHealthCheck(_req, res) {
  try {
    await getPool().query("select 1");
    const schedulerHealth = getSchedulerHealthSnapshot();
    return res.json({
      ok: true,
      degraded: schedulerHealth.degraded,
      schedulers: schedulerHealth.schedulers,
    });
  } catch (error) {
    console.error("Health check PostgreSQL en échec :", error);
    return res.status(503).json({ ok: false, error: "Service temporairement indisponible" });
  }
}
