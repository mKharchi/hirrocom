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
