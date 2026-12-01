import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { AiConfig } from "@/config/ai.config";

let cached: { key: string; config: AiConfig; client: Anthropic } | undefined;

/** Memoized SDK client. The key never leaves the server and is never logged. */
export function getAnthropicClient(
  apiKey: string,
  config: AiConfig,
): Anthropic {
  if (cached && cached.key === apiKey && cached.config === config) {
    return cached.client;
  }
  const client = new Anthropic({
    apiKey,
    maxRetries: config.maxRetries,
    timeout: config.requestTimeoutMs,
  });
  cached = { key: apiKey, config, client };
  return client;
}
