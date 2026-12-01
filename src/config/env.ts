import "server-only";
import { z } from "zod";
import { AppError } from "@/lib/errors";

export interface ServerEnv {
  ANTHROPIC_API_KEY: string;
  LEXIS_AI_PRIMARY_MODEL?: string;
  LEXIS_AI_ESCALATION_MODEL?: string;
}

const optionalTrimmed = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

const ServerEnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().trim().min(1),
  LEXIS_AI_PRIMARY_MODEL: optionalTrimmed,
  LEXIS_AI_ESCALATION_MODEL: optionalTrimmed,
});

/**
 * Validates the server env. A missing or blank key → AI_MISCONFIGURED. The
 * thrown error never carries env values (no cause, no details).
 */
export function parseServerEnv(
  source: Record<string, string | undefined>,
): ServerEnv {
  const result = ServerEnvSchema.safeParse({
    ANTHROPIC_API_KEY: source.ANTHROPIC_API_KEY,
    LEXIS_AI_PRIMARY_MODEL: source.LEXIS_AI_PRIMARY_MODEL,
    LEXIS_AI_ESCALATION_MODEL: source.LEXIS_AI_ESCALATION_MODEL,
  });
  if (!result.success) throw new AppError("AI_MISCONFIGURED");
  const env: ServerEnv = { ANTHROPIC_API_KEY: result.data.ANTHROPIC_API_KEY };
  if (result.data.LEXIS_AI_PRIMARY_MODEL !== undefined) {
    env.LEXIS_AI_PRIMARY_MODEL = result.data.LEXIS_AI_PRIMARY_MODEL;
  }
  if (result.data.LEXIS_AI_ESCALATION_MODEL !== undefined) {
    env.LEXIS_AI_ESCALATION_MODEL = result.data.LEXIS_AI_ESCALATION_MODEL;
  }
  return env;
}

let cached: ServerEnv | undefined;

/** Lazily validated on first use (first getDeps()), then memoized. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}
