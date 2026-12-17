export const BACKUP_TIMEZONE = String(process.env.BACKUP_TIMEZONE || "Europe/Paris").trim();

export function localParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: BACKUP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    stamp: `${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}${parts.second}`,
  };
}

export function safeReason(value = "manual") {
  return String(value || "manual")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "manual";
}

export function isSafeBackupFilename(fileName) {
  return /^climbcrew-[a-z0-9-]+-\d{4}-\d{2}-\d{2}-\d{6}\.dump(?:\.ccbk)?$/.test(String(fileName || ""));
}

export function buildBackupFilename(reason = "manual", date = new Date()) {
  const local = localParts(date);
  return `climbcrew-${safeReason(reason)}-${local.stamp}.dump`;
}
