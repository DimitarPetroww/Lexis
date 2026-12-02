import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { aiConfig, type AiConfig } from "@/config/ai.config";
import { AppError } from "@/lib/errors";
import type { Extraction } from "@/lib/schemas/extraction.schema";
import {
  buildExtractionRequest,
  createInvoiceExtractor,
  extractionOutputFormat,
  type ExtractionOutcome,
} from "@/server/ai/extract-invoice";
import {
  INVOICE_SYSTEM_PROMPT,
  INVOICE_USER_INSTRUCTION,
} from "@/server/ai/invoice-prompt";
import type { Logger } from "@/server/log";
import {
  createFakeAnthropicClient,
  makeSdkError,
  makeStructuredOutputParseError,
  nullOutput,
  ok,
  rawText,
  refusal,
  truncated,
  type FakeParseStep,
  type SdkErrorKind,
} from "../../../test/support/fake-anthropic";
import { makeExtraction } from "../../../test/support/invoice-fixtures";

const SONNET = "claude-sonnet-5-5";
const OPUS = "claude-opus-5-5";

// Small byte payload; its base64 is what must reach the API (and never the logs).
const PDF = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0xff, 0x00, 0x7f,
]);
const PDF_BASE64 = Buffer.from(PDF).toString("base64");

const FORBIDDEN_KEYS = [
  "thinking",
  "temperature",
  "top_p",
  "top_k",
  "fallbacks",
  "betas",
];

// Variants of the canonical extraction.
const valid = makeExtraction();
const totalMismatch = makeExtraction({ total: "1499.80" }); // off by 1.00
const subtotalMismatch = makeExtraction({
  subtotal: "1249.50",
  total: "1499.30",
});
const totalNull = makeExtraction({ total: null });
const schemaInvalid = {
  ...makeExtraction(),
  lineItems: [
    {
      description: "Consulting, November",
      quantity: "10",
      unitPrice: "120.00",
      amount: "1,200.00",
    },
  ],
};
const notAnInvoice = makeExtraction({
  isInvoice: false,
  lineItems: [],
  subtotal: null,
  charges: [],
  total: null,
  currency: { code: "UNKNOWN", basis: "none", evidence: "" },
});
// A distinguishable, acceptable escalation result.
const escalationValid: Extraction = makeExtraction({
  lineItems: [
    {
      description: "Consulting (escalated read)",
      quantity: "10",
      unitPrice: "120.00",
      amount: "1200.00",
    },
    {
      description: "Hosting",
      quantity: "1",
      unitPrice: "49.00",
      amount: "49.00",
    },
  ],
});

function setup(
  steps: FakeParseStep[],
  options: { config?: AiConfig; logger?: Logger } = {},
) {
  const fake = createFakeAnthropicClient(steps);
  const extractor = createInvoiceExtractor({
    client: fake.client,
    config: options.config ?? aiConfig,
    ...(options.logger ? { logger: options.logger } : {}),
  });
  return { fake, extractor };
}

async function run(
  steps: FakeParseStep[],
  options: { config?: AiConfig; logger?: Logger } = {},
) {
  const { fake, extractor } = setup(steps, options);
  let outcome: ExtractionOutcome | undefined;
  let error: unknown;
  try {
    outcome = await extractor.extract(PDF);
  } catch (e) {
    error = e;
  }
  const calls = fake.parse.mock.calls.length;
  // Never more than two attempts, in any scenario.
  expect(calls).toBeLessThanOrEqual(2);
  return { fake, outcome, error, calls };
}

function expectAppErrorCode(error: unknown, code: string) {
  expect(error).toBeInstanceOf(AppError);
  expect(error instanceof AppError ? error.code : null).toBe(code);
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

function expectRequestShape(
  request: Record<string, unknown> | undefined,
  model: string,
  effort: string,
) {
  expect(request).toBeDefined();
  const req = asRecord(request);
  expect(req.model).toBe(model);
  expect(req.max_tokens).toBe(16000);
  const outputConfig = asRecord(req.output_config);
  expect(outputConfig.effort).toBe(effort);
  expect(outputConfig.format).toBeDefined();
  expect(req.system).toBe(INVOICE_SYSTEM_PROMPT);

  const messages = req.messages;
  expect(Array.isArray(messages)).toBe(true);
  const list = Array.isArray(messages) ? messages : [];
  expect(list).toHaveLength(1);
  const [message] = list;
  expect(asRecord(message).role).toBe("user");
  const content = asRecord(message).content;
  expect(Array.isArray(content)).toBe(true);
  const blocks = Array.isArray(content) ? content : [];
  expect(blocks[0]).toEqual({
    type: "document",
    source: { type: "base64", media_type: "application/pdf", data: PDF_BASE64 },
  });
  expect(blocks[1]).toEqual({ type: "text", text: INVOICE_USER_INSTRUCTION });

  for (const key of FORBIDDEN_KEYS) {
    expect(Object.keys(req)).not.toContain(key);
  }
  expect(list.every((m) => asRecord(m).role !== "assistant")).toBe(true);
}

describe("request shape", () => {
  it("the first call targets Sonnet 5.5 at low effort with the PDF before the instruction", async () => {
    const { fake } = await run([ok(valid)]);
    expectRequestShape(fake.requests()[0], SONNET, "low");
  });

  it("passes the 60 s per-request timeout as the second argument", async () => {
    const { fake } = await run([ok(valid)]);
    expect(asRecord(fake.parse.mock.calls[0]?.[1]).timeout).toBe(60000);
  });

  it("the escalation call targets Opus 5.5 at medium effort with the same base64 data", async () => {
    const { fake } = await run([refusal(), ok(valid)]);
    expectRequestShape(fake.requests()[1], OPUS, "medium");
    expect(asRecord(fake.parse.mock.calls[1]?.[1]).timeout).toBe(60000);
  });

  it("uses the models from the injected config", async () => {
    const config: AiConfig = {
      ...aiConfig,
      primary: { ...aiConfig.primary, model: "custom-primary" },
      escalation: { ...aiConfig.escalation, model: "custom-escalation" },
    };
    const { fake, outcome } = await run([refusal(), ok(valid)], { config });
    expect(fake.requests().map((r) => r.model)).toEqual([
      "custom-primary",
      "custom-escalation",
    ]);
    expect(outcome?.model).toBe("custom-escalation");
  });

  it("buildExtractionRequest produces the same params for a given attempt", () => {
    const params = asRecord(
      buildExtractionRequest(aiConfig.escalation, PDF_BASE64),
    );
    expectRequestShape(params, OPUS, "medium");
  });
});

describe("primary outcome (escalation trigger table)", () => {
  it("acceptable → one call, primary returned, escalated false", async () => {
    const { outcome, calls, error } = await run([ok(valid)]);
    expect(error).toBeUndefined();
    expect(calls).toBe(1);
    expect(outcome).toEqual({
      extraction: valid,
      model: SONNET,
      escalated: false,
    });
  });

  it("refusal → escalates", async () => {
    const { outcome, calls } = await run([refusal(), ok(escalationValid)]);
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      extraction: escalationValid,
      model: OPUS,
      escalated: true,
    });
  });

  it("max_tokens → escalates", async () => {
    const { outcome, calls } = await run([truncated(), ok(escalationValid)]);
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
  });

  it.each(["stop_sequence", "pause_turn", "tool_use"] as const)(
    "any other non-end_turn stop reason (%s) → escalates even with output",
    async (stopReason) => {
      const { outcome, calls } = await run([
        { stop_reason: stopReason, parsed_output: valid },
        ok(escalationValid),
      ]);
      expect(calls).toBe(2);
      expect(outcome?.extraction).toEqual(escalationValid);
    },
  );

  it("parsed_output null with end_turn → escalates", async () => {
    const { outcome, calls } = await run([nullOutput(), ok(escalationValid)]);
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
  });

  it('schema-invalid parsed output (amount "1,200.00") → escalates', async () => {
    const { outcome, calls } = await run([
      ok(schemaInvalid),
      ok(escalationValid),
    ]);
    expect(calls).toBe(2);
    expect(outcome?.extraction).toEqual(escalationValid);
  });

  it("parse throws a structured-output parse error (AnthropicError, not APIError) → escalates", async () => {
    const { outcome, calls } = await run([
      makeStructuredOutputParseError(),
      ok(escalationValid),
    ]);
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
  });

  it.each<[string, Error]>([
    ["SyntaxError", new SyntaxError("Unexpected token")],
    [
      "ZodError",
      z.object({ a: z.string() }).safeParse({ a: 1 }).error ??
        new Error("unreachable"),
    ],
  ])("parse throws a %s → escalates", async (_label, thrown) => {
    const { outcome, calls } = await run([thrown, ok(escalationValid)]);
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
  });

  it("total null with isInvoice true → escalates", async () => {
    const { outcome, calls } = await run([ok(totalNull), ok(escalationValid)]);
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
  });

  it("total check fails → escalates", async () => {
    const { outcome, calls } = await run([
      ok(totalMismatch),
      ok(escalationValid),
    ]);
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      extraction: escalationValid,
      model: OPUS,
      escalated: true,
    });
  });

  it("only the subtotal check fails → no escalation, primary returned", async () => {
    const { outcome, calls } = await run([ok(subtotalMismatch)]);
    expect(calls).toBe(1);
    expect(outcome).toEqual({
      extraction: subtotalMismatch,
      model: SONNET,
      escalated: false,
    });
  });

  it("isInvoice false → no escalation, primary returned", async () => {
    const { outcome, calls } = await run([ok(notAnInvoice)]);
    expect(calls).toBe(1);
    expect(outcome).toEqual({
      extraction: notAnInvoice,
      model: SONNET,
      escalated: false,
    });
  });

  it("currency UNKNOWN (total OK) → no escalation", async () => {
    const unknown = makeExtraction({
      currency: { code: "UNKNOWN", basis: "none", evidence: "" },
    });
    const { outcome, calls } = await run([ok(unknown)]);
    expect(calls).toBe(1);
    expect(outcome?.extraction).toEqual(unknown);
    expect(outcome?.escalated).toBe(false);
  });

  it("currency JPY (total OK) → no escalation", async () => {
    const jpy = makeExtraction({
      currency: { code: "JPY", basis: "explicit", evidence: "¥" },
    });
    const { outcome, calls } = await run([ok(jpy)]);
    expect(calls).toBe(1);
    expect(outcome?.extraction).toEqual(jpy);
  });

  it("a total within the injected reconciliation tolerance → no escalation", async () => {
    const { fake } = setup([ok(totalMismatch)]);
    const extractor = createInvoiceExtractor({
      client: fake.client,
      config: aiConfig,
      reconciliation: { baseTolerance: "1", perLineTolerance: "0" },
    });
    const outcome = await extractor.extract(PDF);
    expect(fake.parse).toHaveBeenCalledTimes(1);
    expect(outcome.escalated).toBe(false);
  });

  it.each<SdkErrorKind>([
    "badRequest",
    "auth",
    "permission",
    "notFound",
    "rateLimit",
    "server",
    "overloaded",
    "connection",
    "timeout",
  ])(
    "primary throws SDK %s → rejects with that same instance, no escalation",
    async (kind) => {
      const sdkError = makeSdkError(kind);
      const { error, calls } = await run([sdkError, ok(valid)]);
      expect(calls).toBe(1);
      expect(error).toBe(sdkError);
    },
  );

  it("a non-SDK programming error (TypeError) is rethrown, not treated as invalid output", async () => {
    const bug = new TypeError("x");
    const { error, calls } = await run([bug, ok(valid)]);
    expect(calls).toBe(1);
    expect(error).toBe(bug);
  });
});

