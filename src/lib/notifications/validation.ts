import { z } from "zod";

export const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  cursor: z.coerce.number().int().positive().optional(),
});

export type ListNotificationsQuery = z.input<typeof listNotificationsQuerySchema>;
export type NotificationFilters = z.output<typeof listNotificationsQuerySchema>;

/**
 * Parses notification list query params, dropping blank values so that
 * `?unreadOnly=&limit=` behaves like an absent filter instead of failing
 * coercion.
 */
export function parseNotificationFilters(searchParams: URLSearchParams): NotificationFilters {
  const raw: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    const trimmed = value.trim();
    if (trimmed !== "") raw[key] = trimmed;
  }
  return listNotificationsQuerySchema.parse(raw);
}
