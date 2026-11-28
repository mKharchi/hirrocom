import { describe, expect, it } from "vitest";
import { USER_ROLES } from "@/lib/auth/types";
import {
  createCommercialSchema,
  createUserSchema,
  loginSchema,
  updateUserSchema,
} from "@/lib/auth/validation";

describe("authentication validation", () => {
  it("normalizes valid usernames", () => {
    const value = loginSchema.parse({ username: "  Sales.Agent  ", password: "any value" });
    expect(value.username).toBe("sales.agent");
  });

  it("rejects invalid account names and short passwords", () => {
    expect(() =>
      createCommercialSchema.parse({ name: "A", username: "not valid", password: "short" })
    ).toThrow();
  });

  it("accepts all 5 user roles in createUserSchema and rejects unknown roles", () => {
    for (const role of USER_ROLES) {
      const parsed = createUserSchema.parse({
        name: "Utilisateur Test",
        username: `user.${role.toLowerCase()}`,
        password: "un-mot-de-passe-solide",
        role,
      });
      expect(parsed.role).toBe(role);
    }

    expect(() =>
      createUserSchema.parse({
        name: "Utilisateur Test",
        username: "user.unknown",
        password: "un-mot-de-passe-solide",
        role: "ADMIN",
      })
    ).toThrow();
  });

  it("validates partial updateUserSchema payloads and optional blank passwords", () => {
    const partial = updateUserSchema.parse({
      name: "  Nouveau Nom  ",
      username: "  New.User  ",
      role: "ORDER_MANAGER",
      password: "",
    });

    expect(partial).toEqual({
      name: "Nouveau Nom",
      username: "new.user",
      role: "ORDER_MANAGER",
      password: undefined,
    });

    const passwordReset = updateUserSchema.parse({
      password: "un-nouveau-mot-de-passe",
    });
    expect(passwordReset.password).toBe("un-nouveau-mot-de-passe");

    expect(() => updateUserSchema.parse({ password: "court" })).toThrow();
    expect(() => updateUserSchema.parse({})).toThrow();
    expect(() => updateUserSchema.parse({ password: "" })).toThrow();
  });
});