describe("escalation outcome table", () => {
  it("escalation acceptable → escalation returned, escalated true", async () => {
    const { outcome, calls } = await run([
      ok(totalMismatch),
      ok(escalationValid),
    ]);
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      extraction: escalationValid,
      model: OPUS,
      escalated: true,
    });
  });

  it("escalation parses but its total still mismatches → escalation returned, no throw", async () => {
    const stillWrong = makeExtraction({ total: "1500.80" });
    const { outcome, calls, error } = await run([
      ok(totalMismatch),
      ok(stillWrong),
    ]);
    expect(error).toBeUndefined();
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      extraction: stillWrong,
      model: OPUS,
      escalated: true,
    });
  });

  it("escalation parses with total null → escalation returned (parser decides TOTAL_NOT_FOUND)", async () => {
    const { outcome } = await run([ok(totalMismatch), ok(totalNull)]);
    expect(outcome).toEqual({
      extraction: totalNull,
      model: OPUS,
      escalated: true,
    });
  });

  it.each<[string, FakeParseStep]>([
    ["refuses", refusal()],
    ["returns schema-invalid output", ok(schemaInvalid)],
    ["is truncated", truncated()],
    [
      "throws a structured-output parse error",
      makeStructuredOutputParseError(),
    ],
    ["throws a rate-limit error", makeSdkError("rateLimit")],
    ["throws a server error", makeSdkError("server")],
  ])(
    "escalation %s and the primary parsed (total mismatch) → primary returned, escalated false",
    async (_label, step) => {
      const { outcome, calls, error } = await run([ok(totalMismatch), step]);
      expect(error).toBeUndefined();
      expect(calls).toBe(2);
      expect(outcome).toEqual({
        extraction: totalMismatch,
        model: SONNET,
        escalated: false,
      });
    },
  );

  it("escalation refuses and the primary parsed with total null → primary returned", async () => {
    const { outcome } = await run([ok(totalNull), refusal()]);
    expect(outcome).toEqual({
      extraction: totalNull,
      model: SONNET,
      escalated: false,
    });
  });

  it("both refuse → AppError AI_REFUSED", async () => {
    const { error, calls } = await run([refusal(), refusal()]);
    expect(calls).toBe(2);
    expectAppErrorCode(error, "AI_REFUSED");
  });

  it("primary invalid + escalation refused → AI_INVALID_OUTPUT", async () => {
    const { error, calls } = await run([ok(schemaInvalid), refusal()]);
    expect(calls).toBe(2);
    expectAppErrorCode(error, "AI_INVALID_OUTPUT");
  });

  it("primary refused + escalation invalid → AI_INVALID_OUTPUT (not both refusals)", async () => {
    const { error } = await run([refusal(), ok(schemaInvalid)]);
    expectAppErrorCode(error, "AI_INVALID_OUTPUT");
  });

  it("both max_tokens → AI_INVALID_OUTPUT", async () => {
    const { error, calls } = await run([truncated(), truncated()]);
    expect(calls).toBe(2);
    expectAppErrorCode(error, "AI_INVALID_OUTPUT");
  });

  it("primary null output + escalation parse error → AI_INVALID_OUTPUT", async () => {
    const { error } = await run([
      nullOutput(),
      makeStructuredOutputParseError(),
    ]);
    expectAppErrorCode(error, "AI_INVALID_OUTPUT");
  });

  it("primary invalid + escalation throws a server error → rejects with that SDK error", async () => {
    const sdkError = makeSdkError("server");
    const { error, calls } = await run([ok(schemaInvalid), sdkError]);
    expect(calls).toBe(2);
    expect(error).toBe(sdkError);
  });

  it("primary refused + escalation throws a rate-limit error → rejects with that SDK error", async () => {
    const sdkError = makeSdkError("rateLimit");
    const { error } = await run([refusal(), sdkError]);
    expect(error).toBe(sdkError);
  });

  it("a TypeError thrown by the escalation call is rethrown", async () => {
    const bug = new TypeError("escalation bug");
    const { error } = await run([refusal(), bug]);
    expect(error).toBe(bug);
  });
});

