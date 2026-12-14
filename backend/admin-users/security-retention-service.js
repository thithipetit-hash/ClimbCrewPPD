import { getPool } from "./database.js";
import { markSchedulerDegraded, markSchedulerHealthy } from "../scheduler-health.js";

const DEFAULT_SECURITY_TOKEN_RETENTION_DAYS = 7;
const DEFAULT_SESSION_RECORD_RETENTION_DAYS = 30;
const DEFAULT_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;
let timer = null;

function boundedDays(value, fallback, minimum = 1, maximum = 730) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) return fallback;
  return parsed;
}

export function getSecurityRetentionConfig(env = process.env) {
  return {
    tokenDays: boundedDays(
      env.SECURITY_TOKEN_RETENTION_DAYS,
      DEFAULT_SECURITY_TOKEN_RETENTION_DAYS,
      1,
      90,
    ),
    sessionDays: boundedDays(
      env.SESSION_RECORD_RETENTION_DAYS,
      DEFAULT_SESSION_RECORD_RETENTION_DAYS,
      1,
      365,
    ),
  };
}

/**
 * Purge les anciens jetons d'authentification et les sessions expirées ou révoquées.
 * Les demandes de compte restent en attente d'une décision administrative.
 */
export async function purgeExpiredSecurityData({
  pool = getPool(),
  config = getSecurityRetentionConfig(),
} = {}) {
  const client = await pool.connect();
  try {
    await client.query("begin");

    const verificationTokens = await client.query(
      `
        delete from email_verification_tokens
        where (used_at is not null and used_at < now() - ($1::integer * interval '1 day'))
           or expires_at < now() - ($1::integer * interval '1 day')
      `,
      [config.tokenDays],
    );
    const emailChangeTokens = await client.query(
      `
        delete from email_change_tokens
        where (used_at is not null and used_at < now() - ($1::integer * interval '1 day'))
           or expires_at < now() - ($1::integer * interval '1 day')
      `,
      [config.tokenDays],
    );
    const passwordTokens = await client.query(
      `
        delete from password_reset_tokens
        where (used_at is not null and used_at < now() - ($1::integer * interval '1 day'))
           or expires_at < now() - ($1::integer * interval '1 day')
      `,
      [config.tokenDays],
    );
    const sessions = await client.query(
      `
        delete from user_sessions
        where (revoked_at is not null and revoked_at < now() - ($1::integer * interval '1 day'))
           or expires_at < now() - ($1::integer * interval '1 day')
      `,
      [config.sessionDays],
    );

    await client.query("commit");

    return {
      ...config,
      deletedEmailVerificationTokens: verificationTokens.rowCount || 0,
      deletedEmailChangeTokens: emailChangeTokens.rowCount || 0,
      deletedPasswordResetTokens: passwordTokens.rowCount || 0,
      deletedSessions: sessions.rowCount || 0,
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/** Lance une purge au démarrage puis une fois par jour. */
export async function startSecurityRetentionScheduler() {
  if (timer) return;

  try {
    const result = await purgeExpiredSecurityData();
    const deleted = result.deletedEmailVerificationTokens
      + result.deletedEmailChangeTokens
      + result.deletedPasswordResetTokens
      + result.deletedSessions;
    if (deleted > 0) {
      console.log(`[security-retention] ${deleted} enregistrement(s) obsolète(s) purgé(s).`);
    }
    markSchedulerHealthy("security-retention");
  } catch (error) {
    markSchedulerDegraded("security-retention");
    console.error("Purge initiale des données de sécurité impossible :", error);
  }

  timer = setInterval(async () => {
    try {
      await purgeExpiredSecurityData();
      markSchedulerHealthy("security-retention");
    } catch (error) {
      markSchedulerDegraded("security-retention");
      console.error("Purge périodique des données de sécurité impossible :", error);
    }
  }, DEFAULT_SWEEP_INTERVAL_MS);
  timer.unref?.();
}
