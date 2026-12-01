import { describe, expect, it } from "vitest";
import {
  AppError,
  ERROR_CODES,
  isAppError,
  isErrorCode,
  toHttpStatus,
  type ServerErrorCode,
} from "@/lib/errors";

// Binding table from the plan's Global Constraints / design §9.2.
const STATUS_TABLE: ReadonlyArray<[ServerErrorCode, number]> = [
  ["FILE_MISSING", 400],
  ["FILE_NOT_PDF", 415],
  ["FILE_TOO_LARGE", 413],
  ["PDF_UNREADABLE", 422],
  ["PDF_TOO_MANY_PAGES", 422],
  ["NOT_AN_INVOICE", 422],
  ["TOTAL_NOT_FOUND", 422],
  ["CURRENCY_UNDETECTED", 422],
  ["CURRENCY_UNSUPPORTED", 422],
  ["AI_REFUSED", 422],
  ["AI_INVALID_OUTPUT", 502],
  ["AI_RATE_LIMITED", 503],
  ["AI_UNAVAILABLE", 502],
  ["AI_MISCONFIGURED", 500],
  ["INTERNAL", 500],
];

describe("toHttpStatus", () => {
  it.each(STATUS_TABLE)("%s → %d", (code, status) => {
    expect(toHttpStatus(code)).toBe(status);
  });

  it("covers every server code (all codes except NETWORK)", () => {
    const serverCodes = ERROR_CODES.filter((code) => code !== "NETWORK");
    expect([...serverCodes].sort()).toEqual(
      STATUS_TABLE.map(([code]) => code).sort(),
    );
  });
});

describe("ERROR_CODES", () => {
  it("has 16 unique entries in the documented order, including NETWORK", () => {
    expect(ERROR_CODES).toHaveLength(16);
    expect(new Set(ERROR_CODES).size).toBe(16);
    expect(ERROR_CODES).toContain("NETWORK");
    expect([...ERROR_CODES]).toEqual([
      ...STATUS_TABLE.map(([code]) => code),
      "NETWORK",
    ]);
  });
});

describe("AppError", () => {
  it("keeps code and details, is named AppError and is an Error", () => {
    const error = new AppError("CURRENCY_UNSUPPORTED", { detected: "JPY" });
    expect(error.code).toBe("CURRENCY_UNSUPPORTED");
    expect(error.details).toEqual({ detected: "JPY" });
    expect(error.name).toBe("AppError");
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
  });

  it("has no details when none are given", () => {
    expect(new AppError("INTERNAL").details).toBeUndefined();
  });

  it("keeps the cause", () => {
    const cause = new Error("root");
    expect(new AppError("INTERNAL", undefined, { cause }).cause).toBe(cause);
  });
});

describe("isAppError", () => {
  it("is true for an AppError", () => {
    expect(isAppError(new AppError("FILE_MISSING"))).toBe(true);
  });

  it.each([
    ["a plain Error", new Error("x")],
    [
      "an Error named AppError",
      Object.assign(new Error("x"), { name: "AppError" }),
    ],
    [
      "a look-alike object",
      { name: "AppError", code: "INTERNAL", message: "x" },
    ],
    ["null", null],
    ["a string", "AppError"],
  ])("is false for %s", (_label, value) => {
    expect(isAppError(value)).toBe(false);
  });
});

describe("isErrorCode", () => {
  it.each([...ERROR_CODES])("accepts %s", (code) => {
    expect(isErrorCode(code)).toBe(true);
  });

  it.each(["WAT", "", "file_missing", 42, null, undefined, {}])(
    "rejects %j",
    (value) => {
      expect(isErrorCode(value)).toBe(false);
    },
  );
});
