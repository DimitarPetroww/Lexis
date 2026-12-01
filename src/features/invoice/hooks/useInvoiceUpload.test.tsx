import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  invoiceUploadReducer,
  useInvoiceUpload,
  type UploadState,
  type UseInvoiceUploadOptions,
} from "@/features/invoice/hooks/useInvoiceUpload";
import type { ApiResult } from "@/lib/api-result";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { makeInvoiceView } from "../../../../test/support/invoice-fixtures";

type PostInvoice = NonNullable<UseInvoiceUploadOptions["postInvoice"]>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const pdf = (name: string) =>
  new File([new Uint8Array([37, 80, 68, 70, 45])], name, {
    type: "application/pdf",
  });

const viewA = makeInvoiceView({
  meta: { model: "claude-sonnet-5-5", escalated: false, durationMs: 1 },
});
const viewB = makeInvoiceView({
  meta: { model: "claude-opus-5-5", escalated: true, durationMs: 2 },
});

function setup() {
  const pending: Array<ReturnType<typeof deferred<ApiResult<InvoiceView>>>> =
    [];
  const postInvoice = vi.fn<PostInvoice>(() => {
    const d = deferred<ApiResult<InvoiceView>>();
    pending.push(d);
    return d.promise;
  });
  const now = vi.fn(() => 1_000);
  const hook = renderHook(() => useInvoiceUpload({ postInvoice, now }));
  const signalOf = (call: number) => postInvoice.mock.calls[call]?.[1];
  return { hook, postInvoice, now, pending, signalOf };
}

describe("invoiceUploadReducer", () => {
  const idle: UploadState = { status: "idle" };
  const processing: UploadState = {
    status: "processing",
    fileName: "a.pdf",
    startedAt: 5,
  };

  it("idle → start → processing", () => {
    expect(
      invoiceUploadReducer(idle, {
        type: "start",
        fileName: "a.pdf",
        startedAt: 5,
      }),
    ).toEqual(processing);
  });

  it("start while processing replaces the in-flight file", () => {
    expect(
      invoiceUploadReducer(processing, {
        type: "start",
        fileName: "b.pdf",
        startedAt: 9,
      }),
    ).toEqual({
      status: "processing",
      fileName: "b.pdf",
      startedAt: 9,
    });
  });

  it("processing → success keeps the file name and stores the view", () => {
    expect(
      invoiceUploadReducer(processing, { type: "success", view: viewA }),
    ).toEqual({
      status: "success",
      fileName: "a.pdf",
      view: viewA,
    });
  });

  it("processing → failure stores code and details", () => {
    expect(
      invoiceUploadReducer(processing, {
        type: "failure",
        code: "CURRENCY_UNSUPPORTED",
        details: { detected: "JPY" },
      }),
    ).toEqual({
      status: "error",
      code: "CURRENCY_UNSUPPORTED",
      details: { detected: "JPY" },
    });
  });

  it("success while idle is ignored", () => {
    expect(invoiceUploadReducer(idle, { type: "success", view: viewA })).toBe(
      idle,
    );
  });

  it("success while already showing a result or an error is ignored", () => {
    const success: UploadState = {
      status: "success",
      fileName: "a.pdf",
      view: viewA,
    };
    const error: UploadState = { status: "error", code: "NETWORK" };
    expect(
      invoiceUploadReducer(success, { type: "success", view: viewB }),
    ).toBe(success);
    expect(invoiceUploadReducer(error, { type: "success", view: viewB })).toBe(
      error,
    );
  });

  it("reset → idle from any state", () => {
    const states: UploadState[] = [
      idle,
      processing,
      { status: "success", fileName: "a.pdf", view: viewA },
      { status: "error", code: "INTERNAL" },
    ];
    for (const state of states) {
      expect(invoiceUploadReducer(state, { type: "reset" })).toEqual({
        status: "idle",
      });
    }
  });
});

