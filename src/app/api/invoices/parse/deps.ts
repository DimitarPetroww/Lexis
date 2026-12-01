import { resolveAiConfig } from "@/config/ai.config";
import { getServerEnv } from "@/config/env";
import { fxConfig } from "@/config/fx.config";
import { getAnthropicClient } from "@/server/ai/anthropic-client";
import { createInvoiceExtractor } from "@/server/ai/extract-invoice";
import { systemClock } from "@/server/clock";
import { createFrankfurterRateProvider } from "@/server/fx/frankfurter";
import {
  createInvoiceParser,
  type InvoiceParser,
} from "@/server/invoice/parse-invoice";
import { consoleLogger, type Logger } from "@/server/log";

export interface RouteDeps {
  parser: InvoiceParser;
  logger: Logger;
}

let cached: RouteDeps | undefined;

/**
 * The only place real implementations are wired. The env (and so the API key)
 * is validated lazily here, on the first request that passed the file checks;
 * a missing key throws AppError("AI_MISCONFIGURED").
 */
export function getDeps(): RouteDeps {
  if (cached) return cached;
  const env = getServerEnv();
  const config = resolveAiConfig({
    primaryModel: env.LEXIS_AI_PRIMARY_MODEL,
    escalationModel: env.LEXIS_AI_ESCALATION_MODEL,
  });
  const client = getAnthropicClient(env.ANTHROPIC_API_KEY, config);
  const logger = consoleLogger;
  const parser = createInvoiceParser({
    extractor: createInvoiceExtractor({ client, config, logger }),
    rateProvider: createFrankfurterRateProvider({ fetch, config: fxConfig }),
    clock: systemClock,
    logger,
  });
  cached = { parser, logger };
  return cached;
}
