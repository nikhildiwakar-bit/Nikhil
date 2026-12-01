import { Prisma } from "@prisma/client";
import { ZodError, z } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "BAD_REQUEST"
  | "CONFIG_ERROR"
  | "INTERNAL_ERROR";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  BAD_REQUEST: 400,
  CONFIG_ERROR: 500,
  INTERNAL_ERROR: 500,
};

/** Expected, user-safe error. Anything else is logged and reported as INTERNAL_ERROR. */
export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public fieldErrors?: Record<string, string[] | undefined>,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
  get status() {
    return STATUS[this.code];
  }
}

export const notFound = (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`);
export const forbidden = (msg = "You don't have permission to do that") =>
  new AppError("FORBIDDEN", msg);
export const unauthenticated = () => new AppError("UNAUTHENTICATED", "Please sign in");

const FIELD_LABELS: Record<string, string> = {
  jerseyNumber: "jersey number",
  email: "e-mail",
  name: "name",
};

/** Normalise any thrown value into an AppError. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    return new AppError(
      "VALIDATION_ERROR",
      "Please check the highlighted fields",
      z.flattenError(err).fieldErrors as Record<string, string[]>,
    );
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = (err.meta?.target as string[] | string | undefined) ?? [];
      const fields = Array.isArray(target) ? target : [target];
      const field = fields.find((f) => !["teamId"].includes(f)) ?? "value";
      const label = FIELD_LABELS[field] ?? field.replace(/([A-Z])/g, " $1").toLowerCase();
      return new AppError("CONFLICT", `That ${label} is already in use`, {
        [field]: ["Already in use"],
      });
    }
    if (err.code === "P2025") return notFound();
    if (err.code === "P2003")
      return new AppError("BAD_REQUEST", "A referenced record does not exist");
  }
  if (
    err instanceof Prisma.PrismaClientUnknownRequestError &&
    /check constraint/i.test(err.message)
  ) {
    return new AppError("VALIDATION_ERROR", "A value is out of the allowed range");
  }
  console.error("[unhandled]", err);
  return new AppError("INTERNAL_ERROR", "Something went wrong. Please try again.");
}
