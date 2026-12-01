import Decimal from "decimal.js";
import { currencyConfig, type CurrencyCode } from "@/config/currency.config";
import { AppError } from "@/lib/errors";

/** A plain decimal string: `-?\d+(\.\d+)?`. Amounts cross boundaries in this form. */
export type DecimalString = string;

export const DECIMAL_STRING_PATTERN = /^-?\d+(\.\d+)?$/;

/** Local decimal.js constructor so the app never touches the global config. */
const MoneyDecimal = Decimal.clone({
  precision: currencyConfig.decimalPrecision,
  rounding: Decimal.ROUND_HALF_UP,
});

export function isDecimalString(value: string): boolean {
  return DECIMAL_STRING_PATTERN.test(value);
}

export function toDecimal(value: DecimalString): Decimal {
  if (!isDecimalString(value)) throw new AppError("INTERNAL");
  return new MoneyDecimal(value);
}

export function sumDecimals(values: readonly DecimalString[]): Decimal {
  return values.reduce<Decimal>(
    (sum, value) => sum.plus(toDecimal(value)),
    new MoneyDecimal(0),
  );
}

/** amount × rate, rounded half-up (ties away from zero) to the target's minor units. */
export function convert(
  amount: DecimalString,
  rate: DecimalString,
  target: CurrencyCode,
): DecimalString {
  const { minorUnits } = currencyConfig.meta[target];
  const converted = toDecimal(amount)
    .times(toDecimal(rate))
    .toDecimalPlaces(minorUnits, Decimal.ROUND_HALF_UP);
  // Avoid "-0.00" when a tiny negative rounds to zero.
  return (converted.isZero() ? converted.abs() : converted).toFixed(minorUnits);
}

/** Number of digits after the decimal point: "0.125" → 3, "12" → 0. */
export function fractionDigits(value: DecimalString): number {
  const dot = value.indexOf(".");
  return dot === -1 ? 0 : value.length - dot - 1;
}

/**
 * Formats a decimal string with the currency's pinned locale. Source values
 * keep their printed precision; converted values show the minor units. The
 * string goes straight into Intl (exact decimal), never through Number.
 */
export function formatMoney(
  value: DecimalString,
  currency: CurrencyCode,
  options: { source: boolean },
): string {
  const { locale, minorUnits } = currencyConfig.meta[currency];
  const maximumFractionDigits = options.source
    ? Math.max(minorUnits, fractionDigits(value))
    : minorUnits;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: minorUnits,
    maximumFractionDigits,
  }).format(value as Intl.StringNumericLiteral);
}
