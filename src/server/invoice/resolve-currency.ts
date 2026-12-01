import "server-only";
import {
  isSupportedCurrency,
  type CurrencyCode,
} from "@/config/currency.config";
import { AppError } from "@/lib/errors";
import {
  UNKNOWN_CURRENCY_CODE,
  type Extraction,
} from "@/lib/schemas/extraction.schema";

export interface ResolvedCurrency {
  code: CurrencyCode;
  basis: "explicit" | "inferred";
  evidence: string;
}

/**
 * Design §8.1. "Undetected" is checked first (empty / UNKNOWN / basis none),
 * then "unsupported" with the normalised code in details.detected.
 */
export function resolveSourceCurrency(
  currency: Extraction["currency"],
): ResolvedCurrency {
  const code = currency.code.trim().toUpperCase();
  if (
    code === "" ||
    code === UNKNOWN_CURRENCY_CODE ||
    currency.basis === "none"
  ) {
    throw new AppError("CURRENCY_UNDETECTED");
  }
  if (!isSupportedCurrency(code)) {
    throw new AppError("CURRENCY_UNSUPPORTED", { detected: code });
  }
  return { code, basis: currency.basis, evidence: currency.evidence };
}
