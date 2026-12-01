import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "@/lib/errors";

/** Lowest HTTP status that counts as a server-side (5xx) failure. */
const SERVER_ERROR_MIN_STATUS = 500;

/**
 * The one place errors become AppErrors (design §9.2). Typed SDK classes are
 * checked most-specific first; messages are never string-matched or exposed.
 * Only route.ts calls this.
 */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const cause = { cause: error };
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.BadRequestError ||
    error instanceof Anthropic.NotFoundError
  ) {
    return new AppError("AI_MISCONFIGURED", undefined, cause);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AppError("AI_RATE_LIMITED", undefined, cause);
  }
  // Includes APIConnectionTimeoutError.
  if (error instanceof Anthropic.APIConnectionError) {
    return new AppError("AI_UNAVAILABLE", undefined, cause);
  }
  if (error instanceof Anthropic.InternalServerError) {
    return new AppError("AI_UNAVAILABLE", undefined, cause);
  }
  if (error instanceof Anthropic.APIError) {
    const { status } = error;
    const code =
      status === undefined || status >= SERVER_ERROR_MIN_STATUS
        ? "AI_UNAVAILABLE"
        : "AI_MISCONFIGURED";
    return new AppError(code, undefined, cause);
  }
  return new AppError("INTERNAL", undefined, cause);
}
