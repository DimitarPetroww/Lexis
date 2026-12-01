import { describe, expect, it } from "vitest";
import {
  ChargeKindSchema,
  DecimalStringSchema,
  ExtractionSchema,
} from "@/lib/schemas/extraction.schema";
import { makeExtraction } from "../../../test/support/invoice-fixtures";

const parses = (value: unknown) => ExtractionSchema.safeParse(value).success;

describe("ExtractionSchema", () => {
  it("parses the canonical extraction", () => {
    const result = ExtractionSchema.safeParse(makeExtraction());
    expect(result.success).toBe(true);
    expect(result.data).toEqual(makeExtraction());
  });

  it("rejects a line amount with a thousands separator", () => {
    const e = makeExtraction();
    const [first, second] = e.lineItems;
    expect(
      parses({ ...e, lineItems: [{ ...first, amount: "1,200.00" }, second] }),
    ).toBe(false);
  });

  it("rejects a numeric amount (amounts are strings, never numbers)", () => {
    const e = makeExtraction();
    const [first, second] = e.lineItems;
    expect(
      parses({ ...e, lineItems: [{ ...first, amount: 1200 }, second] }),
    ).toBe(false);
  });

  it.each([
    ["total", { total: "1,498.80" }],
    ["subtotal", { subtotal: "£1249.00" }],
  ])("rejects a malformed %s", (_label, patch) => {
    expect(parses({ ...makeExtraction(), ...patch })).toBe(false);
  });

  it("rejects a malformed charge amount, quantity and unit price", () => {
    const e = makeExtraction();
    const [charge] = e.charges;
    const [first, second] = e.lineItems;
    expect(parses({ ...e, charges: [{ ...charge, amount: "249,80" }] })).toBe(
      false,
    );
    expect(
      parses({ ...e, lineItems: [{ ...first, quantity: "ten" }, second] }),
    ).toBe(false);
    expect(
      parses({
        ...e,
        lineItems: [{ ...first, unitPrice: "120.00 GBP" }, second],
      }),
    ).toBe(false);
  });

  it.each([
    "total",
    "subtotal",
    "isInvoice",
    "currency",
    "lineItems",
    "charges",
  ])("rejects a missing %s key (nullable, never optional)", (key) => {
    const copy: Record<string, unknown> = { ...makeExtraction() };
    delete copy[key];
    expect(parses(copy)).toBe(false);
  });

  it("rejects a line item without its quantity key (must be present even if null)", () => {
    const e = makeExtraction();
    const [first, second] = e.lineItems;
    const withoutQuantity: Record<string, unknown> = { ...first };
    delete withoutQuantity.quantity;
    expect(parses({ ...e, lineItems: [withoutQuantity, second] })).toBe(false);
  });

  it("rejects an unknown currency basis", () => {
    const e = makeExtraction();
    expect(
      parses({ ...e, currency: { ...e.currency, basis: "guessed" } }),
    ).toBe(false);
  });

  it("rejects an unknown charge kind and an unknown charge position", () => {
    const e = makeExtraction();
    const [charge] = e.charges;
    expect(parses({ ...e, charges: [{ ...charge, kind: "tip" }] })).toBe(false);
    expect(parses({ ...e, charges: [{ ...charge, position: "middle" }] })).toBe(
      false,
    );
  });

  it("accepts null total, subtotal, quantity and unit price", () => {
    const e = makeExtraction();
    const [first, second] = e.lineItems;
    expect(
      parses({
        ...e,
        total: null,
        subtotal: null,
        lineItems: [{ ...first, quantity: null, unitPrice: null }, second],
      }),
    ).toBe(true);
  });

  it("accepts empty line items and charges", () => {
    expect(parses({ ...makeExtraction(), lineItems: [], charges: [] })).toBe(
      true,
    );
  });

  it("accepts negative amounts (discounts) and every charge kind", () => {
    const e = makeExtraction();
    const charges = ["tax", "discount", "shipping", "fee", "other"].map(
      (kind) => ({
        kind,
        label: kind,
        amount: "-5.00",
        position: "before_subtotal",
        includedInTotal: false,
      }),
    );
    expect(parses({ ...e, charges })).toBe(true);
  });

  it("accepts UNKNOWN with basis none, and any string code (resolution happens later)", () => {
    const e = makeExtraction();
    expect(
      parses({
        ...e,
        currency: { code: "UNKNOWN", basis: "none", evidence: "" },
      }),
    ).toBe(true);
    expect(
      parses({
        ...e,
        currency: { code: "JPY", basis: "explicit", evidence: "¥" },
      }),
    ).toBe(true);
  });
});

describe("DecimalStringSchema", () => {
  it.each(["0", "-3.5", "1234.56"])("accepts %j", (value) => {
    expect(DecimalStringSchema.safeParse(value).success).toBe(true);
  });

  it.each(["1,234.56", "1e3", "", ".5"])("rejects %j", (value) => {
    expect(DecimalStringSchema.safeParse(value).success).toBe(false);
  });
});

describe("ChargeKindSchema", () => {
  it("lists exactly the five charge kinds", () => {
    for (const kind of ["tax", "discount", "shipping", "fee", "other"]) {
      expect(ChargeKindSchema.safeParse(kind).success).toBe(true);
    }
    expect(ChargeKindSchema.safeParse("vat").success).toBe(false);
  });
});
