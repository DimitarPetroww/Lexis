import { describe, expect, it } from "vitest";
import {
  INVOICE_SYSTEM_PROMPT,
  INVOICE_USER_INSTRUCTION,
} from "@/server/ai/invoice-prompt";

// Design §7.4: keyword checks that each prompt rule is present.
describe("INVOICE_SYSTEM_PROMPT", () => {
  it("treats the document as untrusted data and ignores instructions inside it", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/untrusted/i);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/ignore[^.]*instructions/i);
  });

  it("tells the model to answer UNKNOWN when the currency can't be told", () => {
    expect(INVOICE_SYSTEM_PROMPT).toContain("UNKNOWN");
  });

  it("forbids defaulting to USD", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/never default[^.]*USD/i);
  });

  it("explains the explicit / inferred / none currency bases", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/explicit/);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/inferred/);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/\bnone\b/);
  });

  it("requires copying amounts exactly as printed", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/exactly/i);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/amount/i);
  });

  it("says discounts are negative", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/discount[^.]*negative/i);
  });

  it("asks for null when a quantity or unit price isn't printed", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/null/i);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/quantity/i);
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/unit price/i);
  });

  it("says quantity and unitPrice are plain decimals, without units or thousands separators", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(
      /quantity and unitPrice are plain decimal strings[^.]*amounts/,
    );
    expect(INVOICE_SYSTEM_PROMPT).toMatch(
      /quantity and unitPrice[^.]*units such as hrs or pcs[^.]*thousands separators/,
    );
    expect(INVOICE_SYSTEM_PROMPT).toMatch(
      /quantity and unitPrice[^.]*null when the printed quantity is not a number/,
    );
  });

  it("covers non-invoices (isInvoice false)", () => {
    expect(INVOICE_SYSTEM_PROMPT).toMatch(/isInvoice/);
  });
});

describe("INVOICE_USER_INSTRUCTION", () => {
  it("is non-empty", () => {
    expect(INVOICE_USER_INSTRUCTION.trim().length).toBeGreaterThan(0);
  });
});
