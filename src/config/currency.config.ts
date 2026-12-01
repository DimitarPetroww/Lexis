export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP"] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export interface CurrencyMeta {
  code: CurrencyCode;
  symbol: string;
  name: string;
  locale: string;
  minorUnits: number;
}

const DISPLAY_ORDER: readonly CurrencyCode[] = ["USD", "EUR", "GBP"];

export const currencyConfig = {
  supported: SUPPORTED_CURRENCIES,
  /** displayCurrencies = source first, then the others in this order. */
  displayOrder: DISPLAY_ORDER,
  meta: {
    USD: {
      code: "USD",
      symbol: "$",
      name: "US dollar",
      locale: "en-US",
      minorUnits: 2,
    },
    EUR: {
      code: "EUR",
      symbol: "€",
      name: "Euro",
      locale: "en-IE",
      minorUnits: 2,
    },
    GBP: {
      code: "GBP",
      symbol: "£",
      name: "Pound sterling",
      locale: "en-GB",
      minorUnits: 2,
    },
  } satisfies Record<CurrencyCode, CurrencyMeta>,
  /** Significant digits for the local decimal.js clone. */
  decimalPrecision: 40,
} as const;

export function isSupportedCurrency(code: string): code is CurrencyCode {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(code);
}

/** Display order minus the source currency. */
export function otherCurrencies(source: CurrencyCode): CurrencyCode[] {
  return currencyConfig.displayOrder.filter((code) => code !== source);
}
