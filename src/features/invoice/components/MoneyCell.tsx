import type { ReactNode } from "react";
import { Td } from "@/components/ui/Table";
import { messages } from "@/config/messages";
import type { CurrencyCode } from "@/config/currency.config";
import { cn } from "@/lib/cn";
import { formatMoney, type DecimalString } from "@/lib/money";

export interface MoneyCellProps {
  value: DecimalString | undefined;
  currency: CurrencyCode;
  /** true for the invoice's own currency, false for converted columns. */
  isSource: boolean;
  /** A small second line, e.g. the unit price. */
  secondary?: ReactNode;
  /** Extra classes for the cell, e.g. row-level rules in the summary block. */
  className?: string;
}

/**
 * One amount in one currency. Source values are printed as on the invoice in
 * ink; converted values are muted and prefixed with "≈ ", so the difference is
 * in the text as well as the colour.
 */
export function MoneyCell({
  value,
  currency,
  isSource,
  secondary,
  className,
}: MoneyCellProps) {
  const main =
    value === undefined
      ? messages.results.notAvailable
      : isSource
        ? formatMoney(value, currency, { source: true })
        : `${messages.results.convertedPrefix} ${formatMoney(value, currency, { source: false })}`;

  return (
    <Td
      numeric
      data-kind={isSource ? "source" : "converted"}
      className={cn(
        isSource ? "bg-accent/5 font-medium text-fg" : "text-converted",
        className,
      )}
    >
      <span>{main}</span>
      {secondary ? (
        <>
          {" "}
          <span
            className={cn(
              "block text-xs font-normal",
              isSource ? "text-fg-muted" : "text-converted",
            )}
          >
            {secondary}
          </span>
        </>
      ) : null}
    </Td>
  );
}
