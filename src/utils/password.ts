import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { env } from "../config/env";

/** At least 8 characters with upper-case, lower-case and a digit; capped to bcrypt's 72-byte limit. */
export const passwordSchema = z
  .string()
  .min(8, "at least 8 characters")
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "at most 72 bytes")
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), "must contain upper-case, lower-case and a digit");

export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, env.BCRYPT_ROUNDS);

export const verifyPassword = (plain: string, hash: string): Promise<boolean> => bcrypt.compare(plain, hash);

/** Burned when the account does not exist so response time does not reveal valid emails. */
let dummyHash: Promise<string> | undefined;
export const verifyAgainstDummy = async (plain: string): Promise<false> => {
  dummyHash ??= bcrypt.hash("dummy-password-for-timing", env.BCRYPT_ROUNDS);
  await bcrypt.compare(plain, await dummyHash);
  return false;
};

/** Random temporary password that satisfies the policy (no look-alike characters). */
export function generateTemporaryPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const all = upper + lower + digits;
  const pick = (set: string) => set[randomInt(set.length)] as string;
  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join("");
}
