import { describe, expect, it } from "vitest";
import {
  SUPPORTED_CURRENCIES,
  currencyConfig,
  isSupportedCurrency,
  otherCurrencies,
} from "@/config/currency.config";
import { fxConfig } from "@/config/fx.config";
import { reconciliationConfig } from "@/config/reconciliation.config";
import { siteConfig } from "@/config/site.config";
import { uiConfig } from "@/config/ui.config";
import { uploadConfig } from "@/config/upload.config";

describe("uploadConfig", () => {
  it("has the binding upload limits", () => {
    expect(uploadConfig.maxBytes).toBe(10 * 1024 * 1024);
    expect(uploadConfig.maxPages).toBe(20);
    expect(uploadConfig.maxRequestBytes).toBe(10 * 1024 * 1024 + 1024 * 1024);
  });

  it("accepts PDFs only", () => {
    expect(uploadConfig.acceptAttribute).toBe("application/pdf,.pdf");
    expect([...uploadConfig.acceptedMimeTypes]).toEqual(["application/pdf"]);
    expect([...uploadConfig.lenientMimeTypes]).toEqual([
      "",
      "application/octet-stream",
    ]);
    expect([...uploadConfig.acceptedExtensions]).toEqual([".pdf"]);
    expect(uploadConfig.pdfMagic).toBe("%PDF-");
  });

  it("names the form field and endpoint", () => {
    expect(uploadConfig.formField).toBe("file");
    expect(uploadConfig.endpoint).toBe("/api/invoices/parse");
  });
});

describe("fxConfig", () => {
  it("points at Frankfurter with a 5 s timeout and 1 h cache", () => {
    expect(fxConfig.providerName).toBe("Frankfurter");
    expect(fxConfig.baseUrl).toBe("https://api.frankfurter.dev/v1");
    expect(fxConfig.timeoutMs).toBe(5000);
    expect(fxConfig.revalidateSeconds).toBe(3600);
  });
});

describe("reconciliationConfig", () => {
  it("uses 0.01 base and per-line tolerances, as decimal strings", () => {
    expect(reconciliationConfig).toEqual({
      baseTolerance: "0.01",
      perLineTolerance: "0.01",
    });
  });
});

describe("currency config", () => {
  it("supports exactly USD, EUR, GBP", () => {
    expect([...SUPPORTED_CURRENCIES]).toEqual(["USD", "EUR", "GBP"]);
    expect([...currencyConfig.supported]).toEqual(["USD", "EUR", "GBP"]);
    expect([...currencyConfig.displayOrder]).toEqual(["USD", "EUR", "GBP"]);
    expect(currencyConfig.decimalPrecision).toBe(40);
  });

  it("every supported currency has 2 minor units and the pinned locale", () => {
    const locales = { USD: "en-US", EUR: "en-IE", GBP: "en-GB" } as const;
    for (const code of SUPPORTED_CURRENCIES) {
      const meta = currencyConfig.meta[code];
      expect(meta.code).toBe(code);
      expect(meta.minorUnits).toBe(2);
      expect(meta.locale).toBe(locales[code]);
      expect(meta.symbol.length).toBeGreaterThan(0);
      expect(meta.name.length).toBeGreaterThan(0);
    }
  });

  it.each([
    ["GBP", ["USD", "EUR"]],
    ["USD", ["EUR", "GBP"]],
    ["EUR", ["USD", "GBP"]],
  ] as const)(
    "otherCurrencies(%s) → %j (display order minus source)",
    (source, expected) => {
      expect(otherCurrencies(source)).toEqual(expected);
    },
  );

  it("isSupportedCurrency accepts the three codes only (case-sensitive)", () => {
    expect(isSupportedCurrency("USD")).toBe(true);
    expect(isSupportedCurrency("EUR")).toBe(true);
    expect(isSupportedCurrency("GBP")).toBe(true);
    expect(isSupportedCurrency("JPY")).toBe(false);
    expect(isSupportedCurrency("UNKNOWN")).toBe(false);
    expect(isSupportedCurrency("gbp")).toBe(false);
    expect(isSupportedCurrency("")).toBe(false);
  });
});

describe("uiConfig and siteConfig", () => {
  it("has the processing threshold and date locale", () => {
    expect(uiConfig.processingSlowAfterMs).toBe(10000);
    expect(uiConfig.dateLocale).toBe("en-GB");
  });

  it("names the app Lexis", () => {
    expect(siteConfig.name).toBe("Lexis");
    expect(siteConfig.title.length).toBeGreaterThan(0);
    expect(siteConfig.description.length).toBeGreaterThan(0);
  });
});
