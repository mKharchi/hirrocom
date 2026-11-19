import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/auth/password";

describe("password hashing", () => {
  it("creates an Argon2 hash that verifies only the original password", async () => {
    const passwordHash = await hashPassword("un-mot-de-passe-solide");
    await expect(verifyPassword(passwordHash, "un-mot-de-passe-solide")).resolves.toBe(true);
    await expect(verifyPassword(passwordHash, "mauvais-mot-de-passe")).resolves.toBe(false);
    expect(passwordHash).toContain("$argon2id$");
  });
});
