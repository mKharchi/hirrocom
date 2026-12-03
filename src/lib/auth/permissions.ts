import { AuthorizationError, type SafeUser, type UserRole } from "./types";

const roleSet = (...roles: UserRole[]) => new Set<UserRole>(roles);

const PRODUCT_READERS = roleSet("SUPERADMIN", "PRODUCT_MANAGER", "ORDER_MANAGER", "COMMERCIAL");
const PRODUCT_MANAGERS = roleSet("SUPERADMIN", "PRODUCT_MANAGER");
const ORDER_CREATORS = roleSet("SUPERADMIN", "ORDER_MANAGER", "COMMERCIAL");
const ORDER_MANAGERS = roleSet("SUPERADMIN", "ORDER_MANAGER", "STOCK_MANAGER");
const ORDER_CANCELLERS = ORDER_MANAGERS;
const EXCHANGE_MANAGERS = roleSet("SUPERADMIN", "ORDER_MANAGER");
const RETURN_RECEIVERS = roleSet("SUPERADMIN", "ORDER_MANAGER", "STOCK_MANAGER");
const BULK_SHIPPERS = ORDER_MANAGERS;
const ALL_ORDERS_READERS = ORDER_MANAGERS;
const ORDER_EXPORTERS = roleSet("SUPERADMIN", "ORDER_MANAGER");
const COMMERCIAL_LOOKUP_ALLOWED = roleSet("SUPERADMIN", "ORDER_MANAGER");
const NOTIFICATION_RECIPIENTS = roleSet("SUPERADMIN", "COMMERCIAL");

export const ROLE_LABELS: Record<UserRole, string> = {
  SUPERADMIN: "Superadmin",
  PRODUCT_MANAGER: "Gestionnaire produits",
  ORDER_MANAGER: "Gestionnaire commandes",
  STOCK_MANAGER: "Gestionnaire stock",
  COMMERCIAL: "Commercial",
};

export function hasRole(user: SafeUser, roles: ReadonlySet<UserRole>) {
  return roles.has(user.role);
}

export function canReadProducts(user: SafeUser) {
  return hasRole(user, PRODUCT_READERS);
}

export function canManageUsers(user: SafeUser) {
  return user.role === "SUPERADMIN";
}

export function canManageProducts(user: SafeUser) {
  return hasRole(user, PRODUCT_MANAGERS);
}

export function canCreateOrder(user: SafeUser) {
  return hasRole(user, ORDER_CREATORS);
}

export function canManageOrders(user: SafeUser) {
  return hasRole(user, ORDER_MANAGERS);
}

export function canReadAllOrders(user: SafeUser) {
  return hasRole(user, ALL_ORDERS_READERS);
}

export function canCancelOrders(user: SafeUser) {
  return hasRole(user, ORDER_CANCELLERS);
}

export function canExchangeOrders(user: SafeUser) {
  return hasRole(user, EXCHANGE_MANAGERS);
}

export function canReceiveReturn(user: SafeUser) {
  return hasRole(user, RETURN_RECEIVERS);
}

export function canBulkShipOrders(user: SafeUser) {
  return hasRole(user, BULK_SHIPPERS);
}

export function canExportOrders(user: SafeUser) {
  return hasRole(user, ORDER_EXPORTERS);
}

export function canLookupCommercials(user: SafeUser) {
  return hasRole(user, COMMERCIAL_LOOKUP_ALLOWED);
}

export function canReceiveNotifications(user: SafeUser) {
  return hasRole(user, NOTIFICATION_RECIPIENTS);
}

export function assertCapability(allowed: boolean, message = "Accès refusé") {
  if (!allowed) throw new AuthorizationError(message);
}

export function homePathFor(role: UserRole) {
  switch (role) {
    case "SUPERADMIN":
      return "/admin/utilisateurs";
    case "PRODUCT_MANAGER":
      return "/admin/produits";
    case "ORDER_MANAGER":
    case "STOCK_MANAGER":
      return "/admin/commandes";
    case "COMMERCIAL":
      return "/commercial";
  }
}
