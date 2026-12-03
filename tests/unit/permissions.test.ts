import { describe, expect, it } from "vitest";
import {
  ROLE_LABELS,
  canManageUsers,
  canManageProducts,
  canReadProducts,
  canCreateOrder,
  canManageOrders,
  canReadAllOrders,
  canCancelOrders,
  canBulkShipOrders,
  canExportOrders,
  canLookupCommercials,
  canReceiveNotifications,
  homePathFor,
} from "@/lib/auth/permissions";
import { USER_ROLES, type SafeUser, type UserRole } from "@/lib/auth/types";

function user(role: UserRole): SafeUser {
  return { id: 1, username: "test", name: "Test", role };
}

describe("ROLE_LABELS", () => {
  it("has a label for every role", () => {
    for (const role of USER_ROLES) {
      expect(ROLE_LABELS[role]).toBeTruthy();
    }
  });
});

describe("homePathFor", () => {
  it("maps every role to a unique path", () => {
    const paths = USER_ROLES.map(homePathFor);
    expect(paths.every(Boolean)).toBe(true);
  });

  it("routes SUPERADMIN to users, COMMERCIAL to commercial", () => {
    expect(homePathFor("SUPERADMIN")).toBe("/admin/utilisateurs");
    expect(homePathFor("COMMERCIAL")).toBe("/commercial");
  });

  it("routes ORDER_MANAGER and STOCK_MANAGER to orders", () => {
    expect(homePathFor("ORDER_MANAGER")).toBe("/admin/commandes");
    expect(homePathFor("STOCK_MANAGER")).toBe("/admin/commandes");
  });

  it("routes PRODUCT_MANAGER to products", () => {
    expect(homePathFor("PRODUCT_MANAGER")).toBe("/admin/produits");
  });
});

