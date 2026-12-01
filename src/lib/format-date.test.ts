import { describe, expect, it } from "vitest";
import { formatRateDate } from "@/lib/format-date";

describe("formatRateDate", () => {
  it.each([
    ["2026-12-01", "1 Dec 2026"],
    ["2026-01-09", "9 Jan 2026"],
    ["2026-12-31", "31 Dec 2026"],
    ["2027-01-01", "1 Jan 2027"],
  ])("%s → %s (UTC, no off-by-one)", (iso, expected) => {
    expect(formatRateDate(iso)).toBe(expected);
  });
});
