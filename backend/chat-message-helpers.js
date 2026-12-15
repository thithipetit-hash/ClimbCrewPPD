// Même contrôle à la lecture pour les fichiers enregistrés avant cette règle.
export function chatAttachmentType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const header = bytes.toString("latin1", 0, 12);
  if (/^GIF8[79]a/.test(header)) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8) === "WEBP") return "image/webp";
  return "application/octet-stream";
}

export function participantIdFromRequest(req) {
  return req.auth?.user?.participantId || req.enhancementAuth?.user?.participantId || null;
}

export function decodeHeader(value, fallback = "", maxLength = 240) {
  try {
    return decodeURIComponent(String(value || fallback)).replace(/[\r\n]/g, "").slice(0, maxLength);
  } catch {
    return fallback;
  }
}

export function canFallbackChatReplyQuery(error) {
  return error?.code === "42703" && /reply_to_id/i.test(String(error?.message || ""));
}

export function publicMessageRow(row) {
  return {
    id: row.id,
    participantId: row.participantId,
    message: row.message,
    createdAt: row.createdAt,
    attachmentName: row.attachmentName || null,
    attachmentMimeType: row.attachmentMimeType || null,
    attachmentSize: row.attachmentSize == null ? null : Number(row.attachmentSize),
    attachmentUrl: row.attachmentName ? `/chat/messages/${row.id}/attachment` : null,
    kind: row.kind || "user",
    eventType: row.eventType || null,
    reactions: row.reactions || [],
    editedAt: row.editedAt || null,
    pinned: Boolean(row.pinned),
    poll: row.poll || null,
    eventRef: row.eventRef || null,
    replyTo: row.replyTo || null,
  };
}
