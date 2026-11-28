import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/http";
import { safeEqual } from "../utils/tokens";
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from "./auth";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for cookie-based sessions (defence in depth on top of SameSite cookies):
 *  1. If the browser sends an Origin header it must be one of FRONTEND_ORIGIN.
 *  2. Requests authenticated by an `Authorization: Bearer` header are not cookie-borne, so they
 *     are not CSRF-able and skip the token check.
 *  3. Otherwise, when a session cookie is present, the `X-CSRF-Token` header must equal the
 *     readable `hms_csrf` cookie (double-submit). A cross-site page cannot read that cookie.
 */
export function csrfProtect(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.header("origin");
  if (origin && !env.origins.includes(origin.replace(/\/$/, ""))) return next(new ApiError(403, "CSRF_INVALID"));

  if (req.header("authorization")?.toLowerCase().startsWith("bearer ")) return next();

  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  const hasSession = Boolean(cookies[ACCESS_COOKIE] || cookies[REFRESH_COOKIE]);
  if (!hasSession) return next();

  const cookieToken = cookies[CSRF_COOKIE];
  const headerToken = req.header("x-csrf-token");
  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) return next(new ApiError(403, "CSRF_INVALID"));
  next();
}
