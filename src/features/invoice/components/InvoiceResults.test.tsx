import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { messages } from "@/config/messages";
import { InvoiceResults } from "@/features/invoice/components/InvoiceResults";
import type { InvoiceView } from "@/lib/schemas/invoice-view.schema";
import { fillTemplate } from "@/lib/template";
import {
  makeFxUnavailableView,
  makeInvoiceView,
} from "../../../../test/support/invoice-fixtures";

const text = (el: Element | null | undefined) =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

function rowFor(name: string): HTMLElement {
  const header = screen.getByRole("rowheader", { name });
  const row = header.closest("tr");
  if (!row) throw new Error(`no <tr> for ${name}`);
  return row;
}

/** The [data-kind] money cells of a row, in column order. */
function moneyCells(row: HTMLElement): HTMLElement[] {
  return Array.from(row.querySelectorAll<HTMLElement>("[data-kind]"));
}

function renderView(view: InvoiceView = makeInvoiceView()) {
  return render(<InvoiceResults view={view} />);
}

const unitLine = (quantity: string, unitPrice: string) =>
  fillTemplate(messages.results.unitPriceLine, { quantity, unitPrice });

describe("InvoiceResults — table structure", () => {
  it("is a section headed by the results heading", () => {
    renderView();
    expect(
      screen.getByRole("heading", { level: 2, name: messages.results.heading }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: messages.results.heading }),
    ).toBeInTheDocument();
  });

  it("names the table with the caption listing the display currencies", () => {
    renderView();
    expect(
      screen.getByRole("table", {
        name: fillTemplate(messages.results.tableCaption, {
          currencies: "GBP, USD, EUR",
        }),
      }),
    ).toBeInTheDocument();
  });

  it("column headers are Description, Qty, GBP, USD, EUR in that order", () => {
    renderView();
    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(5);
    expect(text(headers[0])).toBe(messages.results.columns.description);
    expect(text(headers[1])).toBe(messages.results.columns.quantity);
    expect(text(headers[2])).toContain("GBP");
    expect(text(headers[3])).toContain("USD");
    expect(text(headers[4])).toContain("EUR");
  });

  it("the GBP header says From invoice; USD and EUR say Converted", () => {
    renderView();
    const gbp = screen.getByRole("columnheader", { name: /GBP/ });
    expect(gbp).toHaveTextContent("From invoice");
    expect(gbp).not.toHaveTextContent("Converted");
    for (const code of [/USD/, /EUR/]) {
      const header = screen.getByRole("columnheader", { name: code });
      expect(header).toHaveTextContent("Converted");
      expect(header).not.toHaveTextContent("From invoice");
    }
  });
});

describe("InvoiceResults — line items in USD, EUR and GBP", () => {
  it("Consulting row shows its description, quantity and amounts in all three currencies", () => {
    renderView();
    const row = rowFor("Consulting, November");
    const [qty] = within(row).getAllByRole("cell");
    expect(text(qty)).toBe("10");
    const [gbp, usd, eur] = moneyCells(row);
    expect(gbp).toHaveTextContent("£1,200.00");
    expect(usd).toHaveTextContent("≈ $1,566.65");
    expect(eur).toHaveTextContent("≈ €1,435.98");
  });

  it("Hosting row shows its amounts in all three currencies", () => {
    renderView();
    const row = rowFor("Hosting");
    const [gbp, usd, eur] = moneyCells(row);
    expect(gbp).toHaveTextContent("£49.00");
    expect(usd).toHaveTextContent("≈ $63.97");
    expect(eur).toHaveTextContent("≈ €58.64");
  });

  it("shows the unit price as a secondary line in each column's currency, without ≈", () => {
    renderView();
    const [gbp, usd, eur] = moneyCells(rowFor("Consulting, November"));
    expect(gbp).toHaveTextContent(unitLine("10", "£120.00"));
    expect(usd).toHaveTextContent(unitLine("10", "$156.66"));
    expect(eur).toHaveTextContent(unitLine("10", "€143.60"));
    // Only the main converted value carries the ≈ prefix.
    expect(text(usd).split("≈").length - 1).toBe(1);
    expect(text(eur).split("≈").length - 1).toBe(1);
  });

  it("a null quantity shows notAvailable in the Qty cell; a null unit price has no secondary line", () => {
    const base = makeInvoiceView();
    const [first, second] = base.lineItems;
    if (!first || !second) throw new Error("fixture");
    renderView({
      ...base,
      lineItems: [{ ...first, quantity: null, unitPrice: null }, second],
    });
    const row = rowFor("Consulting, November");
    const [qty] = within(row).getAllByRole("cell");
    expect(text(qty)).toBe(messages.results.notAvailable);
    const [gbp, usd] = moneyCells(row);
    expect(text(gbp)).toBe("£1,200.00");
    expect(text(usd)).toBe("≈ $1,566.65");
  });

  it("a missing converted amount renders notAvailable", () => {
    const base = makeInvoiceView();
    const [first, second] = base.lineItems;
    if (!first || !second) throw new Error("fixture");
    renderView({
      ...base,
      lineItems: [
        { ...first, amount: { GBP: "1200.00", EUR: "1435.98" } },
        second,
      ],
    });
    // Cells: Qty, GBP, USD, EUR.
    const usd = within(rowFor("Consulting, November")).getAllByRole("cell")[2];
    expect(usd).toHaveTextContent(messages.results.notAvailable);
    expect(text(usd)).not.toContain("1,566.65");
  });

  it("keeps the printed precision of a source value", () => {
    const base = makeInvoiceView();
    const [first, second] = base.lineItems;
    if (!first || !second) throw new Error("fixture");
    renderView({
      ...base,
      lineItems: [
        { ...first, unitPrice: { GBP: "0.125", USD: "0.16", EUR: "0.15" } },
        second,
      ],
    });
    const [gbp] = moneyCells(rowFor("Consulting, November"));
    expect(gbp).toHaveTextContent(unitLine("10", "£0.125"));
  });
});

describe("InvoiceResults — summary rows", () => {
  it("the total row appears in all three currencies", () => {
    renderView();
    const cells = moneyCells(rowFor(messages.results.rows.total));
    expect(cells).toHaveLength(3);
    const [gbp, usd, eur] = cells;
    expect(text(gbp)).toBe("£1,498.80");
    expect(gbp).toHaveAttribute("data-kind", "source");
    expect(text(gbp)).not.toContain("≈");
    expect(text(usd)).toBe("≈ $1,956.74");
    expect(usd).toHaveAttribute("data-kind", "converted");
    expect(text(eur)).toBe("≈ €1,793.54");
    expect(eur).toHaveAttribute("data-kind", "converted");
  });

  it("the subtotal row shows all three currencies", () => {
    renderView();
    const [gbp, usd, eur] = moneyCells(rowFor(messages.results.rows.subtotal));
    expect(text(gbp)).toBe("£1,249.00");
    expect(text(usd)).toBe("≈ $1,630.62");
    expect(text(eur)).toBe("≈ €1,494.62");
  });

  it("the VAT 20% charge row shows all three currencies", () => {
    renderView();
    const [gbp, usd, eur] = moneyCells(rowFor("VAT 20%"));
    expect(text(gbp)).toBe("£249.80");
    expect(text(usd)).toBe("≈ $326.12");
    expect(text(eur)).toBe("≈ €298.92");
  });

  it("summary rows are ordered subtotal, charges, total in the table footer", () => {
    renderView();
    const footerRows = Array.from(document.querySelectorAll("tfoot tr"));
    expect(footerRows.map((r) => text(r.querySelector("th")))).toEqual([
      messages.results.rows.subtotal,
      "VAT 20%",
      messages.results.rows.total,
    ]);
  });

  it("no subtotal printed → no subtotal row", () => {
    renderView(makeInvoiceView({ subtotal: null }));
    expect(
      screen.queryByRole("rowheader", { name: messages.results.rows.subtotal }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: messages.results.rows.total }),
    ).toBeInTheDocument();
  });

  it("a charge not included in the total shows the chargeNotIncluded suffix", () => {
    const base = makeInvoiceView();
    renderView({
      ...base,
      charges: [
        {
          kind: "tax",
          label: "VAT 20%",
          amount: { GBP: "249.80", USD: "326.12", EUR: "298.92" },
          includedInTotal: false,
        },
      ],
    });
    expect(
      screen.getByRole("rowheader", {
        name: `VAT 20% (${messages.results.chargeNotIncluded})`,
      }),
    ).toBeInTheDocument();
  });

  it("an included charge has no suffix", () => {
    renderView();
    expect(
      screen.getByRole("rowheader", { name: "VAT 20%" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.results.chargeNotIncluded, { exact: false }),
    ).not.toBeInTheDocument();
  });
});

describe("InvoiceResults — source vs converted is distinguishable", () => {
  it("every source cell is data-kind=source without ≈; every converted cell is data-kind=converted starting with ≈", () => {
    renderView();
    const source = Array.from(
      document.querySelectorAll<HTMLElement>('[data-kind="source"]'),
    );
    const converted = Array.from(
      document.querySelectorAll<HTMLElement>('[data-kind="converted"]'),
    );
    // 2 lines + subtotal + VAT + total, once per currency.
    expect(source).toHaveLength(5);
    expect(converted).toHaveLength(10);
    for (const cell of source) {
      expect(text(cell)).toMatch(/^£/);
      expect(text(cell)).not.toContain("≈");
    }
    for (const cell of converted) {
      expect(text(cell).startsWith("≈ ")).toBe(true);
    }
  });

  it("shows the legend when converted columns exist", () => {
    renderView();
    expect(screen.getByText(messages.results.legend)).toBeInTheDocument();
  });

  it("shows the source currency badge next to the invoice-currency label, with its evidence", () => {
    renderView();
    const label = screen.getByText(messages.results.invoiceCurrency);
    let container: HTMLElement | null = label;
    while (container && !text(container).includes("GBP"))
      container = container.parentElement;
    expect(container).not.toBeNull();
    // "Near": the shared container is the meta area, not the whole results section with the table.
    expect(container?.querySelector("table")).toBeNull();
    expect(
      screen.getByText(
        fillTemplate(messages.results.detectedFrom, {
          evidence: "£ symbol and VAT Reg GB123456789",
        }),
        { exact: false },
      ),
    ).toBeInTheDocument();
  });

  it("an inferred currency shows the inferred note and its evidence", () => {
    renderView(
      makeInvoiceView({
        currencyDetection: {
          basis: "inferred",
          evidence: "£ and a UK address",
        },
      }),
    );
    expect(
      screen.getByText(messages.results.inferredNote, { exact: false }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        fillTemplate(messages.results.detectedFrom, {
          evidence: "£ and a UK address",
        }),
        {
          exact: false,
        },
      ),
    ).toBeInTheDocument();
  });

  it("long evidence text can wrap inside its flex row (no horizontal page scroll)", () => {
    const evidence = "x".repeat(300);
    renderView(
      makeInvoiceView({
        currencyDetection: { basis: "explicit", evidence },
      }),
    );
    const span = screen.getByText(
      fillTemplate(messages.results.detectedFrom, { evidence }),
    );
    expect(span).toHaveClass("break-words");
    expect(span).toHaveClass("min-w-0");
  });

  it("an explicit currency does not show the inferred note", () => {
    renderView();
    expect(
      screen.queryByText(messages.results.inferredNote, { exact: false }),
    ).not.toBeInTheDocument();
  });
});

describe("InvoiceResults — live rates and escalation", () => {
  it("indicates live rates with the provider and the ECB date", () => {
    renderView();
    expect(screen.getByText("Live rates")).toBeInTheDocument();
    expect(
      screen.getByText(
        "ECB reference rates via Frankfurter · as of 1 Dec 2026",
      ),
    ).toBeInTheDocument();
  });

  it("escalated → shows the double-checked note", () => {
    renderView(
      makeInvoiceView({
        meta: { model: "claude-opus-5-5", escalated: true, durationMs: 9000 },
      }),
    );
    expect(
      screen.getByText("Double-checked with a stronger model."),
    ).toBeInTheDocument();
  });

  it("not escalated → no double-checked note", () => {
    renderView();
    expect(
      screen.queryByText("Double-checked with a stronger model."),
    ).not.toBeInTheDocument();
  });

  it("no warnings → no warning alerts", () => {
    renderView();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("InvoiceResults — FX unavailable", () => {
  it("shows only Description, Qty and GBP columns", () => {
    renderView(makeFxUnavailableView());
    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(3);
    expect(text(headers[2])).toContain("GBP");
    expect(
      screen.queryByRole("columnheader", { name: /USD/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("columnheader", { name: /EUR/ }),
    ).not.toBeInTheDocument();
  });

  it("has no converted values, no ≈, no Live rates and no legend", () => {
    const { container } = renderView(makeFxUnavailableView());
    expect(screen.queryByText("Converted")).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("≈");
    expect(screen.queryByText("Live rates")).not.toBeInTheDocument();
    expect(screen.queryByText(messages.results.legend)).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-kind="converted"]')).toHaveLength(
      0,
    );
  });

  it("shows the FX warning and keeps the source total", () => {
    renderView(makeFxUnavailableView());
    expect(screen.getByRole("status")).toHaveTextContent(
      "Couldn't load exchange rates — showing invoice currency only. Try again in a moment.",
    );
    const cells = moneyCells(rowFor(messages.results.rows.total));
    expect(cells).toHaveLength(1);
    expect(text(cells[0])).toBe("£1,498.80");
  });
});

describe("InvoiceResults — reconciliation warnings", () => {
  it("a total issue shows the total copy with the difference in the source currency", () => {
    renderView(
      makeInvoiceView({
        warnings: [
          {
            code: "RECONCILIATION_MISMATCH",
            details: {
              issues: [
                {
                  check: "total",
                  expected: "1498.30",
                  actual: "1498.80",
                  difference: "0.5",
                },
              ],
            },
          },
        ],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      fillTemplate(messages.warnings.RECONCILIATION_MISMATCH.total, {
        amount: "£0.50",
      }),
    );
  });

  it("a subtotal issue shows the subtotal copy", () => {
    renderView(
      makeInvoiceView({
        warnings: [
          {
            code: "RECONCILIATION_MISMATCH",
            details: {
              issues: [
                {
                  check: "subtotal",
                  expected: "1249",
                  actual: "1249.50",
                  difference: "0.50",
                },
              ],
            },
          },
        ],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      fillTemplate(messages.warnings.RECONCILIATION_MISMATCH.subtotal, {
        amount: "£0.50",
      }),
    );
  });

  it.each<[string, unknown]>([
    ["garbage", "garbage"],
    ["missing", undefined],
    ["wrong shape", { issues: [{ check: "line" }] }],
  ])("%s details fall back to the generic copy", (_label, details) => {
    renderView(
      makeInvoiceView({
        warnings: [{ code: "RECONCILIATION_MISMATCH", details }],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      messages.warnings.RECONCILIATION_MISMATCH.generic,
    );
  });

  it("renders one warning alert per warning (reconciliation and FX)", () => {
    const fx = makeFxUnavailableView();
    renderView({
      ...fx,
      warnings: [
        {
          code: "RECONCILIATION_MISMATCH",
          details: {
            issues: [
              {
                check: "total",
                expected: "1498.30",
                actual: "1498.80",
                difference: "0.5",
              },
            ],
          },
        },
        { code: "FX_UNAVAILABLE" },
      ],
    });
    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toHaveTextContent(
      fillTemplate(messages.warnings.RECONCILIATION_MISMATCH.total, {
        amount: "£0.50",
      }),
    );
    expect(statuses[1]).toHaveTextContent(messages.warnings.FX_UNAVAILABLE);
  });
});
