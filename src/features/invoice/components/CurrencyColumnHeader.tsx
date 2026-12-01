import { Badge } from "@/components/ui/Badge";
import { Th } from "@/components/ui/Table";
import { messages } from "@/config/messages";
import type { CurrencyCode } from "@/config/currency.config";
import { cn } from "@/lib/cn";

export interface CurrencyColumnHeaderProps {
  currency: CurrencyCode;
  isSource: boolean;
}

/** "GBP From invoice" (solid) or "USD Converted" (outline). */
export function CurrencyColumnHeader({
  currency,
  isSource,
}: CurrencyColumnHeaderProps) {
  return (
    <Th scope="col" numeric className={cn(isSource && "bg-accent/5")}>
      <span className="inline-flex flex-col items-end gap-1">
        <span className="text-sm font-semibold text-fg">{currency}</span>{" "}
        <Badge variant={isSource ? "solid" : "outline"}>
          {isSource
            ? messages.results.sourceBadge
            : messages.results.convertedBadge}
        </Badge>
      </span>
    </Th>
  );
}
