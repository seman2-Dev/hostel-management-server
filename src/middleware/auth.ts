import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ADMIN_ROLES, type Role } from "../config/constants";
import { Resident, User } from "../models";
import { ApiError, asyncHandler } from "../utils/http";
import { verifyAccessToken } from "../utils/tokens";

export const ACCESS_COOKIE = "hms_access";
export const REFRESH_COOKIE = "hms_refresh";
export const CSRF_COOKIE = "hms_csrf";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  residentId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthUser;
      requestId?: string;
    }
  }
}

function extractToken(req: Request): string | null {
  const header = req.header("authorization");
  if (header) {
    const [scheme, token] = header.split(" ");
    if (scheme?.toLowerCase() === "bearer" && token) return token;
    return null;
  }
  const cookie = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  return typeof cookie === "string" && cookie ? cookie : null;
}

/**
 * Resolves the caller from the signed access token and then re-reads the account from the
 * database, so a deactivated user or a changed role takes effect immediately – the role is
 * never taken from the token or from anything the client sends.
 */
async function resolveAuth(req: Request): Promise<AuthUser | null> {
  const token = extractToken(req);
  if (!token) return null;
  const claims = verifyAccessToken(token);
  if (!claims) return null;

  const user = await User.findById(claims.sub).select("name email role active residentId").lean();
  if (!user) return null;
  if (!user.active) throw ApiError.forbidden("ACCOUNT_INACTIVE");
  if (user.role === "RESIDENT" && user.residentId) {
    const resident = await Resident.findById(user.residentId).select("active").lean();
    if (!resident?.active) throw ApiError.forbidden("ACCOUNT_INACTIVE");
  }
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    residentId: user.residentId ? String(user.residentId) : null,
  };
}

/** Requires a valid session (any role). */
export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const auth = await resolveAuth(req);
  if (!auth) throw ApiError.unauthenticated();
  req.auth = auth;
  next();
});

/** Attaches the caller when a valid session exists but never rejects anonymous requests. */
export const optionalAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  try {
    const auth = await resolveAuth(req);
    if (auth) req.auth = auth;
  } catch (err) {
    // A deactivated account is treated as anonymous on public routes.
    if (!(err instanceof ApiError && err.code === "ACCOUNT_INACTIVE")) throw err;
  }
  next();
});

/** Requires a valid session AND one of the given roles. Always checked on the server. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (!req.auth || !roles.includes(req.auth.role)) return next(ApiError.forbidden());
      next();
    });
  };

export const requireAdmin = requireRole(...ADMIN_ROLES);
export const requireOwner = requireRole("OWNER");
export const requireResident = requireRole("RESIDENT");

/** Typed accessor for handlers that sit behind an auth guard. */
export function authOf(req: Request): AuthUser {
  if (!req.auth) throw ApiError.unauthenticated();
  return req.auth;
}
