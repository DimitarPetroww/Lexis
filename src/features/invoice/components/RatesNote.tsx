import { Badge } from "@/components/ui/Badge";
import { messages } from "@/config/messages";
import { formatRateDate } from "@/lib/format-date";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { fillTemplate } from "@/lib/template";

export interface RatesNoteProps {
  rates: NonNullable<InvoiceView["rates"]>;
}

/** "Live rates" plus the provider and the ECB reference date. */
export function RatesNote({ rates }: RatesNoteProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant="success" dot>
        {messages.results.liveRatesBadge}
      </Badge>
      <span className="text-sm text-fg-muted">
        {fillTemplate(messages.results.ratesNote, {
          provider: rates.provider,
          date: formatRateDate(rates.date),
        })}
      </span>
    </div>
  );
}
