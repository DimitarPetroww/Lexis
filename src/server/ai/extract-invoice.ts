import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { AutoParseableOutputFormat } from "@anthropic-ai/sdk/lib/parser";
import { ZodError } from "zod";
import type { AiAttemptConfig, AiConfig } from "@/config/ai.config";
import {
  reconciliationConfig,
  type ReconciliationConfig,
} from "@/config/reconciliation.config";
import { AppError } from "@/lib/errors";
import {
  ExtractionSchema,
  type Extraction,
} from "@/lib/schemas/extraction.schema";
import {
  INVOICE_SYSTEM_PROMPT,
  INVOICE_USER_INSTRUCTION,
} from "@/server/ai/invoice-prompt";
import { systemClock } from "@/server/clock";
import { reconcile } from "@/server/invoice/reconcile";
import { silentLogger, type Logger } from "@/server/log";

export interface InvoiceExtractorDeps {
  client: Pick<Anthropic, "messages">;
  config: AiConfig;
  /** Defaults to reconciliationConfig. */
  reconciliation?: ReconciliationConfig;
  /** Defaults to silentLogger. */
  logger?: Logger;
}

export interface ExtractionOutcome {
  extraction: Extraction;
  /** The model that produced `extraction`. */
  model: string;
  /** True exactly when `extraction` came from the escalation model. */
  escalated: boolean;
}

export interface InvoiceExtractor {
  extract(
    pdf: Uint8Array,
    options?: { signal?: AbortSignal },
  ): Promise<ExtractionOutcome>;
}

type AttemptResult =
  | { kind: "ok"; extraction: Extraction; model: string; acceptable: boolean }
  | { kind: "refused" }
  | { kind: "invalid" }
  | { kind: "api-error"; error: unknown };

/**
 * `zodOutputFormat(ExtractionSchema)` whose `parse` never throws. The SDK runs
 * `format.parse` on every text block inside `messages.parse()`, so refusal
 * text or JSON cut off at `max_tokens` would otherwise reject the whole call
 * with a plain `AnthropicError` and hide `stop_reason` and usage. Returning
 * `null` lets the `stop_reason` and `parsed_output === null` checks decide.
 */
export function extractionOutputFormat(): AutoParseableOutputFormat<Extraction | null> {
  const strict = zodOutputFormat(ExtractionSchema);
  return {
    ...strict,
    parse: (content: string) => {
      try {
        return strict.parse(content);
      } catch {
        return null;
      }
    },
  };
}

/**
 * The exact Claude call (design §7.1, CLAUDE.md "Claude API rules"): the PDF
 * document block before the instruction text, effort and the Zod format in
 * output_config. No thinking, sampling parameters, fallbacks, betas or
 * assistant prefill.
 */
export function buildExtractionRequest(
  attempt: AiAttemptConfig,
  pdfBase64: string,
) {
  return {
    model: attempt.model,
    max_tokens: attempt.maxTokens,
    output_config: {
      effort: attempt.effort,
      format: extractionOutputFormat(),
    },
    system: INVOICE_SYSTEM_PROMPT,
    messages: [
      {
        role: "user" as const,
        content: [
          {
            type: "document" as const,
            source: {
              type: "base64" as const,
              media_type: "application/pdf" as const,
              data: pdfBase64,
            },
          },
          { type: "text" as const, text: INVOICE_USER_INSTRUCTION },
        ],
      },
    ],
  } satisfies Anthropic.MessageCreateParamsNonStreaming;
}

/**
 * Errors `parse()` can still throw for unparseable output on other SDK paths
 * (the format wrapper above already turns its own parse failures into null).
 */
function isInvalidOutputError(error: unknown): boolean {
  return (
    error instanceof SyntaxError ||
    error instanceof ZodError ||
    (error instanceof Anthropic.AnthropicError &&
      !(error instanceof Anthropic.APIError))
  );
}

/**
 * Sonnet first, then at most one escalation to Opus (design §7.2 and the
 * plan's two normative tables). SDK API errors from the primary attempt are
 * rethrown unchanged; the route maps them.
 */
export function createInvoiceExtractor(
  deps: InvoiceExtractorDeps,
): InvoiceExtractor {
  const { client, config } = deps;
  const tolerances = deps.reconciliation ?? reconciliationConfig;
  const logger = deps.logger ?? silentLogger;

  async function attempt(
    attemptConfig: AiAttemptConfig,
    pdfBase64: string,
    signal: AbortSignal | undefined,
  ): Promise<AttemptResult> {
    const startedAt = systemClock.now();
    const logOutcome = (
      kind: AttemptResult["kind"] | "unexpected-error",
      fields: Record<string, string | number | boolean | null> = {},
    ) =>
      logger.info("ai.attempt", {
        model: attemptConfig.model,
        outcome: kind,
        durationMs: systemClock.now() - startedAt,
        ...fields,
      });

    let response;
    try {
      response = await client.messages.parse(
        buildExtractionRequest(attemptConfig, pdfBase64),
        { timeout: config.requestTimeoutMs, signal },
      );
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        logOutcome("api-error", { status: error.status ?? null });
        return { kind: "api-error", error };
      }
      if (isInvalidOutputError(error)) {
        logOutcome("invalid");
        return { kind: "invalid" };
      }
      logOutcome("unexpected-error");
      throw error;
    }

    const usage = {
      stopReason: response.stop_reason ?? null,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };

    if (response.stop_reason === "refusal") {
      logOutcome("refused", usage);
      return { kind: "refused" };
    }
    if (
      response.stop_reason !== "end_turn" ||
      response.parsed_output === null
    ) {
      logOutcome("invalid", usage);
      return { kind: "invalid" };
    }
    // Always re-validate: the SDK may return data that doesn't match the schema.
    const parsed = ExtractionSchema.safeParse(response.parsed_output);
    if (!parsed.success) {
      logOutcome("invalid", usage);
      return { kind: "invalid" };
    }

    const extraction = parsed.data;
    const acceptable =
      !extraction.isInvoice ||
      (extraction.total !== null && reconcile(extraction, tolerances).totalOk);
    logOutcome("ok", { ...usage, acceptable });
    return {
      kind: "ok",
      extraction,
      // The configured id, so it matches the config and the logs.
      model: attemptConfig.model,
      acceptable,
    };
  }

  return {
    async extract(pdf, options) {
      const pdfBase64 = Buffer.from(pdf).toString("base64");
      const signal = options?.signal;

      const primary = await attempt(config.primary, pdfBase64, signal);
      if (primary.kind === "api-error") throw primary.error;
      if (primary.kind === "ok" && primary.acceptable) {
        return {
          extraction: primary.extraction,
          model: primary.model,
          escalated: false,
        };
      }

      logger.info("ai.escalate", { from: config.primary.model });
      const escalation = await attempt(config.escalation, pdfBase64, signal);

      if (escalation.kind === "ok") {
        return {
          extraction: escalation.extraction,
          model: escalation.model,
          escalated: true,
        };
      }
      if (primary.kind === "ok") {
        // Escalation failed; the parser warns or errors from primary's content.
        return {
          extraction: primary.extraction,
          model: primary.model,
          escalated: false,
        };
      }
      if (escalation.kind === "api-error") throw escalation.error;
      if (escalation.kind === "refused" && primary.kind === "refused") {
        throw new AppError("AI_REFUSED");
      }
      throw new AppError("AI_INVALID_OUTPUT");
    },
  };
}
