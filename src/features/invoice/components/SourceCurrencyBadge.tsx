import { Badge } from "@/components/ui/Badge";
import { messages } from "@/config/messages";
import type { CurrencyCode } from "@/config/currency.config";
import { fillTemplate } from "@/lib/template";

export interface SourceCurrencyBadgeProps {
  currency: CurrencyCode;
  detection: { basis: "explicit" | "inferred"; evidence: string };
}

/** Which currency the invoice is in, and what on the invoice said so. */
export function SourceCurrencyBadge({
  currency,
  detection,
}: SourceCurrencyBadgeProps) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm text-fg-muted">
          {messages.results.invoiceCurrency}
        </span>
        <Badge variant="solid" className="text-sm">
          {currency}
        </Badge>
        {/* min-w-0 + break-words: long model evidence wraps instead of widening the page. */}
        <span className="min-w-0 text-sm break-words text-fg-muted">
          {fillTemplate(messages.results.detectedFrom, {
            evidence: detection.evidence,
          })}
        </span>
      </div>
      {detection.basis === "inferred" ? (
        <p className="text-sm text-warning">{messages.results.inferredNote}</p>
      ) : null}
    </div>
  );
}
