import { Alert } from "@/components/ui/Alert";
import type { CurrencyCode } from "@/config/currency.config";
import { messages } from "@/config/messages";
import { formatMoney } from "@/lib/money";
import {
  ReconciliationWarningDetailsSchema,
  type InvoiceWarning,
} from "@/lib/schemas/invoice-view.schema";
import { fillTemplate } from "@/lib/template";

export interface InvoiceWarningsProps {
  warnings: InvoiceWarning[];
  sourceCurrency: CurrencyCode;
}

function warningLines(
  warning: InvoiceWarning,
  sourceCurrency: CurrencyCode,
): string[] {
  if (warning.code === "FX_UNAVAILABLE") {
    return [messages.warnings.FX_UNAVAILABLE];
  }
  const copy = messages.warnings.RECONCILIATION_MISMATCH;
  const parsed = ReconciliationWarningDetailsSchema.safeParse(warning.details);
  if (!parsed.success || parsed.data.issues.length === 0) return [copy.generic];
  return parsed.data.issues.map((issue) =>
    fillTemplate(copy[issue.check], {
      amount: formatMoney(issue.difference, sourceCurrency, { source: true }),
    }),
  );
}

/** One polite warning per item (reconciliation mismatch, FX unavailable). */
export function InvoiceWarnings({
  warnings,
  sourceCurrency,
}: InvoiceWarningsProps) {
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-2">
      {warnings.map((warning, index) => (
        <Alert key={`${index}-${warning.code}`} tone="warning">
          {warningLines(warning, sourceCurrency).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </Alert>
      ))}
    </div>
  );
}
