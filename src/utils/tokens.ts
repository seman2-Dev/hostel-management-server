import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { env } from "../config/env";

export interface AccessClaims {
  sub: string;
  typ: "access";
}
export interface RefreshClaims {
  sub: string;
  typ: "refresh";
  /** Unique id of this refresh token (stored hashed server-side for rotation / revocation). */
  jti: string;
  /** Token family: all rotations of one login share it so reuse can revoke the whole chain. */
  fam: string;
}

const ALG = "HS256" as const;
const ISSUER = "hostel-management-api";

export function signAccessToken(userId: string): string {
  const claims: AccessClaims = { sub: userId, typ: "access" };
  return jwt.sign(claims, env.JWT_ACCESS_SECRET, {
    algorithm: ALG,
    issuer: ISSUER,
    expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60,
  });
}

export function signRefreshToken(userId: string, family: string, jti: string = randomUUID()): { token: string; jti: string } {
  const claims: RefreshClaims = { sub: userId, typ: "refresh", jti, fam: family };
  const token = jwt.sign(claims, env.JWT_REFRESH_SECRET, {
    algorithm: ALG,
    issuer: ISSUER,
    expiresIn: env.REFRESH_TOKEN_TTL_DAYS * 24 * 3600,
  });
  return { token, jti };
}

/** Returns the claims or null – never throws, so callers cannot leak why verification failed. */
export function verifyAccessToken(token: string): AccessClaims | null {
  try {
    const p = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALG], issuer: ISSUER }) as JwtPayload;
    if (p.typ !== "access" || typeof p.sub !== "string") return null;
    return { sub: p.sub, typ: "access" };
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): RefreshClaims | null {
  try {
    const p = jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: [ALG], issuer: ISSUER }) as JwtPayload;
    if (p.typ !== "refresh" || typeof p.sub !== "string" || typeof p.jti !== "string" || typeof p.fam !== "string") return null;
    return { sub: p.sub, typ: "refresh", jti: p.jti, fam: p.fam };
  } catch {
    return null;
  }
}

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

export const newCsrfToken = (): string => randomBytes(32).toString("hex");

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
