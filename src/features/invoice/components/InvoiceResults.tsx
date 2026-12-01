import { useId } from "react";
import { messages } from "@/config/messages";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { InvoiceMetaBar } from "./InvoiceMetaBar";
import { InvoiceWarnings } from "./InvoiceWarnings";
import { LineItemsTable } from "./LineItemsTable";

export interface InvoiceResultsProps {
  view: InvoiceView;
}

/** The read invoice: currency and rates, warnings, the table and the legend. */
export function InvoiceResults({ view }: InvoiceResultsProps) {
  const headingId = useId();
  const hasConverted = view.displayCurrencies.some(
    (currency) => currency !== view.sourceCurrency,
  );

  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 space-y-5 rounded-lg border border-border bg-surface px-4 py-5 sm:px-6"
    >
      <h2 id={headingId} className="text-xl font-semibold tracking-tight">
        {messages.results.heading}
      </h2>
      <InvoiceMetaBar
        sourceCurrency={view.sourceCurrency}
        detection={view.currencyDetection}
        rates={view.rates}
        escalated={view.meta.escalated}
      />
      <InvoiceWarnings
        warnings={view.warnings}
        sourceCurrency={view.sourceCurrency}
      />
      <LineItemsTable view={view} />
      {hasConverted ? (
        <p className="max-w-prose text-sm text-fg-muted">
          {messages.results.legend}
        </p>
      ) : null}
    </section>
  );
}
