import { describe, expect, it, vi } from "vitest";
import { formatErrorMessage } from "@/config/messages";
import { postInvoice } from "@/features/invoice/lib/api-client";
import { makeInvoiceView } from "../../../../test/support/invoice-fixtures";

const file = () =>
  new File([new Uint8Array([37, 80, 68, 70, 45])], "invoice.pdf", {
    type: "application/pdf",
  });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function fakeFetch(impl: () => Promise<Response>) {
  return vi.fn<typeof fetch>(impl);
}

describe("postInvoice", () => {
  it("POSTs FormData with the file under the 'file' field to the parse endpoint, passing the signal", async () => {
    const fetchImpl = fakeFetch(async () =>
      json({ ok: true, data: makeInvoiceView() }),
    );
    const upload = file();
    const controller = new AbortController();

    await postInvoice(upload, controller.signal, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("/api/invoices/parse");
    expect(init?.method).toBe("POST");
    expect(init?.signal).toBe(controller.signal);
    expect(init?.body).toBeInstanceOf(FormData);
    const sent = init?.body instanceof FormData ? init.body.get("file") : null;
    expect(sent).toBeInstanceOf(File);
    expect(sent instanceof File ? sent.name : null).toBe("invoice.pdf");
    expect(sent instanceof File ? sent.size : null).toBe(upload.size);
  });

  it("a 200 envelope → { ok: true, data } equal to the view", async () => {
    const view = makeInvoiceView();
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(async () => json({ ok: true, data: view })),
    );
    expect(result).toEqual({ ok: true, data: view });
  });

  it("a 422 CURRENCY_UNSUPPORTED envelope → ok false, code and details kept, message from messages.ts", async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(async () =>
        json(
          {
            ok: false,
            error: {
              code: "CURRENCY_UNSUPPORTED",
              message: "server text",
              details: { detected: "JPY" },
            },
          },
          422,
        ),
      ),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("CURRENCY_UNSUPPORTED");
    expect(result.error.details?.detected).toBe("JPY");
    expect(result.error.message).toBe(
      formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" })
        .description,
    );
    expect(result.error.message).not.toBe("server text");
  });

  it.each([
    "CURRENCY_UNDETECTED",
    "FILE_TOO_LARGE",
    "AI_RATE_LIMITED",
  ] as const)(
    "a %s envelope keeps its code and uses the local copy",
    async (code) => {
      const result = await postInvoice(
        file(),
        undefined,
        fakeFetch(async () =>
          json({ ok: false, error: { code, message: "server text" } }, 422),
        ),
      );
      expect(result).toEqual({
        ok: false,
        error: expect.objectContaining({
          code,
          message: formatErrorMessage(code).description,
        }),
      });
    },
  );

  it("fetch rejecting with a TypeError (offline) → NETWORK", async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("NETWORK");
    expect(result.error.message).toBe(
      formatErrorMessage("NETWORK").description,
    );
  });

  it("rethrows an AbortError", async () => {
    const abort = new DOMException("The operation was aborted.", "AbortError");
    await expect(
      postInvoice(
        file(),
        new AbortController().signal,
        fakeFetch(() => Promise.reject(abort)),
      ),
    ).rejects.toBe(abort);
  });

  it("a non-JSON body → INTERNAL", async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(
        async () =>
          new Response("<html>502 Bad Gateway</html>", { status: 502 }),
      ),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("INTERNAL");
    expect(result.error.message).toBe(
      formatErrorMessage("INTERNAL").description,
    );
  });

  it('an envelope with an unknown code "WAT" → INTERNAL', async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(async () =>
        json({ ok: false, error: { code: "WAT", message: "?" } }, 500),
      ),
    );
    expect(result.ok ? null : result.error.code).toBe("INTERNAL");
  });

  it("a 200 with an invalid view shape → INTERNAL", async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(async () =>
        json({
          ok: true,
          data: { ...makeInvoiceView(), sourceCurrency: "JPY" },
        }),
      ),
    );
    expect(result.ok ? null : result.error.code).toBe("INTERNAL");
  });

  it("a JSON body that is not an envelope → INTERNAL", async () => {
    const result = await postInvoice(
      file(),
      undefined,
      fakeFetch(async () => json({ hello: "world" })),
    );
    expect(result.ok ? null : result.error.code).toBe("INTERNAL");
  });

  it("uses the global fetch when no fetchImpl is given", async () => {
    const globalFetch = fakeFetch(async () =>
      json({ ok: true, data: makeInvoiceView() }),
    );
    vi.stubGlobal("fetch", globalFetch);
    try {
      const result = await postInvoice(file());
      expect(result.ok).toBe(true);
      expect(globalFetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
