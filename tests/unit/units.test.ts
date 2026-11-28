import { describe, expect, it } from "vitest";
import { OFFICIAL_ROOM_NUMBERS, ALL_ROOM_NUMBERS } from "../../src/config/constants";
import { parseEnv } from "../../src/config/env";
import { calculateMealCost, purchaseTotal } from "../../src/utils/billing";
import { hhmmToMinutes, isISODate } from "../../src/utils/dates";
import { passwordSchema } from "../../src/utils/password";
import { signAccessToken, verifyAccessToken } from "../../src/utils/tokens";
import { detectFileType } from "../../src/middleware/upload";

describe("official structure", () => {
  it("has 30 rooms with the official numbers", () => {
    expect(ALL_ROOM_NUMBERS).toHaveLength(30);
    expect(OFFICIAL_ROOM_NUMBERS[1]).toEqual([100, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
    expect(OFFICIAL_ROOM_NUMBERS[2][0]).toBe(201);
    expect(OFFICIAL_ROOM_NUMBERS[3][9]).toBe(310);
  });
});
describe("billing & dates", () => {
  it("computes purchase totals with 2dp rounding", () => expect(purchaseTotal(2.5, 33.33)).toBe(83.33));
  it("meal cost, per meal", () => expect(calculateMealCost(10, 4, { billingFormula: "PER_MEAL", mealRate: 55, fixedMonthlyCharge: 300 } as never)).toBe(550));
  it("parses hh:mm and ISO dates", () => {
    expect(hhmmToMinutes("23:00")).toBe(1380);
    expect(isISODate("2026-02-30")).toBe(false);
    expect(isISODate("2026-02-28")).toBe(true);
  });
});
describe("password policy", () => {
  it("rejects weak, accepts strong", () => {
    expect(passwordSchema.safeParse("short1A").success).toBe(false);
    expect(passwordSchema.safeParse("alllowercase1").success).toBe(false);
    expect(passwordSchema.safeParse("Str0ngEnough").success).toBe(true);
  });
});
describe("jwt", () => {
  it("round-trips and rejects tampering", () => {
    const t = signAccessToken("abc");
    expect(verifyAccessToken(t)?.sub).toBe("abc");
    expect(verifyAccessToken(t.slice(0, -3) + "xxx")).toBeNull();
  });
});
describe("upload magic bytes", () => {
  it("detects real images and rejects fakes", () => {
    expect(detectFileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext).toBe("jpg");
    expect(detectFileType(Buffer.from("<?php echo 1; ?>"))).toBeNull();
  });
});
describe("env validation", () => {
  const base = { MONGODB_URI: "mongodb://x/y", JWT_ACCESS_SECRET: "a".repeat(40), JWT_REFRESH_SECRET: "b".repeat(40), FRONTEND_ORIGIN: "https://app.example.com" };
  it("accepts a valid env", () => expect(() => parseEnv({ ...base, NODE_ENV: "production", COOKIE_SECURE: "true" })).not.toThrow());
  it("rejects identical secrets", () => expect(() => parseEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_ACCESS_SECRET })).toThrow());
  it("rejects insecure production cookies", () => expect(() => parseEnv({ ...base, NODE_ENV: "production", COOKIE_SECURE: "false" })).toThrow());
});
