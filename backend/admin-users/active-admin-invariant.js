const ACTIVE_ADMIN_INVARIANT_LOCK = 1_938_721_441;

export function isActiveAdminAccount(user) {
  return Boolean(
    user
    && user.status === "active"
    && (user.role === "admin" || user.is_admin === true),
  );
}

/**
 * Sérialise toutes les opérations susceptibles de retirer un administrateur.
 * Un verrou de ligne sur la seule cible ne suffit pas lorsque deux admins
 * distincts sont révoqués simultanément.
 */
export async function assertActiveAdminCanBeRemoved(client, user, message) {
  if (!isActiveAdminAccount(user)) return;

  await client.query("select pg_advisory_xact_lock($1)", [ACTIVE_ADMIN_INVARIANT_LOCK]);
  const result = await client.query(
    `
      select 1
      from users
      where id <> $1
        and status = 'active'
        and (role = 'admin' or is_admin = true)
      limit 1
    `,
    [user.id],
  );
  if (!result.rowCount) {
    const error = new Error(message);
    error.status = 409;
    throw error;
  }
}
