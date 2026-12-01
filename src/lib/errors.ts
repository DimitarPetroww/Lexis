export type ErrorCode =
  | "FILE_MISSING"
  | "FILE_NOT_PDF"
  | "FILE_TOO_LARGE"
  | "PDF_UNREADABLE"
  | "PDF_TOO_MANY_PAGES"
  | "NOT_AN_INVOICE"
  | "TOTAL_NOT_FOUND"
  | "CURRENCY_UNDETECTED"
  | "CURRENCY_UNSUPPORTED"
  | "AI_REFUSED"
  | "AI_INVALID_OUTPUT"
  | "AI_RATE_LIMITED"
  | "AI_UNAVAILABLE"
  | "AI_MISCONFIGURED"
  | "INTERNAL"
  | "NETWORK";

/** Codes the server can return. NETWORK only exists on the client. */
export type ServerErrorCode = Exclude<ErrorCode, "NETWORK">;

export type ErrorDetails = Readonly<Record<string, unknown>>;

const HTTP_STATUS: Readonly<Record<ServerErrorCode, number>> = {
  FILE_MISSING: 400,
  FILE_NOT_PDF: 415,
  FILE_TOO_LARGE: 413,
  PDF_UNREADABLE: 422,
  PDF_TOO_MANY_PAGES: 422,
  NOT_AN_INVOICE: 422,
  TOTAL_NOT_FOUND: 422,
  CURRENCY_UNDETECTED: 422,
  CURRENCY_UNSUPPORTED: 422,
  AI_REFUSED: 422,
  AI_INVALID_OUTPUT: 502,
  AI_RATE_LIMITED: 503,
  AI_UNAVAILABLE: 502,
  AI_MISCONFIGURED: 500,
  INTERNAL: 500,
};

export const ERROR_CODES: readonly ErrorCode[] = [
  "FILE_MISSING",
  "FILE_NOT_PDF",
  "FILE_TOO_LARGE",
  "PDF_UNREADABLE",
  "PDF_TOO_MANY_PAGES",
  "NOT_AN_INVOICE",
  "TOTAL_NOT_FOUND",
  "CURRENCY_UNDETECTED",
  "CURRENCY_UNSUPPORTED",
  "AI_REFUSED",
  "AI_INVALID_OUTPUT",
  "AI_RATE_LIMITED",
  "AI_UNAVAILABLE",
  "AI_MISCONFIGURED",
  "INTERNAL",
  "NETWORK",
];

/**
 * The one error type the app throws. The message is the code itself, so it
 * never carries invoice contents; user-facing copy lives in messages.ts.
 */
export class AppError extends Error {
  override readonly name = "AppError" as const;
  readonly code: ErrorCode;
  readonly details?: ErrorDetails;

  constructor(
    code: ErrorCode,
    details?: ErrorDetails,
    options?: { cause?: unknown },
  ) {
    super(code, options);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

export function toHttpStatus(code: ServerErrorCode): number {
  return HTTP_STATUS[code];
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === "string" &&
    (ERROR_CODES as readonly string[]).includes(value)
  );
}