describe("extractionOutputFormat", () => {
  it("keeps the zodOutputFormat json_schema and parses valid JSON", () => {
    const format = extractionOutputFormat();
    expect(format.type).toBe("json_schema");
    expect(format.schema).toBeDefined();
    expect(format.parse(JSON.stringify(valid))).toEqual(valid);
  });

  it.each([
    ["refusal text", "I can't help with that"],
    ["truncated JSON", '{"isInvoice": tr'],
    ["schema-invalid JSON", JSON.stringify(schemaInvalid)],
  ])("returns null instead of throwing for %s", (_label, text) => {
    expect(extractionOutputFormat().parse(text)).toBeNull();
  });
});

describe("raw model text through the SDK's format parse", () => {
  const REFUSAL_TEXT = "I can't help with that";
  const makeLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
  const attemptOutcomes = (logger: ReturnType<typeof makeLogger>) =>
    (logger.info.mock.calls as Array<[unknown, unknown]>)
      .filter(([event]) => event === "ai.attempt")
      .map(([, fields]) => asRecord(fields));

  it("valid JSON text with end_turn → parsed and accepted", async () => {
    const { outcome, calls } = await run([
      rawText("end_turn", JSON.stringify(valid)),
    ]);
    expect(calls).toBe(1);
    expect(outcome).toEqual({
      extraction: valid,
      model: SONNET,
      escalated: false,
    });
  });

  it("refusal text with stop_reason refusal → classified as refused (escalates, usage logged)", async () => {
    const logger = makeLogger();
    const { outcome, calls, error } = await run(
      [rawText("refusal", REFUSAL_TEXT), ok(escalationValid)],
      { logger },
    );
    expect(error).toBeUndefined();
    expect(calls).toBe(2);
    expect(outcome).toEqual({
      extraction: escalationValid,
      model: OPUS,
      escalated: true,
    });
    const [first] = attemptOutcomes(logger);
    expect(first?.outcome).toBe("refused");
    expect(first?.stopReason).toBe("refusal");
    expect(first?.inputTokens).toBe(1000);
    expect(first?.outputTokens).toBe(200);
  });

  it("truncated JSON with max_tokens → invalid (escalates, usage logged)", async () => {
    const logger = makeLogger();
    const truncatedJson = JSON.stringify(valid).slice(0, 40);
    const { outcome, calls } = await run(
      [rawText("max_tokens", truncatedJson), ok(escalationValid)],
      { logger },
    );
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
    const [first] = attemptOutcomes(logger);
    expect(first?.outcome).toBe("invalid");
    expect(first?.stopReason).toBe("max_tokens");
  });

  it("schema-invalid JSON text with end_turn → invalid (escalates)", async () => {
    const logger = makeLogger();
    const { outcome, calls } = await run(
      [rawText("end_turn", JSON.stringify(schemaInvalid)), ok(escalationValid)],
      { logger },
    );
    expect(calls).toBe(2);
    expect(outcome?.escalated).toBe(true);
    expect(attemptOutcomes(logger)[0]?.outcome).toBe("invalid");
  });

  it("both attempts refuse with text → AppError AI_REFUSED", async () => {
    const { error, calls } = await run([
      rawText("refusal", REFUSAL_TEXT),
      rawText("refusal", REFUSAL_TEXT),
    ]);
    expect(calls).toBe(2);
    expectAppErrorCode(error, "AI_REFUSED");
  });

  it("refusal text then truncated JSON → AI_INVALID_OUTPUT", async () => {
    const { error } = await run([
      rawText("refusal", REFUSAL_TEXT),
      rawText("max_tokens", '{"isInvoice": tr'),
    ]);
    expectAppErrorCode(error, "AI_INVALID_OUTPUT");
  });
});

