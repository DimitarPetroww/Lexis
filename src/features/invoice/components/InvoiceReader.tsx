"use client";

import { messages } from "@/config/messages";
import { useInvoiceUpload } from "@/features/invoice/hooks/useInvoiceUpload";
import { fillTemplate } from "@/lib/template";
import { ErrorAlert } from "./ErrorAlert";
import { InvoiceResults } from "./InvoiceResults";
import { ProcessingState } from "./ProcessingState";
import { UploadDropzone } from "./UploadDropzone";

/**
 * The whole client flow: the dropzone always on top, a persistent polite
 * status region (processing / "invoice read"), then the error or the results.
 */
export function InvoiceReader() {
  const { state, submit, reject } = useInvoiceUpload();

  return (
    <div className="min-w-0">
      <UploadDropzone onFileAccepted={submit} onFileRejected={reject} />

      {/* Always mounted (never display:none) so screen readers track it. */}
      <div role="status" aria-live="polite">
        {state.status === "processing" ? (
          <div className="mt-6">
            <ProcessingState
              key={`${state.startedAt}-${state.fileName}`}
              fileName={state.fileName}
              startedAt={state.startedAt}
            />
          </div>
        ) : null}
        {state.status === "success" ? (
          <p className="sr-only">
            {fillTemplate(messages.results.ready, {
              count: state.view.lineItems.length,
            })}
          </p>
        ) : null}
      </div>

      {state.status === "error" ? (
        <div className="mt-6">
          <ErrorAlert code={state.code} details={state.details} />
        </div>
      ) : null}
      {state.status === "success" ? (
        <div className="mt-6">
          <InvoiceResults view={state.view} />
        </div>
      ) : null}
    </div>
  );
}
