import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import { reconcile } from "@/server/invoice/reconcile";
import { makeExtraction } from "../../../test/support/invoice-fixtures";

type Line = Extraction["lineItems"][number];
type Charge = Extraction["charges"][number];

const line = (amount: string, extra: Partial<Line> = {}): Line => ({
  description: `Item ${amount}`,
  quantity: null,
  unitPrice: null,
  amount,
  ...extra,
});

const charge = (
  amount: string,
  position: Charge["position"],
  extra: Partial<Charge> = {},
): Charge => ({
  kind: "other",
  label: `Charge ${amount}`,
  amount,
  position,
  includedInTotal: true,
  ...extra,
});

const input = (parts: {
  lineItems: Line[];
  subtotal?: string | null;
  charges?: Charge[];
  total: string | null;
}) => ({
  lineItems: parts.lineItems,
  subtotal: parts.subtotal ?? null,
  charges: parts.charges ?? [],
  total: parts.total,
});

describe("reconcile", () => {
  it("the canonical extraction reconciles", () => {
    expect(reconcile(makeExtraction())).toEqual({
      subtotalOk: true,
      totalOk: true,
      issues: [],
    });
  });

  it("a subtotal off by 0.50 (total consistent with it) fails only the subtotal check", () => {
    const result = reconcile(
      makeExtraction({ subtotal: "1249.50", total: "1499.30" }),
    );
    expect(result.subtotalOk).toBe(false);
    expect(result.totalOk).toBe(true);
    expect(result.issues).toHaveLength(1);
    const [issue] = result.issues;
    expect(issue?.check).toBe("subtotal");
    expect(new Decimal(issue?.expected ?? "NaN").eq("1249")).toBe(true);
    expect(new Decimal(issue?.actual ?? "NaN").eq("1249.50")).toBe(true);
    expect(new Decimal(issue?.difference ?? "NaN").eq("0.5")).toBe(true);
  });

  it("a total off by 1.00 fails the total check", () => {
    const result = reconcile(makeExtraction({ total: "1499.80" }));
    expect(result.subtotalOk).toBe(true);
    expect(result.totalOk).toBe(false);
    expect(result.issues).toHaveLength(1);
    const [issue] = result.issues;
    expect(issue?.check).toBe("total");
    expect(new Decimal(issue?.expected ?? "NaN").eq("1498.80")).toBe(true);
    expect(new Decimal(issue?.actual ?? "NaN").eq("1499.80")).toBe(true);
    expect(new Decimal(issue?.difference ?? "NaN").eq("1")).toBe(true);
  });

  it("difference is always non-negative (printed total below the computed one)", () => {
    const [issue] = reconcile(makeExtraction({ total: "1497.80" })).issues;
    expect(new Decimal(issue?.difference ?? "NaN").eq("1")).toBe(true);
  });

  it("issue strings are plain decimal strings", () => {
    const [issue] = reconcile(makeExtraction({ total: "1499.80" })).issues;
    for (const value of [issue?.expected, issue?.actual, issue?.difference]) {
      expect(value).toMatch(/^-?\d+(\.\d+)?$/);
    }
  });

  it("subtotal and total can both fail, subtotal issue first", () => {
    const result = reconcile(
      makeExtraction({ subtotal: "1300.00", total: "1600.00" }),
    );
    expect(result.subtotalOk).toBe(false);
    expect(result.totalOk).toBe(false);
    expect(result.issues.map((i) => i.check)).toEqual(["subtotal", "total"]);
  });

  describe("tolerance = max(0.01, 0.01 × lines), inclusive", () => {
    it("2 lines: an error of 0.02 passes", () => {
      const result = reconcile(
        input({
          lineItems: [line("10.00"), line("20.00")],
          subtotal: "30.02",
          total: "30.02",
        }),
      );
      expect(result.subtotalOk).toBe(true);
      expect(result.totalOk).toBe(true);
    });

    it("2 lines: an error of 0.03 fails", () => {
      const result = reconcile(
        input({
          lineItems: [line("10.00"), line("20.00")],
          subtotal: "30.03",
          total: "30.03",
        }),
      );
      expect(result.subtotalOk).toBe(false);
    });

    it("2 lines, no subtotal: a total error of 0.02 passes, 0.03 fails", () => {
      const lines = [line("10.00"), line("20.00")];
      expect(
        reconcile(input({ lineItems: lines, total: "30.02" })).totalOk,
      ).toBe(true);
      expect(
        reconcile(input({ lineItems: lines, total: "29.97" })).totalOk,
      ).toBe(false);
    });

    it("1 line: an error of 0.01 passes", () => {
      const result = reconcile(
        input({ lineItems: [line("10.00")], total: "10.01" }),
      );
      expect(result.totalOk).toBe(true);
      expect(result.issues).toEqual([]);
    });

    it("1 line: an error of 0.011 fails", () => {
      const result = reconcile(
        input({ lineItems: [line("10.00")], total: "10.011" }),
      );
      expect(result.totalOk).toBe(false);
    });

    it("0 lines still uses the 0.01 base tolerance", () => {
      expect(reconcile(input({ lineItems: [], total: "0.01" })).totalOk).toBe(
        true,
      );
      expect(reconcile(input({ lineItems: [], total: "0.02" })).totalOk).toBe(
        false,
      );
    });

    it("10 lines scale the tolerance: an error of 0.10 passes, 0.11 fails", () => {
      const lines = Array.from({ length: 10 }, () => line("1.00"));
      expect(
        reconcile(input({ lineItems: lines, total: "10.10" })).totalOk,
      ).toBe(true);
      expect(
        reconcile(input({ lineItems: lines, total: "10.11" })).totalOk,
      ).toBe(false);
    });

    it("uses the injected config", () => {
      const result = reconcile(
        input({ lineItems: [line("10.00")], total: "10.50" }),
        {
          baseTolerance: "1",
          perLineTolerance: "0",
        },
      );
      expect(result.totalOk).toBe(true);
    });
  });

  it("is exact with values that drift as floats (0.1 + 0.2 = 0.3)", () => {
    const result = reconcile(
      input({
        lineItems: [line("0.1"), line("0.2")],
        subtotal: "0.3",
        total: "0.3",
      }),
      { baseTolerance: "0", perLineTolerance: "0" },
    );
    expect(result).toEqual({ subtotalOk: true, totalOk: true, issues: [] });
  });

  it("ignores charges with includedInTotal: false (tax-inclusive invoice: total = lines)", () => {
    const result = reconcile(
      input({
        lineItems: [line("100.00"), line("20.00")],
        subtotal: "120.00",
        charges: [
          charge("20.00", "after_subtotal", {
            kind: "tax",
            includedInTotal: false,
          }),
          charge("5.00", "before_subtotal", { includedInTotal: false }),
        ],
        total: "120.00",
      }),
    );
    expect(result).toEqual({ subtotalOk: true, totalOk: true, issues: [] });
  });

  it("counts a negative before_subtotal discount in the subtotal check", () => {
    const result = reconcile(
      input({
        lineItems: [line("100.00")],
        charges: [charge("-10.00", "before_subtotal", { kind: "discount" })],
        subtotal: "90.00",
        total: "108.00",
      }),
    );
    expect(result.subtotalOk).toBe(true);
    // Total = subtotal (90) + nothing after → 108 is wrong.
    expect(result.totalOk).toBe(false);

    const withTax = reconcile(
      input({
        lineItems: [line("100.00")],
        charges: [
          charge("-10.00", "before_subtotal", { kind: "discount" }),
          charge("18.00", "after_subtotal", { kind: "tax" }),
        ],
        subtotal: "90.00",
        total: "108.00",
      }),
    );
    expect(withTax).toEqual({ subtotalOk: true, totalOk: true, issues: [] });
  });

  it("a before_subtotal discount that the subtotal ignores fails the subtotal check", () => {
    const result = reconcile(
      input({
        lineItems: [line("100.00")],
        charges: [charge("-10.00", "before_subtotal", { kind: "discount" })],
        subtotal: "100.00",
        total: "100.00",
      }),
    );
    expect(result.subtotalOk).toBe(false);
  });

  it("counts a negative after_subtotal discount in the total check only", () => {
    const result = reconcile(
      input({
        lineItems: [line("100.00")],
        subtotal: "100.00",
        charges: [charge("-15.00", "after_subtotal", { kind: "discount" })],
        total: "85.00",
      }),
    );
    expect(result).toEqual({ subtotalOk: true, totalOk: true, issues: [] });
  });

  it("no subtotal printed → subtotalOk null and the total uses Σ lines + before charges", () => {
    const result = reconcile(
      input({
        lineItems: [line("100.00"), line("50.00")],
        charges: [
          charge("-10.00", "before_subtotal", { kind: "discount" }),
          charge("28.00", "after_subtotal", { kind: "tax" }),
        ],
        total: "168.00",
      }),
    );
    expect(result).toEqual({ subtotalOk: null, totalOk: true, issues: [] });
  });

  it("no subtotal and a wrong total → only a total issue", () => {
    const result = reconcile(
      input({ lineItems: [line("100.00")], total: "150.00" }),
    );
    expect(result.subtotalOk).toBeNull();
    expect(result.totalOk).toBe(false);
    expect(result.issues.map((i) => i.check)).toEqual(["total"]);
  });

  it("the total check uses the printed subtotal as base when present", () => {
    // Lines say 100 but the printed subtotal says 100.50; total follows the printed subtotal.
    const result = reconcile(
      input({
        lineItems: [line("100.00")],
        subtotal: "100.50",
        total: "100.50",
      }),
    );
    expect(result.subtotalOk).toBe(false);
    expect(result.totalOk).toBe(true);
  });

  it("total: null → totalOk false with no total issue", () => {
    const result = reconcile(makeExtraction({ total: null }));
    expect(result.totalOk).toBe(false);
    expect(result.subtotalOk).toBe(true);
    expect(result.issues.filter((i) => i.check === "total")).toEqual([]);
  });

  it("has no per-line qty × unit price check (29.90 ≠ 3 × 9.99 still reconciles)", () => {
    const result = reconcile(
      input({
        lineItems: [line("29.90", { quantity: "3", unitPrice: "9.99" })],
        subtotal: "29.90",
        total: "29.90",
      }),
    );
    expect(result).toEqual({ subtotalOk: true, totalOk: true, issues: [] });
  });
});
