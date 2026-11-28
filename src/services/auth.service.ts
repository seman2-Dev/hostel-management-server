import { randomUUID } from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import { API_PREFIX } from "../config/constants";
import { env } from "../config/env";
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from "../middleware/auth";
import { RefreshToken, Resident, User } from "../models";
import { ApiError } from "../utils/http";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "../utils/password";
import { toPublicUser, type PublicUser } from "../utils/serialize";
import { newCsrfToken, sha256, signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/tokens";

const REFRESH_PATH = `${API_PREFIX}/auth`;

function baseCookie(): CookieOptions {
  return {
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export interface SessionResult {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
}

interface SessionUser {
  _id: unknown;
  name: string;
  email: string;
  role: "ADMIN" | "RESIDENT";
  active: boolean;
  residentId?: unknown;
  mustChangePassword?: boolean;
}

/** Creates a refresh-token record, sets the three session cookies and returns the access token. */
export async function issueSession(req: Request, res: Response, user: SessionUser, family: string = randomUUID()): Promise<SessionResult> {
  const userId = String(user._id);
  const accessToken = signAccessToken(userId);
  const { token: refresh, jti } = signRefreshToken(userId, family);
  const refreshMs = env.REFRESH_TOKEN_TTL_DAYS * 24 * 3600 * 1000;

  await RefreshToken.create({
    userId,
    jtiHash: sha256(jti),
    family,
    expiresAt: new Date(Date.now() + refreshMs),
    userAgent: (req.header("user-agent") ?? "").slice(0, 200),
  });

  res.cookie(ACCESS_COOKIE, accessToken, { ...baseCookie(), httpOnly: true, path: "/", maxAge: env.ACCESS_TOKEN_TTL_MINUTES * 60_000 });
  res.cookie(REFRESH_COOKIE, refresh, { ...baseCookie(), httpOnly: true, path: REFRESH_PATH, maxAge: refreshMs });
  // Readable by the SPA on purpose: it must echo this value in the X-CSRF-Token header.
  res.cookie(CSRF_COOKIE, newCsrfToken(), { ...baseCookie(), httpOnly: false, path: "/", maxAge: refreshMs });

  return { user: toPublicUser(user), accessToken, expiresIn: env.ACCESS_TOKEN_TTL_MINUTES * 60 };
}

export function clearSessionCookies(res: Response): void {
  const base = baseCookie();
  res.clearCookie(ACCESS_COOKIE, { ...base, httpOnly: true, path: "/" });
  res.clearCookie(REFRESH_COOKIE, { ...base, httpOnly: true, path: REFRESH_PATH });
  res.clearCookie(CSRF_COOKIE, { ...base, httpOnly: false, path: "/" });
}

export function refreshTokenFrom(req: Request, bodyToken?: string): string | null {
  const cookie = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
  return cookie || bodyToken || null;
}

export async function revokeAllSessions(userId: unknown): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

async function residentIsActive(residentId: unknown): Promise<boolean> {
  const r = await Resident.findById(residentId).select("active").lean();
  return Boolean(r?.active);
}

export async function login(req: Request, res: Response, email: string, password: string): Promise<SessionResult> {
  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    await verifyAgainstDummy(password); // same cost as a real check → no timing oracle for valid emails
    throw ApiError.unauthenticated("INVALID_CREDENTIALS");
  }

  if (user.lockUntil && user.lockUntil.getTime() > Date.now()) throw new ApiError(429, "ACCOUNT_LOCKED");

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    const updated = await User.findOneAndUpdate({ _id: user._id }, { $inc: { failedLoginCount: 1 } }, { new: true }).select("failedLoginCount");
    if (updated && updated.failedLoginCount >= env.LOCKOUT_MAX_ATTEMPTS) {
      await User.updateOne({ _id: user._id }, { $set: { lockUntil: new Date(Date.now() + env.LOCKOUT_MINUTES * 60_000), failedLoginCount: 0 } });
    }
    throw ApiError.unauthenticated("INVALID_CREDENTIALS");
  }

  // Only reveal account state once the password is proven correct.
  if (!user.active) throw ApiError.forbidden("ACCOUNT_INACTIVE");
  if (user.role === "RESIDENT" && !(user.residentId && (await residentIsActive(user.residentId)))) throw ApiError.forbidden("ACCOUNT_INACTIVE");

  await User.updateOne({ _id: user._id }, { $set: { failedLoginCount: 0, lockUntil: null, lastLoginAt: new Date() } });
  return issueSession(req, res, user);
}

/**
 * Rotates a refresh token. Every refresh token is single-use; presenting one that was already
 * used means it was stolen or replayed, so the whole token family is revoked.
 */
export async function rotateRefresh(req: Request, res: Response, token: string | null): Promise<SessionResult> {
  const claims = token ? verifyRefreshToken(token) : null;
  if (!claims) throw ApiError.unauthenticated();

  const record = await RefreshToken.findOne({ jtiHash: sha256(claims.jti) });
  if (!record || String(record.userId) !== claims.sub || record.expiresAt.getTime() <= Date.now()) throw ApiError.unauthenticated();

  if (record.revokedAt) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
    throw ApiError.unauthenticated();
  }

  // Atomically consume the token; losing the race means a concurrent replay.
  const consumed = await RefreshToken.findOneAndUpdate({ _id: record._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (!consumed) {
    await RefreshToken.updateMany({ family: record.family, revokedAt: null }, { $set: { revokedAt: new Date() } });
    throw ApiError.unauthenticated();
  }

  const user = await User.findById(claims.sub);
  if (!user || !user.active) throw ApiError.unauthenticated();
  if (user.role === "RESIDENT" && !(user.residentId && (await residentIsActive(user.residentId)))) throw ApiError.forbidden("ACCOUNT_INACTIVE");

  return issueSession(req, res, user, record.family);
}

/** Revokes the presented refresh token's whole family (logout from this login). */
export async function logout(token: string | null): Promise<void> {
  const claims = token ? verifyRefreshToken(token) : null;
  if (!claims) return;
  await RefreshToken.updateMany({ family: claims.fam, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function changePassword(userId: string, current: string, next: string): Promise<void> {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) throw ApiError.unauthenticated();
  if (!(await verifyPassword(current, user.passwordHash))) throw new ApiError(400, "WRONG_PASSWORD");
  user.passwordHash = await hashPassword(next);
  user.mustChangePassword = false;
  await user.save();
  await revokeAllSessions(user._id);
}
