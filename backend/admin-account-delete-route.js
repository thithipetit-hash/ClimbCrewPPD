import { assertActiveAdminCanBeRemoved } from "./admin-users/active-admin-invariant.js";
import { withTransaction } from "./admin-users/database.js";
import { httpError, sendHttpError } from "./http-error.js";

export function installAdminAccountDeleteRoute(app, { requireAuth, requireAdmin, pool, logAccess }) {
  app.delete("/admin/auth/users/:id", requireAuth, requireAdmin, async (req, res) => {
    try {
      const userId = Number(req.params.id);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ error: "Identifiant du compte invalide" });
      }
      if (Number(req.auth.user.id) === userId) {
        return res.status(409).json({ error: "Vous ne pouvez pas supprimer votre propre compte." });
      }

      const user = await withTransaction(pool, async (client) => {
        const userResult = await client.query(
          "select id, email, role, is_admin, status from users where id = $1 for update",
          [userId],
        );
        if (!userResult.rowCount) throw httpError(404, "Compte introuvable");

        const target = userResult.rows[0];
        await assertActiveAdminCanBeRemoved(
          client,
          target,
          "Le dernier compte administrateur actif ne peut pas être supprimé.",
        );
        await client.query("delete from users where id = $1", [userId]);
        return target;
      });

      await logAccess({
        userId: req.auth.user.id,
        eventType: "account_deleted",
        success: true,
        req,
        details: { deletedUserId: userId, deletedEmail: user.email },
      });
      res.json({ ok: true });
    } catch (error) {
      return sendHttpError(res, error, "Suppression du compte impossible");
    }
  });
}
