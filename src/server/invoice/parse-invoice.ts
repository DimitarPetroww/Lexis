import "server-only";
import { otherCurrencies } from "@/config/currency.config";
import type { ReconciliationConfig } from "@/config/reconciliation.config";
import { AppError } from "@/lib/errors";
import type {
  InvoiceView,
  InvoiceWarning,
} from "@/lib/schemas/invoice-view.schema";
import type { InvoiceExtractor } from "@/server/ai/extract-invoice";
import type { Clock } from "@/server/clock";
import {
  RateProviderError,
  type RateProvider,
  type RateQuote,
} from "@/server/fx/frankfurter";
import { buildInvoiceView } from "@/server/invoice/build-invoice-view";
import { reconcile } from "@/server/invoice/reconcile";
import { resolveSourceCurrency } from "@/server/invoice/resolve-currency";
import { silentLogger, type Logger } from "@/server/log";

export interface InvoiceParserDeps {
  extractor: InvoiceExtractor;
  rateProvider: RateProvider;
  clock: Clock;
  reconciliation?: ReconciliationConfig;
  logger?: Logger;
}

export interface InvoiceParser {
  parse(
    pdf: Uint8Array,
    options?: { signal?: AbortSignal },
  ): Promise<InvoiceView>;
}

/**
 * Orchestration (design §6.1): extract → NOT_AN_INVOICE → TOTAL_NOT_FOUND →
 * currency errors → rates (failure degrades to the invoice currency) →
 * reconciliation warnings → view. Extractor errors propagate unchanged.
 */
export function createInvoiceParser(deps: InvoiceParserDeps): InvoiceParser {
  const { extractor, rateProvider, clock } = deps;
  const logger = deps.logger ?? silentLogger;

  return {
    async parse(pdf, options) {
      const startedAt = clock.now();
      const { extraction, model, escalated } = await extractor.extract(
        pdf,
        options?.signal ? { signal: options.signal } : undefined,
      );

      if (!extraction.isInvoice) throw new AppError("NOT_AN_INVOICE");
      if (extraction.total === null) throw new AppError("TOTAL_NOT_FOUND");
      const currency = resolveSourceCurrency(extraction.currency);

      const warnings: InvoiceWarning[] = [];
      const { issues } = reconcile(extraction, deps.reconciliation);
      if (issues.length > 0) {
        warnings.push({ code: "RECONCILIATION_MISMATCH", details: { issues } });
      }

      let rates: RateQuote | null = null;
      try {
        rates = await rateProvider.getRates(
          currency.code,
          otherCurrencies(currency.code),
        );
      } catch (error) {
        logger.warn("fx.unavailable", {
          reason: error instanceof RateProviderError ? error.reason : "unknown",
        });
        warnings.push({ code: "FX_UNAVAILABLE" });
      }

      const durationMs = clock.now() - startedAt;
      logger.info("invoice.parsed", {
        model,
        escalated,
        durationMs,
        warnings: warnings.length,
      });
      return buildInvoiceView({
        extraction,
        currency,
        rates,
        warnings,
        meta: { model, escalated, durationMs },
      });
    },
  };
}
