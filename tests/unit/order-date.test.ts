import { describe, expect, it } from "vitest";
import { getAlgiersDayBoundary, isInAlgiersToday } from "@/lib/orders/date";

describe("Africa/Algiers order day boundaries", () => {
  it("uses 23:00 UTC for the start of an Algeria calendar day", () => {
    expect(getAlgiersDayBoundary(new Date("2026-11-29T22:59:59.999Z")).toISOString())
      .toBe("2026-11-28T23:00:00.000Z");
    expect(getAlgiersDayBoundary(new Date("2026-11-29T23:00:00.000Z")).toISOString())
      .toBe("2026-11-29T23:00:00.000Z");
  });

  it("separates today from earlier orders across midnight", () => {
    const now = new Date("2026-11-29T22:30:00.000Z");
    expect(isInAlgiersToday(new Date("2026-11-28T22:59:59.999Z"), now)).toBe(false);
    expect(isInAlgiersToday(new Date("2026-11-29T23:00:00.000Z"), now)).toBe(true);
  });
});
