import { describe, expect, it } from "vitest";
import { fail, ok } from "@/lib/api-result";

describe("ok", () => {
  it("wraps data in the success envelope", () => {
    expect(ok({ a: 1 })).toStrictEqual({ ok: true, data: { a: 1 } });
  });
});

describe("fail", () => {
  it("omits the details key entirely when no details are given", () => {
    const result = fail("FILE_MISSING", "No file");
    expect(result).toStrictEqual({
      ok: false,
      error: { code: "FILE_MISSING", message: "No file" },
    });
    expect("details" in result.error).toBe(false);
    expect(JSON.stringify(result)).not.toContain("details");
  });

  it("includes details when given", () => {
    expect(
      fail("CURRENCY_UNSUPPORTED", "Unsupported", { detected: "JPY" }),
    ).toStrictEqual({
      ok: false,
      error: {
        code: "CURRENCY_UNSUPPORTED",
        message: "Unsupported",
        details: { detected: "JPY" },
      },
    });
  });
});