describe("useInvoiceUpload", () => {
  it("starts idle", () => {
    const { hook } = setup();
    expect(hook.result.current.state).toEqual({ status: "idle" });
  });

  it("submit(file) → processing with fileName and startedAt = now(), then success with the view", async () => {
    const { hook, postInvoice, pending, now } = setup();
    const file = pdf("invoice.pdf");

    act(() => hook.result.current.submit(file));

    expect(hook.result.current.state).toEqual({
      status: "processing",
      fileName: "invoice.pdf",
      startedAt: 1_000,
    });
    expect(now).toHaveBeenCalled();
    expect(postInvoice).toHaveBeenCalledTimes(1);
    expect(postInvoice.mock.calls[0]?.[0]).toBe(file);
    expect(postInvoice.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);

    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });

    expect(hook.result.current.state).toEqual({
      status: "success",
      fileName: "invoice.pdf",
      view: viewA,
    });
  });

  it("an ok:false result → error state with code and details", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("jpy.pdf")));
    await act(async () => {
      pending[0]?.resolve({
        ok: false,
        error: {
          code: "CURRENCY_UNSUPPORTED",
          message: "m",
          details: { detected: "JPY" },
        },
      });
    });
    expect(hook.result.current.state).toEqual({
      status: "error",
      code: "CURRENCY_UNSUPPORTED",
      details: { detected: "JPY" },
    });
  });

  it("a NETWORK result → error state NETWORK", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    await act(async () => {
      pending[0]?.resolve({
        ok: false,
        error: { code: "NETWORK", message: "offline" },
      });
    });
    expect(hook.result.current.state).toMatchObject({
      status: "error",
      code: "NETWORK",
    });
  });

  it("a new file aborts the previous request; the late first result is ignored; the second wins", async () => {
    const { hook, pending, signalOf } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    act(() => hook.result.current.submit(pdf("b.pdf")));

    expect(signalOf(0)?.aborted).toBe(true);
    expect(signalOf(1)?.aborted).toBe(false);
    expect(hook.result.current.state).toMatchObject({
      status: "processing",
      fileName: "b.pdf",
    });

    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });
    expect(hook.result.current.state).toMatchObject({
      status: "processing",
      fileName: "b.pdf",
    });

    await act(async () => {
      pending[1]?.resolve({ ok: true, data: viewB });
    });
    expect(hook.result.current.state).toEqual({
      status: "success",
      fileName: "b.pdf",
      view: viewB,
    });
  });

  it("a late error from an aborted request is ignored too", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    act(() => hook.result.current.submit(pdf("b.pdf")));
    await act(async () => {
      pending[0]?.resolve({
        ok: false,
        error: { code: "INTERNAL", message: "x" },
      });
    });
    expect(hook.result.current.state).toMatchObject({
      status: "processing",
      fileName: "b.pdf",
    });
  });

  it("postInvoice rejecting with AbortError after the abort does not dispatch an error", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    act(() => hook.result.current.submit(pdf("b.pdf")));
    await act(async () => {
      pending[0]?.reject(
        new DOMException("The operation was aborted.", "AbortError"),
      );
    });
    expect(hook.result.current.state).toMatchObject({
      status: "processing",
      fileName: "b.pdf",
    });
  });

  it("reject(code) while processing aborts the in-flight request and shows the error", async () => {
    const { hook, pending, signalOf } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    act(() => hook.result.current.reject("FILE_NOT_PDF"));

    expect(signalOf(0)?.aborted).toBe(true);
    expect(hook.result.current.state).toEqual({
      status: "error",
      code: "FILE_NOT_PDF",
    });

    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });
    expect(hook.result.current.state).toEqual({
      status: "error",
      code: "FILE_NOT_PDF",
    });
  });

  it("reject(code) while idle shows the error without any request", () => {
    const { hook, postInvoice } = setup();
    act(() => hook.result.current.reject("FILE_TOO_LARGE"));
    expect(hook.result.current.state).toMatchObject({
      status: "error",
      code: "FILE_TOO_LARGE",
    });
    expect(postInvoice).not.toHaveBeenCalled();
  });

  it("reject(code) after a success replaces the result with the error", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });
    act(() => hook.result.current.reject("FILE_NOT_PDF"));
    expect(hook.result.current.state).toMatchObject({
      status: "error",
      code: "FILE_NOT_PDF",
    });
  });

  it("submit after an error starts a fresh request", async () => {
    const { hook, pending, postInvoice } = setup();
    act(() => hook.result.current.reject("FILE_NOT_PDF"));
    act(() => hook.result.current.submit(pdf("ok.pdf")));
    expect(hook.result.current.state).toMatchObject({
      status: "processing",
      fileName: "ok.pdf",
    });
    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });
    expect(hook.result.current.state).toMatchObject({
      status: "success",
      fileName: "ok.pdf",
    });
    expect(postInvoice).toHaveBeenCalledTimes(1);
  });

  it("reset() returns to idle", async () => {
    const { hook, pending } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    await act(async () => {
      pending[0]?.resolve({ ok: true, data: viewA });
    });
    act(() => hook.result.current.reset());
    expect(hook.result.current.state).toEqual({ status: "idle" });
  });

  it("unmount aborts the in-flight request", () => {
    const { hook, signalOf } = setup();
    act(() => hook.result.current.submit(pdf("a.pdf")));
    expect(signalOf(0)?.aborted).toBe(false);
    hook.unmount();
    expect(signalOf(0)?.aborted).toBe(true);
  });
});
