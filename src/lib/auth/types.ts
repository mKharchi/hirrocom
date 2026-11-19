export type SafeUser = {
  id: number;
  username: string;
  name: string;
  role: "ADMIN" | "COMMERCIAL";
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
