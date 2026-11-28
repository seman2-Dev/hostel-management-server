import type { NextFunction, Request, RequestHandler, Response } from "express";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVALID_CREDENTIALS"
  | "ACCOUNT_LOCKED"
  | "ACCOUNT_INACTIVE"
  | "EMAIL_TAKEN"
  | "STUDENT_ID_TAKEN"
  | "BED_OCCUPIED"
  | "BED_NOT_FOUND"
  | "BED_UNASSIGNED"
  | "RESIDENT_NOT_FOUND"
  | "NO_RESIDENT_PROFILE"
  | "NO_BED_ASSIGNED"
  | "DEADLINE_PASSED"
  | "ALREADY_RATED"
  | "MENU_NOT_FOUND"
  | "MENU_EXISTS"
  | "RATING_NOT_ALLOWED"
  | "WRONG_PASSWORD"
  | "RATE_LIMITED"
  | "CSRF_INVALID"
  | "UPLOAD_INVALID"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_ID"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    public readonly details?: unknown,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "ApiError";
  }

  static badRequest(code: ErrorCode = "VALIDATION_ERROR", details?: unknown) {
    return new ApiError(400, code, details);
  }
  static unauthenticated(code: ErrorCode = "UNAUTHENTICATED") {
    return new ApiError(401, code);
  }
  static forbidden(code: ErrorCode = "FORBIDDEN") {
    return new ApiError(403, code);
  }
  static notFound(code: ErrorCode = "NOT_FOUND") {
    return new ApiError(404, code);
  }
  static conflict(code: ErrorCode = "CONFLICT") {
    return new ApiError(409, code);
  }
}

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/** Forwards rejected promises to the error middleware (Express 4 does not do this itself). */
export const asyncHandler =
  (fn: AsyncHandler): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };
