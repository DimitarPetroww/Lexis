import { TBody, THead, Table, Td, Th, Tr } from "@/components/ui/Table";
import { messages } from "@/config/messages";
import type { CurrencyCode } from "@/config/currency.config";
import { formatMoney } from "@/lib/money";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { fillTemplate } from "@/lib/template";
import { CurrencyColumnHeader } from "./CurrencyColumnHeader";
import { InvoiceSummaryRows } from "./InvoiceSummaryRows";
import { MoneyCell } from "./MoneyCell";

export interface LineItemsTableProps {
  view: InvoiceView;
}

type LineItem = InvoiceView["lineItems"][number];

/** "10 × £120.00" or "£120.00 each", in the column's currency, without "≈". */
function unitPriceLine(
  item: LineItem,
  currency: CurrencyCode,
  isSource: boolean,
): string | undefined {
  const unit = item.unitPrice?.[currency];
  if (unit === undefined) return undefined;
  const unitPrice = formatMoney(unit, currency, { source: isSource });
  return item.quantity === null
    ? fillTemplate(messages.results.unitPriceOnly, { unitPrice })
    : fillTemplate(messages.results.unitPriceLine, {
        quantity: item.quantity,
        unitPrice,
      });
}

/** Description, Qty, then one column per display currency (source first). */
export function LineItemsTable({ view }: LineItemsTableProps) {
  const { displayCurrencies, sourceCurrency, lineItems } = view;
  const caption = fillTemplate(messages.results.tableCaption, {
    currencies: displayCurrencies.join(", "),
  });

  return (
    <Table caption={caption} captionHidden>
      <THead>
        <Tr>
          <Th scope="col" sticky className="align-bottom">
            {messages.results.columns.description}
          </Th>
          <Th scope="col" numeric className="align-bottom">
            {messages.results.columns.quantity}
          </Th>
          {displayCurrencies.map((currency) => (
            <CurrencyColumnHeader
              key={currency}
              currency={currency}
              isSource={currency === sourceCurrency}
            />
          ))}
        </Tr>
      </THead>
      <TBody>
        {lineItems.map((item, index) => (
          <Tr key={`${index}-${item.description}`}>
            <Th
              scope="row"
              sticky
              className="max-w-[16rem] min-w-[10rem] break-words"
            >
              {item.description}
            </Th>
            <Td numeric className="text-fg-muted">
              {item.quantity ?? messages.results.notAvailable}
            </Td>
            {displayCurrencies.map((currency) => {
              const isSource = currency === sourceCurrency;
              return (
                <MoneyCell
                  key={currency}
                  value={item.amount[currency]}
                  currency={currency}
                  isSource={isSource}
                  secondary={unitPriceLine(item, currency, isSource)}
                />
              );
            })}
          </Tr>
        ))}
      </TBody>
      <InvoiceSummaryRows view={view} />
    </Table>
  );
}
