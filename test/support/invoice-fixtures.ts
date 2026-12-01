import type { Extraction } from "@/lib/schemas/extraction.schema";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import type { RateQuote } from "@/server/fx/frankfurter";
import { ok, type FakeParseResponse } from "./fake-anthropic";

// Plain literals only: the canonical GBP invoice from the plan's
// "Canonical fixture numbers" table. No implementation code is used here.

export function makeExtraction(
  overrides: Partial<Extraction> = {},
): Extraction {
  return {
    isInvoice: true,
    currency: {
      code: "GBP",
      basis: "explicit",
      evidence: "£ symbol and VAT Reg GB123456789",
    },
    lineItems: [
      {
        description: "Consulting, November",
        quantity: "10",
        unitPrice: "120.00",
        amount: "1200.00",
      },
      {
        description: "Hosting",
        quantity: "1",
        unitPrice: "49.00",
        amount: "49.00",
      },
    ],
    subtotal: "1249.00",
    charges: [
      {
        kind: "tax",
        label: "VAT 20%",
        amount: "249.80",
        position: "after_subtotal",
        includedInTotal: true,
      },
    ],
    total: "1498.80",
    ...overrides,
  };
}

/** GBP → X rates used by every fixture. */
export const FIXTURE_RATES: { USD: "1.30554"; EUR: "1.19665" } = {
  USD: "1.30554",
  EUR: "1.19665",
};

export function makeRateQuote(overrides: Partial<RateQuote> = {}): RateQuote {
  return {
    base: "GBP",
    date: "2026-12-01",
    fetchedAt: "2026-12-01T12:00:00.000Z",
    rates: { ...FIXTURE_RATES },
    ...overrides,
  };
}

export function makeInvoiceView(
  overrides: Partial<InvoiceView> = {},
): InvoiceView {
  return {
    sourceCurrency: "GBP",
    currencyDetection: {
      basis: "explicit",
      evidence: "£ symbol and VAT Reg GB123456789",
    },
    displayCurrencies: ["GBP", "USD", "EUR"],
    lineItems: [
      {
        description: "Consulting, November",
        quantity: "10",
        unitPrice: { GBP: "120.00", USD: "156.66", EUR: "143.60" },
        amount: { GBP: "1200.00", USD: "1566.65", EUR: "1435.98" },
      },
      {
        description: "Hosting",
        quantity: "1",
        unitPrice: { GBP: "49.00", USD: "63.97", EUR: "58.64" },
        amount: { GBP: "49.00", USD: "63.97", EUR: "58.64" },
      },
    ],
    subtotal: { GBP: "1249.00", USD: "1630.62", EUR: "1494.62" },
    charges: [
      {
        kind: "tax",
        label: "VAT 20%",
        amount: { GBP: "249.80", USD: "326.12", EUR: "298.92" },
        includedInTotal: true,
      },
    ],
    total: { GBP: "1498.80", USD: "1956.74", EUR: "1793.54" },
    rates: {
      provider: "Frankfurter",
      date: "2026-12-01",
      fetchedAt: "2026-12-01T12:00:00.000Z",
      values: { USD: "1.30554", EUR: "1.19665" },
    },
    warnings: [],
    meta: { model: "claude-sonnet-5-5", escalated: false, durationMs: 4200 },
    ...overrides,
  };
}

/** The canonical invoice as returned when the FX provider failed. */
export function makeFxUnavailableView(): InvoiceView {
  return makeInvoiceView({
    displayCurrencies: ["GBP"],
    lineItems: [
      {
        description: "Consulting, November",
        quantity: "10",
        unitPrice: { GBP: "120.00" },
        amount: { GBP: "1200.00" },
      },
      {
        description: "Hosting",
        quantity: "1",
        unitPrice: { GBP: "49.00" },
        amount: { GBP: "49.00" },
      },
    ],
    subtotal: { GBP: "1249.00" },
    charges: [
      {
        kind: "tax",
        label: "VAT 20%",
        amount: { GBP: "249.80" },
        includedInTotal: true,
      },
    ],
    total: { GBP: "1498.80" },
    rates: null,
    warnings: [{ code: "FX_UNAVAILABLE" }],
  });
}

export function makeExtractionResponse(
  e: Extraction = makeExtraction(),
): FakeParseResponse {
  return ok(e);
}
