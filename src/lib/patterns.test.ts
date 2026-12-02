import { describe, expect, it } from "vitest";
import {
  CURRENCY_CODE_PATTERN,
  ISO_DATE_PATTERN,
  isIsoDate,
} from "@/lib/patterns";

describe("ISO_DATE_PATTERN / isIsoDate", () => {
  it.each(["2026-12-01", "2024-02-29", "1999-01-31"])("accepts %s", (value) => {
    expect(ISO_DATE_PATTERN.test(value)).toBe(true);
    expect(isIsoDate(value)).toBe(true);
  });

  it.each([
    "",
    "2026-12-1",
    "01/12/2026",
    "2026-12-01T00:00:00Z",
    " 2026-12-01",
    "not a date",
  ])("rejects the shape %j", (value) => {
    expect(ISO_DATE_PATTERN.test(value)).toBe(false);
    expect(isIsoDate(value)).toBe(false);
  });

  it.each(["2026-13-01", "2026-02-30", "2025-02-29", "2026-00-10"])(
    "rejects the impossible calendar date %s",
    (value) => {
      expect(isIsoDate(value)).toBe(false);
    },
  );
});

describe("CURRENCY_CODE_PATTERN", () => {
  it.each(["USD", "JPY", "CHF"])("accepts %s", (value) => {
    expect(CURRENCY_CODE_PATTERN.test(value)).toBe(true);
  });

  it.each(["", "usd", "US", "USDX", "US DOLLARS PLEASE", "U$D"])(
    "rejects %j",
    (value) => {
      expect(CURRENCY_CODE_PATTERN.test(value)).toBe(false);
    },
  );
});