describe("outcome model", () => {
  it("reports the configured model id, not the response's model string", async () => {
    const { outcome } = await run([ok(valid, "claude-sonnet-5-5-20261201")]);
    expect(outcome?.model).toBe(SONNET);
  });

  it("reports the configured escalation model id after escalation", async () => {
    const { outcome } = await run([
      refusal(),
      ok(escalationValid, "claude-opus-5-5-20261201"),
    ]);
    expect(outcome?.model).toBe(OPUS);
  });
});

describe("logging", () => {
  const makeLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

  const loggedValues = (logger: ReturnType<typeof makeLogger>) =>
    [logger.info, logger.warn, logger.error].flatMap((fn) =>
      fn.mock.calls.flatMap((args: unknown[]) =>
        args.map((arg) => JSON.stringify(arg) ?? ""),
      ),
    );

  it.each<[string, FakeParseStep[]]>([
    ["accepted primary", [ok(valid)]],
    ["escalated", [ok(totalMismatch), ok(escalationValid)]],
    ["escalation failed", [ok(totalMismatch), refusal()]],
    ["both refused", [refusal(), refusal()]],
    ["invalid then SDK error", [ok(schemaInvalid), makeSdkError("server")]],
  ])(
    "never logs the PDF, evidence or descriptions (%s)",
    async (_label, steps) => {
      const logger = makeLogger();
      await run(steps, { logger });
      for (const value of loggedValues(logger)) {
        expect(value).not.toContain(PDF_BASE64);
        expect(value).not.toContain("Consulting");
        expect(value).not.toContain("Hosting");
        expect(value).not.toContain("VAT Reg GB123456789");
      }
    },
  );

  it("logs only primitive field values", async () => {
    const logger = makeLogger();
    await run([ok(totalMismatch), ok(escalationValid)], { logger });
    for (const fn of [logger.info, logger.warn, logger.error]) {
      for (const [event, fields] of fn.mock.calls as Array<
        [unknown, unknown]
      >) {
        expect(typeof event).toBe("string");
        for (const value of Object.values(asRecord(fields))) {
          expect(
            ["string", "number", "boolean"].includes(typeof value) ||
              value === null,
          ).toBe(true);
        }
      }
    }
  });
});
