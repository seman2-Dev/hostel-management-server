import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

/** Adds a request id (returned as X-Request-Id) and logs one line per request without bodies or secrets. */
export function requestContext(req: Request, res: Response, next: NextFunction): void {
  req.requestId = randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  if (env.LOG_REQUESTS && env.NODE_ENV !== "test") {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      // req.path excludes the query string, which could carry sensitive filters.
      console.log(`${req.requestId} ${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${ms.toFixed(1)}ms${req.auth ? ` user=${req.auth.id}` : ""}`);
    });
  }
  next();
}
