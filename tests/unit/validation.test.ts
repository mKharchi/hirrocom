import { describe, expect, it } from "vitest";
import { createCommercialSchema, loginSchema } from "@/lib/auth/validation";

describe("authentication validation", () => {
  it("normalizes valid usernames", () => {
    const value = loginSchema.parse({ username: "  Sales.Agent  ", password: "any value" });
    expect(value.username).toBe("sales.agent");
  });

  it("rejects invalid account names and short passwords", () => {
    expect(() => createCommercialSchema.parse({ name: "A", username: "not valid", password: "short" })).toThrow();
  });
});