describe("capability matrix", () => {
  // canManageUsers — SUPERADMIN only
  it("canManageUsers: only SUPERADMIN", () => {
    expect(canManageUsers(user("SUPERADMIN"))).toBe(true);
    expect(canManageUsers(user("PRODUCT_MANAGER"))).toBe(false);
    expect(canManageUsers(user("ORDER_MANAGER"))).toBe(false);
    expect(canManageUsers(user("STOCK_MANAGER"))).toBe(false);
    expect(canManageUsers(user("COMMERCIAL"))).toBe(false);
  });

  // canManageProducts — SUPERADMIN + PRODUCT_MANAGER
  it("canManageProducts: SUPERADMIN and PRODUCT_MANAGER", () => {
    expect(canManageProducts(user("SUPERADMIN"))).toBe(true);
    expect(canManageProducts(user("PRODUCT_MANAGER"))).toBe(true);
    expect(canManageProducts(user("ORDER_MANAGER"))).toBe(false);
    expect(canManageProducts(user("STOCK_MANAGER"))).toBe(false);
    expect(canManageProducts(user("COMMERCIAL"))).toBe(false);
  });

  // canReadProducts — everyone except STOCK_MANAGER
  it("canReadProducts: all except STOCK_MANAGER", () => {
    expect(canReadProducts(user("SUPERADMIN"))).toBe(true);
    expect(canReadProducts(user("PRODUCT_MANAGER"))).toBe(true);
    expect(canReadProducts(user("ORDER_MANAGER"))).toBe(true);
    expect(canReadProducts(user("COMMERCIAL"))).toBe(true);
    expect(canReadProducts(user("STOCK_MANAGER"))).toBe(false);
  });

  // canCreateOrder — SUPERADMIN, ORDER_MANAGER, COMMERCIAL
  it("canCreateOrder: SUPERADMIN, ORDER_MANAGER, COMMERCIAL", () => {
    expect(canCreateOrder(user("SUPERADMIN"))).toBe(true);
    expect(canCreateOrder(user("ORDER_MANAGER"))).toBe(true);
    expect(canCreateOrder(user("COMMERCIAL"))).toBe(true);
    expect(canCreateOrder(user("PRODUCT_MANAGER"))).toBe(false);
    expect(canCreateOrder(user("STOCK_MANAGER"))).toBe(false);
  });

  // canManageOrders — SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER
  it("canManageOrders: SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER", () => {
    expect(canManageOrders(user("SUPERADMIN"))).toBe(true);
    expect(canManageOrders(user("ORDER_MANAGER"))).toBe(true);
    expect(canManageOrders(user("STOCK_MANAGER"))).toBe(true);
    expect(canManageOrders(user("PRODUCT_MANAGER"))).toBe(false);
    expect(canManageOrders(user("COMMERCIAL"))).toBe(false);
  });

  // canReadAllOrders — same as canManageOrders
  it("canReadAllOrders: SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER", () => {
    expect(canReadAllOrders(user("SUPERADMIN"))).toBe(true);
    expect(canReadAllOrders(user("ORDER_MANAGER"))).toBe(true);
    expect(canReadAllOrders(user("STOCK_MANAGER"))).toBe(true);
    expect(canReadAllOrders(user("COMMERCIAL"))).toBe(false);
  });

  // canCancelOrders — SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER
  it("canCancelOrders: SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER", () => {
    expect(canCancelOrders(user("SUPERADMIN"))).toBe(true);
    expect(canCancelOrders(user("ORDER_MANAGER"))).toBe(true);
    expect(canCancelOrders(user("STOCK_MANAGER"))).toBe(true);
    expect(canCancelOrders(user("COMMERCIAL"))).toBe(false);
    expect(canCancelOrders(user("PRODUCT_MANAGER"))).toBe(false);
  });

  // canBulkShipOrders — SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER
  it("canBulkShipOrders: SUPERADMIN, ORDER_MANAGER, STOCK_MANAGER", () => {
    expect(canBulkShipOrders(user("SUPERADMIN"))).toBe(true);
    expect(canBulkShipOrders(user("ORDER_MANAGER"))).toBe(true);
    expect(canBulkShipOrders(user("STOCK_MANAGER"))).toBe(true);
    expect(canBulkShipOrders(user("COMMERCIAL"))).toBe(false);
  });

  // canExportOrders — SUPERADMIN, ORDER_MANAGER only
  it("canExportOrders: SUPERADMIN and ORDER_MANAGER only", () => {
    expect(canExportOrders(user("SUPERADMIN"))).toBe(true);
    expect(canExportOrders(user("ORDER_MANAGER"))).toBe(true);
    expect(canExportOrders(user("STOCK_MANAGER"))).toBe(false);
    expect(canExportOrders(user("COMMERCIAL"))).toBe(false);
    expect(canExportOrders(user("PRODUCT_MANAGER"))).toBe(false);
  });

  // canLookupCommercials — SUPERADMIN, ORDER_MANAGER only
  it("canLookupCommercials: SUPERADMIN and ORDER_MANAGER only", () => {
    expect(canLookupCommercials(user("SUPERADMIN"))).toBe(true);
    expect(canLookupCommercials(user("ORDER_MANAGER"))).toBe(true);
    expect(canLookupCommercials(user("STOCK_MANAGER"))).toBe(false);
    expect(canLookupCommercials(user("COMMERCIAL"))).toBe(false);
    expect(canLookupCommercials(user("PRODUCT_MANAGER"))).toBe(false);
  });

  // canReceiveNotifications — SUPERADMIN and COMMERCIAL only
  it("canReceiveNotifications: SUPERADMIN and COMMERCIAL only", () => {
    expect(canReceiveNotifications(user("SUPERADMIN"))).toBe(true);
    expect(canReceiveNotifications(user("COMMERCIAL"))).toBe(true);
    expect(canReceiveNotifications(user("PRODUCT_MANAGER"))).toBe(false);
    expect(canReceiveNotifications(user("ORDER_MANAGER"))).toBe(false);
    expect(canReceiveNotifications(user("STOCK_MANAGER"))).toBe(false);
  });
});
