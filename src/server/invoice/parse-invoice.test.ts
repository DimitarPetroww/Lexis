import { describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import { ReconciliationWarningDetailsSchema } from "@/lib/schemas/invoice-view.schema";
import type {
  ExtractionOutcome,
  InvoiceExtractor,
} from "@/server/ai/extract-invoice";
import { RateProviderError, type RateProvider } from "@/server/fx/frankfurter";
import { createInvoiceParser } from "@/server/invoice/parse-invoice";
import { makeSdkError } from "../../../test/support/fake-anthropic";
import {
  makeExtraction,
  makeFxUnavailableView,
  makeInvoiceView,
  makeRateQuote,
} from "../../../test/support/invoice-fixtures";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const META = { model: "claude-sonnet-5-5", escalated: false, durationMs: 3200 };

function setup(
  outcome: ExtractionOutcome | Error,
  rates: ReturnType<typeof makeRateQuote> | Error = makeRateQuote(),
) {
  const extract = vi.fn<InvoiceExtractor["extract"]>();
  if (outcome instanceof Error) extract.mockRejectedValue(outcome);
  else extract.mockResolvedValue(outcome);

  const getRates = vi.fn<RateProvider["getRates"]>();
  if (rates instanceof Error) getRates.mockRejectedValue(rates);
  else getRates.mockResolvedValue(rates);

  const now = vi
    .fn<() => number>()
    .mockReturnValueOnce(1000)
    .mockReturnValue(4200);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const parser = createInvoiceParser({
    extractor: { extract },
    rateProvider: { getRates },
    clock: { now },
    logger,
  });
  return { parser, extract, getRates, now, logger };
}

const outcomeOf = (
  extraction: Extraction,
  model = "claude-sonnet-5-5",
  escalated = false,
): ExtractionOutcome => ({ extraction, model, escalated });

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the promise to reject");
}

function expectAppErrorCode(error: unknown, code: string) {
  expect(error).toBeInstanceOf(AppError);
  expect(error instanceof AppError ? error.code : null).toBe(code);
}

