import { describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import {
  InvoiceViewSchema,
  type InvoiceView,
} from "@/lib/schemas/invoice-view.schema";
import type { ResolvedCurrency } from "@/server/invoice/resolve-currency";
import { buildInvoiceView } from "@/server/invoice/build-invoice-view";
import {
  FIXTURE_RATES,
  makeExtraction,
  makeInvoiceView,
  makeRateQuote,
} from "../../../test/support/invoice-fixtures";

const GBP_EXPLICIT: ResolvedCurrency = {
  code: "GBP",
  basis: "explicit",
  evidence: "£ symbol and VAT Reg GB123456789",
};

const META: InvoiceView["meta"] = {
  model: "claude-sonnet-5-5",
  escalated: false,
  durationMs: 4200,
};

const build = (
  overrides: {
    extraction?: Extraction;
    currency?: ResolvedCurrency;
    rates?: ReturnType<typeof makeRateQuote> | null;
    warnings?: InvoiceView["warnings"];
    meta?: InvoiceView["meta"];
  } = {},
) =>
  buildInvoiceView({
    extraction: overrides.extraction ?? makeExtraction(),
    currency: overrides.currency ?? GBP_EXPLICIT,
    rates: overrides.rates === undefined ? makeRateQuote() : overrides.rates,
    warnings: overrides.warnings ?? [],
    meta: overrides.meta ?? META,
  });

describe("buildInvoiceView", () => {
  it("builds the canonical view exactly", () => {
    const meta = {
      model: "claude-opus-5-5",
      escalated: true,
      durationMs: 1234,
    };
    expect(build({ meta })).toEqual(makeInvoiceView({ meta }));
  });

  it("produces a view that satisfies InvoiceViewSchema", () => {
    expect(InvoiceViewSchema.safeParse(build()).success).toBe(true);
  });

  it("copies source strings verbatim (no re-rounding, no reformatting)", () => {
    const extraction = makeExtraction({
      lineItems: [
        {
          description: "Screws",
          quantity: "1000",
          unitPrice: "0.125",
          amount: "125.0",
        },
      ],
      subtotal: "125.0",
      charges: [],
      total: "125.0",
    });
    const view = build({ extraction });
    expect(view.lineItems[0]?.unitPrice?.GBP).toBe("0.125");
    expect(view.lineItems[0]?.amount.GBP).toBe("125.0");
    expect(view.lineItems[0]?.quantity).toBe("1000");
    expect(view.total.GBP).toBe("125.0");
    // Converted values are rounded half-up to 2 dp.
    expect(view.lineItems[0]?.unitPrice?.USD).toBe("0.16");
    expect(view.lineItems[0]?.unitPrice?.EUR).toBe("0.15");
  });

  it("orders displayCurrencies source first, then display order", () => {
    expect(build().displayCurrencies).toEqual(["GBP", "USD", "EUR"]);
    const usd = build({
      currency: {
        code: "USD",
        basis: "inferred",
        evidence: "$ and US address",
      },
      rates: makeRateQuote({
        base: "USD",
        rates: { EUR: "0.91684", GBP: "0.76596" },
      }),
    });
    expect(usd.displayCurrencies).toEqual(["USD", "EUR", "GBP"]);
    expect(usd.sourceCurrency).toBe("USD");
    expect(usd.currencyDetection).toEqual({
      basis: "inferred",
      evidence: "$ and US address",
    });
    // 1200.00 × 0.91684 = 1100.208 → 1100.21 ; × 0.76596 = 919.152 → 919.15
    expect(usd.lineItems[0]?.amount).toEqual({
      USD: "1200.00",
      EUR: "1100.21",
      GBP: "919.15",
    });
  });

  it("EUR source → [EUR, USD, GBP]", () => {
    const eur = build({
      currency: { code: "EUR", basis: "explicit", evidence: "€" },
      rates: makeRateQuote({
        base: "EUR",
        rates: { USD: "1.09", GBP: "0.835" },
      }),
    });
    expect(eur.displayCurrencies).toEqual(["EUR", "USD", "GBP"]);
  });

  it("rates null → only source keys everywhere, displayCurrencies [source], view.rates null", () => {
    const view = build({ rates: null });
    expect(view.displayCurrencies).toEqual(["GBP"]);
    expect(view.rates).toBeNull();
    const moneys = [
      ...view.lineItems.flatMap((l) =>
        l.unitPrice ? [l.amount, l.unitPrice] : [l.amount],
      ),
      ...view.charges.map((c) => c.amount),
      view.total,
      ...(view.subtotal ? [view.subtotal] : []),
    ];
    expect(moneys.length).toBeGreaterThan(0);
    for (const money of moneys) {
      expect(Object.keys(money)).toEqual(["GBP"]);
    }
    expect(view.total).toEqual({ GBP: "1498.80" });
  });

  it("only converts into currencies whose rate exists", () => {
    const view = build({
      rates: makeRateQuote({ rates: { USD: FIXTURE_RATES.USD } }),
    });
    expect(view.total).toEqual({ GBP: "1498.80", USD: "1956.74" });
  });

  it("keeps unitPrice null and quantity null", () => {
    const extraction = makeExtraction({
      lineItems: [
        {
          description: "Flat fee",
          quantity: null,
          unitPrice: null,
          amount: "1249.00",
        },
      ],
    });
    const view = build({ extraction });
    expect(view.lineItems[0]?.unitPrice).toBeNull();
    expect(view.lineItems[0]?.quantity).toBeNull();
    expect(view.lineItems[0]?.amount).toEqual({
      GBP: "1249.00",
      USD: "1630.62",
      EUR: "1494.62",
    });
  });

  it("keeps subtotal null when none was printed", () => {
    expect(
      build({ extraction: makeExtraction({ subtotal: null }) }).subtotal,
    ).toBeNull();
  });

  it("keeps an includedInTotal: false charge with its flag, and drops position", () => {
    const extraction = makeExtraction({
      charges: [
        {
          kind: "tax",
          label: "VAT included",
          amount: "20.00",
          position: "after_subtotal",
          includedInTotal: false,
        },
      ],
    });
    const [charge] = build({ extraction }).charges;
    expect(charge).toEqual({
      kind: "tax",
      label: "VAT included",
      amount: { GBP: "20.00", USD: "26.11", EUR: "23.93" },
      includedInTotal: false,
    });
    expect(charge && "position" in charge).toBe(false);
  });

  it("orders before_subtotal charges before after_subtotal ones (stable)", () => {
    const extraction = makeExtraction({
      charges: [
        {
          kind: "tax",
          label: "A-after",
          amount: "1.00",
          position: "after_subtotal",
          includedInTotal: true,
        },
        {
          kind: "discount",
          label: "B-before",
          amount: "-1.00",
          position: "before_subtotal",
          includedInTotal: true,
        },
        {
          kind: "shipping",
          label: "C-after",
          amount: "2.00",
          position: "after_subtotal",
          includedInTotal: true,
        },
        {
          kind: "fee",
          label: "D-before",
          amount: "3.00",
          position: "before_subtotal",
          includedInTotal: true,
        },
      ],
    });
    expect(build({ extraction }).charges.map((c) => c.label)).toEqual([
      "B-before",
      "D-before",
      "A-after",
      "C-after",
    ]);
  });

  it("converts negative amounts half-up away from zero", () => {
    const extraction = makeExtraction({
      charges: [
        {
          kind: "discount",
          label: "Discount",
          amount: "-10.00",
          position: "after_subtotal",
          includedInTotal: true,
        },
      ],
    });
    // -10 × 1.30554 = -13.0554 → -13.06 ; -10 × 1.19665 = -11.9665 → -11.97
    expect(build({ extraction }).charges[0]?.amount).toEqual({
      GBP: "-10.00",
      USD: "-13.06",
      EUR: "-11.97",
    });
  });

  it("fills rates from the quote with provider Frankfurter", () => {
    const view = build();
    expect(view.rates).toEqual({
      provider: "Frankfurter",
      date: "2026-12-01",
      fetchedAt: "2026-12-01T12:00:00.000Z",
      values: FIXTURE_RATES,
    });
  });

  it("uses an explicit providerName when given", () => {
    const view = buildInvoiceView({
      extraction: makeExtraction(),
      currency: GBP_EXPLICIT,
      rates: makeRateQuote(),
      warnings: [],
      meta: META,
      providerName: "OtherFX",
    });
    expect(view.rates?.provider).toBe("OtherFX");
  });

  it("passes warnings and meta through unchanged", () => {
    const warnings: InvoiceView["warnings"] = [
      { code: "RECONCILIATION_MISMATCH", details: { issues: [] } },
      { code: "FX_UNAVAILABLE" },
    ];
    const view = build({ warnings, rates: null });
    expect(view.warnings).toEqual(warnings);
    expect(view.meta).toEqual(META);
  });

  it("does not mutate the extraction", () => {
    const extraction = makeExtraction();
    const before = structuredClone(extraction);
    build({ extraction });
    expect(extraction).toEqual(before);
  });
});
