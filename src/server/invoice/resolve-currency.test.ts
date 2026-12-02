import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import { resolveSourceCurrency } from "@/server/invoice/resolve-currency";

type Currency = Extraction["currency"];

const catchError = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
};

const expectAppError = (fn: () => unknown, code: string) => {
  const error = catchError(fn);
  expect(error).toBeInstanceOf(AppError);
  expect(error instanceof AppError ? error.code : null).toBe(code);
  return error instanceof AppError ? error : undefined;
};

describe("resolveSourceCurrency", () => {
  it("explicit GBP resolves with its evidence", () => {
    const evidence = "£ symbol and VAT Reg GB123456789";
    expect(
      resolveSourceCurrency({ code: "GBP", basis: "explicit", evidence }),
    ).toEqual({
      code: "GBP",
      basis: "explicit",
      evidence,
    });
  });

  it("explicit EUR resolves", () => {
    expect(
      resolveSourceCurrency({ code: "EUR", basis: "explicit", evidence: "€" })
        .code,
    ).toBe("EUR");
  });

  it("inferred USD keeps basis inferred and the evidence verbatim", () => {
    const evidence = '"$" and a US billing address';
    expect(
      resolveSourceCurrency({ code: "USD", basis: "inferred", evidence }),
    ).toEqual({
      code: "USD",
      basis: "inferred",
      evidence,
    });
  });

  it('normalises " usd " to USD', () => {
    expect(
      resolveSourceCurrency({
        code: " usd ",
        basis: "explicit",
        evidence: "usd",
      }).code,
    ).toBe("USD");
  });

  it.each<[string, Currency]>([
    ["UNKNOWN + none", { code: "UNKNOWN", basis: "none", evidence: "" }],
    [
      "UNKNOWN + explicit",
      { code: "UNKNOWN", basis: "explicit", evidence: "" },
    ],
    [
      "lower-case unknown",
      { code: " unknown ", basis: "inferred", evidence: "" },
    ],
    [
      'basis none with code "USD"',
      { code: "USD", basis: "none", evidence: "$" },
    ],
    ["empty code", { code: "", basis: "explicit", evidence: "" }],
    ["whitespace code", { code: "   ", basis: "explicit", evidence: "" }],
    [
      "JPY + none (none wins over unsupported)",
      { code: "JPY", basis: "none", evidence: "¥" },
    ],
  ])("%s → CURRENCY_UNDETECTED", (_label, currency) => {
    expectAppError(
      () => resolveSourceCurrency(currency),
      "CURRENCY_UNDETECTED",
    );
  });

  it.each<[string, Currency, string]>([
    ["explicit JPY", { code: "JPY", basis: "explicit", evidence: "¥" }, "JPY"],
    [
      "inferred CHF",
      { code: "CHF", basis: "inferred", evidence: "CHF" },
      "CHF",
    ],
    [
      "lower-case cad",
      { code: " cad", basis: "explicit", evidence: "CAD" },
      "CAD",
    ],
  ])(
    "%s → CURRENCY_UNSUPPORTED with the normalised detected code",
    (_label, currency, detected) => {
      const error = expectAppError(
        () => resolveSourceCurrency(currency),
        "CURRENCY_UNSUPPORTED",
      );
      expect(error?.details).toEqual({ detected });
    },
  );

  it.each<[string, Currency]>([
    [
      '"US DOLLARS PLEASE"',
      { code: "US DOLLARS PLEASE", basis: "explicit", evidence: "US dollars" },
    ],
    ["a two-letter code", { code: "US", basis: "explicit", evidence: "US" }],
    ["a symbol", { code: "¥", basis: "explicit", evidence: "¥" }],
    [
      "markup-like text",
      { code: "<b>JPY</b>", basis: "inferred", evidence: "JPY" },
    ],
  ])(
    "%s → CURRENCY_UNSUPPORTED without details.detected (not a 3-letter code)",
    (_label, currency) => {
      const error = expectAppError(
        () => resolveSourceCurrency(currency),
        "CURRENCY_UNSUPPORTED",
      );
      expect(error?.details).toBeUndefined();
    },
  );
});
