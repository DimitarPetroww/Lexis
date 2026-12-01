/**
 * Generates human-readable sample invoices for manual QA (design §13).
 * Run with `pnpm samples`; writes only to the git-ignored `samples/` folder
 * and creates `samples/real/` for user-provided invoices.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

export interface SampleInvoice {
  fileName: string;
  bytes: Uint8Array;
}

type Line =
  | { kind: "title"; text: string }
  | { kind: "text"; text: string }
  | { kind: "gap" }
  | { kind: "rule" }
  | { kind: "row"; cells: [string, string, string, string]; bold?: boolean }
  | { kind: "sum"; label: string; amount: string; bold?: boolean };

interface SampleSpec {
  fileName: string;
  lines: Line[];
}

// A4 portrait in PDF points.
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const FONT_SIZE = 10;
const TITLE_SIZE = 20;
const LINE_HEIGHT = 16;
const COLUMN_X = [MARGIN, 330, 400, 480] as const;
const AMOUNT_RIGHT = PAGE_WIDTH - MARGIN;

const header = (cells: [string, string, string, string]): Line => ({
  kind: "row",
  cells,
  bold: true,
});

const SAMPLES: SampleSpec[] = [
  {
    fileName: "gbp-vat.pdf",
    lines: [
      { kind: "title", text: "INVOICE" },
      { kind: "text", text: "Northwind Consulting Ltd" },
      {
        kind: "text",
        text: "12 King Street, Manchester M2 4LQ, United Kingdom",
      },
      { kind: "text", text: "VAT Reg GB123456789" },
      { kind: "gap" },
      {
        kind: "text",
        text: "Invoice no. NW-2026-114     Date: 1 December 2026",
      },
      { kind: "text", text: "Bill to: Example Trading Ltd, Leeds LS1 4AP" },
      { kind: "gap" },
      header(["Description", "Qty", "Unit price", "Amount"]),
      { kind: "rule" },
      {
        kind: "row",
        cells: ["Consulting, November", "10", "£120.00", "£1,200.00"],
      },
      { kind: "row", cells: ["Hosting", "1", "£49.00", "£49.00"] },
      { kind: "rule" },
      { kind: "sum", label: "Subtotal", amount: "£1,249.00" },
      { kind: "sum", label: "VAT 20%", amount: "£249.80" },
      { kind: "sum", label: "Total due", amount: "£1,498.80", bold: true },
    ],
  },
  {
    fileName: "eur-discount.pdf",
    lines: [
      { kind: "title", text: "RECHNUNG / INVOICE" },
      { kind: "text", text: "Lindenhof Design GmbH" },
      { kind: "text", text: "Lindenstrasse 8, 10969 Berlin, Germany" },
      { kind: "text", text: "USt-IdNr. DE123456789" },
      { kind: "gap" },
      { kind: "text", text: "Invoice no. LH-0457     Date: 01.12.2026" },
      { kind: "gap" },
      header(["Description", "Qty", "Unit price", "Amount"]),
      { kind: "rule" },
      {
        kind: "row",
        cells: ["Brand workshop", "2", "1.150,00 €", "2.300,00 €"],
      },
      { kind: "row", cells: ["Logo files", "1", "450,00 €", "450,00 €"] },
      { kind: "rule" },
      { kind: "sum", label: "Discount 10%", amount: "-275,00 €" },
      { kind: "sum", label: "Subtotal", amount: "2.475,00 €" },
      { kind: "sum", label: "VAT 19%", amount: "470,25 €" },
      { kind: "sum", label: "Total", amount: "2.945,25 €", bold: true },
    ],
  },
  {
    fileName: "usd-dollar-us-address.pdf",
    lines: [
      { kind: "title", text: "INVOICE" },
      { kind: "text", text: "Bayside Software LLC" },
      { kind: "text", text: "500 Market Street, Suite 210" },
      { kind: "text", text: "San Francisco, CA 94105" },
      { kind: "gap" },
      {
        kind: "text",
        text: "Bill to: Acme Corp, 77 Lake Shore Dr, Chicago, IL 60611",
      },
      { kind: "text", text: "Invoice #1042     Date: December 1, 2026" },
      { kind: "gap" },
      header(["Description", "Qty", "Rate", "Amount"]),
      { kind: "rule" },
      { kind: "row", cells: ["API integration", "12", "$95.00", "$1,140.00"] },
      { kind: "row", cells: ["Support plan", "1", "$250.00", "$250.00"] },
      { kind: "rule" },
      { kind: "sum", label: "Subtotal", amount: "$1,390.00" },
      { kind: "sum", label: "Sales tax 8.625%", amount: "$119.89" },
      { kind: "sum", label: "Total", amount: "$1,509.89", bold: true },
    ],
  },
  {
    fileName: "jpy-unsupported.pdf",
    lines: [
      { kind: "title", text: "INVOICE" },
      { kind: "text", text: "Sakura Print Co., Ltd." },
      { kind: "text", text: "2-1-1 Nihonbashi, Chuo-ku, Tokyo, Japan" },
      { kind: "gap" },
      { kind: "text", text: "Invoice no. SP-88     Date: 2026-12-01" },
      { kind: "text", text: "All amounts in JPY" },
      { kind: "gap" },
      header(["Description", "Qty", "Unit price", "Amount (JPY)"]),
      { kind: "rule" },
      {
        kind: "row",
        cells: ["Poster printing", "200", "JPY 150", "JPY 30,000"],
      },
      { kind: "row", cells: ["Delivery", "1", "JPY 2,000", "JPY 2,000"] },
      { kind: "rule" },
      { kind: "sum", label: "Subtotal", amount: "JPY 32,000" },
      { kind: "sum", label: "Consumption tax 10%", amount: "JPY 3,200" },
      { kind: "sum", label: "Total", amount: "JPY 35,200", bold: true },
    ],
  },
  {
    fileName: "no-currency.pdf",
    lines: [
      { kind: "title", text: "INVOICE" },
      { kind: "text", text: "Studio Twelve" },
      { kind: "text", text: "Unit 4, Harbour Road" },
      { kind: "gap" },
      { kind: "text", text: "Invoice 2026-031     Date: 1 Dec 2026" },
      { kind: "gap" },
      header(["Description", "Qty", "Unit price", "Amount"]),
      { kind: "rule" },
      {
        kind: "row",
        cells: ["Photography, half day", "1", "600.00", "600.00"],
      },
      { kind: "row", cells: ["Image editing", "15", "12.00", "180.00"] },
      { kind: "rule" },
      { kind: "sum", label: "Total", amount: "780.00", bold: true },
    ],
  },
];

function drawRight(
  page: ReturnType<PDFDocument["addPage"]>,
  text: string,
  right: number,
  y: number,
  font: PDFFont,
): void {
  const width = font.widthOfTextAtSize(text, FONT_SIZE);
  page.drawText(text, { x: right - width, y, size: FONT_SIZE, font });
}

async function renderSample(spec: SampleSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(spec.fileName);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  for (const line of spec.lines) {
    switch (line.kind) {
      case "title":
        page.drawText(line.text, {
          x: MARGIN,
          y,
          size: TITLE_SIZE,
          font: bold,
        });
        y -= TITLE_SIZE + LINE_HEIGHT / 2;
        break;
      case "text":
        page.drawText(line.text, {
          x: MARGIN,
          y,
          size: FONT_SIZE,
          font: regular,
        });
        y -= LINE_HEIGHT;
        break;
      case "gap":
        y -= LINE_HEIGHT;
        break;
      case "rule":
        page.drawLine({
          start: { x: MARGIN, y: y + LINE_HEIGHT / 2 },
          end: { x: AMOUNT_RIGHT, y: y + LINE_HEIGHT / 2 },
          thickness: 0.5,
          color: rgb(0.6, 0.6, 0.6),
        });
        break;
      case "row": {
        const font = line.bold ? bold : regular;
        const [description, qty, unit, amount] = line.cells;
        page.drawText(description, {
          x: COLUMN_X[0],
          y,
          size: FONT_SIZE,
          font,
        });
        page.drawText(qty, { x: COLUMN_X[1], y, size: FONT_SIZE, font });
        page.drawText(unit, { x: COLUMN_X[2], y, size: FONT_SIZE, font });
        drawRight(page, amount, AMOUNT_RIGHT, y, font);
        y -= LINE_HEIGHT;
        break;
      }
      case "sum": {
        const font = line.bold ? bold : regular;
        page.drawText(line.label, { x: COLUMN_X[2], y, size: FONT_SIZE, font });
        drawRight(page, line.amount, AMOUNT_RIGHT, y, font);
        y -= LINE_HEIGHT;
        break;
      }
    }
  }

  return doc.save();
}

/** Builds the five sample invoices in memory; never touches the disk. */
export async function buildSampleInvoices(): Promise<SampleInvoice[]> {
  return Promise.all(
    SAMPLES.map(async (spec) => ({
      fileName: spec.fileName,
      bytes: await renderSample(spec),
    })),
  );
}

async function main(): Promise<void> {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const outDir = path.join(root, "samples");
  await mkdir(path.join(outDir, "real"), { recursive: true });
  for (const sample of await buildSampleInvoices()) {
    await writeFile(path.join(outDir, sample.fileName), sample.bytes);
    console.log(`samples/${sample.fileName}`);
  }
}

// Only when run directly (`pnpm samples`), never on import.
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
