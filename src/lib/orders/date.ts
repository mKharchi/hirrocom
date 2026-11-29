const ALGERIA_OFFSET_MS = 60 * 60 * 1000;

export function getAlgiersDayBoundary(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return new Date(
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day)
    ) - ALGERIA_OFFSET_MS
  );
}

export function isInAlgiersToday(createdAt: Date, now = new Date()) {
  const boundary = getAlgiersDayBoundary(now);
  return createdAt >= boundary;
}
