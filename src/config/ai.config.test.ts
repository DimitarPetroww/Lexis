import { describe, expect, it } from "vitest";
import { aiConfig, resolveAiConfig } from "@/config/ai.config";

describe("aiConfig", () => {
  it("primary attempt is Sonnet 5.5 at low effort", () => {
    expect(aiConfig.primary).toEqual({
      model: "claude-sonnet-5-5",
      effort: "low",
      maxTokens: 16000,
    });
  });

  it("escalation attempt is Opus 5.5 at medium effort", () => {
    expect(aiConfig.escalation).toEqual({
      model: "claude-opus-5-5",
      effort: "medium",
      maxTokens: 16000,
    });
  });

  it("uses a 60 s per-request timeout (ms) and 2 SDK retries", () => {
    expect(aiConfig.requestTimeoutMs).toBe(60000);
    expect(aiConfig.maxRetries).toBe(2);
  });

  it("model ids have no date suffix", () => {
    expect(aiConfig.primary.model).toMatch(/^claude-(sonnet|opus)-5-5$/);
    expect(aiConfig.escalation.model).toMatch(/^claude-(sonnet|opus)-5-5$/);
  });
});

describe("resolveAiConfig", () => {
  it("with no overrides equals aiConfig", () => {
    expect(resolveAiConfig({})).toEqual(aiConfig);
  });

  it("overrides only the primary model", () => {
    const resolved = resolveAiConfig({ primaryModel: "x" });
    expect(resolved.primary).toEqual({ ...aiConfig.primary, model: "x" });
    expect(resolved.escalation).toEqual(aiConfig.escalation);
    expect(resolved.requestTimeoutMs).toBe(aiConfig.requestTimeoutMs);
    expect(resolved.maxRetries).toBe(aiConfig.maxRetries);
  });

  it("overrides only the escalation model", () => {
    const resolved = resolveAiConfig({ escalationModel: "y" });
    expect(resolved.primary).toEqual(aiConfig.primary);
    expect(resolved.escalation).toEqual({ ...aiConfig.escalation, model: "y" });
  });

  it.each(["", "   ", "\t\n"])("ignores blank override %j", (blank) => {
    expect(
      resolveAiConfig({ primaryModel: blank, escalationModel: blank }),
    ).toEqual(aiConfig);
  });

  it("does not mutate aiConfig", () => {
    resolveAiConfig({ primaryModel: "x", escalationModel: "y" });
    expect(aiConfig.primary.model).toBe("claude-sonnet-5-5");
    expect(aiConfig.escalation.model).toBe("claude-opus-5-5");
  });
});
