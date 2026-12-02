import "server-only";
import {
  isSupportedCurrency,
  type CurrencyCode,
} from "@/config/currency.config";
import { AppError } from "@/lib/errors";
import { CURRENCY_CODE_PATTERN } from "@/lib/patterns";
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
 * then "unsupported" with the normalised code in details.detected. Model text
 * that isn't a three-letter code is never echoed: the error then has no
 * details and the client uses its generic unknown-currency copy.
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
    throw CURRENCY_CODE_PATTERN.test(code)
      ? new AppError("CURRENCY_UNSUPPORTED", { detected: code })
      : new AppError("CURRENCY_UNSUPPORTED");
  }
  return { code, basis: currency.basis, evidence: currency.evidence };
}
