import { z } from "zod";
import {
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
} from "@/config/currency.config";
import { ERROR_CODES, type ErrorCode } from "@/lib/errors";
import { isIsoDate } from "@/lib/patterns";
import {
  ChargeKindSchema,
  DecimalStringSchema,
} from "@/lib/schemas/extraction.schema";

export type { CurrencyCode };

export const CurrencyCodeSchema = z.enum(SUPPORTED_CURRENCIES);

/** Decimal strings per currency; always has the source, others when rates loaded. */
export const MoneyByCurrencySchema = z.partialRecord(
  CurrencyCodeSchema,
  DecimalStringSchema,
);
export type MoneyByCurrency = z.infer<typeof MoneyByCurrencySchema>;

export const ReconciliationIssueSchema = z.object({
  check: z.enum(["subtotal", "total"]),
  /** Computed from the extracted rows. */
  expected: DecimalStringSchema,
  /** As printed on the invoice. */
  actual: DecimalStringSchema,
  /** |actual − expected| */
  difference: DecimalStringSchema,
});
export type ReconciliationIssue = z.infer<typeof ReconciliationIssueSchema>;

export const ReconciliationWarningDetailsSchema = z.object({
  issues: z.array(ReconciliationIssueSchema),
});

export const InvoiceWarningSchema = z.object({
  code: z.enum(["RECONCILIATION_MISMATCH", "FX_UNAVAILABLE"]),
  details: z.unknown().optional(),
});
export type InvoiceWarning = z.infer<typeof InvoiceWarningSchema>;

export const InvoiceViewSchema = z.object({
  sourceCurrency: CurrencyCodeSchema,
  currencyDetection: z.object({
    basis: z.enum(["explicit", "inferred"]),
    evidence: z.string(),
  }),
  displayCurrencies: z.array(CurrencyCodeSchema),
  lineItems: z.array(
    z.object({
      description: z.string(),
      quantity: z.string().nullable(),
      unitPrice: MoneyByCurrencySchema.nullable(),
      amount: MoneyByCurrencySchema,
    }),
  ),
  subtotal: MoneyByCurrencySchema.nullable(),
  charges: z.array(
    z.object({
      kind: ChargeKindSchema,
      label: z.string(),
      amount: MoneyByCurrencySchema,
      includedInTotal: z.boolean(),
    }),
  ),
  total: MoneyByCurrencySchema,
  rates: z
    .object({
      provider: z.string(),
      /** ECB reference date, "YYYY-MM-DD"; anything else fails safe (INTERNAL). */
      date: z.string().refine(isIsoDate),
      fetchedAt: z.string(),
      values: z.partialRecord(CurrencyCodeSchema, DecimalStringSchema),
    })
    .nullable(),
  warnings: z.array(InvoiceWarningSchema),
  meta: z.object({
    model: z.string(),
    escalated: z.boolean(),
    durationMs: z.number(),
  }),
});
export type InvoiceView = z.infer<typeof InvoiceViewSchema>;

const ErrorCodeSchema = z.custom<ErrorCode>(
  (value) =>
    typeof value === "string" &&
    (ERROR_CODES as readonly string[]).includes(value),
);

/** Zod schema of the API envelope `ApiResult<T>` (used by the api-client). */
export function ApiResultSchema<T extends z.ZodType>(data: T) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), data }),
    z.object({
      ok: z.literal(false),
      error: z.object({
        code: ErrorCodeSchema,
        message: z.string(),
        details: z.record(z.string(), z.unknown()).optional(),
      }),
    }),
  ]);
}
