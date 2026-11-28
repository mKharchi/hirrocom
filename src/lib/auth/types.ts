export const USER_ROLES = [
  "SUPERADMIN",
  "PRODUCT_MANAGER",
  "ORDER_MANAGER",
  "STOCK_MANAGER",
  "COMMERCIAL",
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export type SafeUser = {
  id: number;
  username: string;
  name: string;
  role: UserRole;
};

export type ManagedUser = SafeUser & {
  isActive: boolean;
  archivedAt: Date | null;
  createdAt: Date;
};

export type UpdateUserResult =
  | { ok: true; user: ManagedUser }
  | { ok: false; reason: "not_found" | "conflict" | "self_action" | "last_superadmin" };

export type DeleteUserResult =
  | { ok: true; mode: "deleted" | "archived"; id: number }
  | { ok: false; reason: "not_found" | "self_action" | "last_superadmin" };

export class AuthenticationError extends Error {
  constructor(message = "Authentification requise") {
    super(message);
  }
}

export class AuthorizationError extends Error {
  constructor(message = "Accès refusé") {
    super(message);
  }
}
