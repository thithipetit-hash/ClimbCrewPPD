export function emailLogDetails(result, email) {
  return {
    email,
    delivered: Boolean(result?.sent),
    skipped: Boolean(result?.skipped),
    reason: result?.reason || null,
    messageId: result?.messageId || null,
  };
}

function getPublicUrl() {
  return String(
    process.env.PUBLIC_URL || process.env.FRONTEND_ORIGIN || process.env.CORS_ORIGIN || ""
  ).split(",")[0].trim().replace(/\/$/, "");
}

export function buildEmailVerificationUrl(rawToken) {
  const publicUrl = getPublicUrl();
  return publicUrl ? `${publicUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}` : "";
}

export function buildEmailChangeConfirmUrl(rawToken) {
  const publicUrl = getPublicUrl();
  return publicUrl ? `${publicUrl}/api/auth/change-email/confirm?token=${encodeURIComponent(rawToken)}` : "";
}
