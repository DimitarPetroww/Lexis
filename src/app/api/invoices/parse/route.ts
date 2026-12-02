import { formatErrorMessage } from "@/config/messages";
import { uploadConfig } from "@/config/upload.config";
import { fail, ok } from "@/lib/api-result";
import { AppError, toHttpStatus } from "@/lib/errors";
import { systemClock } from "@/server/clock";
import { toAppError } from "@/server/errors/to-app-error";
import { consoleLogger, type Logger } from "@/server/log";
import { inspectPdf, validateUpload } from "@/server/pdf/inspect-pdf";
import { getDeps } from "./deps";

export const runtime = "nodejs";
export const maxDuration = 120;

async function readUpload(request: Request): Promise<File> {
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength > uploadConfig.maxRequestBytes) {
    throw new AppError("FILE_TOO_LARGE");
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch (error) {
    throw new AppError("FILE_MISSING", undefined, { cause: error });
  }
  const entry = form.get(uploadConfig.formField);
  if (entry === null || typeof entry === "string") {
    throw new AppError("FILE_MISSING");
  }
  return entry;
}

/**
 * POST /api/invoices/parse (design §9). Every file check (size, type, magic
 * bytes, pdf-lib page count/encryption) runs before getDeps() and before any
 * token is spent. Bytes stay in memory. Errors are mapped in this one place.
 */
export async function POST(request: Request): Promise<Response> {
  const startedAt = systemClock.now();
  let logger: Logger = consoleLogger;
  try {
    const file = await readUpload(request);
    const bytes = new Uint8Array(await file.arrayBuffer());
    validateUpload({
      name: file.name,
      type: file.type,
      size: file.size,
      bytes,
    });
    await inspectPdf(bytes);

    const deps = getDeps();
    logger = deps.logger;
    const view = await deps.parser.parse(bytes, { signal: request.signal });
    logger.info("invoice.parse.ok", {
      status: 200,
      durationMs: systemClock.now() - startedAt,
    });
    return Response.json(ok(view), { status: 200 });
  } catch (error) {
    const appError = toAppError(error);
    const code = appError.code === "NETWORK" ? "INTERNAL" : appError.code;
    const status = toHttpStatus(code);
    // INTERNAL never carries details or the original message.
    const details = code === "INTERNAL" ? undefined : appError.details;
    logger.warn("invoice.parse.error", {
      code,
      status,
      // The class name only (a primitive); never the message.
      errorName: error instanceof Error ? error.name : typeof error,
      durationMs: systemClock.now() - startedAt,
    });
    return Response.json(
      fail(code, formatErrorMessage(code, details).description, details),
      { status },
    );
  }
}
