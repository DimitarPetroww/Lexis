import "server-only";
import type Decimal from "decimal.js";
import {
  reconciliationConfig,
  type ReconciliationConfig,
} from "@/config/reconciliation.config";
import { sumDecimals, toDecimal } from "@/lib/money";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import type { ReconciliationIssue } from "@/lib/schemas/invoice-view.schema";

export interface ReconciliationResult {
  /** null when no subtotal is printed. */
  subtotalOk: boolean | null;
  totalOk: boolean;
  issues: ReconciliationIssue[];
}

type Charge = Extraction["charges"][number];

function sumCharges(
  charges: readonly Charge[],
  position: Charge["position"],
): Decimal {
  return sumDecimals(
    charges
      .filter((c) => c.includedInTotal && c.position === position)
      .map((c) => c.amount),
  );
}

function check(
  name: ReconciliationIssue["check"],
  expected: Decimal,
  printed: string,
  tolerance: Decimal,
): ReconciliationIssue | null {
  const actual = toDecimal(printed);
  const difference = actual.minus(expected).abs();
  if (difference.lte(tolerance)) return null;
  return {
    check: name,
    expected: expected.toFixed(),
    actual: actual.toFixed(),
    difference: difference.toFixed(),
  };
}

/**
 * Design §7.5. Only charges with includedInTotal take part. Tolerance per
 * check = max(base, perLine × lines), compared with ≤. There is deliberately
 * no per-line qty × unitPrice check.
 */
export function reconcile(
  extraction: Pick<Extraction, "lineItems" | "subtotal" | "charges" | "total">,
  config: ReconciliationConfig = reconciliationConfig,
): ReconciliationResult {
  const { lineItems, subtotal, charges, total } = extraction;
  const base = toDecimal(config.baseTolerance);
  const perLine = toDecimal(config.perLineTolerance).times(lineItems.length);
  const tolerance = base.gt(perLine) ? base : perLine;

  const computedSubtotal = sumDecimals(lineItems.map((l) => l.amount)).plus(
    sumCharges(charges, "before_subtotal"),
  );
  const issues: ReconciliationIssue[] = [];

  let subtotalOk: boolean | null = null;
  if (subtotal !== null) {
    const issue = check("subtotal", computedSubtotal, subtotal, tolerance);
    subtotalOk = issue === null;
    if (issue) issues.push(issue);
  }

  let totalOk = false;
  if (total !== null) {
    const totalBase =
      subtotal === null ? computedSubtotal : toDecimal(subtotal);
    const expectedTotal = totalBase.plus(sumCharges(charges, "after_subtotal"));
    const issue = check("total", expectedTotal, total, tolerance);
    totalOk = issue === null;
    if (issue) issues.push(issue);
  }

  return { subtotalOk, totalOk, issues };
}
