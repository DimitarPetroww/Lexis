import { describe, expect, it } from "vitest";
import { formatErrorMessage, messages } from "@/config/messages";
import { ERROR_CODES } from "@/lib/errors";

const PLACEHOLDER = /\{[a-zA-Z]+\}/;

describe("messages.errors", () => {
  it.each([...ERROR_CODES])(
    "%s has a non-empty title and description",
    (code) => {
      const copy = messages.errors[code];
      expect(copy.title.trim().length).toBeGreaterThan(0);
      expect(copy.description.trim().length).toBeGreaterThan(0);
    },
  );

  it("has an entry for every code and nothing else", () => {
    expect(Object.keys(messages.errors).sort()).toEqual(
      [...ERROR_CODES].sort(),
    );
  });
});

describe("copy literals", () => {
  it("results badges, prefix, escalation and rates note are exact", () => {
    expect(messages.results.sourceBadge).toBe("From invoice");
    expect(messages.results.convertedBadge).toBe("Converted");
    expect(messages.results.convertedPrefix).toBe("≈");
    expect(messages.results.liveRatesBadge).toBe("Live rates");
    expect(messages.results.ratesNote).toBe(
      "ECB reference rates via {provider} · as of {date}",
    );
    expect(messages.results.escalated).toBe(
      "Double-checked with a stronger model.",
    );
  });

  it("FX_UNAVAILABLE warning is exact", () => {
    expect(messages.warnings.FX_UNAVAILABLE).toBe(
      "Couldn't load exchange rates — showing invoice currency only. Try again in a moment.",
    );
  });

  it("templates carry the placeholders the UI fills", () => {
    expect(messages.upload.limits).toContain("{maxMb}");
    expect(messages.upload.limits).toContain("{maxPages}");
    expect(messages.processing.reading).toContain("{fileName}");
    expect(messages.results.detectedFrom).toContain("{evidence}");
    expect(messages.results.unitPriceLine).toContain("{quantity}");
    expect(messages.results.unitPriceLine).toContain("{unitPrice}");
    expect(messages.results.unitPriceOnly).toContain("{unitPrice}");
    expect(messages.results.tableCaption).toContain("{currencies}");
    expect(messages.results.ready).toContain("{count}");
    expect(messages.warnings.RECONCILIATION_MISMATCH.subtotal).toContain(
      "{amount}",
    );
    expect(messages.warnings.RECONCILIATION_MISMATCH.total).toContain(
      "{amount}",
    );
  });

  it("every other UI string is non-empty", () => {
    const strings = [
      messages.app.name,
      messages.app.subtitle,
      messages.app.tagline,
      messages.upload.dropzoneLabel,
      messages.upload.inputLabel,
      messages.upload.dropPrompt,
      messages.upload.or,
      messages.upload.chooseFile,
      messages.upload.dragActive,
      messages.processing.hint,
      messages.processing.slow,
      messages.results.heading,
      messages.results.invoiceCurrency,
      messages.results.inferredNote,
      messages.results.columns.description,
      messages.results.columns.quantity,
      messages.results.rows.subtotal,
      messages.results.rows.total,
      messages.results.chargeNotIncluded,
      messages.results.notAvailable,
      messages.results.legend,
      messages.warnings.RECONCILIATION_MISMATCH.generic,
      messages.unknownCurrencyFallback,
    ];
    for (const value of strings) {
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it("subtotal and total mismatch copy differ", () => {
    expect(messages.warnings.RECONCILIATION_MISMATCH.subtotal).not.toBe(
      messages.warnings.RECONCILIATION_MISMATCH.total,
    );
  });
});

describe("formatErrorMessage", () => {
  it("CURRENCY_UNSUPPORTED names the detected currency and the supported ones", () => {
    const { description } = formatErrorMessage("CURRENCY_UNSUPPORTED", {
      detected: "JPY",
    });
    expect(description).toContain("JPY");
    expect(description).toContain("USD, EUR and GBP");
  });

  it("CURRENCY_UNSUPPORTED without details uses the unknown-currency fallback", () => {
    const { description } = formatErrorMessage("CURRENCY_UNSUPPORTED");
    expect(description).toContain(messages.unknownCurrencyFallback);
    expect(description).not.toMatch(PLACEHOLDER);
  });

  it("CURRENCY_UNSUPPORTED ignores a non-string detected value", () => {
    const { description } = formatErrorMessage("CURRENCY_UNSUPPORTED", {
      detected: 42,
    });
    expect(description).not.toMatch(PLACEHOLDER);
  });

  it("CURRENCY_UNDETECTED copy is different from CURRENCY_UNSUPPORTED", () => {
    const undetected = formatErrorMessage("CURRENCY_UNDETECTED");
    const unsupported = formatErrorMessage("CURRENCY_UNSUPPORTED", {
      detected: "JPY",
    });
    expect(undetected.title).not.toBe(unsupported.title);
    expect(undetected.description).not.toBe(unsupported.description);
  });

  it("FILE_TOO_LARGE mentions the 10 MB limit", () => {
    expect(formatErrorMessage("FILE_TOO_LARGE").description).toContain("10");
  });

  it("PDF_TOO_MANY_PAGES mentions the 20-page limit", () => {
    expect(formatErrorMessage("PDF_TOO_MANY_PAGES").description).toContain(
      "20",
    );
  });

  it.each([...ERROR_CODES])("%s leaves no unfilled {placeholder}", (code) => {
    const plain = formatErrorMessage(code);
    expect(plain.title).not.toMatch(PLACEHOLDER);
    expect(plain.description).not.toMatch(PLACEHOLDER);
    const withDetails = formatErrorMessage(code, { detected: "JPY" });
    expect(withDetails.title).not.toMatch(PLACEHOLDER);
    expect(withDetails.description).not.toMatch(PLACEHOLDER);
  });
});
