import { formatErrorMessage } from "@/config/messages";
import { uploadConfig } from "@/config/upload.config";
import type { ApiResult } from "@/lib/api-result";
import { fail } from "@/lib/api-result";
import type { ErrorCode, ErrorDetails } from "@/lib/errors";
import {
  ApiResultSchema,
  InvoiceViewSchema,
  type InvoiceView,
} from "@/lib/schemas/invoice-view.schema";

const ResponseSchema = ApiResultSchema(InvoiceViewSchema);

function failure(
  code: ErrorCode,
  details?: ErrorDetails,
): ApiResult<InvoiceView> {
  // The client never trusts server text: copy always comes from messages.ts.
  return fail(code, formatErrorMessage(code, details).description, details);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  );
}

/**
 * POSTs the PDF to the parse endpoint. An AbortError is rethrown (the caller
 * ignores it); any other fetch rejection → NETWORK; a body that isn't a valid
 * envelope → INTERNAL.
 */
export async function postInvoice(
  file: File,
  signal?: AbortSignal,
  fetchImpl?: typeof fetch,
): Promise<ApiResult<InvoiceView>> {
  const body = new FormData();
  body.append(uploadConfig.formField, file, file.name);

  let response: Response;
  try {
    response = await (fetchImpl ?? fetch)(uploadConfig.endpoint, {
      method: "POST",
      body,
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    return failure("NETWORK");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    if (isAbortError(error)) throw error;
    return failure("INTERNAL");
  }

  const parsed = ResponseSchema.safeParse(json);
  if (!parsed.success) return failure("INTERNAL");
  if (parsed.data.ok) return { ok: true, data: parsed.data.data };
  return failure(parsed.data.error.code, parsed.data.error.details);
}
