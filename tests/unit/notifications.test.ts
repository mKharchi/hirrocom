import { describe, expect, it } from "vitest";
import {
  ACTIVE_NOTIFICATION_CHANNELS,
  dispatchExternalNotificationChannels,
  getRegisteredExternalChannels,
  registerNotificationChannelAdapter,
} from "@/lib/notifications/channels";
import {
  buildOrderCancelledByCommercialContent,
  buildOrderCreatedContent,
  buildOrderStatusChangedContent,
} from "@/lib/notifications/service";
import {
  listNotificationsQuerySchema,
  parseNotificationFilters,
} from "@/lib/notifications/validation";
import { getNotificationTargetHref } from "@/app/components/notification-bell";
import { STATUS_META, STATUS_ORDER } from "@/lib/orders/status-meta";
import { notificationKeys } from "@/lib/query/keys";
import { buildNotificationParams } from "@/lib/query/notifications";

describe("notification query validation", () => {
  it("accepts valid unreadOnly, limit, and cursor params", () => {
    expect(
      listNotificationsQuerySchema.parse({
        unreadOnly: "true",
        limit: "25",
        cursor: "14",
      })
    ).toEqual({
      unreadOnly: true,
      limit: 25,
      cursor: 14,
    });

    expect(listNotificationsQuerySchema.parse({ unreadOnly: "false" })).toEqual({
      unreadOnly: false,
    });
  });

  it("drops blank query parameters when parsing URLSearchParams", () => {
    expect(
      parseNotificationFilters(new URLSearchParams("unreadOnly=&limit=%20&cursor="))
    ).toEqual({});
  });

  it("rejects invalid unreadOnly, limit, and cursor values", () => {
    expect(() => listNotificationsQuerySchema.parse({ unreadOnly: "yes" })).toThrow();
    for (const limit of [0, -5, 101, "abc"]) {
      expect(() => listNotificationsQuerySchema.parse({ limit })).toThrow();
    }
    for (const cursor of [0, -1, 1.5, "bad"]) {
      expect(() => listNotificationsQuerySchema.parse({ cursor })).toThrow();
    }
  });
});

describe("notification message builders", () => {
  it("formats superadmin order-created notifications with actor and customer", () => {
    const content = buildOrderCreatedContent({
      orderId: 42,
      customerName: "Amine Bensalem",
      actorName: "Karim",
    });
    expect(content.title).toContain("#42");
    expect(content.message).toContain("Karim");
    expect(content.message).toContain("Amine Bensalem");
  });

  it("formats commercial assignment notifications when created by a manager", () => {
    const content = buildOrderCreatedContent({
      orderId: 43,
      customerName: "Sara",
      assignedToCommercial: true,
    });
    expect(content.title).toContain("#43");
    expect(content.message).toContain("#43");
    expect(content.message).toContain("Sara");
  });

  it("formats commercial pre-shipment and post-shipment cancellation alerts", () => {
    const pre = buildOrderCancelledByCommercialContent({
      orderId: 7,
      commercialName: "Nabil",
      previousStatus: "PREPARING",
      nextStatus: "CANCELLED",
    });
    expect(pre.title).toContain("#7");
    expect(pre.message).toContain("Nabil");
    expect(pre.message).toContain(STATUS_META.PREPARING.label);

    const post = buildOrderCancelledByCommercialContent({
      orderId: 8,
      commercialName: "Nabil",
      previousStatus: "SHIPPED",
      nextStatus: "CANCELLED_AFTER_SHIPMENT",
    });
    expect(post.title).toContain("Annulation client");
    expect(post.message).toContain(STATUS_META.SHIPPED.label);
    expect(post.message).toContain(STATUS_META.CANCELLED_AFTER_SHIPMENT.label);
  });

  it("formats status transitions across every workflow status and exchanges", () => {
    for (const nextStatus of STATUS_ORDER) {
      const content = buildOrderStatusChangedContent({
        orderId: 99,
        previousStatus: "PENDING",
        nextStatus,
      });
      expect(content.title).toContain("#99");
      expect(content.title).toContain(STATUS_META[nextStatus].label);
      expect(content.message).toContain(STATUS_META[nextStatus].label);
    }

    const exchangeContent = buildOrderStatusChangedContent({
      orderId: 100,
      previousStatus: "DELIVERED",
      nextStatus: "PENDING",
      isExchange: true,
    });
    expect(exchangeContent.title).toContain("Échange");
    expect(exchangeContent.message).toContain("reconfirmation");
  });
});

describe("notification channel dispatcher", () => {
  it("activates only in_app by default and ignores unconfigured external adapters", async () => {
    expect(ACTIVE_NOTIFICATION_CHANNELS).toEqual(["in_app"]);
    expect(getRegisteredExternalChannels()).toEqual([]);

    let called = false;
    registerNotificationChannelAdapter({
      channel: "telegram",
      isConfigured: () => false,
      send: async () => {
        called = true;
      },
    });

    await dispatchExternalNotificationChannels([
      {
        id: 1,
        recipientId: 10,
        actorId: 2,
        actor: { id: 2, name: "Karim", username: "karim" },
        orderId: 5,
        type: "ORDER_CREATED",
        title: "Nouvelle commande #5",
        message: "Test",
        isRead: false,
        readAt: null,
        createdAt: new Date(),
      },
    ]);

    expect(getRegisteredExternalChannels()).toEqual([]);
    expect(called).toBe(false);
  });
});

describe("notification query keys and params", () => {
  it("scopes notification keys by userId and role", () => {
    expect(notificationKeys.all(1, "SUPERADMIN")).toEqual([
      "notifications",
      1,
      "SUPERADMIN",
    ]);
    expect(notificationKeys.list(2, "COMMERCIAL", { limit: 20 })).toEqual([
      "notifications",
      2,
      "COMMERCIAL",
      "list",
      { limit: 20 },
    ]);
    expect(notificationKeys.list(1, "SUPERADMIN")).not.toEqual(
      notificationKeys.list(2, "SUPERADMIN")
    );
  });

  it("builds notification query strings with defaults and filters", () => {
    expect(buildNotificationParams()).toBe("limit=20");
    expect(
      buildNotificationParams({ unreadOnly: true, limit: 50, cursor: 12 })
    ).toBe("unreadOnly=true&limit=50&cursor=12");
  });

  it("maps notification target links by role and orderId", () => {
    expect(getNotificationTargetHref("SUPERADMIN", 42)).toBe("/admin/commandes?orderId=42");
    expect(getNotificationTargetHref("SUPERADMIN", null)).toBe("/admin/commandes");
    expect(getNotificationTargetHref("COMMERCIAL", 77)).toBe("/commercial/commandes?orderId=77");
    expect(getNotificationTargetHref("COMMERCIAL", null)).toBe("/commercial/commandes");
  });
});
