import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  DECIMAL_STRING_PATTERN,
  convert,
  formatMoney,
  fractionDigits,
  isDecimalString,
  sumDecimals,
  toDecimal,
} from "@/lib/money";

describe("isDecimalString", () => {
  it.each(["0", "12", "-3.5", "1234.56", "0.125", "-0.01"])(
    "accepts %j",
    (value) => {
      expect(isDecimalString(value)).toBe(true);
    },
  );

  it.each([
    "1,234.56",
    "1.234,56",
    "£12",
    "12.",
    ".5",
    "",
    "1e3",
    " 12",
    "12 ",
    "+5",
    "--1",
    "abc",
    "NaN",
    "Infinity",
  ])("rejects %j", (value) => {
    expect(isDecimalString(value)).toBe(false);
  });

  it("DECIMAL_STRING_PATTERN is the documented pattern", () => {
    expect(DECIMAL_STRING_PATTERN.source).toBe("^-?\\d+(\\.\\d+)?$");
  });
});

describe("toDecimal", () => {
  it("parses a decimal string exactly", () => {
    expect(toDecimal("1234.56").toString()).toBe("1234.56");
  });

  it.each(["abc", "1,200.00", ""])(
    "throws AppError INTERNAL for %j",
    (value) => {
      let caught: unknown;
      try {
        toDecimal(value);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect(caught instanceof AppError ? caught.code : null).toBe("INTERNAL");
    },
  );
});

describe("sumDecimals", () => {
  it("adds without float drift: 0.1 + 0.2 is exactly 0.3", () => {
    const sum = sumDecimals(["0.1", "0.2"]);
    expect(sum.toString()).toBe("0.3");
    expect(sum.eq("0.3")).toBe(true);
  });

  it("returns 0 for an empty list", () => {
    expect(sumDecimals([]).isZero()).toBe(true);
  });

  it("handles negatives (discounts)", () => {
    expect(sumDecimals(["100.00", "-12.50", "0.005"]).toString()).toBe(
      "87.505",
    );
  });
});

describe("convert", () => {
  it.each<[string, string, "USD" | "EUR" | "GBP", string]>([
    ["1200.00", "1.30554", "USD", "1566.65"],
    ["1.005", "1", "USD", "1.01"],
    ["-1.005", "1", "EUR", "-1.01"],
    ["10", "0.5", "GBP", "5.00"],
    ["0.125", "1", "USD", "0.13"],
    ["0", "1.30554", "USD", "0.00"],
  ])(
    "convert(%j, %j, %s) → %j (half-up, fixed minor units)",
    (amount, rate, target, expected) => {
      expect(convert(amount, rate, target)).toBe(expected);
    },
  );

  // Canonical fixture conversions (GBP → USD ×1.30554, GBP → EUR ×1.19665).
  it.each<[string, string, string]>([
    ["1200.00", "1566.65", "1435.98"],
    ["120.00", "156.66", "143.60"],
    ["49.00", "63.97", "58.64"],
    ["1249.00", "1630.62", "1494.62"],
    ["249.80", "326.12", "298.92"],
    ["1498.80", "1956.74", "1793.54"],
  ])("canonical GBP %s → USD %s / EUR %s", (gbp, usd, eur) => {
    expect(convert(gbp, "1.30554", "USD")).toBe(usd);
    expect(convert(gbp, "1.19665", "EUR")).toBe(eur);
  });

  it("is exact on values where binary floats drift", () => {
    // 1.15 × 100 = 114.99999999999999 in JS floats.
    expect(convert("1.15", "100", "USD")).toBe("115.00");
    // 0.285 × 1 rounds to 0.29 (float 0.285 is 0.28499999…).
    expect(convert("0.285", "1", "EUR")).toBe("0.29");
  });

  it("handles very large amounts without losing precision", () => {
    expect(convert("123456789012.345", "1", "USD")).toBe("123456789012.35");
  });
});

describe("fractionDigits", () => {
  it.each<[string, number]>([
    ["0.125", 3],
    ["12", 0],
    ["1.50", 2],
    ["-3.5", 1],
  ])("fractionDigits(%j) → %d", (value, expected) => {
    expect(fractionDigits(value)).toBe(expected);
  });
});

describe("formatMoney", () => {
  it.each<[string, "USD" | "EUR" | "GBP", boolean, string]>([
    ["1200", "GBP", true, "£1,200.00"],
    ["0.125", "GBP", true, "£0.125"],
    ["1200.5", "GBP", true, "£1,200.50"],
    ["1566.65", "USD", false, "$1,566.65"],
    ["1435.98", "EUR", false, "€1,435.98"],
    ["-10", "GBP", true, "-£10.00"],
    ["123456789012.34", "USD", false, "$123,456,789,012.34"],
    ["1498.80", "GBP", true, "£1,498.80"],
  ])(
    "formatMoney(%j, %s, { source: %s }) → %j",
    (value, currency, source, expected) => {
      expect(formatMoney(value, currency, { source })).toBe(expected);
    },
  );

  it("keeps the printed precision of a long source value without float drift", () => {
    expect(formatMoney("9007199254740993.125", "USD", { source: true })).toBe(
      "$9,007,199,254,740,993.125",
    );
  });

  it("converted values are always shown with the minor units", () => {
    expect(formatMoney("5", "EUR", { source: false })).toBe("€5.00");
  });

  it("never adds the converted prefix", () => {
    for (const currency of ["USD", "EUR", "GBP"] as const) {
      expect(formatMoney("1", currency, { source: false })).not.toContain("≈");
      expect(formatMoney("1", currency, { source: true })).not.toContain("≈");
    }
  });
});
