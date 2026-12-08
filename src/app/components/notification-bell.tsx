"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useStartNavigation } from "@/app/providers";
import { canReceiveNotifications } from "@/lib/auth/permissions";
import type { SafeUser, UserRole } from "@/lib/auth/types";
import type { SerializedNotification } from "@/lib/notifications/types";
import { notificationKeys, orderKeys } from "@/lib/query/keys";
import {
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  notificationsQueryOptions,
} from "@/lib/query/notifications";

const STORAGE_PREFIX = "hirrocom:seen-notifications:";
const MAX_STORED_IDS = 250;

type SeenState = {
  initialized: boolean;
  ids: Set<number>;
};

const memorySeenStore = new Map<number, SeenState>();

function readSeenState(userId: number): SeenState {
  const existing = memorySeenStore.get(userId);
  if (existing) return existing;

  let hydrated: SeenState = { initialized: false, ids: new Set<number>() };
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { initialized?: boolean; ids?: unknown };
        const ids = Array.isArray(parsed.ids)
          ? parsed.ids.filter((id): id is number => typeof id === "number")
          : [];
        hydrated = {
          initialized: Boolean(parsed.initialized),
          ids: new Set(ids),
        };
      }
    } catch {
      // Ignore malformed sessionStorage state and start fresh.
    }
  }
  memorySeenStore.set(userId, hydrated);
  return hydrated;
}

function writeSeenState(userId: number, state: SeenState) {
  memorySeenStore.set(userId, state);
  if (typeof window === "undefined") return;
  try {
    const cappedIds = [...state.ids]
      .sort((a, b) => b - a)
      .slice(0, MAX_STORED_IDS);
    window.sessionStorage.setItem(
      `${STORAGE_PREFIX}${userId}`,
      JSON.stringify({ initialized: state.initialized, ids: cappedIds })
    );
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

/** Clears per-user toast deduplication state when signing out. */
export function clearSeenNotificationsCache() {
  memorySeenStore.clear();
  if (typeof window === "undefined") return;
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors.
  }
}

export function getNotificationTargetHref(role: UserRole, orderId: number | null): string {
  const basePath = role === "COMMERCIAL" ? "/commercial/commandes" : "/admin/commandes";
  return orderId ? `${basePath}?orderId=${orderId}` : basePath;
}

function formatNotificationTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function buildToastNode(item: SerializedNotification): HTMLDivElement {
  const wrapper = document.createElement("div");
  wrapper.className = "hirrocom-toast-body";

  const title = document.createElement("strong");
  title.className = "hirrocom-toast-title";
  title.textContent = item.title;

  const message = document.createElement("p");
  message.className = "hirrocom-toast-message";
  message.textContent = item.message;

  wrapper.appendChild(title);
  wrapper.appendChild(message);
  return wrapper;
}

function useNotificationNavigation(user: SafeUser) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const startNavigation = useStartNavigation();

  return useCallback(
    async (item: SerializedNotification) => {
      if (!item.isRead) {
        try {
          await markNotificationReadRequest(item.id);
          await queryClient.invalidateQueries({
            queryKey: notificationKeys.all(user.id, user.role),
          });
        } catch {
          // Navigate even if mark-read fails transiently.
        }
      }
      const target = getNotificationTargetHref(user.role, item.orderId);
      if (new URL(target, window.location.href).pathname !== pathname) {
        startNavigation();
      }
      router.push(target);
    },
    [pathname, queryClient, router, startNavigation, user.id, user.role]
  );
}

/**
 * Single-instance listener mounted once per authenticated nav shell to watch
 * notification polling and trigger `toastify-js` popups without duplicates.
 */
