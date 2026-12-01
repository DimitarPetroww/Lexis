import "server-only";
import type { CurrencyCode } from "@/config/currency.config";
import { currencyConfig } from "@/config/currency.config";
import { fxConfig } from "@/config/fx.config";
import { AppError } from "@/lib/errors";
import { convert, type DecimalString } from "@/lib/money";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import type {
  InvoiceView,
  InvoiceWarning,
  MoneyByCurrency,
} from "@/lib/schemas/invoice-view.schema";
import type { RateQuote } from "@/server/fx/frankfurter";
import type { ResolvedCurrency } from "@/server/invoice/resolve-currency";

export interface BuildInvoiceViewInput {
  /** The caller guarantees isInvoice && total !== null. */
  extraction: Extraction;
  currency: ResolvedCurrency;
  rates: RateQuote | null;
  warnings: InvoiceWarning[];
  meta: InvoiceView["meta"];
  /** Defaults to fxConfig.providerName. */
  providerName?: string;
}

const POSITION_ORDER = { before_subtotal: 0, after_subtotal: 1 } as const;

/**
 * Turns an extraction plus rates into the API DTO (design §9.1). Source
 * amounts are copied verbatim; other currencies are converted only when
 * their rate exists. Charges are ordered before_subtotal first (stable) and
 * lose their `position`.
 */
export function buildInvoiceView(input: BuildInvoiceViewInput): InvoiceView {
  const { extraction, currency, rates, warnings, meta } = input;
  const source = currency.code;

  const targets: Array<[CurrencyCode, DecimalString]> = [];
  if (rates !== null) {
    for (const code of currencyConfig.displayOrder) {
      const rate = rates.rates[code];
      if (code !== source && rate !== undefined) targets.push([code, rate]);
    }
  }

  const money = (amount: DecimalString): MoneyByCurrency => {
    const result: MoneyByCurrency = { [source]: amount };
    for (const [code, rate] of targets) {
      result[code] = convert(amount, rate, code);
    }
    return result;
  };

  const displayCurrencies: CurrencyCode[] =
    rates === null
      ? [source]
      : [source, ...currencyConfig.displayOrder.filter((c) => c !== source)];

  const charges = extraction.charges
    .map((charge, index) => ({ charge, index }))
    .sort(
      (a, b) =>
        POSITION_ORDER[a.charge.position] - POSITION_ORDER[b.charge.position] ||
        a.index - b.index,
    )
    .map(({ charge }) => ({
      kind: charge.kind,
      label: charge.label,
      amount: money(charge.amount),
      includedInTotal: charge.includedInTotal,
    }));

  // The caller guarantees a total; fail loudly rather than show an empty one.
  if (extraction.total === null) throw new AppError("TOTAL_NOT_FOUND");
  const total = money(extraction.total);

  return {
    sourceCurrency: source,
    currencyDetection: { basis: currency.basis, evidence: currency.evidence },
    displayCurrencies,
    lineItems: extraction.lineItems.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice === null ? null : money(item.unitPrice),
      amount: money(item.amount),
    })),
    subtotal: extraction.subtotal === null ? null : money(extraction.subtotal),
    charges,
    total,
    rates:
      rates === null
        ? null
        : {
            provider: input.providerName ?? fxConfig.providerName,
            date: rates.date,
            fetchedAt: rates.fetchedAt,
            values: Object.fromEntries(targets),
          },
    warnings,
    meta,
  };
}
