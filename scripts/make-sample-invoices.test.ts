import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildSampleInvoices,
  type SampleInvoice,
} from "./make-sample-invoices";

const fsSpies = vi.hoisted(() => ({
  writeFile: vi.fn(async () => undefined),
  mkdir: vi.fn(async () => undefined),
  writeFileSync: vi.fn(() => undefined),
  mkdirSync: vi.fn(() => undefined),
}));

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const overrides = { writeFile: fsSpies.writeFile, mkdir: fsSpies.mkdir };
  return { ...actual, ...overrides, default: { ...actual, ...overrides } };
});

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const overrides = {
    writeFileSync: fsSpies.writeFileSync,
    mkdirSync: fsSpies.mkdirSync,
  };
  return { ...actual, ...overrides, default: { ...actual, ...overrides } };
});

const EXPECTED_NAMES = [
  "gbp-vat.pdf",
  "eur-discount.pdf",
  "usd-dollar-us-address.pdf",
  "jpy-unsupported.pdf",
  "no-currency.pdf",
];

let samples: SampleInvoice[];

beforeAll(async () => {
  samples = await buildSampleInvoices();
});

describe("buildSampleInvoices", () => {
  it("returns exactly the five sample file names", () => {
    expect(samples.map((s) => s.fileName).sort()).toEqual(
      [...EXPECTED_NAMES].sort(),
    );
    expect(samples).toHaveLength(5);
  });

  it.each(EXPECTED_NAMES)(
    "%s loads with pdf-lib and has 1–20 pages",
    async (name) => {
      const sample = samples.find((s) => s.fileName === name);
      expect(sample).toBeDefined();
      const bytes = sample?.bytes ?? new Uint8Array();
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
      expect(doc.getPageCount()).toBeLessThanOrEqual(20);
    },
  );

  it("produces distinct documents", () => {
    const sizes = new Set(samples.map((s) => s.bytes.byteLength));
    expect(sizes.size).toBeGreaterThan(1);
  });

  it("does not write to disk (importing or building)", () => {
    expect(fsSpies.writeFile).not.toHaveBeenCalled();
    expect(fsSpies.mkdir).not.toHaveBeenCalled();
    expect(fsSpies.writeFileSync).not.toHaveBeenCalled();
    expect(fsSpies.mkdirSync).not.toHaveBeenCalled();
  });
});
