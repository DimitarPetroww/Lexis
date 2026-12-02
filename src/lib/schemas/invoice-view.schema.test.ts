import { describe, expect, it } from "vitest";
import {
  ApiResultSchema,
  CurrencyCodeSchema,
  InvoiceViewSchema,
  InvoiceWarningSchema,
  MoneyByCurrencySchema,
  ReconciliationIssueSchema,
  ReconciliationWarningDetailsSchema,
} from "@/lib/schemas/invoice-view.schema";
import {
  makeFxUnavailableView,
  makeInvoiceView,
} from "../../../test/support/invoice-fixtures";

const parses = (value: unknown) => InvoiceViewSchema.safeParse(value).success;

describe("InvoiceViewSchema", () => {
  it("parses the canonical view", () => {
    expect(parses(makeInvoiceView())).toBe(true);
  });

  it("parses the FX-unavailable view", () => {
    expect(parses(makeFxUnavailableView())).toBe(true);
  });

  it("rejects an unsupported source currency", () => {
    expect(parses({ ...makeInvoiceView(), sourceCurrency: "JPY" })).toBe(false);
  });

  it("rejects currency detection basis none (never reaches the client)", () => {
    expect(
      parses({
        ...makeInvoiceView(),
        currencyDetection: { basis: "none", evidence: "" },
      }),
    ).toBe(false);
  });

  it("rejects an unknown warning code", () => {
    expect(
      parses({ ...makeInvoiceView(), warnings: [{ code: "SOMETHING" }] }),
    ).toBe(false);
  });

  it.each(["01/12/2026", "2026-12-01T00:00:00Z", "", "2026-02-30"])(
    "rejects a non-ISO rates.date %j (the client fails safe instead of crashing)",
    (date) => {
      const view = makeInvoiceView();
      expect(view.rates).not.toBeNull();
      expect(
        parses({
          ...view,
          rates: view.rates === null ? null : { ...view.rates, date },
        }),
      ).toBe(false);
    },
  );

  it("rejects a malformed amount string", () => {
    expect(parses({ ...makeInvoiceView(), total: { GBP: "1,498.80" } })).toBe(
      false,
    );
  });

  it("accepts a reconciliation warning with details and null unit prices / subtotal", () => {
    const view = makeInvoiceView();
    const [first, second] = view.lineItems;
    expect(
      parses({
        ...view,
        subtotal: null,
        lineItems: [{ ...first, quantity: null, unitPrice: null }, second],
        warnings: [
          {
            code: "RECONCILIATION_MISMATCH",
            details: {
              issues: [
                {
                  check: "total",
                  expected: "1498.30",
                  actual: "1498.80",
                  difference: "0.5",
                },
              ],
            },
          },
          { code: "FX_UNAVAILABLE" },
        ],
      }),
    ).toBe(true);
  });
});

describe("component schemas", () => {
  it("CurrencyCodeSchema accepts exactly USD, EUR, GBP", () => {
    for (const code of ["USD", "EUR", "GBP"]) {
      expect(CurrencyCodeSchema.safeParse(code).success).toBe(true);
    }
    expect(CurrencyCodeSchema.safeParse("JPY").success).toBe(false);
    expect(CurrencyCodeSchema.safeParse("gbp").success).toBe(false);
  });

  it("MoneyByCurrencySchema accepts partial maps of decimal strings", () => {
    expect(MoneyByCurrencySchema.safeParse({ GBP: "1.00" }).success).toBe(true);
    expect(MoneyByCurrencySchema.safeParse({ GBP: 1 }).success).toBe(false);
  });

  it("ReconciliationIssueSchema requires check subtotal|total", () => {
    const issue = {
      check: "subtotal",
      expected: "1249",
      actual: "1249.50",
      difference: "0.5",
    };
    expect(ReconciliationIssueSchema.safeParse(issue).success).toBe(true);
    expect(
      ReconciliationIssueSchema.safeParse({ ...issue, check: "line" }).success,
    ).toBe(false);
  });

  it("ReconciliationWarningDetailsSchema parses { issues: [...] } and rejects garbage", () => {
    const details = {
      issues: [
        {
          check: "total",
          expected: "1498.30",
          actual: "1498.80",
          difference: "0.5",
        },
      ],
    };
    const result = ReconciliationWarningDetailsSchema.safeParse(details);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(details);
    expect(
      ReconciliationWarningDetailsSchema.safeParse({ nope: true }).success,
    ).toBe(false);
    expect(
      ReconciliationWarningDetailsSchema.safeParse("garbage").success,
    ).toBe(false);
  });

  it("InvoiceWarningSchema accepts both warning codes, with or without details", () => {
    expect(
      InvoiceWarningSchema.safeParse({ code: "FX_UNAVAILABLE" }).success,
    ).toBe(true);
    expect(
      InvoiceWarningSchema.safeParse({
        code: "RECONCILIATION_MISMATCH",
        details: { issues: [] },
      }).success,
    ).toBe(true);
  });
});

describe("ApiResultSchema", () => {
  const schema = ApiResultSchema(InvoiceViewSchema);

  it("accepts a success envelope", () => {
    expect(
      schema.safeParse({ ok: true, data: makeInvoiceView() }).success,
    ).toBe(true);
  });

  it("accepts an error envelope with details", () => {
    expect(
      schema.safeParse({
        ok: false,
        error: {
          code: "CURRENCY_UNSUPPORTED",
          message: "m",
          details: { detected: "JPY" },
        },
      }).success,
    ).toBe(true);
  });

  it("rejects a success envelope whose data is not a view", () => {
    expect(schema.safeParse({ ok: true, data: { nope: 1 } }).success).toBe(
      false,
    );
  });

  it("rejects an error envelope without a message", () => {
    expect(
      schema.safeParse({ ok: false, error: { code: "INTERNAL" } }).success,
    ).toBe(false);
  });
});
