import { describe, expect, it } from "vitest";
import { AppError, type ErrorCode } from "@/lib/errors";
import { toAppError } from "@/server/errors/to-app-error";
import {
  makeSdkError,
  makeStructuredOutputParseError,
  type SdkErrorKind,
} from "../../../test/support/fake-anthropic";

describe("toAppError", () => {
  it("passes an AppError through as the same instance", () => {
    const original = new AppError("CURRENCY_UNSUPPORTED", { detected: "JPY" });
    expect(toAppError(original)).toBe(original);
  });

  it.each<[SdkErrorKind, ErrorCode]>([
    ["badRequest", "AI_MISCONFIGURED"],
    ["auth", "AI_MISCONFIGURED"],
    ["permission", "AI_MISCONFIGURED"],
    ["notFound", "AI_MISCONFIGURED"],
    ["rateLimit", "AI_RATE_LIMITED"],
    ["server", "AI_UNAVAILABLE"],
    ["overloaded", "AI_UNAVAILABLE"],
    ["connection", "AI_UNAVAILABLE"],
    ["timeout", "AI_UNAVAILABLE"],
  ])("SDK %s error → %s", (kind, code) => {
    const sdkError = makeSdkError(kind);
    const result = toAppError(sdkError);
    expect(result).toBeInstanceOf(AppError);
    expect(result.code).toBe(code);
  });

  it("does not expose the SDK error message in the AppError", () => {
    const result = toAppError(makeSdkError("auth"));
    expect(result.message).not.toContain("fake auth");
    expect(JSON.stringify(result.details ?? {})).not.toContain("fake auth");
  });

  it("a generic Error → INTERNAL without its message or any details leaking", () => {
    const original = new Error("boom");
    const result = toAppError(original);
    expect(result.code).toBe("INTERNAL");
    expect(result.message).not.toContain("boom");
    expect(JSON.stringify(result.details ?? {})).not.toContain("boom");
  });

  it("a non-API AnthropicError (structured output parse failure) → INTERNAL", () => {
    expect(toAppError(makeStructuredOutputParseError()).code).toBe("INTERNAL");
  });

  it.each<[string, unknown]>([
    ["a string", "x"],
    ["null", null],
    ["undefined", undefined],
    ["a number", 42],
    ["a plain object", { code: "AI_REFUSED" }],
  ])("%s → INTERNAL", (_label, value) => {
    const result = toAppError(value);
    expect(result).toBeInstanceOf(AppError);
    expect(result.code).toBe("INTERNAL");
  });
});