describe("createInvoiceParser", () => {
  it("happy path → the canonical view with measured duration", async () => {
    const { parser, getRates, extract } = setup(outcomeOf(makeExtraction()));
    const view = await parser.parse(PDF);
    expect(view).toEqual(makeInvoiceView({ meta: META }));
    expect(getRates).toHaveBeenCalledTimes(1);
    expect(getRates).toHaveBeenCalledWith("GBP", ["USD", "EUR"]);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(extract.mock.calls[0]?.[0]).toBe(PDF);
  });

  it("forwards the abort signal to the extractor", async () => {
    const { parser, extract } = setup(outcomeOf(makeExtraction()));
    const controller = new AbortController();
    await parser.parse(PDF, { signal: controller.signal });
    expect(extract.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });

  it("an inferred USD invoice asks for EUR and GBP and keeps the detection", async () => {
    const extraction = makeExtraction({
      currency: {
        code: "USD",
        basis: "inferred",
        evidence: "$ and a US billing address",
      },
    });
    const { parser, getRates } = setup(
      outcomeOf(extraction),
      makeRateQuote({ base: "USD", rates: { EUR: "0.91684", GBP: "0.76596" } }),
    );
    const view = await parser.parse(PDF);
    expect(getRates).toHaveBeenCalledWith("USD", ["EUR", "GBP"]);
    expect(view.sourceCurrency).toBe("USD");
    expect(view.displayCurrencies).toEqual(["USD", "EUR", "GBP"]);
    expect(view.currencyDetection).toEqual({
      basis: "inferred",
      evidence: "$ and a US billing address",
    });
  });

  it("isInvoice false → NOT_AN_INVOICE and no rates are fetched", async () => {
    const { parser, getRates } = setup(
      outcomeOf(makeExtraction({ isInvoice: false })),
    );
    expectAppErrorCode(await rejection(parser.parse(PDF)), "NOT_AN_INVOICE");
    expect(getRates).not.toHaveBeenCalled();
  });

  it("total null → TOTAL_NOT_FOUND and no rates are fetched", async () => {
    const { parser, getRates } = setup(
      outcomeOf(makeExtraction({ total: null })),
    );
    expectAppErrorCode(await rejection(parser.parse(PDF)), "TOTAL_NOT_FOUND");
    expect(getRates).not.toHaveBeenCalled();
  });

  it("currency UNKNOWN → CURRENCY_UNDETECTED (F15) and no rates are fetched", async () => {
    const { parser, getRates } = setup(
      outcomeOf(
        makeExtraction({
          currency: { code: "UNKNOWN", basis: "none", evidence: "" },
        }),
      ),
    );
    expectAppErrorCode(
      await rejection(parser.parse(PDF)),
      "CURRENCY_UNDETECTED",
    );
    expect(getRates).not.toHaveBeenCalled();
  });

  it('JPY → CURRENCY_UNSUPPORTED with details.detected "JPY" (F16)', async () => {
    const { parser, getRates } = setup(
      outcomeOf(
        makeExtraction({
          currency: { code: "JPY", basis: "explicit", evidence: "¥" },
        }),
      ),
    );
    const error = await rejection(parser.parse(PDF));
    expectAppErrorCode(error, "CURRENCY_UNSUPPORTED");
    expect(error instanceof AppError ? error.details : null).toEqual({
      detected: "JPY",
    });
    expect(getRates).not.toHaveBeenCalled();
  });

  it("NOT_AN_INVOICE takes precedence over a currency error and a missing total", async () => {
    const { parser } = setup(
      outcomeOf(
        makeExtraction({
          isInvoice: false,
          total: null,
          currency: { code: "UNKNOWN", basis: "none", evidence: "" },
        }),
      ),
    );
    expectAppErrorCode(await rejection(parser.parse(PDF)), "NOT_AN_INVOICE");
  });

  it("TOTAL_NOT_FOUND takes precedence over a currency error", async () => {
    const { parser } = setup(
      outcomeOf(
        makeExtraction({
          total: null,
          currency: { code: "JPY", basis: "explicit", evidence: "¥" },
        }),
      ),
    );
    expectAppErrorCode(await rejection(parser.parse(PDF)), "TOTAL_NOT_FOUND");
  });

  it.each<[string, Error]>([
    ["RateProviderError(timeout)", new RateProviderError("timeout")],
    ["RateProviderError(http)", new RateProviderError("http")],
    ["a plain Error", new Error("anything")],
  ])(
    "FX failure (%s) degrades to the invoice currency with an FX_UNAVAILABLE warning",
    async (_label, fxError) => {
      const { parser } = setup(outcomeOf(makeExtraction()), fxError);
      const view = await parser.parse(PDF);
      expect(view).toEqual({ ...makeFxUnavailableView(), meta: META });
      expect(view.rates).toBeNull();
      expect(view.displayCurrencies).toEqual(["GBP"]);
      expect(view.warnings).toEqual([{ code: "FX_UNAVAILABLE" }]);
      expect(view.total).toEqual({ GBP: "1498.80" });
    },
  );

  it("a subtotal mismatch → RECONCILIATION_MISMATCH warning with a subtotal issue", async () => {
    const { parser } = setup(
      outcomeOf(makeExtraction({ subtotal: "1249.50", total: "1499.30" })),
    );
    const view = await parser.parse(PDF);
    expect(view.warnings).toHaveLength(1);
    expect(view.warnings[0]?.code).toBe("RECONCILIATION_MISMATCH");
    const details = ReconciliationWarningDetailsSchema.parse(
      view.warnings[0]?.details,
    );
    expect(details.issues[0]?.check).toBe("subtotal");
    expect(details.issues).toHaveLength(1);
  });

  it("an accepted escalated result whose total mismatches → total warning, meta passed through", async () => {
    const { parser } = setup(
      outcomeOf(makeExtraction({ total: "1499.80" }), "claude-opus-5-5", true),
    );
    const view = await parser.parse(PDF);
    expect(view.meta).toEqual({
      model: "claude-opus-5-5",
      escalated: true,
      durationMs: 3200,
    });
    expect(view.warnings.map((w) => w.code)).toEqual([
      "RECONCILIATION_MISMATCH",
    ]);
    const details = ReconciliationWarningDetailsSchema.parse(
      view.warnings[0]?.details,
    );
    expect(details.issues.map((i) => i.check)).toEqual(["total"]);
    expect(view.total.GBP).toBe("1499.80");
  });

  it("both warnings → [RECONCILIATION_MISMATCH, FX_UNAVAILABLE] in that order", async () => {
    const { parser } = setup(
      outcomeOf(makeExtraction({ total: "1499.80" })),
      new RateProviderError("network"),
    );
    const view = await parser.parse(PDF);
    expect(view.warnings.map((w) => w.code)).toEqual([
      "RECONCILIATION_MISMATCH",
      "FX_UNAVAILABLE",
    ]);
  });

  it("a clean invoice has no warnings", async () => {
    const { parser } = setup(outcomeOf(makeExtraction()));
    expect((await parser.parse(PDF)).warnings).toEqual([]);
  });

  it("an extractor AppError (AI_REFUSED) propagates unchanged", async () => {
    const refused = new AppError("AI_REFUSED");
    const { parser, getRates } = setup(refused);
    expect(await rejection(parser.parse(PDF))).toBe(refused);
    expect(getRates).not.toHaveBeenCalled();
  });

  it("an extractor SDK error propagates unchanged", async () => {
    const sdkError = makeSdkError("rateLimit");
    const { parser } = setup(sdkError);
    expect(await rejection(parser.parse(PDF))).toBe(sdkError);
  });

  it("never logs invoice contents", async () => {
    const { parser, logger } = setup(
      outcomeOf(makeExtraction({ total: "1499.80" })),
      new Error("fx down"),
    );
    await parser.parse(PDF);
    const logged = [logger.info, logger.warn, logger.error]
      .flatMap((fn) => fn.mock.calls)
      .map((args: unknown[]) => JSON.stringify(args));
    for (const entry of logged) {
      expect(entry).not.toContain("Consulting");
      expect(entry).not.toContain("VAT Reg GB123456789");
    }
  });
});
