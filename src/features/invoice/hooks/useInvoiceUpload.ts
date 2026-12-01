import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { postInvoice as defaultPostInvoice } from "@/features/invoice/lib/api-client";
import type { ErrorCode, ErrorDetails } from "@/lib/errors";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";

export type UploadState =
  | { status: "idle" }
  | { status: "processing"; fileName: string; startedAt: number }
  | { status: "success"; fileName: string; view: InvoiceView }
  | { status: "error"; code: ErrorCode; details?: ErrorDetails };

export type UploadAction =
  | { type: "start"; fileName: string; startedAt: number }
  | { type: "success"; view: InvoiceView }
  | { type: "failure"; code: ErrorCode; details?: ErrorDetails }
  | { type: "reset" };

const IDLE: UploadState = { status: "idle" };

/**
 * idle → processing → success | error. "start" works from any state (a new
 * file replaces the current one). "failure" works from any state, so a
 * client-side rejection shows even over a result. "success" only lands while
 * processing; otherwise the state is returned unchanged.
 */
export function invoiceUploadReducer(
  state: UploadState,
  action: UploadAction,
): UploadState {
  switch (action.type) {
    case "start":
      return {
        status: "processing",
        fileName: action.fileName,
        startedAt: action.startedAt,
      };
    case "success":
      return state.status === "processing"
        ? { status: "success", fileName: state.fileName, view: action.view }
        : state;
    case "failure":
      return action.details === undefined
        ? { status: "error", code: action.code }
        : { status: "error", code: action.code, details: action.details };
    case "reset":
      return IDLE;
  }
}

export interface UseInvoiceUploadOptions {
  postInvoice?: typeof defaultPostInvoice;
  now?: () => number;
}

export interface UseInvoiceUpload {
  state: UploadState;
  submit(file: File): void;
  reject(code: ErrorCode, details?: ErrorDetails): void;
  reset(): void;
}

/**
 * Owns the upload state machine and the in-flight request. A new submit,
 * reject, reset or unmount aborts the previous request, and results of an
 * aborted request are dropped.
 */
export function useInvoiceUpload(
  options: UseInvoiceUploadOptions = {},
): UseInvoiceUpload {
  const { postInvoice = defaultPostInvoice, now = Date.now } = options;
  const [state, dispatch] = useReducer(invoiceUploadReducer, IDLE);
  const controllerRef = useRef<AbortController | null>(null);

  const abortInFlight = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  useEffect(() => abortInFlight, [abortInFlight]);

  const submit = useCallback(
    (file: File): void => {
      abortInFlight();
      const controller = new AbortController();
      controllerRef.current = controller;
      dispatch({ type: "start", fileName: file.name, startedAt: now() });

      const run = async () => {
        try {
          const result = await postInvoice(file, controller.signal);
          if (controller.signal.aborted) return;
          dispatch(
            result.ok
              ? { type: "success", view: result.data }
              : {
                  type: "failure",
                  code: result.error.code,
                  details: result.error.details,
                },
          );
        } catch {
          // An aborted request rejects with AbortError: that file was replaced.
          if (controller.signal.aborted) return;
          dispatch({ type: "failure", code: "INTERNAL" });
        } finally {
          if (controllerRef.current === controller)
            controllerRef.current = null;
        }
      };
      void run();
    },
    [abortInFlight, now, postInvoice],
  );

  const reject = useCallback(
    (code: ErrorCode, details?: ErrorDetails): void => {
      abortInFlight();
      dispatch({ type: "failure", code, details });
    },
    [abortInFlight],
  );

  const reset = useCallback((): void => {
    abortInFlight();
    dispatch({ type: "reset" });
  }, [abortInFlight]);

  return useMemo(
    () => ({ state, submit, reject, reset }),
    [state, submit, reject, reset],
  );
}
