import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/config/env";
import { AppError } from "@/lib/errors";

const catchError = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe("parseServerEnv", () => {
  it.each([
    ["missing", {}],
    ["blank", { ANTHROPIC_API_KEY: "  " }],
    ["empty", { ANTHROPIC_API_KEY: "" }],
  ])(
    "throws AppError AI_MISCONFIGURED when the key is %s",
    (_label, source) => {
      const error = catchError(() => parseServerEnv(source));
      expect(error).toBeInstanceOf(AppError);
      expect(error instanceof AppError ? error.code : null).toBe(
        "AI_MISCONFIGURED",
      );
    },
  );

  it("returns the key trimmed", () => {
    expect(
      parseServerEnv({ ANTHROPIC_API_KEY: "  test-key-123 \n" })
        .ANTHROPIC_API_KEY,
    ).toBe("test-key-123");
  });

  it("passes optional model overrides through (trimmed)", () => {
    const env = parseServerEnv({
      ANTHROPIC_API_KEY: "k",
      LEXIS_AI_PRIMARY_MODEL: " claude-opus-5-5 ",
      LEXIS_AI_ESCALATION_MODEL: "claude-opus-5-5",
    });
    expect(env.LEXIS_AI_PRIMARY_MODEL).toBe("claude-opus-5-5");
    expect(env.LEXIS_AI_ESCALATION_MODEL).toBe("claude-opus-5-5");
  });

  it("leaves absent overrides undefined", () => {
    const env = parseServerEnv({ ANTHROPIC_API_KEY: "k" });
    expect(env.LEXIS_AI_PRIMARY_MODEL).toBeUndefined();
    expect(env.LEXIS_AI_ESCALATION_MODEL).toBeUndefined();
  });

  it("never puts env values (key or overrides) into the thrown error", () => {
    const secret = "sk-secret-value-should-not-leak";
    const error = catchError(() =>
      parseServerEnv({
        ANTHROPIC_API_KEY: "   ",
        LEXIS_AI_PRIMARY_MODEL: secret,
      }),
    );
    expect(error).toBeInstanceOf(AppError);
    if (error instanceof AppError) {
      expect(error.message).not.toContain(secret);
      expect(JSON.stringify(error.details ?? {})).not.toContain(secret);
      expect(String(error.cause ?? "")).not.toContain(secret);
    }
  });
});
