import type { SafeNotification } from "./types";

/**
 * Supported delivery channels for Hirrocom notifications.
 * Only `in_app` (DB persistence + browser toast/bell) is active in Iteration 11;
 * `telegram` and `whatsapp` are reserved extension points once the external channel is chosen.
 */
export type NotificationChannel = "in_app" | "telegram" | "whatsapp";

export const ACTIVE_NOTIFICATION_CHANNELS: readonly NotificationChannel[] = ["in_app"];

export type ExternalNotificationDispatchEvent = {
  notification: SafeNotification;
  channel: Exclude<NotificationChannel, "in_app">;
};

export interface NotificationChannelAdapter {
  readonly channel: Exclude<NotificationChannel, "in_app">;
  isConfigured(): boolean;
  send(event: ExternalNotificationDispatchEvent): Promise<void>;
}

const registeredExternalAdapters: NotificationChannelAdapter[] = [];

export function registerNotificationChannelAdapter(adapter: NotificationChannelAdapter): void {
  const existingIndex = registeredExternalAdapters.findIndex((item) => item.channel === adapter.channel);
  if (existingIndex >= 0) {
    registeredExternalAdapters[existingIndex] = adapter;
    return;
  }
  registeredExternalAdapters.push(adapter);
}

export function getRegisteredExternalChannels(): Exclude<NotificationChannel, "in_app">[] {
  return registeredExternalAdapters
    .filter((adapter) => adapter.isConfigured())
    .map((adapter) => adapter.channel);
}

/**
 * Dispatches committed in-app notifications to any configured external channel adapters
 * (e.g., Telegram or WhatsApp). Currently a safe no-op until an external provider is configured.
 */
export async function dispatchExternalNotificationChannels(
  notifications: readonly SafeNotification[]
): Promise<void> {
  if (notifications.length === 0 || registeredExternalAdapters.length === 0) return;

  const configuredAdapters = registeredExternalAdapters.filter((adapter) => adapter.isConfigured());
  if (configuredAdapters.length === 0) return;

  for (const notification of notifications) {
    for (const adapter of configuredAdapters) {
      await adapter.send({ notification, channel: adapter.channel });
    }
  }
}
