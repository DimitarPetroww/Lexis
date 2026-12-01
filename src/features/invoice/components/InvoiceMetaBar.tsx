import type { CurrencyCode } from "@/config/currency.config";
import { messages } from "@/config/messages";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { RatesNote } from "./RatesNote";
import { SourceCurrencyBadge } from "./SourceCurrencyBadge";

export interface InvoiceMetaBarProps {
  sourceCurrency: CurrencyCode;
  detection: InvoiceView["currencyDetection"];
  rates: InvoiceView["rates"];
  escalated: boolean;
}

/** Source currency and its evidence, the live-rates note and the escalation note. */
export function InvoiceMetaBar({
  sourceCurrency,
  detection,
  rates,
  escalated,
}: InvoiceMetaBarProps) {
  return (
    <div className="space-y-2">
      <SourceCurrencyBadge currency={sourceCurrency} detection={detection} />
      {rates !== null ? <RatesNote rates={rates} /> : null}
      {escalated ? (
        <p className="text-sm text-fg-muted">{messages.results.escalated}</p>
      ) : null}
    </div>
  );
}
