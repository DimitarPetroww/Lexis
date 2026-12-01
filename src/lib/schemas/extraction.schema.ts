import { z } from "zod";
import { DECIMAL_STRING_PATTERN } from "@/lib/money";

/**
 * What Claude must return (design §7.3). Amounts are normalised decimal
 * strings carrying exactly the printed value. Every field is required
 * (nullable, never optional), there are no numeric bounds and there is no
 * "reasoning" field, as structured outputs require.
 */
/** What the model returns in `currency.code` when it cannot tell (basis "none"). */
export const UNKNOWN_CURRENCY_CODE = "UNKNOWN";

export const DecimalStringSchema = z.string().regex(DECIMAL_STRING_PATTERN);

export const ChargeKindSchema = z.enum([
  "tax",
  "discount",
  "shipping",
  "fee",
  "other",
]);

export const ExtractionSchema = z.object({
  /** false → NOT_AN_INVOICE */
  isInvoice: z.boolean(),
  currency: z.object({
    /** ISO 4217 upper-case, or "UNKNOWN". */
    code: z.string(),
    /**
     * explicit: ISO code or unambiguous symbol/name printed (€, £, "USD", "US$").
     * inferred: ambiguous symbol + strong context (e.g. "$" + US issuer address).
     * none: cannot tell → code must be "UNKNOWN".
     */
    basis: z.enum(["explicit", "inferred", "none"]),
    /** Short quote or description of what was seen. */
    evidence: z.string(),
  }),
  lineItems: z.array(
    z.object({
      description: z.string(),
      /** Decimal string, or null if not printed. */
      quantity: DecimalStringSchema.nullable(),
      /** Decimal string, or null if not printed. */
      unitPrice: DecimalStringSchema.nullable(),
      /** Line total as printed. */
      amount: DecimalStringSchema,
    }),
  ),
  subtotal: DecimalStringSchema.nullable(),
  charges: z.array(
    z.object({
      kind: ChargeKindSchema,
      /** As printed, e.g. "VAT 20%". */
      label: z.string(),
      /** Signed effect: discounts are negative. */
      amount: DecimalStringSchema,
      /**
       * before_subtotal: applied before the printed subtotal.
       * after_subtotal: applied between subtotal and total (also used when no subtotal is printed).
       */
      position: z.enum(["before_subtotal", "after_subtotal"]),
      /** false when informational only (e.g. VAT already included in line prices). */
      includedInTotal: z.boolean(),
    }),
  ),
  /** null → TOTAL_NOT_FOUND */
  total: DecimalStringSchema.nullable(),
});

export type Extraction = z.infer<typeof ExtractionSchema>;
export type ChargeKind = z.infer<typeof ChargeKindSchema>;
