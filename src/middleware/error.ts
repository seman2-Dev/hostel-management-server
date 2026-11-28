import type { ErrorRequestHandler, RequestHandler } from "express";
import { Error as MongooseError, mongo } from "mongoose";
import { MulterError } from "multer";
import { ZodError } from "zod";
import { ApiError, type ErrorCode } from "../utils/http";
import { localeOf, messageFor } from "../utils/i18n";

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(new ApiError(404, "NOT_FOUND"));

/** Which unique index was violated → friendly error code. */
function duplicateCode(err: mongo.MongoServerError): ErrorCode {
  const keys = Object.keys((err.keyPattern as Record<string, unknown> | undefined) ?? {});
  if (keys.includes("email")) return "EMAIL_TAKEN";
  if (keys.includes("studentId")) return "STUDENT_ID_TAKEN";
  if (keys.includes("mealType")) return "ALREADY_RATED";
  if (keys.includes("bedId") || keys.includes("residentId")) return "BED_OCCUPIED";
  if (keys.includes("date") && keys.length === 1) return "MENU_EXISTS";
  return "CONFLICT";
}

interface Mapped {
  status: number;
  code: ErrorCode;
  details?: unknown;
}

function mapError(err: unknown): Mapped {
  if (err instanceof ApiError) return { status: err.status, code: err.code, details: err.details };
  if (err instanceof ZodError) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      details: err.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    };
  }
  if (err instanceof MongooseError.ValidationError) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      details: Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),
    };
  }
  if (err instanceof MongooseError.CastError) return { status: 400, code: "INVALID_ID" };
  if (err instanceof mongo.MongoServerError && err.code === 11000) return { status: 409, code: duplicateCode(err) };
  if (err instanceof MulterError) {
    return err.code === "LIMIT_FILE_SIZE" ? { status: 413, code: "PAYLOAD_TOO_LARGE" } : { status: 400, code: "UPLOAD_INVALID" };
  }
  const e = err as { type?: string; status?: number } | null;
  if (e?.type === "entity.too.large") return { status: 413, code: "PAYLOAD_TOO_LARGE" };
  if (e?.type === "entity.parse.failed" || e?.type === "encoding.unsupported") return { status: 400, code: "VALIDATION_ERROR" };
  return { status: 500, code: "INTERNAL_ERROR" };
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const mapped = mapError(err);
  if (mapped.status >= 500) {
    // Log the cause server-side only; the client gets a generic message (no stack, no internals).
    console.error(`[error] ${req.requestId ?? "-"} ${req.method} ${req.path}`, err);
  }
  if (res.headersSent) return;
  res.status(mapped.status).json({
    error: {
      code: mapped.code,
      message: messageFor(mapped.code, localeOf(req)),
      ...(mapped.details !== undefined ? { details: mapped.details } : {}),
      requestId: req.requestId,
    },
  });
};
