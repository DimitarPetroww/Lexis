import type { ErrorCode, ErrorDetails } from "@/lib/errors";

export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  details?: ErrorDetails;
}

export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; error: ApiErrorBody };

export function ok<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}

/** Builds the error envelope; the `details` key is omitted when undefined. */
export function fail(
  code: ErrorCode,
  message: string,
  details?: ErrorDetails,
): { ok: false; error: ApiErrorBody } {
  const error: ApiErrorBody =
    details === undefined ? { code, message } : { code, message, details };
  return { ok: false, error };
}
