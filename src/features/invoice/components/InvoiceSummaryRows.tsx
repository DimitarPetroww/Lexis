import type { ReactNode } from "react";
import { TFoot, Td, Th, Tr } from "@/components/ui/Table";
import { messages } from "@/config/messages";
import type { CurrencyCode } from "@/config/currency.config";
import { cn } from "@/lib/cn";
import type {
  InvoiceView,
  MoneyByCurrency,
} from "@/lib/schemas/invoice-view.schema";
import { MoneyCell } from "./MoneyCell";

export interface InvoiceSummaryRowsProps {
  view: Pick<
    InvoiceView,
    "subtotal" | "charges" | "total" | "displayCurrencies" | "sourceCurrency"
  >;
}

interface SummaryRowProps {
  label: ReactNode;
  amount: MoneyByCurrency;
  currencies: readonly CurrencyCode[];
  source: CurrencyCode;
  isTotal?: boolean;
  isFirst?: boolean;
}

function SummaryRow({
  label,
  amount,
  currencies,
  source,
  isTotal = false,
  isFirst = false,
}: SummaryRowProps) {
  // Ledger convention: a rule above the summary block, a double rule under the
  // total. Borders are per cell (border-separate), so every cell gets them.
  const rowCell = cn(
    isFirst && "border-t border-t-fg-muted/60",
    isTotal && "border-b-4 border-double border-b-fg text-base font-semibold",
  );
  return (
    <Tr>
      <Th scope="row" sticky className={rowCell}>
        {label}
      </Th>
      <Td className={rowCell} />
      {currencies.map((currency) => (
        <MoneyCell
          key={currency}
          value={amount[currency]}
          currency={currency}
          isSource={currency === source}
          className={rowCell}
        />
      ))}
    </Tr>
  );
}

/** Subtotal (if printed), each charge, then the total, in the table footer. */
export function InvoiceSummaryRows({ view }: InvoiceSummaryRowsProps) {
  const { subtotal, charges, total, displayCurrencies, sourceCurrency } = view;
  const shared = { currencies: displayCurrencies, source: sourceCurrency };
  return (
    <TFoot>
      {subtotal ? (
        <SummaryRow
          {...shared}
          isFirst
          label={messages.results.rows.subtotal}
          amount={subtotal}
        />
      ) : null}
      {charges.map((charge, index) => (
        <SummaryRow
          {...shared}
          key={`${index}-${charge.label}`}
          isFirst={!subtotal && index === 0}
          amount={charge.amount}
          label={
            charge.includedInTotal ? (
              charge.label
            ) : (
              <>
                {charge.label}{" "}
                <span className="text-fg-muted">
                  ({messages.results.chargeNotIncluded})
                </span>
              </>
            )
          }
        />
      ))}
      <SummaryRow
        {...shared}
        isTotal
        isFirst={!subtotal && charges.length === 0}
        label={messages.results.rows.total}
        amount={total}
      />
    </TFoot>
  );
}