export function NotificationToastWatcher({ user }: { user: SafeUser }) {
  const queryClient = useQueryClient();
  const openNotification = useNotificationNavigation(user);
  const openNotificationRef = useRef(openNotification);
  useEffect(() => {
    openNotificationRef.current = openNotification;
  }, [openNotification]);

  const liveRegionRef = useRef<HTMLDivElement | null>(null);
  const enabled = canReceiveNotifications(user);

  const query = useQuery({
    ...notificationsQueryOptions(user.id, user.role, { limit: 20 }),
    enabled,
  });

  useEffect(() => {
    if (!enabled || !query.data) return;

    const items = query.data.data;
    const state = readSeenState(user.id);

    if (!state.initialized) {
      for (const item of items) {
        state.ids.add(item.id);
      }
      state.initialized = true;
      writeSeenState(user.id, state);
      return;
    }

    const newlyArrived = items.filter((item) => !item.isRead && !state.ids.has(item.id));
    for (const item of items) {
      state.ids.add(item.id);
    }

    if (newlyArrived.length === 0) {
      writeSeenState(user.id, state);
      return;
    }

    writeSeenState(user.id, state);
    void queryClient.invalidateQueries({ queryKey: orderKeys.all(user.id, user.role) });

    let cancelled = false;
    const toToast = newlyArrived.slice(0, 4).reverse();

    const latest = newlyArrived[0];

    void import("toastify-js").then(({ default: Toastify }) => {
      if (cancelled || typeof document === "undefined") return;
      if (liveRegionRef.current) {
        liveRegionRef.current.textContent = `${latest.title}. ${latest.message}`;
      }
      for (const item of toToast) {
        const instance = Toastify({
          node: buildToastNode(item),
          duration: 6000,
          close: true,
          gravity: "top",
          position: "right",
          stopOnFocus: true,
          ariaLive: "polite",
          className: "hirrocom-toast",
          onClick: () => {
            instance.hideToast();
            void openNotificationRef.current(item);
          },
        });
        instance.showToast();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, query.data, queryClient, user.id, user.role]);

  if (!enabled) return null;

  return (
    <div
      ref={liveRegionRef}
      className="visually-hidden"
      role="status"
      aria-live="polite"
    />
  );
}

export function NotificationBell({
  user,
  variant = "header",
}: {
  user: SafeUser;
  variant?: "sidebar" | "header";
}) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const queryClient = useQueryClient();
  const openNotification = useNotificationNavigation(user);
  const enabled = canReceiveNotifications(user);

  const query = useQuery({
    ...notificationsQueryOptions(user.id, user.role, { limit: 20 }),
    enabled,
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsReadRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: notificationKeys.all(user.id, user.role),
      });
    },
  });

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  if (!enabled) return null;

  const notifications = query.data?.data ?? [];
  const unreadCount = query.data?.unreadCount ?? 0;
  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);
  const accessibleLabel =
    unreadCount > 0
      ? `Notifications (${unreadCount} non lue${unreadCount > 1 ? "s" : ""})`
      : "Notifications";

  return (
    <div
      ref={wrapperRef}
      className={`notification-bell-wrapper notification-bell-wrapper-${variant}`}
    >
      <button
        type="button"
        className="notification-bell-button"
        aria-label={accessibleLabel}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unreadCount > 0 ? (
          <span className="notification-bell-badge" aria-hidden="true">
            {badgeLabel}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Centre de notifications"
          className={`notification-popover notification-popover-${variant}`}
        >
          <div className="notification-popover-header">
            <strong>Notifications</strong>
            <button
              type="button"
              className="notification-mark-all"
              disabled={unreadCount === 0 || markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
            >
              {markAllMutation.isPending ? "En cours…" : "Tout marquer comme lu"}
            </button>
          </div>

          <div className="notification-popover-body">
            {query.isPending ? (
              <p className="notification-empty muted">Chargement des notifications…</p>
            ) : query.isError ? (
              <p className="form-error notification-empty">
                Impossible de charger les notifications.
              </p>
            ) : notifications.length === 0 ? (
              <p className="notification-empty muted">Aucune notification.</p>
            ) : (
              <ul className="notification-list">
                {notifications.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`notification-item ${item.isRead ? "is-read" : "is-unread"}`}
                      onClick={() => {
                        setIsOpen(false);
                        void openNotification(item);
                      }}
                    >
                      <span className="notification-item-top">
                        <span className="notification-item-title">
                          {!item.isRead ? (
                            <span className="notification-unread-dot" aria-hidden="true" />
                          ) : null}
                          {item.title}
                        </span>
                        <time className="notification-item-time" dateTime={item.createdAt}>
                          {formatNotificationTime(item.createdAt)}
                        </time>
                      </span>
                      <span className="notification-item-message">{item.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
