import Anthropic from "@anthropic-ai/sdk";
import { vi, type Mock } from "vitest";

export type FakeParseResponse = {
  stop_reason:
    | "end_turn"
    | "max_tokens"
    | "refusal"
    | "stop_sequence"
    | "pause_turn"
    | "tool_use";
  parsed_output: unknown | null;
  model?: string;
  usage?: { input_tokens: number; output_tokens: number };
};

export type FakeParseStep = FakeParseResponse | Error;

/** The message object the fake `parse` resolves with (a subset of `ParsedMessage`). */
export interface FakeParsedMessage {
  id: string;
  type: "message";
  role: "assistant";
  content: [];
  model: string;
  stop_reason: FakeParseResponse["stop_reason"];
  stop_sequence: null;
  parsed_output: unknown | null;
  usage: { input_tokens: number; output_tokens: number };
}

export type FakeParseFn = (
  params: Record<string, unknown>,
  options?: Record<string, unknown>,
) => Promise<FakeParsedMessage>;

/**
 * A fake Anthropic client exposing only `messages.parse`.
 * Each call consumes the next step: a response resolves, an `Error` rejects,
 * and a call with no step left rejects with a plain Error.
 */
export function createFakeAnthropicClient(steps: FakeParseStep[]): {
  client: Pick<Anthropic, "messages">;
  parse: Mock<FakeParseFn>;
  requests(): Array<Record<string, unknown>>;
} {
  const queue = [...steps];
  let counter = 0;
  const parse = vi.fn<FakeParseFn>(async (params) => {
    const step = queue.shift();
    if (step === undefined) {
      throw new Error("fake-anthropic: parse called more times than scripted");
    }
    if (step instanceof Error) {
      throw step;
    }
    counter += 1;
    const requestedModel =
      typeof params.model === "string" ? params.model : "unknown-model";
    return {
      id: `msg_fake_${counter}`,
      type: "message",
      role: "assistant",
      content: [],
      model: step.model ?? requestedModel,
      stop_reason: step.stop_reason,
      stop_sequence: null,
      parsed_output: step.parsed_output,
      usage: step.usage ?? { input_tokens: 1000, output_tokens: 200 },
    };
  });
  // The single cast: the fake only implements `messages.parse`.
  const client = { messages: { parse } } as unknown as Pick<
    Anthropic,
    "messages"
  >;
  return {
    client,
    parse,
    requests: () => parse.mock.calls.map((call) => call[0]),
  };
}

export const ok = (parsed: unknown, model?: string): FakeParseResponse => ({
  stop_reason: "end_turn",
  parsed_output: parsed,
  ...(model === undefined ? {} : { model }),
});

export const refusal = (): FakeParseResponse => ({
  stop_reason: "refusal",
  parsed_output: null,
});

export const truncated = (): FakeParseResponse => ({
  stop_reason: "max_tokens",
  parsed_output: null,
});

export const nullOutput = (): FakeParseResponse => ({
  stop_reason: "end_turn",
  parsed_output: null,
});

export type SdkErrorKind =
  | "badRequest"
  | "auth"
  | "permission"
  | "notFound"
  | "rateLimit"
  | "server"
  | "overloaded"
  | "connection"
  | "timeout";

const STATUS_BY_KIND = {
  badRequest: { status: 400, type: "invalid_request_error" },
  auth: { status: 401, type: "authentication_error" },
  permission: { status: 403, type: "permission_error" },
  notFound: { status: 404, type: "not_found_error" },
  rateLimit: { status: 429, type: "rate_limit_error" },
  server: { status: 500, type: "api_error" },
  overloaded: { status: 529, type: "overloaded_error" },
} as const;

/** Builds a real SDK error instance of the requested kind. */
export function makeSdkError(kind: SdkErrorKind): Error {
  if (kind === "connection") {
    return new Anthropic.APIConnectionError({ message: "Connection error." });
  }
  if (kind === "timeout") {
    return new Anthropic.APIConnectionTimeoutError();
  }
  const { status, type } = STATUS_BY_KIND[kind];
  return Anthropic.APIError.generate(
    status,
    { type: "error", error: { type, message: `fake ${kind}` } },
    undefined,
    new Headers(),
  );
}

/** What the SDK throws when structured output can't be parsed. */
export function makeStructuredOutputParseError(): Error {
  return new Anthropic.AnthropicError("Failed to parse structured output");
}
