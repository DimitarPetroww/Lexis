import { SUPPORTED_CURRENCIES } from "@/config/currency.config";
import { uploadConfig } from "@/config/upload.config";
import type { ErrorCode, ErrorDetails } from "@/lib/errors";
import { fillTemplate } from "@/lib/template";

export interface ErrorCopy {
  title: string;
  /** May hold {detected} {supported} {maxMb} {maxPages}. */
  description: string;
}

const errors: Record<ErrorCode, ErrorCopy> = {
  FILE_MISSING: {
    title: "No file received",
    description: "Choose a PDF invoice to upload, then try again.",
  },
  FILE_NOT_PDF: {
    title: "That isn't a PDF",
    description: "Lexis reads PDF invoices only. Choose a .pdf file.",
  },
  FILE_TOO_LARGE: {
    title: "File too large",
    description: "The PDF must be {maxMb} MB or smaller.",
  },
  PDF_UNREADABLE: {
    title: "Can't open this PDF",
    description:
      "The file is damaged, empty or password-protected. Try exporting the invoice to PDF again.",
  },
  PDF_TOO_MANY_PAGES: {
    title: "Too many pages",
    description: "Invoices can have up to {maxPages} pages.",
  },
  NOT_AN_INVOICE: {
    title: "This doesn't look like an invoice",
    description:
      "No invoice, bill or receipt was found in the PDF. Check that you picked the right file.",
  },
  TOTAL_NOT_FOUND: {
    title: "No total found",
    description:
      "The invoice total couldn't be found. Check that the PDF shows a total amount.",
  },
  CURRENCY_UNDETECTED: {
    title: "Currency not identified",
    description:
      "The invoice doesn't show which currency it uses (for example a currency code or an unambiguous symbol). Supported currencies: {supported}.",
  },
  CURRENCY_UNSUPPORTED: {
    title: "Currency not supported",
    description:
      "This invoice is in {detected}. Lexis supports {supported} only.",
  },
  AI_REFUSED: {
    title: "The invoice couldn't be read",
    description:
      "The model declined to read this document. Try a different file.",
  },
  AI_INVALID_OUTPUT: {
    title: "Reading failed",
    description:
      "The invoice couldn't be read reliably, even after a second attempt. Try again, or try a clearer copy.",
  },
  AI_RATE_LIMITED: {
    title: "Too many requests",
    description: "The reading service is busy. Wait a minute and try again.",
  },
  AI_UNAVAILABLE: {
    title: "Reading service unavailable",
    description:
      "The reading service couldn't be reached. Try again in a moment.",
  },
  AI_MISCONFIGURED: {
    title: "Server not configured",
    description:
      "The server's AI settings are missing or invalid. Check the API key and model settings.",
  },
  INTERNAL: {
    title: "Something went wrong",
    description: "An unexpected error occurred. Try again.",
  },
  NETWORK: {
    title: "Can't reach the server",
    description: "Check your connection and try again.",
  },
};

export const messages = {
  app: {
    name: "Lexis",
    subtitle: "PDF invoice reader",
    tagline:
      "Upload a PDF invoice to see every line item and the total in USD, EUR and GBP.",
  },
  upload: {
    // Contains the visible "Choose file" text (WCAG 2.5.3 label in name).
    dropzoneLabel: "Choose file: upload a PDF invoice",
    inputLabel: "PDF invoice file",
    dropPrompt: "Drag & drop a PDF invoice here",
    or: "or",
    chooseFile: "Choose file",
    limits: "PDF · max {maxMb} MB · {maxPages} pages",
    dragActive: "Drop the PDF to upload it",
  },
  processing: {
    reading: "Reading {fileName}…",
    hint: "This usually takes a few seconds.",
    slow: "Still reading — longer invoices take a bit more time.",
  },
  results: {
    heading: "Invoice",
    invoiceCurrency: "Invoice currency",
    detectedFrom: "Detected from: {evidence}",
    inferredNote:
      "Inferred from context, not printed explicitly. Check it matches the invoice.",
    sourceBadge: "From invoice",
    convertedBadge: "Converted",
    convertedPrefix: "≈",
    liveRatesBadge: "Live rates",
    ratesNote: "ECB reference rates via {provider} · as of {date}",
    escalated: "Double-checked with a stronger model.",
    columns: { description: "Description", quantity: "Qty" },
    rows: { subtotal: "Subtotal", total: "Total" },
    chargeNotIncluded: "not added to total",
    unitPriceLine: "{quantity} × {unitPrice}",
    unitPriceOnly: "{unitPrice} each",
    notAvailable: "—",
    legend:
      "Amounts marked “From invoice” are copied from the PDF. Amounts marked “Converted” (≈) use current ECB reference rates.",
    tableCaption: "Invoice line items in {currencies}",
    ready: "Invoice read: {count} line items.",
  },
  warnings: {
    RECONCILIATION_MISMATCH: {
      subtotal:
        "The line items don't add up to the printed subtotal (off by {amount}). Check the invoice.",
      total:
        "The subtotal and charges don't add up to the printed total (off by {amount}). Check the invoice.",
      generic:
        "The amounts on this invoice don't add up exactly. Check the invoice.",
    },
    FX_UNAVAILABLE:
      "Couldn't load exchange rates — showing invoice currency only. Try again in a moment.",
  },
  errors,
  /** Used for {detected} when the server didn't say which currency it saw. */
  unknownCurrencyFallback: "an unsupported currency",
  /** Joins the supported codes: "USD, EUR and GBP". */
  list: { separator: ", ", lastSeparator: " and " },
} as const;

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  const head = items.slice(0, -1).join(messages.list.separator);
  return `${head}${messages.list.lastSeparator}${items[items.length - 1]}`;
}

/** Error copy for a code, with its placeholders filled. */
export function formatErrorMessage(
  code: ErrorCode,
  details?: ErrorDetails,
): ErrorCopy {
  const detected = details?.detected;
  const vars = {
    detected:
      typeof detected === "string" && detected.trim()
        ? detected
        : messages.unknownCurrencyFallback,
    supported: joinList(SUPPORTED_CURRENCIES),
    maxMb: uploadConfig.maxBytes / uploadConfig.bytesPerMegabyte,
    maxPages: uploadConfig.maxPages,
  };
  const copy = messages.errors[code];
  return {
    title: fillTemplate(copy.title, vars),
    description: fillTemplate(copy.description, vars),
  };
}
