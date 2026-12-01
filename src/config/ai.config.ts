/** Matches the SDK's `output_config.effort` values. */
export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AiAttemptConfig {
  model: string;
  effort: AiEffort;
  maxTokens: number;
}

export interface AiConfig {
  primary: AiAttemptConfig;
  escalation: AiAttemptConfig;
  /** Per-request timeout in milliseconds (the TS SDK uses ms). */
  requestTimeoutMs: number;
  /** SDK retries for 429 / 5xx / connection errors. */
  maxRetries: number;
}

export const aiConfig: AiConfig = Object.freeze({
  primary: Object.freeze({
    model: "claude-sonnet-5-5",
    effort: "low",
    maxTokens: 16000,
  }),
  escalation: Object.freeze({
    model: "claude-opus-5-5",
    effort: "medium",
    maxTokens: 16000,
  }),
  requestTimeoutMs: 60_000,
  maxRetries: 2,
});

function pickModel(override: string | undefined, fallback: string): string {
  const trimmed = override?.trim();
  return trimmed ? trimmed : fallback;
}

/** Applies the optional env model overrides; blank values are ignored. */
export function resolveAiConfig(overrides: {
  primaryModel?: string;
  escalationModel?: string;
}): AiConfig {
  return {
    primary: {
      ...aiConfig.primary,
      model: pickModel(overrides.primaryModel, aiConfig.primary.model),
    },
    escalation: {
      ...aiConfig.escalation,
      model: pickModel(overrides.escalationModel, aiConfig.escalation.model),
    },
    requestTimeoutMs: aiConfig.requestTimeoutMs,
    maxRetries: aiConfig.maxRetries,
  };
}
