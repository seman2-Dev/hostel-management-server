import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import { env } from "../config/env";
import { ApiError } from "../utils/http";

const MINUTE = 60_000;

function limiter(limit: number, windowMs: number): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => env.RATE_LIMIT_DISABLED,
    handler: (_req, _res, next) => next(new ApiError(429, "RATE_LIMITED")),
  });
}

/** Counters live in process memory. Behind several instances, plug a shared store (e.g. Redis). */
export const globalLimiter = limiter(env.RATE_LIMIT_GLOBAL_MAX, 15 * MINUTE);
export const loginLimiter = limiter(env.RATE_LIMIT_AUTH_MAX, 15 * MINUTE);
export const registerLimiter = limiter(env.RATE_LIMIT_REGISTER_MAX, 60 * MINUTE);
export const refreshLimiter = limiter(Math.max(env.RATE_LIMIT_AUTH_MAX * 6, 60), 15 * MINUTE);
export const passwordLimiter = limiter(env.RATE_LIMIT_AUTH_MAX, 15 * MINUTE);
export const uploadLimiter = limiter(env.RATE_LIMIT_UPLOAD_MAX, 60 * MINUTE);
