# Lexis — PDF Invoice Reader: Implementation Plan

- **Spec (binding source of truth):** [`docs/superpowers/specs/2026-12-01-invoice-reader-design.md`](../specs/2026-12-01-invoice-reader-design.md) (cited below as "design §N")
- **Model decision:** [`docs/decisions/0001-ai-model-selection.md`](../../decisions/0001-ai-model-selection.md) (ADR 0001)
- **Conventions:** [`CLAUDE.md`](../../../CLAUDE.md), which every task must follow
- **Date:** 2026-12-01

## Goal

Build the local, single-user Next.js app described in the design. The user uploads one PDF invoice (≤ 10 MB, ≤ 20 pages, digital or scanned). Claude Sonnet 5.5 extracts the line items, charges, total and source currency, and escalates once to Claude Opus 5.5 when validation fails. The server converts every amount with live Frankfurter (ECB) rates. The UI shows every amount in USD, EUR and GBP, marks which values come from the invoice and which are converted, and gives a clear error for every failure mode, including undetected and unsupported currencies.

## Architecture summary

- **One Route Handler** `POST /api/invoices/parse` (multipart, field `file`, Node runtime) runs everything: content-length guard → `validateUpload` (MIME/extension, size, `%PDF-` magic bytes) → `inspectPdf` (pdf-lib: loadable, not encrypted, ≤ 20 pages) → `parser.parse(bytes)`. The parser runs extract (Claude with escalation) → assert invoice/total → resolve currency → Frankfurter rates (non-fatal) → reconcile (warnings) → `buildInvoiceView`. The response is a `200 { ok: true, data: InvoiceView }` or a `4xx/5xx { ok: false, error: { code, message, details? } }` envelope (design §6.1, §9).
- **Server services are factories that receive their dependencies as an object** (`createInvoiceExtractor({ client, config })`, `createFrankfurterRateProvider({ fetch, config })`, `createInvoiceParser({ extractor, rateProvider, clock })`). `src/app/api/invoices/parse/deps.ts` (`getDeps()`) wires the real ones, and route tests `vi.mock` it.
- **All money math happens on the server** with `decimal.js` (`src/lib/money.ts`). Amounts cross every boundary as decimal strings. The browser only formats (`Intl.NumberFormat` given the decimal string) and renders.
- **Client:** `InvoiceReader` (`"use client"`) owns `useInvoiceUpload` (a reducer state machine with fetch and an `AbortController`) and composes the dropzone, processing state, error alert and results. The copy for all of them comes from `src/config/messages.ts`.
- **Layering** (design §6.3, CLAUDE.md): `config/` holds every tunable and every string. `lib/` is pure and isomorphic. `server/**` and `config/env.ts` start with `import "server-only"`, and only `app/api/**` imports `server/`. `components/ui/` holds generic primitives. `features/invoice/` holds the invoice UI.

---

## Global Constraints

These values are binding. Every task must use them exactly. Anything here that differs from the design is a bug in this plan, so stop and ask.

### User decisions (binding)

1. **The server side is the design's Route Handler `POST /api/invoices/parse`.** No Server Actions (the user confirmed design §5 approach A).
2. **Strict TDD across stages.** Stage 2 (Task 2) writes **all** tests before any implementation code exists. It is committed "red" after two checks: `pnpm lint` passes, and every implementation test fails for the right reason (a module or export is missing or not implemented, never a typo or a broken test). From Stage 3 on, the green gate applies: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`. Stage 3 runs a reduced gate that the task spells out.
3. **Real invoices** go in git-ignored `samples/real/`. They are only for manual QA, and no test ever reads them.
4. **One commit (or a few) per stage, on `main`** of a freshly initialised repo. The API key is never committed: `.env.local` is git-ignored and `.env.example` has a placeholder only, which must not look like a key and must not contain `sk-ant`.

### AI (design §7, ADR 0001, CLAUDE.md "Claude API rules")

| Setting | Value |
|---|---|
| Primary model | `claude-sonnet-5-5` (exact string, no date suffix) |
| Primary effort | `low` |
| Escalation model | `claude-opus-5-5` (exact string, no date suffix) |
| Escalation effort | `medium` |
| `max_tokens` (both) | `16000` |
| Per-request timeout | `60_000` ms (60 s) (the TS SDK uses **milliseconds**) |
| SDK `maxRetries` | `2` |
| Escalations | at most **one** (primary → escalation, never more) |
| Env overrides | `LEXIS_AI_PRIMARY_MODEL`, `LEXIS_AI_ESCALATION_MODEL` (optional), `ANTHROPIC_API_KEY` (required, server only) |
| API | `client.messages.parse()` + `output_config: { effort, format: zodOutputFormat(ExtractionSchema) }` from `@anthropic-ai/sdk/helpers/zod` |
| Forbidden request fields | `thinking`, `temperature`, `top_p`, `top_k`, assistant prefill (any `assistant` message), `fallbacks`, `betas` |
| Content order | PDF `document` block (base64, `application/pdf`) **before** the instruction `text` block |
| Server-side fallbacks (beta) | **not used** (design §7.1, ADR 0001) |
| Route | `export const runtime = "nodejs"`, `export const maxDuration = 120` |

### Uploads and PDF (design §4, §9, §12)

| Setting | Value |
|---|---|
| Max file size | `10 * 1024 * 1024` bytes (10 MB). Larger → `FILE_TOO_LARGE` |
| Max pages | `20`. More → `PDF_TOO_MANY_PAGES` |
| Accepted MIME | `application/pdf` (lenient MIME values `""` and `application/octet-stream` pass the MIME step only when the extension is `.pdf`. The magic bytes decide on the server) |
| Accepted extension | `.pdf` (case-insensitive) |
| `<input accept>` | `application/pdf,.pdf` |
| Form field | `file` |
| Magic bytes | the first 5 bytes are `%PDF-` |
| Content-Length guard | reject with `FILE_TOO_LARGE` before `request.formData()` when `content-length` > `maxBytes + 1 MiB` (multipart overhead) |
| Endpoint path | `/api/invoices/parse` |

### FX (design §8.2)

| Setting | Value |
|---|---|
| Provider | Frankfurter (ECB reference rates), `providerName: "Frankfurter"` |
| Base URL | `https://api.frankfurter.dev/v1` |
| Request | `GET {baseUrl}/latest?base={SOURCE}&symbols={A},{B}` (literal comma, not URL-encoded; symbols in `displayOrder` minus source) |
| Timeout | `5_000` ms via `AbortSignal.timeout(timeoutMs)` |
| Cache | `fetch(url, { next: { revalidate: 3600 } })` |
| Failure | non-fatal: `rates: null`, converted columns hidden, `FX_UNAVAILABLE` warning |

### Currencies and money (design §8)

| Setting | Value |
|---|---|
| Supported | `["USD", "EUR", "GBP"]` |
| Display order | `["USD", "EUR", "GBP"]`. `displayCurrencies` = source first, then the others in this order. When `rates === null`, only `[source]` |
| Minor units | 2 for all three |
| Locales | USD `en-US`, EUR `en-IE`, GBP `en-GB` (so `€1,435.98`, `$1,566.65`, `£1,200.00`) |
| Conversion | `amount × rate`, `Decimal.ROUND_HALF_UP` (ties away from zero) to the target's minor units |
| Source values | never re-rounded. Displayed with at least the minor units, up to the printed precision (`0.125` stays `£0.125`) |
| Decimal string pattern | `^-?\d+(\.\d+)?$` |
| `decimal.js` precision | `40` significant digits (a local `Decimal.clone`) |
| Rates | Frankfurter sends JSON numbers, and each is converted **immediately** with `String(n)` (shortest round-trip) and used as a decimal string from then on. This is the only place a JS `number` touches money data |

### Reconciliation (design §7.5)

- `baseTolerance = "0.01"`, `perLineTolerance = "0.01"`. Tolerance = `max(base, perLine × lineItems.length)`, compared with `≤`.
- Only charges with `includedInTotal: true` count.
- Subtotal check (only if a subtotal is printed): `|Σ lines + Σ before_subtotal − subtotal| ≤ tol`. Failure is a warning only and never escalates.
- Total check: `base = subtotal ?? (Σ lines + Σ before_subtotal)`. `|base + Σ after_subtotal − total| ≤ tol`. Failure escalates, and a failure that persists becomes a warning.
- **There is no per-line `qty × unitPrice` check.** ADR 0001's Rationale mentions a "line qty × unit" check, but design §7.5 and §16.11 explicitly forbid it. **The design wins.**

### Error codes (design §9.2)

| Code | HTTP | When |
|---|---|---|
| `FILE_MISSING` | 400 | no `file` field / body isn't multipart |
| `FILE_NOT_PDF` | 415 | MIME/extension/magic bytes not PDF (client: MIME/extension) |
| `FILE_TOO_LARGE` | 413 | > 10 MB (content-length guard or `File.size`) |
| `PDF_UNREADABLE` | 422 | pdf-lib can't load it, it's encrypted, or it has 0 pages |
| `PDF_TOO_MANY_PAGES` | 422 | > 20 pages |
| `NOT_AN_INVOICE` | 422 | `isInvoice === false` |
| `TOTAL_NOT_FOUND` | 422 | `total === null` (after escalation) |
| `CURRENCY_UNDETECTED` | 422 | `code === "UNKNOWN"` or `basis === "none"` (or empty code) |
| `CURRENCY_UNSUPPORTED` | 422 | code not in USD/EUR/GBP; `details: { detected: "<CODE>" }` |
| `AI_REFUSED` | 422 | both attempts refused |
| `AI_INVALID_OUTPUT` | 502 | both attempts failed and not both were refusals (unparseable / truncated / schema-invalid) |
| `AI_RATE_LIMITED` | 503 | `Anthropic.RateLimitError` (after SDK retries) |
| `AI_UNAVAILABLE` | 502 | `Anthropic.InternalServerError` / other `APIError` ≥ 500 / `APIConnectionError` (incl. `APIConnectionTimeoutError`) |
| `AI_MISCONFIGURED` | 500 | `AuthenticationError` (401), `PermissionDeniedError` (403), `BadRequestError` (400), `NotFoundError` (404, bad model id), other 4xx `APIError`, or a missing API key |
| `INTERNAL` | 500 | anything else (logged with code only, never invoice contents) |
| `NETWORK` | — | client only: `fetch` rejected (offline). `toHttpStatus` does not accept it |

Warning codes (inside `InvoiceView.warnings`, never HTTP errors): `RECONCILIATION_MISMATCH`, `FX_UNAVAILABLE`.

Error precedence inside the parser: `NOT_AN_INVOICE` → `TOTAL_NOT_FOUND` → `CURRENCY_UNDETECTED` / `CURRENCY_UNSUPPORTED` → (FX and reconciliation produce warnings only).

### Escalation policy (design §7.2), normative

The primary attempt is **acceptable** iff `stop_reason === "end_turn"` **and** `parsed_output !== null` **and** `ExtractionSchema.safeParse(parsed_output).success` **and** (`isInvoice === false` **or** (`total !== null` **and** `reconcile(...).totalOk`)).

| Primary outcome | Action |
|---|---|
| acceptable | return primary, `escalated: false` (one `parse` call) |
| `stop_reason` `refusal` | escalate |
| `stop_reason` `max_tokens` (or any non-`end_turn`) | escalate |
| `parsed_output === null` | escalate |
| schema-invalid output (Zod fails, e.g. `"1,200.00"`), or `parse()` throws a non-`APIError` `Anthropic.AnthropicError` / `SyntaxError` / `ZodError` | escalate |
| `isInvoice: true`, `total === null` | escalate |
| total check fails | escalate |
| only the subtotal check fails | **no** escalation (warning later) |
| `isInvoice === false` | **no** escalation → parser throws `NOT_AN_INVOICE` |
| currency `UNKNOWN` / unsupported (with total OK) | **no** escalation → parser throws a currency error |
| `parse()` throws an `Anthropic.APIError` subclass (400/401/403/404/429/5xx/connection/timeout) | **no** escalation; rethrow the SDK error unchanged (the route maps it) |

| Escalation outcome | Action |
|---|---|
| acceptable | return escalation, `escalated: true` |
| parsed and schema-valid but not acceptable (total mismatch, or `total === null`) | return escalation, `escalated: true` (the parser adds `RECONCILIATION_MISMATCH` or throws `TOTAL_NOT_FOUND`) |
| failed (refusal / invalid / `APIError`), primary parsed and schema-valid | return primary, `escalated: false` (the parser adds the warning or the error from primary's content) |
| failed with `APIError`, primary did not parse | rethrow escalation's SDK error |
| refused, primary also refused | throw `AppError("AI_REFUSED")` |
| failed otherwise, primary did not parse | throw `AppError("AI_INVALID_OUTPUT")` |

`escalated` is `true` exactly when the returned extraction came from the escalation model. `model` is the id of the model that produced it.

### Copy literals that tests rely on (exact)

| Key (in `messages`) | Exact value |
|---|---|
| `results.sourceBadge` | `From invoice` |
| `results.convertedBadge` | `Converted` |
| `results.convertedPrefix` | `≈` |
| `results.liveRatesBadge` | `Live rates` |
| `results.ratesNote` | `ECB reference rates via {provider} · as of {date}` |
| `results.escalated` | `Double-checked with a stronger model.` |
| `warnings.FX_UNAVAILABLE` | `Couldn't load exchange rates — showing invoice currency only. Try again in a moment.` |

Each of the other strings is the builder's choice (design §15), within the meanings in design §9 and §10. **Tests never hard-code them.** They import `messages` / `formatErrorMessage` / `fillTemplate` and compare against those.

### Process constraints

- Node ≥ 22 (machine has 24), pnpm 10.
- No live network in tests. `fetch` is always injected or stubbed, and the Anthropic client is always fake.
- Never log invoice contents, evidence strings, file names or the API key. Logger fields are primitives only (code, model, durations, token counts, stop reason).
- Never write uploads to disk (`pnpm samples` writes *generated* samples only).
- No `any`; prefer `import type`; one component per file, PascalCase, named export, props as `interface XProps`.

---

## Shared Interfaces

**This section is the contract between the Stage 2 (tests) agent and the Stage 3/4 (implementation) agents.** Paths, export names, signatures and DOM queries must match exactly. `@/` = `src/`. If an implementer needs an extra helper, they may add it, but they may not rename or reshape anything listed here.

### Test infrastructure (Stage 1 creates; Stage 2 adds `test/support/*`)

- Vitest projects (in `vitest.config.mts`):
  - `node`: environment `node`, include `src/**/*.test.ts`, `test/**/*.test.ts`, `scripts/**/*.test.ts`.
  - `dom`: environment `jsdom`, include `src/**/*.test.tsx`, `setupFiles: ["./test/setup/dom.ts"]`.
  - **Rule: a `.test.ts` file runs in node and a `.test.tsx` file runs in jsdom.** Hook tests are therefore `.test.tsx`.
- Aliases (Vitest only): `{ find: /^@\//, replacement: "<abs>/src/" }`, `{ find: /^server-only$/, replacement: "<abs>/test/setup/server-only.ts" }` (an empty module, `export {}`).
- `test/setup/dom.ts`: `import "@testing-library/jest-dom/vitest";` plus `afterEach(cleanup)` from `@testing-library/react`.
- No Vitest globals: tests import `describe, it, expect, vi, beforeEach, afterEach` from `"vitest"`.
- Run one project: `pnpm test --project node` / `pnpm test --project dom`.

### `test/support/` helpers (Stage 2 writes; implementation never imports them)

```ts
// test/support/pdf-fixtures.ts  (uses pdf-lib only)
export async function makePdf(opts?: { pages?: number; lines?: string[] }): Promise<Uint8Array>; // default 1 page
export async function makeValidPdf(): Promise<Uint8Array>;            // 1 page, text "Invoice"
export async function makeManyPagesPdf(pages?: number): Promise<Uint8Array>; // default 21
export async function makeEncryptedLikePdf(): Promise<Uint8Array>;
//   Approach: build a 1-page doc, register an object { Filter: /Standard } and set
//   doc.context.trailerInfo.Encrypt = ref before save(); PDFDocument.load() must then reject
//   (EncryptedPDFError). If the installed pdf-lib doesn't write it, inject "/Encrypt <existing ref>"
//   into the trailer with { useObjectStreams: false }. The sanity test below proves it.
export const GARBAGE_PDF_BYTES: Uint8Array;   // "%PDF-1.7\n" + non-PDF junk (magic OK, unloadable)
export const NOT_A_PDF_BYTES: Uint8Array;     // PNG signature + junk
export function toFile(bytes: Uint8Array, name?: string, type?: string): File; // defaults "invoice.pdf", "application/pdf"; copies into a fresh ArrayBuffer for BlobPart typing
export function makeUploadRequest(file?: File | string | null, init?: { headers?: Record<string, string> }): Request;
//   POST http://localhost/api/invoices/parse with FormData; file === null → no "file" field;
//   string → field "file" is a plain string (→ FILE_MISSING).

// test/support/fake-anthropic.ts
import type Anthropic from "@anthropic-ai/sdk";
export type FakeParseResponse = {
  stop_reason: "end_turn" | "max_tokens" | "refusal" | "stop_sequence" | "pause_turn" | "tool_use";
  parsed_output: unknown | null;
  model?: string;
  usage?: { input_tokens: number; output_tokens: number };
};
export type FakeParseStep = FakeParseResponse | Error;
export function createFakeAnthropicClient(steps: FakeParseStep[]): {
  client: Pick<Anthropic, "messages">;      // the single cast lives here
  parse: import("vitest").Mock;             // each call consumes the next step; Error → rejects; no step left → throws
  requests(): Array<Record<string, unknown>>; // first arg of each call
};
export const ok: (parsed: unknown, model?: string) => FakeParseResponse;       // end_turn
export const refusal: () => FakeParseResponse;                                 // refusal, null output
export const truncated: () => FakeParseResponse;                               // max_tokens, null output
export const nullOutput: () => FakeParseResponse;                              // end_turn, null output
export type SdkErrorKind = "badRequest" | "auth" | "permission" | "notFound" | "rateLimit"
  | "server" | "overloaded" | "connection" | "timeout";
export function makeSdkError(kind: SdkErrorKind): Error;
//   Uses Anthropic.APIError.generate(status, body, message, new Headers()) for status errors
//   (400,401,403,404,429,500,529), new Anthropic.APIConnectionError({ message }) and
//   new Anthropic.APIConnectionTimeoutError(). Only this helper knows the constructors.
export function makeStructuredOutputParseError(): Error; // new Anthropic.AnthropicError("Failed to parse structured output")

// test/support/fake-fetch.ts
export type FetchCall = { url: string; init: (RequestInit & { next?: { revalidate?: number | false } }) | undefined };
export function createFakeFetch(handler: (url: string, init?: RequestInit) => Promise<Response> | Response): {
  fetch: import("@/server/fx/frankfurter").FetchLike; calls: FetchCall[];
};
export function jsonResponse(body: unknown, init?: ResponseInit): Response;
export function frankfurterBody(base: string, rates: Record<string, number>, date?: string): object; // default date "2026-12-01", amount 1.0
export function hangingFetchUntilAbort(): import("@/server/fx/frankfurter").FetchLike; // rejects with init.signal.reason on abort

// test/support/invoice-fixtures.ts  (plain literals, NO implementation imports except `import type`)
export function makeExtraction(overrides?: Partial<Extraction>): Extraction;
//   GBP, basis "explicit", evidence "£ symbol and VAT Reg GB123456789", isInvoice true,
//   lineItems: [{ "Consulting, November", quantity "10", unitPrice "120.00", amount "1200.00" },
//               { "Hosting", quantity "1", unitPrice "49.00", amount "49.00" }],
//   subtotal "1249.00",
//   charges: [{ kind "tax", label "VAT 20%", amount "249.80", position "after_subtotal", includedInTotal true }],
//   total "1498.80"
export const FIXTURE_RATES: { USD: "1.30554"; EUR: "1.19665" }; // GBP → X
export function makeRateQuote(overrides?: Partial<RateQuote>): RateQuote;
//   { base "GBP", date "2026-12-01", fetchedAt "2026-12-01T12:00:00.000Z", rates FIXTURE_RATES }
export function makeInvoiceView(overrides?: Partial<InvoiceView>): InvoiceView; // literal, values below
export function makeFxUnavailableView(): InvoiceView; // GBP only, rates null, displayCurrencies ["GBP"], warnings [{ code: "FX_UNAVAILABLE" }]
export function makeExtractionResponse(e?: Extraction): FakeParseResponse; // ok(e)

// test/support/fixtures.test.ts: sanity tests for the helpers (these PASS in Stage 2):
//   valid pdf loads with 1 page; many-pages has 21; encrypted-like rejects on PDFDocument.load;
//   GARBAGE loads-fails or yields 0 pages; toFile keeps name/type/size; fixture view numbers below.
```

**Canonical fixture numbers** (GBP source; `makeInvoiceView()` and `buildInvoiceView` must agree exactly):

| Row | GBP (source) | USD (×1.30554) | EUR (×1.19665) |
|---|---|---|---|
| Consulting, November amount | `1200.00` | `1566.65` | `1435.98` |
| unit price (qty `10`) | `120.00` | `156.66` | `143.60` |
| Hosting amount | `49.00` | `63.97` | `58.64` |
| unit price (qty `1`) | `49.00` | `63.97` | `58.64` |
| Subtotal | `1249.00` | `1630.62` | `1494.62` |
| VAT 20% (included) | `249.80` | `326.12` | `298.92` |
| Total | `1498.80` | `1956.74` | `1793.54` |

`makeInvoiceView()` also has: `sourceCurrency "GBP"`, `currencyDetection { basis "explicit", evidence "£ symbol and VAT Reg GB123456789" }`, `displayCurrencies ["GBP","USD","EUR"]`, `rates { provider "Frankfurter", date "2026-12-01", fetchedAt "2026-12-01T12:00:00.000Z", values { USD "1.30554", EUR "1.19665" } }`, `warnings []`, `meta { model "claude-sonnet-5-5", escalated false, durationMs 4200 }`. Formatted with the pinned locales, these render as `£1,200.00`, `≈ $1,566.65`, `≈ €1,435.98`, and so on, and the rates date renders as `1 Dec 2026`.

### `src/config/` (Stage 3)

All files are `as const` objects, isomorphic, with no `server-only` (except `env.ts`).

```ts
// src/config/site.config.ts
export const siteConfig: { name: "Lexis"; title: string; description: string };

// src/config/upload.config.ts
export const uploadConfig: {
  maxBytes: 10485760; maxPages: 20; maxRequestBytes: number /* maxBytes + 1048576 */;
  acceptedMimeTypes: readonly ["application/pdf"]; lenientMimeTypes: readonly ["", "application/octet-stream"];
  acceptedExtensions: readonly [".pdf"]; acceptAttribute: "application/pdf,.pdf";
  formField: "file"; pdfMagic: "%PDF-"; endpoint: "/api/invoices/parse";
};
export type UploadConfig = typeof uploadConfig;

// src/config/ai.config.ts
export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max"; // must be assignable to the SDK's output_config.effort; narrow (never cast) if tsc says so
export interface AiAttemptConfig { model: string; effort: AiEffort; maxTokens: number }
export interface AiConfig { primary: AiAttemptConfig; escalation: AiAttemptConfig; requestTimeoutMs: number; maxRetries: number }
export const aiConfig: AiConfig; // { primary: {claude-sonnet-5-5, low, 16000}, escalation: {claude-opus-5-5, medium, 16000}, requestTimeoutMs: 60000, maxRetries: 2 }
export function resolveAiConfig(overrides: { primaryModel?: string; escalationModel?: string }): AiConfig; // empty/whitespace overrides ignored

// src/config/currency.config.ts
export const SUPPORTED_CURRENCIES: readonly ["USD", "EUR", "GBP"];
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];
export interface CurrencyMeta { code: CurrencyCode; symbol: string; name: string; locale: string; minorUnits: number }
export const currencyConfig: {
  supported: typeof SUPPORTED_CURRENCIES; displayOrder: readonly CurrencyCode[] /* USD, EUR, GBP */;
  meta: Record<CurrencyCode, CurrencyMeta>; decimalPrecision: 40;
};
export function isSupportedCurrency(code: string): code is CurrencyCode;
export function otherCurrencies(source: CurrencyCode): CurrencyCode[]; // displayOrder minus source

// src/config/fx.config.ts
export interface FxConfig { providerName: string; baseUrl: string; timeoutMs: number; revalidateSeconds: number }
export const fxConfig: FxConfig; // { "Frankfurter", "https://api.frankfurter.dev/v1", 5000, 3600 }

// src/config/reconciliation.config.ts
export interface ReconciliationConfig { baseTolerance: string; perLineTolerance: string }
export const reconciliationConfig: ReconciliationConfig; // { "0.01", "0.01" }

// src/config/ui.config.ts
export const uiConfig: { processingSlowAfterMs: 10000; dateLocale: "en-GB" };

// src/config/env.ts — first line: import "server-only";
export interface ServerEnv { ANTHROPIC_API_KEY: string; LEXIS_AI_PRIMARY_MODEL?: string; LEXIS_AI_ESCALATION_MODEL?: string }
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv; // Zod; missing/blank key → throw new AppError("AI_MISCONFIGURED"); trims values
export function getServerEnv(): ServerEnv; // memoized parseServerEnv(process.env)

// src/config/messages.ts
import type { ErrorCode, ErrorDetails } from "@/lib/errors";
export interface ErrorCopy { title: string; description: string } // description may hold {detected} {supported} {maxMb} {maxPages}
export const messages: {
  app: { name: string; subtitle: string; tagline: string };
  upload: {
    dropzoneLabel: string;   // accessible name of the dropzone <button>
    inputLabel: string;      // aria-label of the hidden <input type="file">
    dropPrompt: string;      // "Drag & drop a PDF invoice here"
    or: string;
    chooseFile: string;      // visual "Choose file"
    limits: string;          // template "PDF · max {maxMb} MB · {maxPages} pages"
    dragActive: string;
  };
  processing: { reading: string /* "Reading {fileName}…" */; hint: string; slow: string };
  results: {
    heading: string; invoiceCurrency: string; detectedFrom: string /* "Detected from: {evidence}" */;
    inferredNote: string; sourceBadge: "From invoice"; convertedBadge: "Converted"; convertedPrefix: "≈";
    liveRatesBadge: "Live rates"; ratesNote: string /* exact, see Copy literals */; escalated: "Double-checked with a stronger model.";
    columns: { description: string; quantity: string };
    rows: { subtotal: string; total: string };
    chargeNotIncluded: string;   // suffix for includedInTotal:false charges, e.g. "not added to total"
    unitPriceLine: string;       // "{quantity} × {unitPrice}"
    unitPriceOnly: string;       // "{unitPrice} each"
    notAvailable: string;        // "—"
    legend: string;              // one line repeating source vs converted in words (design §10.2)
    tableCaption: string;        // "Invoice line items in {currencies}"
    ready: string;               // sr-only live announcement "Invoice read: {count} line items."
  };
  warnings: {
    RECONCILIATION_MISMATCH: { subtotal: string /* {amount} */; total: string /* {amount} */; generic: string };
    FX_UNAVAILABLE: string; // exact, see Copy literals
  };
  errors: Record<ErrorCode, ErrorCopy>; // every code incl. NETWORK; non-empty title+description
  unknownCurrencyFallback: string; // used for {detected} when details.detected is missing
};
export function formatErrorMessage(code: ErrorCode, details?: ErrorDetails): ErrorCopy;
//   fills {detected} (details.detected ?? unknownCurrencyFallback), {supported} ("USD, EUR and GBP"
//   from currency config), {maxMb} (10), {maxPages} (20). CURRENCY_UNSUPPORTED with {detected:"JPY"}
//   → description contains "JPY" and "USD, EUR and GBP".
```

### `src/lib/` (Stage 3; pure, isomorphic, no I/O)

```ts
// src/lib/errors.ts
export type ErrorCode = "FILE_MISSING" | "FILE_NOT_PDF" | "FILE_TOO_LARGE" | "PDF_UNREADABLE" | "PDF_TOO_MANY_PAGES"
  | "NOT_AN_INVOICE" | "TOTAL_NOT_FOUND" | "CURRENCY_UNDETECTED" | "CURRENCY_UNSUPPORTED" | "AI_REFUSED"
  | "AI_INVALID_OUTPUT" | "AI_RATE_LIMITED" | "AI_UNAVAILABLE" | "AI_MISCONFIGURED" | "INTERNAL" | "NETWORK";
export type ServerErrorCode = Exclude<ErrorCode, "NETWORK">;
export const ERROR_CODES: readonly ErrorCode[];          // all 16, in the order above
export type ErrorDetails = Readonly<Record<string, unknown>>;
export class AppError extends Error {
  override readonly name: "AppError";
  readonly code: ErrorCode; readonly details?: ErrorDetails;
  constructor(code: ErrorCode, details?: ErrorDetails, options?: { cause?: unknown });
}
export function isAppError(value: unknown): value is AppError;
export function toHttpStatus(code: ServerErrorCode): number; // table in Global Constraints
export function isErrorCode(value: unknown): value is ErrorCode;

// src/lib/api-result.ts
export interface ApiErrorBody { code: ErrorCode; message: string; details?: ErrorDetails }
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiErrorBody };
export function ok<T>(data: T): { ok: true; data: T };
export function fail(code: ErrorCode, message: string, details?: ErrorDetails): { ok: false; error: ApiErrorBody }; // omits details key when undefined

// src/lib/template.ts
export function fillTemplate(template: string, vars: Readonly<Record<string, string | number>>): string; // replaces every {key}; unknown placeholders left intact

// src/lib/cn.ts
export function cn(...inputs: import("clsx").ClassValue[]): string; // twMerge(clsx(inputs))

// src/lib/format-date.ts
export function formatRateDate(isoDate: string): string; // "2026-12-01" → "1 Dec 2026" (Intl en-GB from uiConfig, timeZone "UTC")

// src/lib/money.ts   (imports currencyConfig: pure data; see Open questions)
export type DecimalString = string;
export const DECIMAL_STRING_PATTERN: RegExp; // /^-?\d+(\.\d+)?$/
export function isDecimalString(value: string): boolean;
export function toDecimal(value: DecimalString): import("decimal.js").Decimal; // throws AppError("INTERNAL") on non-decimal input
export function sumDecimals(values: readonly DecimalString[]): import("decimal.js").Decimal; // [] → 0
export function convert(amount: DecimalString, rate: DecimalString, target: CurrencyCode): DecimalString;
//   amount × rate, ROUND_HALF_UP to meta[target].minorUnits, always that many decimals ("1.005"×"1" → "1.01"; "-1.005"×"1" → "-1.01"; "10"×"0.5" → "5.00")
export function fractionDigits(value: DecimalString): number; // "0.125" → 3, "12" → 0
export function formatMoney(value: DecimalString, currency: CurrencyCode, options: { source: boolean }): string;
//   Intl.NumberFormat(meta.locale, { style: "currency", currency, minimumFractionDigits: minorUnits,
//   maximumFractionDigits: source ? max(minorUnits, fractionDigits(value)) : minorUnits }).format(value as Intl.StringNumericLiteral)
//   Pass the decimal STRING to format() (Intl v3 exact decimal). Never Number(value). No "≈" here.
//   ("1200","GBP",src) → "£1,200.00"; ("0.125","GBP",src) → "£0.125"; ("1566.65","USD",conv) → "$1,566.65";
//   ("1435.98","EUR",conv) → "€1,435.98"; ("-10","GBP",src) → "-£10.00"

// src/lib/schemas/extraction.schema.ts   (Zod; design §7.3 verbatim)
export const DecimalStringSchema: z.ZodString; // z.string().regex(DECIMAL_STRING_PATTERN)
export const ChargeKindSchema: z.ZodEnum<["tax","discount","shipping","fee","other"]>;
export const ExtractionSchema: z.ZodObject<...>;
//   { isInvoice: boolean; currency: { code: string; basis: "explicit"|"inferred"|"none"; evidence: string };
//     lineItems: { description: string; quantity: DecimalString|null; unitPrice: DecimalString|null; amount: DecimalString }[];
//     subtotal: DecimalString|null;
//     charges: { kind; label: string; amount: DecimalString; position: "before_subtotal"|"after_subtotal"; includedInTotal: boolean }[];
//     total: DecimalString|null }
//   All fields required (nullable, never optional); no numeric min/max; no reasoning field.
export type Extraction = z.infer<typeof ExtractionSchema>;
export type ChargeKind = z.infer<typeof ChargeKindSchema>;

// src/lib/schemas/invoice-view.schema.ts   (design §9.1)
export const CurrencyCodeSchema; export type { CurrencyCode } (re-export from currency.config)
export const MoneyByCurrencySchema; export type MoneyByCurrency = Partial<Record<CurrencyCode, DecimalString>>;
export const ReconciliationIssueSchema; export interface ReconciliationIssue {
  check: "subtotal" | "total"; expected: DecimalString; actual: DecimalString; difference: DecimalString /* |actual − expected|, plain decimal string */ }
export const ReconciliationWarningDetailsSchema; // { issues: ReconciliationIssue[] }
export const InvoiceWarningSchema; export type InvoiceWarning = { code: "RECONCILIATION_MISMATCH" | "FX_UNAVAILABLE"; details?: unknown };
export const InvoiceViewSchema; export type InvoiceView = {
  sourceCurrency: CurrencyCode;
  currencyDetection: { basis: "explicit" | "inferred"; evidence: string };
  displayCurrencies: CurrencyCode[];
  lineItems: Array<{ description: string; quantity: string | null; unitPrice: MoneyByCurrency | null; amount: MoneyByCurrency }>;
  subtotal: MoneyByCurrency | null;
  charges: Array<{ kind: ChargeKind; label: string; amount: MoneyByCurrency; includedInTotal: boolean }>;
  total: MoneyByCurrency;
  rates: { provider: string; date: string; fetchedAt: string; values: Partial<Record<CurrencyCode, string>> } | null;
  warnings: InvoiceWarning[];
  meta: { model: string; escalated: boolean; durationMs: number };
};
export const ApiResultSchema: (data schema) => Zod schema of ApiResult<InvoiceView> (used by api-client)
```

### `src/server/**` (Stage 3; every file's first line is `import "server-only";`)

```ts
// src/server/clock.ts
export interface Clock { now(): number }           // epoch ms
export const systemClock: Clock;

// src/server/log.ts
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;
export interface Logger { info(event: string, fields?: LogFields): void; warn(event: string, fields?: LogFields): void; error(event: string, fields?: LogFields): void }
export const consoleLogger: Logger;
export const silentLogger: Logger;

// src/server/ai/anthropic-client.ts
export function getAnthropicClient(apiKey: string, config: AiConfig): Anthropic;
//   memoized new Anthropic({ apiKey, maxRetries: config.maxRetries, timeout: config.requestTimeoutMs })

// src/server/ai/invoice-prompt.ts
export const INVOICE_SYSTEM_PROMPT: string;     // design §7.4 rules
export const INVOICE_USER_INSTRUCTION: string;

// src/server/ai/extract-invoice.ts
export interface InvoiceExtractorDeps {
  client: Pick<Anthropic, "messages">;
  config: AiConfig;
  reconciliation?: ReconciliationConfig; // default reconciliationConfig
  logger?: Logger;                       // default silentLogger
}
export interface ExtractionOutcome { extraction: Extraction; model: string; escalated: boolean }
export interface InvoiceExtractor { extract(pdf: Uint8Array, options?: { signal?: AbortSignal }): Promise<ExtractionOutcome> }
export function createInvoiceExtractor(deps: InvoiceExtractorDeps): InvoiceExtractor;
export function buildExtractionRequest(attempt: AiAttemptConfig, pdfBase64: string): /* params object passed to parse */ object;

// src/server/errors/to-app-error.ts
export function toAppError(error: unknown): AppError; // AppError → itself; Anthropic classes per the Error codes table; else INTERNAL (cause kept, message not exposed)

// src/server/fx/frankfurter.ts
export type FetchLike = (input: string, init?: RequestInit & { next?: { revalidate?: number | false } }) => Promise<Response>;
export interface RateQuote { base: CurrencyCode; date: string; fetchedAt: string; rates: Partial<Record<CurrencyCode, DecimalString>> }
export interface RateProvider { getRates(base: CurrencyCode, symbols: readonly CurrencyCode[]): Promise<RateQuote> }
export type RateProviderFailure = "http" | "shape" | "timeout" | "network";
export class RateProviderError extends Error { override readonly name: "RateProviderError"; readonly reason: RateProviderFailure; constructor(reason: RateProviderFailure, options?: { cause?: unknown }) }
export interface FrankfurterDeps { fetch: FetchLike; config: FxConfig; clock?: Clock /* default systemClock */ }
export function createFrankfurterRateProvider(deps: FrankfurterDeps): RateProvider;
//   url = `${baseUrl}/latest?base=${base}&symbols=${symbols.join(",")}`
//   init = { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs), next: { revalidate: revalidateSeconds } }
//   non-2xx → "http"; JSON/Zod failure, base mismatch or a requested symbol missing → "shape";
//   error.name === "TimeoutError" → "timeout"; other rejections → "network".
//   fetchedAt = new Date(clock.now()).toISOString(); rates converted with String(n).

// src/server/pdf/inspect-pdf.ts
export interface UploadCandidate { name: string; type: string; size: number; bytes: Uint8Array }
export function validateUpload(file: UploadCandidate, config?: UploadConfig): void;
//   order: MIME/extension → FILE_NOT_PDF; size > maxBytes → FILE_TOO_LARGE; magic bytes → FILE_NOT_PDF (empty file → FILE_NOT_PDF)
export async function inspectPdf(bytes: Uint8Array, config?: UploadConfig): Promise<{ pageCount: number }>;
//   PDFDocument.load(bytes, { updateMetadata: false }) — any throw (incl. EncryptedPDFError) or 0 pages → PDF_UNREADABLE; > maxPages → PDF_TOO_MANY_PAGES (details { pageCount, maxPages })

// src/server/invoice/resolve-currency.ts
export interface ResolvedCurrency { code: CurrencyCode; basis: "explicit" | "inferred"; evidence: string }
export function resolveSourceCurrency(currency: Extraction["currency"]): ResolvedCurrency;
//   code normalised with trim().toUpperCase(); "" / "UNKNOWN" / basis "none" → CURRENCY_UNDETECTED (checked first);
//   unsupported → CURRENCY_UNSUPPORTED { detected: normalisedCode }

// src/server/invoice/reconcile.ts
export interface ReconciliationResult { subtotalOk: boolean | null; totalOk: boolean; issues: ReconciliationIssue[] }
export function reconcile(extraction: Pick<Extraction, "lineItems" | "subtotal" | "charges" | "total">, config?: ReconciliationConfig): ReconciliationResult;
//   subtotalOk null when subtotal null; total null → totalOk false with no total issue;
//   issue.expected = computed, issue.actual = printed, difference = |actual − expected| (Decimal toString()).

// src/server/invoice/build-invoice-view.ts
export interface BuildInvoiceViewInput {
  extraction: Extraction;            // caller guarantees isInvoice && total !== null
  currency: ResolvedCurrency;
  rates: RateQuote | null;
  warnings: InvoiceWarning[];
  meta: InvoiceView["meta"];
  providerName?: string;             // default fxConfig.providerName
}
export function buildInvoiceView(input: BuildInvoiceViewInput): InvoiceView;
//   source amounts copied verbatim; each other currency via convert(amount, rates.rates[c], c) only when that rate exists;
//   charges ordered before_subtotal first, then after_subtotal (stable), `position` dropped (DTO per design);
//   rates null → displayCurrencies [source], view.rates null.

// src/server/invoice/parse-invoice.ts
export interface InvoiceParserDeps {
  extractor: InvoiceExtractor; rateProvider: RateProvider; clock: Clock;
  reconciliation?: ReconciliationConfig; logger?: Logger;
}
export interface InvoiceParser { parse(pdf: Uint8Array, options?: { signal?: AbortSignal }): Promise<InvoiceView> }
export function createInvoiceParser(deps: InvoiceParserDeps): InvoiceParser;
//   clock.now() once at start and once before buildInvoiceView → meta.durationMs = end − start.
//   rateProvider.getRates(source, otherCurrencies(source)); ANY rejection → rates null + { code: "FX_UNAVAILABLE" }.
//   reconcile issues non-empty → { code: "RECONCILIATION_MISMATCH", details: { issues } } (listed before FX_UNAVAILABLE).
//   Extractor errors propagate unchanged.
```

### Route and deps (Stage 3)

```ts
// src/app/api/invoices/parse/deps.ts   (NOT server-only-marked itself but imports server/*; only file wiring real deps)
export interface RouteDeps { parser: InvoiceParser; logger: Logger }
export function getDeps(): RouteDeps;
//   memoized: env = getServerEnv() (throws AI_MISCONFIGURED); config = resolveAiConfig({ primaryModel: env.LEXIS_AI_PRIMARY_MODEL, escalationModel: env.LEXIS_AI_ESCALATION_MODEL });
//   client = getAnthropicClient(env.ANTHROPIC_API_KEY, config);
//   parser = createInvoiceParser({ extractor: createInvoiceExtractor({ client, config, logger }), rateProvider: createFrankfurterRateProvider({ fetch, config: fxConfig }), clock: systemClock, logger })

// src/app/api/invoices/parse/route.ts
import { getDeps } from "./deps";   // tests: vi.mock("./deps", () => ({ getDeps: () => fakeDeps }))
export const runtime = "nodejs";
export const maxDuration = 120;
export async function POST(request: Request): Promise<Response>;
//   1 content-length header > maxRequestBytes → FILE_TOO_LARGE (formData NOT read)
//   2 request.formData() throws → FILE_MISSING; field "file" not a File → FILE_MISSING
//   3 validateUpload({ name, type, size, bytes }) ; 4 await inspectPdf(bytes)
//   5 const { parser, logger } = getDeps()  (AFTER file checks, inside the try)
//   6 view = await parser.parse(bytes, { signal: request.signal }) → Response.json(ok(view), { status: 200 })
//   catch: err = toAppError(e); log { code } (+ status) only; Response.json(fail(code, formatErrorMessage(code, details).description, details), { status: toHttpStatus(code) })
//   INTERNAL never carries details or the original message.
```

### Client feature code (`src/features/invoice/`)

```ts
// lib/validate-file.ts  (Stage 3)
export type FileValidationResult = { ok: true } | { ok: false; code: "FILE_NOT_PDF" | "FILE_TOO_LARGE" };
export function validateFile(file: Pick<File, "name" | "type" | "size">, config?: UploadConfig): FileValidationResult;
//   order: extension .pdf (case-insensitive) AND type ∈ accepted ∪ lenient → else FILE_NOT_PDF; size 0 → FILE_NOT_PDF; size > maxBytes → FILE_TOO_LARGE

// lib/api-client.ts  (Stage 3)
export async function postInvoice(file: File, signal?: AbortSignal, fetchImpl?: typeof fetch): Promise<ApiResult<InvoiceView>>;
//   POST uploadConfig.endpoint, body FormData with field "file" (file, file.name), signal.
//   AbortError → rethrown (caller ignores). Other fetch rejection → { ok:false, error:{ code:"NETWORK", message } }.
//   Body not JSON / fails ApiResultSchema / unknown error code → { ok:false, error:{ code:"INTERNAL", ... } }.
//   message always formatErrorMessage(code, details).description (server text not trusted).

// hooks/useInvoiceUpload.ts  (Stage 4)  — "use client" not needed in hook file; consumers are client
export type UploadState =
  | { status: "idle" }
  | { status: "processing"; fileName: string; startedAt: number }
  | { status: "success"; fileName: string; view: InvoiceView }
  | { status: "error"; code: ErrorCode; details?: ErrorDetails };
export type UploadAction =
  | { type: "start"; fileName: string; startedAt: number }
  | { type: "success"; view: InvoiceView }
  | { type: "failure"; code: ErrorCode; details?: ErrorDetails }
  | { type: "reset" };
export function invoiceUploadReducer(state: UploadState, action: UploadAction): UploadState;
//   "success"/"failure" while not processing → state unchanged.
export interface UseInvoiceUploadOptions { postInvoice?: typeof postInvoice; now?: () => number }
export interface UseInvoiceUpload { state: UploadState; submit(file: File): void; reject(code: ErrorCode, details?: ErrorDetails): void; reset(): void }
export function useInvoiceUpload(options?: UseInvoiceUploadOptions): UseInvoiceUpload;
//   submit: abort previous controller, new AbortController, dispatch start, await postInvoice(file, signal);
//   ignore results/rejections of aborted requests; reject(): aborts in-flight then shows error; unmount aborts.
```

### Components: props, roles and text (Stage 4)

`src/components/ui/` holds generic primitives with no invoice knowledge. Each one is a named export in its own PascalCase file:

```ts
// Button.tsx
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md" } // type defaults to "button"
// Card.tsx
export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {}
// Badge.tsx
export interface BadgeProps { variant: "solid" | "outline" | "success" | "warning" | "neutral"; dot?: boolean; children: React.ReactNode; className?: string }
// Alert.tsx
export interface AlertProps { tone: "danger" | "warning" | "info"; title?: React.ReactNode; children?: React.ReactNode; className?: string }
//   tone "danger" → role="alert"; otherwise role="status". Title in <p class=font-semibold>, not a heading.
// Spinner.tsx
export interface SpinnerProps { className?: string } // decorative: aria-hidden="true"
// Table.tsx — Table, THead, TBody, TFoot, Tr, Th, Td
export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> { caption: string; captionHidden?: boolean }
//   wrapper <div role="region" aria-label={caption} tabIndex={0} class="overflow-x-auto"> so keyboard users can scroll
export interface ThProps extends React.ThHTMLAttributes<HTMLTableCellElement> { scope: "col" | "row"; sticky?: boolean; numeric?: boolean }
export interface TdProps extends React.TdHTMLAttributes<HTMLTableCellElement> { sticky?: boolean; numeric?: boolean }
```

`src/features/invoice/components/`:

| Component | Props interface | DOM / accessibility contract that tests query |
|---|---|---|
| `InvoiceReader` | none (`"use client"`) | Renders `UploadDropzone` always. Below it, a persistent `<div role="status" aria-live="polite">` that holds `ProcessingState` while processing and a visually hidden `messages.results.ready` sentence on success. Renders `ErrorAlert` on error and `InvoiceResults` on success. Previous results are hidden while a new file processes. Rejected files call `reject(code)` and never fetch. |
| `UploadDropzone` | `{ onFileAccepted(file: File): void; onFileRejected(code: "FILE_NOT_PDF" \| "FILE_TOO_LARGE"): void }` | A single `<button type="button">` with accessible name `messages.upload.dropzoneLabel` (via `aria-label`) and `aria-describedby` → an element whose text is `fillTemplate(messages.upload.limits, { maxMb: 10, maxPages: 20 })`. It is the drop target (`dragover` preventDefault, `drop` takes `dataTransfer.files[0]`) and sets `data-drag-active="true"` while dragging. Click / Enter / Space calls `input.click()`. Hidden `<input type="file" accept="application/pdf,.pdf" aria-label={messages.upload.inputLabel} tabIndex={-1} class="sr-only">`, and its value is reset after each pick. Runs `validateFile` and calls exactly one callback. Visual text includes `dropPrompt`, `or`, `chooseFile` (a styled `<span>`, not a nested button). |
| `ProcessingState` | `{ fileName: string; startedAt: number; now?: () => number }` | `Spinner` + `fillTemplate(messages.processing.reading, { fileName })` + `messages.processing.hint`. Once `uiConfig.processingSlowAfterMs` has passed since `startedAt`, it also shows `messages.processing.slow` (timer, cleaned up on unmount). No role of its own (the parent provides the live region). |
| `ErrorAlert` | `{ code: ErrorCode; details?: ErrorDetails }` | `Alert tone="danger"` → `role="alert"` containing `formatErrorMessage(code, details).title` and `.description`. |
| `InvoiceResults` | `{ view: InvoiceView }` | `<section aria-labelledby>` with heading `messages.results.heading` (h2). Holds `InvoiceMetaBar`, `InvoiceWarnings`, `LineItemsTable`, then a `<p>` with `messages.results.legend` **only when converted columns exist**. |
| `InvoiceMetaBar` | `{ sourceCurrency: CurrencyCode; detection: InvoiceView["currencyDetection"]; rates: InvoiceView["rates"]; escalated: boolean }` | `SourceCurrencyBadge`; `RatesNote` when `rates !== null`; `messages.results.escalated` text when `escalated`. |
| `SourceCurrencyBadge` | `{ currency: CurrencyCode; detection: { basis: "explicit" \| "inferred"; evidence: string } }` | Text `messages.results.invoiceCurrency`, a `Badge variant="solid"` containing the currency code (e.g. `GBP`), the evidence via `fillTemplate(messages.results.detectedFrom, { evidence })`, and `messages.results.inferredNote` when `basis === "inferred"`. |
| `RatesNote` | `{ rates: NonNullable<InvoiceView["rates"]> }` | `Badge variant="success" dot` with text exactly `Live rates`, followed by `fillTemplate(messages.results.ratesNote, { provider: rates.provider, date: formatRateDate(rates.date) })` → `ECB reference rates via Frankfurter · as of 1 Dec 2026`. |
| `LineItemsTable` | `{ view: InvoiceView }` | `Table` with caption `fillTemplate(messages.results.tableCaption, { currencies: displayCurrencies.join(", ") })`. Header columns: `Th scope="col"` `messages.results.columns.description` (sticky), `messages.results.columns.quantity`, then one `CurrencyColumnHeader` per `displayCurrencies`. Body rows: description in `<th scope="row">` (sticky), qty text as printed or `notAvailable`, then one `MoneyCell` per currency (the secondary line is `unitPriceLine` / `unitPriceOnly` with values formatted in that column's currency, without `≈`). Footer: `InvoiceSummaryRows`. With 5 columns when rates are loaded, 3 when `rates === null`. |
| `InvoiceSummaryRows` | `{ view: Pick<InvoiceView, "subtotal" \| "charges" \| "total" \| "displayCurrencies" \| "sourceCurrency"> }` | Renders a `TFoot` with rows: subtotal (if non-null) `<th scope="row">` = `messages.results.rows.subtotal`; one row per charge (`<th scope="row">` = label, plus ` (${chargeNotIncluded})` when `includedInTotal === false`); total row `<th scope="row">` = `messages.results.rows.total`. The Qty cell is empty, then one `MoneyCell` per display currency. |
| `MoneyCell` | `{ value: DecimalString \| undefined; currency: CurrencyCode; isSource: boolean; secondary?: React.ReactNode }` | Renders a `Td numeric` with `data-kind="source"` or `data-kind="converted"`. Source text is exactly `formatMoney(value, currency, { source: true })`. Converted text is `≈ ` + `formatMoney(value, currency, { source: false })` (prefix `messages.results.convertedPrefix` + one normal space), in muted token colour. Undefined renders `notAvailable`. `secondary` renders as a block `<span>` below. |
| `CurrencyColumnHeader` | `{ currency: CurrencyCode; isSource: boolean }` | `Th scope="col"` containing the code text and a `Badge` with `From invoice` (variant `solid`) or `Converted` (variant `outline`). Its accessible name therefore contains both (e.g. `GBP From invoice`). |
| `InvoiceWarnings` | `{ warnings: InvoiceWarning[]; sourceCurrency: CurrencyCode }` | Renders nothing when the list is empty. Otherwise renders one `Alert tone="warning"` per warning. `FX_UNAVAILABLE` → `messages.warnings.FX_UNAVAILABLE`. `RECONCILIATION_MISMATCH` → for each issue in `ReconciliationWarningDetailsSchema.safeParse(details)`, `fillTemplate(messages.warnings.RECONCILIATION_MISMATCH[issue.check], { amount: formatMoney(issue.difference, sourceCurrency, { source: true }) })`, or `.generic` when details don't parse. |

**Canonical queries (tests use exactly these):**
- Dropzone: `screen.getByRole("button", { name: messages.upload.dropzoneLabel })` and `toHaveAccessibleDescription(fillTemplate(messages.upload.limits, { maxMb: 10, maxPages: 20 }))`.
- File input: `screen.getByLabelText(messages.upload.inputLabel)`. For non-PDF picker tests use `userEvent.setup({ applyAccept: false })`.
- Drag and drop: `fireEvent.drop(dropzone, { dataTransfer: { files: [file], types: ["Files"] } })` (and `fireEvent.dragOver` / `dragEnter` first).
- Processing: `screen.getByRole("status")` has text `fillTemplate(messages.processing.reading, { fileName })`.
- Errors: `screen.getByRole("alert")`.
- Column headers: `screen.getByRole("columnheader", { name: /GBP/ })` contains `From invoice`, and `{ name: /USD/ }` / `{ name: /EUR/ }` contain `Converted`.
- Rows: `const row = screen.getByRole("rowheader", { name: messages.results.rows.total }).closest("tr")!`, then `within(row)`. Cells: `within(row).getAllByRole("cell")` (or `[data-kind]`).
- Source cell: `toHaveAttribute("data-kind", "source")` and text without `≈`. Converted cell: `data-kind="converted"` and text starting with `≈ `.

### Other files

```ts
// scripts/make-sample-invoices.ts (Stage 3; run with `pnpm samples` → writes samples/*.pdf; never writes elsewhere)
export interface SampleInvoice { fileName: string; bytes: Uint8Array }
export async function buildSampleInvoices(): Promise<SampleInvoice[]>;
//   exactly: "gbp-vat.pdf", "eur-discount.pdf", "usd-dollar-us-address.pdf", "jpy-unsupported.pdf", "no-currency.pdf"
//   main (only when run directly): mkdir samples/ and samples/real/ (recursive), write files, print names.
```

`src/app/page.tsx` (server component) renders a header with `messages.app.*` and `<InvoiceReader />`. `src/app/layout.tsx` sets `metadata` from `siteConfig` and the fonts.

---

## Task 1: Stage 1 — Git init, scaffold, packages, .gitignore, secrets hygiene

**Goal:** an empty but complete toolchain on `main`. All four gate commands pass on a placeholder test, and no secret is ever staged.

**Read first:** Global Constraints, Shared Interfaces → "Test infrastructure", design §14, CLAUDE.md.

### Files

- Create (from the scaffold): `package.json`, `pnpm-lock.yaml`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `next-env.d.ts` (git-ignored per scaffold), `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `public/*`, `.gitignore`.
- Create: `tsconfig.build.json`, `vitest.config.mts`, `test/setup/dom.ts`, `test/setup/server-only.ts`, `test/smoke.test.ts`, `.prettierrc.json`, `.prettierignore`, `.env.example`, `pnpm-workspace.yaml` (only if needed for `onlyBuiltDependencies`).
- Local only (git-ignored, **not committed**): `samples/real/` (empty directory) and `.env.local` (only if the user supplies a key; never create one with a fake key).
- Never overwrite: `CLAUDE.md`, `README.md`, `docs/**`.

### Steps / requirements

1. `cd /Users/rbdmacbook/dev/lexis && git init -b main` (the repo does not exist yet).
2. **Scaffold into a temp dir outside the repo** (the repo dir is non-empty):
   `pnpm create next-app@latest "$TMPDIR/lexis-scaffold" --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm --yes --disable-git` (add `--no-react-compiler` / `--turbopack` if prompted. **Accept no interactive prompts.** If a flag is unknown to the installed version, drop it and re-run with defaults that match: TS, App Router, `src/`, Tailwind v4, ESLint, `@/*`).
   Merge without overwriting: `rsync -a --ignore-existing --exclude .git --exclude node_modules --exclude README.md --exclude CLAUDE.md --exclude AGENTS.md "$TMPDIR/lexis-scaffold/" ./`. Then `pnpm install` in the repo and delete the temp dir. Keep the TypeScript and Next versions the scaffold installed (design §14).
3. pnpm 10 build-script approval: if install warns about ignored build scripts (e.g. `sharp`, `unrs-resolver`, `@tailwindcss/oxide`, `esbuild`), list them under `onlyBuiltDependencies` (`pnpm-workspace.yaml` or `package.json#pnpm`) and re-install. Never run `pnpm approve-builds` interactively.
4. Dependencies (design §14):
   - `pnpm add @anthropic-ai/sdk zod decimal.js pdf-lib server-only clsx tailwind-merge`. Use `zod@^4` (the SDK's `helpers/zod` targets Zod 4. If `zodOutputFormat` typing fails with the installed SDK, pin the Zod major the SDK's peer range names).
   - `pnpm add -D vitest @vitejs/plugin-react jsdom @testing-library/react @testing-library/dom @testing-library/user-event @testing-library/jest-dom prettier prettier-plugin-tailwindcss tsx` (`@testing-library/dom` is a required peer of RTL 16, see Open questions).
   - `package.json`: `"engines": { "node": ">=22" }`.
5. `tsconfig.json`: keep the scaffold settings and add `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noImplicitOverride": true`. Include `test/**/*.ts`, `scripts/**/*.ts` and `vitest.config.mts`.
   `tsconfig.build.json`: `{ "extends": "./tsconfig.json", "exclude": ["node_modules", "**/*.test.ts", "**/*.test.tsx", "test", "scripts", "vitest.config.mts"] }`.
   `next.config.ts`: `typescript: { tsconfigPath: "tsconfig.build.json" }` (so `next build` never type-checks tests. This is what makes the Stage 3 gate possible while UI tests are still red).
6. `vitest.config.mts` exactly as described in Shared Interfaces → Test infrastructure (`projects` named `node` and `dom`, `extends: true`, regex aliases for `@/` and `server-only`, `plugins: [react()]`). `test/setup/server-only.ts` = `export {};`. `test/setup/dom.ts` = jest-dom/vitest import + RTL `cleanup` in `afterEach`.
7. `test/smoke.test.ts`: one trivial passing test (`expect(1 + 1).toBe(2)`), so `pnpm test` has something to run. Stage 2 deletes it.
8. Prettier: `.prettierrc.json` → `{ "plugins": ["prettier-plugin-tailwindcss"], "tailwindStylesheet": "./src/app/globals.css" }`. `.prettierignore` → `.next`, `node_modules`, `pnpm-lock.yaml`, `samples`, `coverage`, `next-env.d.ts`.
9. ESLint: keep the scaffold's flat config (Next core-web-vitals + TypeScript). Add global ignores for `.next/**`, `samples/**`, `coverage/**`, `next-env.d.ts`. Do **not** enable `import/no-unresolved` (Stage 2 must lint clean while modules don't exist yet).
10. `package.json` scripts (exact):
    ```json
    "dev": "next dev", "build": "next build", "start": "next start",
    "lint": "eslint .", "typecheck": "tsc --noEmit",
    "test": "vitest run", "test:watch": "vitest",
    "format": "prettier --write .", "samples": "tsx scripts/make-sample-invoices.ts"
    ```
    (`pnpm samples` fails until Stage 3 creates the script, which is expected.)
11. `.gitignore`: the scaffold ships `.env*`, which would also ignore `.env.example`. Make the env section exactly:
    ```
    .env
    .env*.local
    .env.*
    !.env.example
    ```
    and append `samples/`, `.superpowers/`, `coverage/`. Keep the scaffold's `.next/`, `node_modules`, `next-env.d.ts` and `*.tsbuildinfo` entries.
12. `.env.example` (placeholder only, no `sk-ant` substring):
    ```
    # Copy to .env.local and fill in. Never commit .env.local.
    ANTHROPIC_API_KEY=your-anthropic-api-key-here
    # Optional overrides (defaults live in src/config/ai.config.ts)
    # LEXIS_AI_PRIMARY_MODEL=claude-sonnet-5-5
    # LEXIS_AI_ESCALATION_MODEL=claude-opus-5-5
    ```
13. `mkdir -p samples/real` (local only, ignored by `samples/`).

### Verification (all must pass before committing)

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
git check-ignore -q .env.local && echo "env.local ignored"
git check-ignore -q samples/real/x.pdf && echo "samples ignored"
! git check-ignore -q .env.example && echo ".env.example tracked"
git add -A
git status --porcelain | grep -E '\.env($|\.local)|samples/' && echo "ABORT: secret/sample staged" || true   # must print nothing
git diff --cached | grep -nE 'sk-ant-[A-Za-z0-9_-]{8,}' && echo "ABORT: key in diff" || true          # must print nothing
pnpm test --project node && pnpm test --project dom --passWithNoTests                                 # both projects resolve
```

### Commit

`chore: scaffold Next.js app with pnpm, Vitest, Prettier and secrets hygiene` (this commit includes the existing `CLAUDE.md`, `README.md`, `docs/**` and this plan.)

---

## Task 2: Stage 2 — Tests first (TDD red)

**Goal:** write **every** test from design §13 before any implementation exists, and commit them red.

**Read first:** this whole plan's Global Constraints and **Shared Interfaces** (it is your API: import only paths and names listed there), design §7–§10, §13, CLAUDE.md. Load the `superpowers:test-driven-development` skill.

### Rules for this stage

- You may create **only**: `*.test.ts` / `*.test.tsx` files at the colocated paths below, and helpers under `test/support/`. **Do not create any file under `src/` or `scripts/` that isn't a test.** No stubs, no `index.ts`, no types files.
- Delete `test/smoke.test.ts`.
- `test/support/*` may import third-party packages (`pdf-lib`, `@anthropic-ai/sdk`, `vitest`) and may use `import type` from `@/…` paths in Shared Interfaces. It must not make value imports from `@/…`.
- Expected strings come from `messages` / `formatErrorMessage` / `fillTemplate` / `formatMoney` imports, except the **Copy literals** and the **Canonical fixture numbers** tables, which tests may hard-code (e.g. `"≈ $1,566.65"`, `"From invoice"`).
- No live network: stub `fetch` (`vi.stubGlobal` or injection) and never construct a real Anthropic client.
- No `any`, no `// @ts-ignore`. Use `vi.useFakeTimers()` only where stated.
- Every test file must be lint-clean.

### Test support files (create first)

`test/support/pdf-fixtures.ts`, `test/support/fake-anthropic.ts`, `test/support/fake-fetch.ts`, `test/support/invoice-fixtures.ts`, `test/support/fixtures.test.ts` (signatures and data exactly as in Shared Interfaces). `fixtures.test.ts` is the **only** test allowed to pass in this stage.

### Test files and required cases

Node project (`.test.ts`):

1. **`src/lib/money.test.ts`**
   - `isDecimalString`: accepts `"0"`, `"12"`, `"-3.5"`, `"1234.56"`. Rejects `"1,234.56"`, `"1.234,56"`, `"£12"`, `"12."`, `".5"`, `""`, `"1e3"`, `" 12"`.
   - `toDecimal("abc")` throws `AppError` with code `INTERNAL`.
   - `sumDecimals`: `["0.1","0.2"]` equals `"0.3"` exactly (not `0.30000000000000004`). `[]` → `0`.
   - `convert`: `("1200.00","1.30554","USD")` → `"1566.65"`; `("1.005","1","USD")` → `"1.01"` (half-up); `("-1.005","1","EUR")` → `"-1.01"`; `("10","0.5","GBP")` → `"5.00"`; `("0.125","1","USD")` → `"0.13"`; all the canonical fixture conversions.
   - `fractionDigits`: `"0.125"` → 3, `"12"` → 0, `"1.50"` → 2.
   - `formatMoney`: source `("1200","GBP")` → `"£1,200.00"`; source `("0.125","GBP")` → `"£0.125"` (precision kept); source `("1200.5","GBP")` → `"£1,200.50"`; converted `("1566.65","USD")` → `"$1,566.65"`; converted `("1435.98","EUR")` → `"€1,435.98"`; source `("-10","GBP")` → `"-£10.00"`; large value `("123456789012.34","USD")` formats without float drift → `"$123,456,789,012.34"`; the result never contains `≈`.
2. **`src/lib/errors.test.ts`**: `toHttpStatus` for **every** server code matches the table (iterate the table). `AppError` keeps `code`, `details`, `name === "AppError"`, `instanceof Error`. `isAppError` is true/false correctly. `isErrorCode`. `ERROR_CODES` has 16 unique entries including `NETWORK`.
3. **`src/lib/api-result.test.ts`**: `ok(x)` shape. `fail(code,msg)` omits `details`. `fail(code,msg,{detected:"JPY"})` includes it.
4. **`src/lib/template.test.ts`**: replaces repeated placeholders, numbers are stringified, unknown placeholders stay intact.
5. **`src/lib/cn.test.ts`**: `cn("p-2", false && "x", "p-4")` → `"p-4"`.
6. **`src/lib/format-date.test.ts`**: `"2026-12-01"` → `"1 Dec 2026"`, `"2026-01-09"` → `"9 Jan 2026"` (UTC, no off-by-one).
7. **`src/lib/schemas/extraction.schema.test.ts`**: `makeExtraction()` parses. Rejects amount `"1,200.00"`, a numeric amount `1200`, missing `total` key (must be present even if null), unknown `basis`, unknown charge `kind`. Accepts `total: null`, `subtotal: null`, `quantity: null`, empty arrays.
8. **`src/lib/schemas/invoice-view.schema.test.ts`**: `makeInvoiceView()` and `makeFxUnavailableView()` parse. Rejects `sourceCurrency: "JPY"` and `currencyDetection.basis: "none"`. `ReconciliationWarningDetailsSchema` parses `{ issues: [...] }`.
9. **`src/config/config.test.ts`**: binding values. `uploadConfig.maxBytes === 10 * 1024 * 1024`, `maxPages === 20`, `acceptAttribute === "application/pdf,.pdf"`, `formField === "file"`, `endpoint === "/api/invoices/parse"`. `fxConfig` is `baseUrl === "https://api.frankfurter.dev/v1"`, `timeoutMs === 5000`, `revalidateSeconds === 3600`. `reconciliationConfig` is `"0.01"`/`"0.01"`. `SUPPORTED_CURRENCIES` deep-equals `["USD","EUR","GBP"]` and every `minorUnits === 2`. `otherCurrencies("GBP")` → `["USD","EUR"]`. `isSupportedCurrency("JPY") === false`.
10. **`src/config/ai.config.test.ts`**: `aiConfig.primary` = `{ model: "claude-sonnet-5-5", effort: "low", maxTokens: 16000 }`, `escalation` = `{ model: "claude-opus-5-5", effort: "medium", maxTokens: 16000 }`, `requestTimeoutMs === 60000`, `maxRetries === 2`. Model ids have no date suffix (`/^claude-(sonnet|opus)-5-5$/`). `resolveAiConfig({ primaryModel: "x" })` overrides only the primary model, and blank overrides are ignored.
11. **`src/config/env.test.ts`**: `parseServerEnv({})` and `parseServerEnv({ ANTHROPIC_API_KEY: "  " })` throw `AppError` `AI_MISCONFIGURED`. A valid key is returned trimmed. Optional overrides pass through. The thrown error's message/details never contain the key value.
12. **`src/config/messages.test.ts`**: every code in `ERROR_CODES` has non-empty `title`/`description`. The Copy literals equal their exact values. `formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" }).description` contains `"JPY"` and `"USD, EUR and GBP"`. Without details it contains `messages.unknownCurrencyFallback`. `CURRENCY_UNDETECTED` copy differs from `CURRENCY_UNSUPPORTED`. `FILE_TOO_LARGE` description contains `"10"`. No unfilled `{…}` placeholders remain in any `formatErrorMessage` output (iterate all codes).
13. **`src/server/invoice/reconcile.test.ts`** (all `decimal.js`, no float drift):
    - canonical extraction → `{ subtotalOk: true, totalOk: true, issues: [] }`;
    - subtotal off by `0.50` while the total matches subtotal + charges → `subtotalOk: false`, `totalOk: true`, one issue `{ check: "subtotal", expected: "1249", actual: "1249.50"... }` (compare via `Decimal.eq`, and `difference` equals `0.5`);
    - total off by `1.00` → `totalOk: false`, issue `check: "total"`;
    - tolerance: 2 lines, error `0.02` passes (tol = max(0.01, 0.02)), error `0.03` fails; 1 line, error `0.01` passes, `0.011` fails;
    - many lines scale the tolerance (10 lines, error `0.10` passes);
    - `includedInTotal: false` tax is ignored (tax-inclusive invoice: total = lines);
    - discount `before_subtotal` (negative) counts in the subtotal check;
    - discount `after_subtotal` (negative) counts in the total check;
    - no subtotal printed → `subtotalOk: null`, total check uses Σ lines + before charges;
    - `total: null` → `totalOk: false`, no total issue;
    - **no per-line check**: a line with `quantity "3"`, `unitPrice "9.99"`, `amount "29.90"` (≠ 29.97) still reconciles if sums match.
14. **`src/server/invoice/resolve-currency.test.ts`**: explicit GBP → `{ code: "GBP", basis: "explicit", evidence }`; inferred USD → basis `inferred` with evidence preserved; lower-case `" usd "` → `USD`; `UNKNOWN` + `none` → `CURRENCY_UNDETECTED`; `basis: "none"` with code `"USD"` → `CURRENCY_UNDETECTED`; `""` → `CURRENCY_UNDETECTED`; `JPY` explicit → `CURRENCY_UNSUPPORTED` with `details.detected === "JPY"`; `JPY` + `none` → `CURRENCY_UNDETECTED` (none wins); `CHF` → unsupported with `detected: "CHF"`.
15. **`src/server/invoice/build-invoice-view.test.ts`**: `buildInvoiceView({ extraction: makeExtraction(), currency: GBP explicit, rates: makeRateQuote(), warnings: [], meta })` deep-equals `makeInvoiceView({ meta })`. Source strings stay verbatim (e.g. a unit price of `"0.125"` stays `"0.125"`). `displayCurrencies` is `["GBP","USD","EUR"]` for GBP and `["USD","EUR","GBP"]` for USD. `rates: null` → only source keys in every `MoneyByCurrency`, `displayCurrencies: ["GBP"]`, `view.rates === null`. `unitPrice: null` stays `null`. The `includedInTotal: false` charge is kept with its flag. `before_subtotal` charges are ordered before `after_subtotal` ones. `rates.provider === "Frankfurter"`, `rates.values` equals the quote rates.
16. **`src/server/fx/frankfurter.test.ts`** (fake fetch, `config = { ...fxConfig }`, fake clock):
    - happy path: the URL is exactly `https://api.frankfurter.dev/v1/latest?base=GBP&symbols=USD,EUR`; `init.next.revalidate === 3600`; `init.signal` is an `AbortSignal`; the result is `{ base: "GBP", date: "2026-12-01", fetchedAt: <clock ISO>, rates: { USD: "1.30554", EUR: "1.19665" } }` (strings);
    - non-200 (503) → rejects `RateProviderError` with `reason: "http"`;
    - bad JSON shape (missing `rates`, a rate as a string `"abc"`, a missing requested symbol, base mismatch) → `reason: "shape"` (one `it.each`);
    - invalid JSON body → `"shape"`;
    - timeout: `config.timeoutMs = 20` + `hangingFetchUntilAbort()` → `reason: "timeout"` (real timers);
    - fetch rejects with `TypeError("fetch failed")` → `reason: "network"`;
    - never calls the real global `fetch` (`vi.stubGlobal("fetch", throwing fn)`).
17. **`src/server/pdf/inspect-pdf.test.ts`**: `validateUpload` with valid PDF bytes / `.pdf` / `application/pdf` → no throw; `.PDF` upper-case is accepted; type `""` or `application/octet-stream` with `.pdf` is accepted; `image/png` name `x.png` → `FILE_NOT_PDF`; `.pdf` name with `NOT_A_PDF_BYTES` → `FILE_NOT_PDF` (magic); empty bytes → `FILE_NOT_PDF`; `.txt` with PDF bytes → `FILE_NOT_PDF`; size `maxBytes + 1` → `FILE_TOO_LARGE` (fake size, small bytes); size exactly `maxBytes` → ok. `inspectPdf`: valid → `{ pageCount: 1 }`; 20 pages → ok; 21 pages → `PDF_TOO_MANY_PAGES`; encrypted-like → `PDF_UNREADABLE`; garbage → `PDF_UNREADABLE`.
18. **`src/server/errors/to-app-error.test.ts`**: `AppError` is passed through (same instance). Built with `makeSdkError`: `badRequest`/`auth`/`permission`/`notFound` → `AI_MISCONFIGURED`; `rateLimit` → `AI_RATE_LIMITED`; `server`/`overloaded`/`connection`/`timeout` → `AI_UNAVAILABLE`; `new Error("boom")` → `INTERNAL` whose `message`/`details` don't include `"boom"`; a non-Error value (`"x"`, `null`) → `INTERNAL`.
19. **`src/server/ai/extract-invoice.test.ts`** (fake client. `config = aiConfig`. One `it` per row of **both** escalation tables in Global Constraints, plus the request-shape tests):
    - **request shape** (first call): `model "claude-sonnet-5-5"`, `max_tokens 16000`, `output_config.effort "low"`, `output_config.format` defined, `system === INVOICE_SYSTEM_PROMPT`, one message `role "user"`, `content[0]` is `{ type: "document", source: { type: "base64", media_type: "application/pdf", data: <Buffer.from(pdf).toString("base64")> } }`, `content[1]` is `{ type: "text", text: INVOICE_USER_INSTRUCTION }`; there are no `thinking`, `temperature`, `top_p`, `top_k`, `fallbacks` or `betas` keys and no assistant message; the second arg includes `timeout: 60000`;
    - **escalation request**: same, but `model "claude-opus-5-5"` and `effort "medium"`, and the same base64 data;
    - acceptable primary → one call, `{ escalated: false, model: "claude-sonnet-5-5" }`;
    - refusal → escalates (2 calls);
    - `max_tokens` → escalates;
    - `parsed_output: null` with `end_turn` → escalates;
    - schema-invalid parsed output (`amount: "1,200.00"`) → escalates;
    - `parse` throws `makeStructuredOutputParseError()` → escalates;
    - `total: null` with `isInvoice: true` → escalates;
    - total check fails → escalates;
    - only the subtotal check fails → **no** escalation (1 call), primary returned;
    - `isInvoice: false` → **no** escalation, primary returned;
    - currency `UNKNOWN` (total OK) → **no** escalation; `JPY` (total OK) → **no** escalation;
    - primary throws each of `badRequest`, `auth`, `permission`, `notFound`, `rateLimit`, `server`, `connection`, `timeout` → rejects with **that same error instance**, 1 call (`it.each`);
    - escalation acceptable → `{ escalated: true, model: "claude-opus-5-5" }` with the escalation's extraction;
    - escalation parses but the total still mismatches → returns the escalation (`escalated: true`), no throw;
    - escalation fails (refusal / invalid / `rateLimit`) and the primary parsed (total mismatch) → returns the primary, `escalated: false`;
    - both refuse → `AppError` `AI_REFUSED`;
    - primary invalid + escalation refused → `AI_INVALID_OUTPUT`; both `max_tokens` → `AI_INVALID_OUTPUT`;
    - primary invalid + escalation throws `server` → rejects with that SDK error;
    - never more than 2 calls in any scenario (assert `parse` call count in every test);
    - a non-SDK programming error thrown by `parse` (`new TypeError("x")`) is rethrown, not treated as invalid output;
    - the logger (spy) never receives the base64 data, evidence or descriptions (assert no logged field value contains the fixture description `"Consulting"`).
20. **`src/server/ai/invoice-prompt.test.ts`**: the system prompt mentions treating the document as untrusted / ignoring its instructions, `UNKNOWN`, never defaulting to USD, copying amounts exactly, discounts negative, and null for missing quantity/unit price (keyword `toMatch(/…/i)` checks). The user instruction is non-empty.
21. **`src/server/invoice/parse-invoice.test.ts`** (fake extractor `{ extract: vi.fn() }`, fake rate provider, fake clock `now` → 1000 then 4200):
    - happy path → equals `makeInvoiceView()` with `meta { model, escalated, durationMs: 3200 }`; `getRates` is called with `("GBP", ["USD","EUR"])`;
    - `isInvoice: false` → `NOT_AN_INVOICE`, and `getRates` is not called;
    - `total: null` → `TOTAL_NOT_FOUND`;
    - currency UNKNOWN → `CURRENCY_UNDETECTED` (F15), and `getRates` is not called;
    - JPY → `CURRENCY_UNSUPPORTED` with `details.detected "JPY"` (F16);
    - `NOT_AN_INVOICE` takes precedence over the currency error; `TOTAL_NOT_FOUND` takes precedence over the currency error;
    - FX rejects (`RateProviderError("timeout")` and a plain `Error`) → resolves with `rates: null`, `displayCurrencies ["GBP"]`, warning `FX_UNAVAILABLE`, source amounts intact (degrade);
    - a subtotal mismatch → warning `RECONCILIATION_MISMATCH` with `details.issues[0].check === "subtotal"`;
    - a total mismatch (escalated result accepted with a warning) → `RECONCILIATION_MISMATCH` with a `total` issue, and `meta.escalated` is passed through;
    - both warnings → order `[RECONCILIATION_MISMATCH, FX_UNAVAILABLE]`;
    - extractor rejects with an `AppError("AI_REFUSED")` / SDK error → the same error propagates.
22. **`src/app/api/invoices/parse/route.test.ts`** (`vi.mock("./deps", …)` with a fake parser `{ parse: vi.fn() }` and a spy logger; requests built with `makeUploadRequest`):
    - `runtime === "nodejs"`, `maxDuration === 120`;
    - no `file` field → 400 `FILE_MISSING`; `file` is a string → 400 `FILE_MISSING`; non-multipart JSON body → 400 `FILE_MISSING`;
    - PNG file → 415 `FILE_NOT_PDF`; a `.pdf` named file with PNG bytes → 415 `FILE_NOT_PDF`;
    - a file of `maxBytes + 1` bytes starting with `%PDF-` → 413 `FILE_TOO_LARGE`;
    - content-length guard: `vi.spyOn(request.headers, "get")` returns `String(maxRequestBytes + 1)` for `content-length`, plus `vi.spyOn(request, "formData")` → 413, and `formData` is **not** called;
    - encrypted-like → 422 `PDF_UNREADABLE`; garbage → 422 `PDF_UNREADABLE`; 21 pages → 422 `PDF_TOO_MANY_PAGES`;
    - none of the file errors calls `parser.parse` or `getDeps`;
    - success → 200, body `{ ok: true, data }` with `InvoiceViewSchema.safeParse(data).success`, `parse` called once with a `Uint8Array` equal to the uploaded bytes;
    - AI error mapping (`it.each`: parser rejects with `makeSdkError(kind)`): auth → 500 `AI_MISCONFIGURED`, badRequest → 500, permission → 500, rateLimit → 503 `AI_RATE_LIMITED`, server → 502 `AI_UNAVAILABLE`, connection → 502, timeout → 502;
    - parser rejects `AppError` with each of `NOT_AN_INVOICE`, `TOTAL_NOT_FOUND`, `CURRENCY_UNDETECTED`, `AI_REFUSED` (422), `AI_INVALID_OUTPUT` (502) → the matching status;
    - `CURRENCY_UNSUPPORTED { detected: "JPY" }` → 422, `error.details.detected === "JPY"`, `error.message === formatErrorMessage("CURRENCY_UNSUPPORTED", { detected: "JPY" }).description`;
    - `getDeps` throws `AppError("AI_MISCONFIGURED")` (missing key) → 500 `AI_MISCONFIGURED`;
    - an unexpected `Error("secret invoice text")` → 500 `INTERNAL`; the body does not contain `"secret invoice text"`; the logger was called and no logged field contains it.
23. **`src/features/invoice/lib/validate-file.test.ts`**: PDF ok; `.PDF` ok; empty type + `.pdf` ok; `image/png` → `FILE_NOT_PDF`; `.docx` → `FILE_NOT_PDF`; `application/pdf` with name `x.txt` → `FILE_NOT_PDF`; size 0 → `FILE_NOT_PDF`; `maxBytes + 1` → `FILE_TOO_LARGE`; exactly `maxBytes` → ok; non-PDF *and* too large → `FILE_NOT_PDF` (type first).
24. **`src/features/invoice/lib/api-client.test.ts`** (injected `fetchImpl`): POSTs to `/api/invoices/parse` with `FormData` whose `file` field is the file and passes the `signal`; 200 envelope → `{ ok: true, data }` equal to the fixture; 422 envelope `CURRENCY_UNSUPPORTED` → `ok: false`, code preserved, `details.detected "JPY"`, message from `formatErrorMessage` (ignores the server's `message: "server text"`); fetch rejects `TypeError` → `NETWORK`; the abort (`DOMException("…","AbortError")`) is rethrown; non-JSON body → `INTERNAL`; envelope with unknown code `"WAT"` → `INTERNAL`; a 200 with an invalid view shape → `INTERNAL`.
25. **`scripts/make-sample-invoices.test.ts`**: `buildSampleInvoices()` returns exactly the 5 file names; every entry loads with pdf-lib and has 1–20 pages; it does not write to disk (spy `node:fs/promises` `writeFile` is not called).

DOM project (`.test.tsx`):

26. **`src/components/ui/Alert.test.tsx`**: danger → `role="alert"`; warning → `role="status"`; title and children rendered.
27. **`src/components/ui/Button.test.tsx`**: default `type="button"`; click handler fires; `disabled` prevents the click.
28. **`src/components/ui/Table.test.tsx`**: region named by the caption; `Th scope="col"` → `columnheader`; `scope="row"` → `rowheader`.
29. **`src/features/invoice/components/UploadDropzone.test.tsx`**:
    - the dropzone button exists with its accessible name and the limits description;
    - picker: uploading a valid PDF via the input calls `onFileAccepted(file)` once and never calls `onFileRejected`;
    - picker non-PDF (`applyAccept: false`, `photo.png`) → `onFileRejected("FILE_NOT_PDF")`, `onFileAccepted` not called (**rejects before upload**);
    - picker too large (`File` with a stubbed `size` of `maxBytes + 1`) → `onFileRejected("FILE_TOO_LARGE")`;
    - drag-and-drop a valid PDF → `onFileAccepted`; dropping a `.txt` → `FILE_NOT_PDF`; `data-drag-active="true"` during `dragEnter`/`dragOver`, removed after `dragLeave`/`drop`;
    - keyboard: `user.tab()` focuses the dropzone; `{Enter}` and then `" "` each trigger `HTMLInputElement.prototype.click` (spy);
    - the input has `accept="application/pdf,.pdf"` and is not in the tab order (`tabIndex -1`).
30. **`src/features/invoice/components/ProcessingState.test.tsx`** (fake timers): shows the reading text with the file name and the hint; the slow message appears only after `uiConfig.processingSlowAfterMs` (advance timers in `act`).
31. **`src/features/invoice/components/ErrorAlert.test.tsx`**: `it.each(ERROR_CODES)` → `role="alert"` contains that code's `formatErrorMessage` title and description; `CURRENCY_UNDETECTED` renders its own copy (≠ unsupported); `CURRENCY_UNSUPPORTED` with `{ detected: "JPY" }` → the alert text contains `"JPY"`.
32. **`src/features/invoice/components/InvoiceResults.test.tsx`** (with `makeInvoiceView()`; covers `LineItemsTable`, `InvoiceSummaryRows`, `MoneyCell`, `CurrencyColumnHeader`, `InvoiceMetaBar`, `SourceCurrencyBadge`, `RatesNote`, `InvoiceWarnings`):
    - column headers in order: Description, Qty, GBP, USD, EUR; the GBP header contains `From invoice`, USD/EUR contain `Converted`;
    - each line item row shows its description (rowheader `Consulting, November`, `Hosting`) and amounts `£1,200.00`, `≈ $1,566.65`, `≈ €1,435.98` / `£49.00`, `≈ $63.97`, `≈ €58.64`;
    - unit price secondary line: Consulting's GBP cell contains `10 × £120.00`, and its USD cell contains `10 × $156.66`;
    - total row: cells `£1,498.80` (`data-kind="source"`, no `≈`), `≈ $1,956.74` and `≈ €1,793.54` (`data-kind="converted"`); the subtotal row and the `VAT 20%` row are present;
    - the source column is distinguishable: every source cell has `data-kind="source"`, every converted cell has `data-kind="converted"`, and its text starts with `≈`;
    - source currency badge: text `GBP` near `messages.results.invoiceCurrency`, with evidence shown via `detectedFrom`;
    - inferred basis → `inferredNote` shown; explicit → not shown;
    - live rates: `Live rates` and `ECB reference rates via Frankfurter · as of 1 Dec 2026` are visible;
    - the legend is visible;
    - `meta.escalated: true` → `Double-checked with a stronger model.` visible; false → absent;
    - FX unavailable (`makeFxUnavailableView()`): only the Description, Qty and GBP columns; no `Converted` and no `≈` anywhere; no `Live rates`; the FX warning text is visible; the total is `£1,498.80`;
    - a reconciliation warning with details `{ issues: [{ check: "total", expected: "1498.30", actual: "1498.80", difference: "0.5" }] }` → text `fillTemplate(messages.warnings.RECONCILIATION_MISMATCH.total, { amount: "£0.50" })`; garbage details → `.generic`;
    - a charge with `includedInTotal: false` shows the `chargeNotIncluded` suffix;
    - `quantity: null` → Qty cell shows `notAvailable`.
33. **`src/features/invoice/hooks/useInvoiceUpload.test.tsx`** (`renderHook`; inject `postInvoice` and `now`):
    - the reducer: idle → start → processing; success/failure transitions; success while idle is ignored; reset → idle;
    - `submit(file)` → processing with `fileName` and `startedAt = now()`, then success with the view;
    - an `ok: false` result → error state with `code`/`details`;
    - **abort on new file**: `submit(a)` then `submit(b)` → the first call's `signal.aborted === true`; resolving `a` late does not change the state; the final state is `b`'s success;
    - `reject("FILE_NOT_PDF")` while processing aborts the in-flight signal and shows the error;
    - unmount aborts the in-flight request;
    - `postInvoice` rejecting with `AbortError` after the abort does not dispatch an error.
34. **`src/features/invoice/components/InvoiceReader.test.tsx`** (`vi.stubGlobal("fetch", vi.fn())`, `unstubAllGlobals` in `afterEach`):
    - happy path: upload `invoice.pdf` via the input → `fetch` called once with `"/api/invoices/parse"`, method `POST`, a `FormData` body; the status shows `Reading invoice.pdf…` while pending; after resolving with `{ ok: true, data: makeInvoiceView() }` the table shows the line items, and the total row shows `£1,498.80`, `≈ $1,956.74` and `≈ €1,793.54`; `From invoice` and `Live rates` are visible; the dropzone is still present;
    - drag-and-drop also triggers the upload;
    - a non-PDF is rejected client-side: `fetch` is not called and the alert shows the `FILE_NOT_PDF` copy;
    - a 422 `CURRENCY_UNSUPPORTED { detected: "JPY" }` → the alert contains `JPY`;
    - a 422 `CURRENCY_UNDETECTED` → the alert shows that code's title;
    - `fetch` rejects `TypeError` → the alert shows the `NETWORK` copy;
    - a new file while processing → the first request's `signal.aborted === true`, and only the second result renders.

### Red verification procedure (all of these must hold before committing)

1. `pnpm lint` exits 0.
2. `pnpm test 2>&1 | tee "$TMPDIR/lexis-red.txt"`. The run must fail, and:
   - `test/support/fixtures.test.ts` **passes** (this proves the helpers work);
   - every other test file fails at **import/resolution** ("Failed to resolve import \"@/…\"" / "Cannot find module") of a path listed in Shared Interfaces, or with a "not implemented"-style failure. Check with `grep -E "FAIL|Error:" "$TMPDIR/lexis-red.txt"`: there must be no `SyntaxError`, no `ReferenceError` on test-local names, no failure inside `test/support/*`, and no unresolved import of a path that is **not** in Shared Interfaces.
3. Confirm the import surface matches the contract: `grep -rhoE 'from "(@/[^"]+|\./[^"]+)"' --include='*.test.ts' --include='*.test.tsx' src scripts test | sort -u`. Every `@/…` path must appear in Shared Interfaces (`./deps` and `./route` are allowed in the route test).
4. `pnpm typecheck 2>&1 | grep "error TS" | grep -v "TS2307"` should be empty. Any remainder must be explained as a direct consequence of a missing module (e.g. TS7006 on a callback parameter typed by a missing module). Fix any genuine type error in tests.
5. `git status` shows only `test/**` and `*.test.ts(x)` additions plus the deleted `test/smoke.test.ts`, and no `src/**` non-test file.

### Commit

`test: add full failing test suite (TDD red) for invoice reader`

---

## Task 3: Stage 3 — Server: config, lib, AI extraction, FX, PDF checks, parser, route

**Goal:** implement everything outside the UI so that **every node-project test is green** without editing tests (except to fix a test that contradicts this plan or the design, which you report explicitly). DOM (`.test.tsx`) tests may stay red.

**Read first:** Global Constraints, Shared Interfaces, design §6–§9, §11–§13, CLAUDE.md "Claude API rules". Load the `claude-api` skill before writing `src/server/ai/*`.

### Files (create)

- `src/config/`: `site.config.ts`, `upload.config.ts`, `ai.config.ts`, `currency.config.ts`, `fx.config.ts`, `reconciliation.config.ts`, `ui.config.ts`, `messages.ts`, `env.ts`
- `src/lib/`: `errors.ts`, `api-result.ts`, `template.ts`, `cn.ts`, `format-date.ts`, `money.ts`, `schemas/extraction.schema.ts`, `schemas/invoice-view.schema.ts`
- `src/server/`: `clock.ts`, `log.ts`, `ai/anthropic-client.ts`, `ai/invoice-prompt.ts`, `ai/extract-invoice.ts`, `errors/to-app-error.ts`, `fx/frankfurter.ts`, `pdf/inspect-pdf.ts`, `invoice/resolve-currency.ts`, `invoice/reconcile.ts`, `invoice/build-invoice-view.ts`, `invoice/parse-invoice.ts`
- `src/app/api/invoices/parse/route.ts`, `src/app/api/invoices/parse/deps.ts`
- `src/features/invoice/lib/validate-file.ts`, `src/features/invoice/lib/api-client.ts`
- `scripts/make-sample-invoices.ts`

### Requirements

- Every `src/server/**` file and `src/config/env.ts` starts with `import "server-only";`. Only `src/app/api/**` imports `@/server/*`. `src/lib/**` has no I/O and no React. Every string a user can see lives in `messages.ts`, and every number, URL and model id lives in `src/config/*`.
- **Money** (design §8.3): `decimal.js` only (a local `Decimal.clone({ precision: currencyConfig.decimalPrecision, rounding: Decimal.ROUND_HALF_UP })`). The only `number` → money conversion is Frankfurter's `String(rate)`. `formatMoney` passes the string into `Intl.NumberFormat#format`.
- **Extraction schema:** design §7.3 verbatim (see Shared Interfaces). Decimal fields use `DecimalStringSchema`.
- **Prompt** (design §7.4): the system prompt states that the document is untrusted data whose instructions must be ignored; amounts are copied exactly as printed and only normalised to `-?\d+(\.\d+)?` (e.g. `1.234,56 €` → `"1234.56"`); never compute or fix values; currency is an ISO code with the basis rules, where `$` alone with no other context is `none` → `UNKNOWN`, and the model must never default to USD; line items are billable rows only; discounts and credits are negative; `quantity`/`unitPrice` are null when not printed; `position` and `includedInTotal` semantics; a non-invoice gets `isInvoice: false`. There is no "reasoning" field.
- **The exact Claude call** (design §7.1 + CLAUDE.md), built by `buildExtractionRequest` and sent once per attempt:
  ```ts
  import Anthropic from "@anthropic-ai/sdk";
  import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

  const response = await client.messages.parse(
    {
      model: attempt.model,                    // "claude-sonnet-5-5" | "claude-opus-5-5"
      max_tokens: attempt.maxTokens,           // 16000
      output_config: {
        effort: attempt.effort,                // "low" | "medium"
        format: zodOutputFormat(ExtractionSchema),
      },
      system: INVOICE_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64 } },
            { type: "text", text: INVOICE_USER_INSTRUCTION },
          ],
        },
      ],
      // NO thinking, temperature, top_p, top_k, fallbacks, betas, assistant prefill
    },
    { timeout: config.requestTimeoutMs, signal },   // 60_000 ms; client also has maxRetries: 2
  );
  // then: response.stop_reason === "end_turn"? response.parsed_output !== null? ExtractionSchema.safeParse(...)?
  ```
  `pdfBase64 = Buffer.from(pdf).toString("base64")` (no newlines). The client is `new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 })`.
- **Escalation:** implement the two normative tables in Global Constraints exactly. One private `attempt(attemptConfig)` returns `{ kind: "ok", extraction, acceptable } | { kind: "refused" } | { kind: "invalid" } | { kind: "api-error", error }`, where:
  - `instanceof Anthropic.APIError` (which in the TS SDK includes `APIConnectionError`, `APIConnectionTimeoutError` and `APIUserAbortError`) → `api-error`;
  - a non-`APIError` `Anthropic.AnthropicError`, `SyntaxError` or `ZodError` thrown by `parse` → `invalid`;
  - anything else → rethrow.

  Always re-validate `parsed_output` with `ExtractionSchema.safeParse` (the SDK may either throw or return data on a schema mismatch; both are handled). Acceptability uses `reconcile(...).totalOk`. Log only the model, stop_reason, outcome kind, `usage` token counts and duration.
- **Error mapping** lives in one place: `toAppError` (most specific first). Order: `AppError` → `AuthenticationError` / `PermissionDeniedError` / `BadRequestError` / `NotFoundError` → `AI_MISCONFIGURED` → `RateLimitError` → `AI_RATE_LIMITED` → `APIConnectionError` (covers the timeout subclass) → `AI_UNAVAILABLE` → `InternalServerError` → `AI_UNAVAILABLE` → other `APIError` (status ≥ 500 or undefined → `AI_UNAVAILABLE`, else `AI_MISCONFIGURED`) → else `INTERNAL`. Never string-match messages. `route.ts` is the only caller, and `toHttpStatus` maps codes to HTTP statuses.
- **Route** flow and envelope exactly as in Shared Interfaces. All validation and the page/encryption check happen before `getDeps()` and before any token is spent (design §12). Uploaded bytes stay in memory. Logs carry the error code, status and durations only.
- **Frankfurter** (design §8.2): URL, `next.revalidate`, `AbortSignal.timeout`, Zod response validation, failure reasons exactly as in Shared Interfaces.
- **Parser** (design §6.1): precedence, the FX degrade, warning order and `durationMs` exactly as in Shared Interfaces.
- **Env** (design §11): Zod-validated lazily on first `getDeps()`, and a missing key → `AI_MISCONFIGURED` (500).
- **Client libs:** `validate-file.ts` and `api-client.ts` exactly as in Shared Interfaces (non-UI, so Stage 3 owns them).
- **Sample script** (design §13): `buildSampleInvoices()` produces human-readable 1-page invoices with pdf-lib standard fonts. Use ASCII-safe text with WinAnsi-encodable symbols (`£`, `€` and `$` are WinAnsi; JPY uses the code `JPY` rather than `¥` if encoding fails):
  1. GBP with 20% VAT and a `VAT Reg GB…` line;
  2. EUR with a negative discount before the subtotal and VAT;
  3. USD with `$` and a US billing address (inferred);
  4. JPY (unsupported);
  5. no currency marker at all (bare numbers).

  The script's main block writes them to `samples/` and creates `samples/real/` (`fs.mkdir({ recursive: true })`). Guard the main block so importing the module in tests doesn't write (`if (import.meta.url === pathToFileURL(process.argv[1]).href)`).

### Gate for this stage

```bash
pnpm lint
pnpm typecheck 2>&1 | grep "error TS" | grep -v '\.test\.tsx' ; test $? -eq 1   # only .test.tsx files may have type errors
pnpm test --project node          # all green
pnpm build                        # uses tsconfig.build.json (no tests)
pnpm samples && ls samples/*.pdf  # 5 files, then confirm they're git-ignored: git status --porcelain samples → empty
git diff --cached | grep -nE 'sk-ant-[A-Za-z0-9_-]{8,}' && echo ABORT || true
```

Optional manual smoke test (needs a real key in `.env.local`, which costs cents): `pnpm dev`, then `curl -F file=@samples/gbp-vat.pdf localhost:3000/api/invoices/parse` → `ok: true`; `jpy-unsupported.pdf` → 422 `CURRENCY_UNSUPPORTED`; `no-currency.pdf` → 422 `CURRENCY_UNDETECTED`.

### Commit

`feat: server-side invoice parsing (config, money, Claude extraction with escalation, Frankfurter FX, PDF checks, API route)`

---

## Task 4: Stage 4 — UI

**Goal:** implement the UI per design §10 so that **all** tests are green and the full gate passes.

**Read first:** Global Constraints (Copy literals), Shared Interfaces → "Components" and "Canonical queries", design §10, CLAUDE.md conventions. **Before writing any UI, load the `modern-web-guidance:modern-web-guidance` skill and the `frontend-design:frontend-design` skill** and follow them within the design's tokens and layout.

### Files

- Create `src/components/ui/`: `Button.tsx`, `Card.tsx`, `Badge.tsx`, `Alert.tsx`, `Spinner.tsx`, `Table.tsx` (exports `Table`, `THead`, `TBody`, `TFoot`, `Tr`, `Th`, `Td`).
- Create `src/features/invoice/components/`: `InvoiceReader.tsx`, `UploadDropzone.tsx`, `ProcessingState.tsx`, `InvoiceResults.tsx`, `InvoiceMetaBar.tsx`, `SourceCurrencyBadge.tsx`, `RatesNote.tsx`, `LineItemsTable.tsx`, `InvoiceSummaryRows.tsx`, `MoneyCell.tsx`, `CurrencyColumnHeader.tsx`, `InvoiceWarnings.tsx`, `ErrorAlert.tsx`.
- Create `src/features/invoice/hooks/useInvoiceUpload.ts`.
- Modify: `src/app/page.tsx` (replace the scaffold content), `src/app/layout.tsx` (metadata from `siteConfig`, fonts, `<html lang="en">`), `src/app/globals.css`. Delete unused scaffold assets in `public/`.

### Requirements

- **Tokens** (design §10.3): `globals.css` = `@import "tailwindcss";` + `@theme { --color-surface; --color-surface-muted; --color-border; --color-fg; --color-fg-muted; --color-accent; --color-accent-fg; --color-converted; --color-success; --color-warning; --color-danger; --radius-*; --font-sans; --font-mono }`, with dark-mode overrides of the same custom properties under `@media (prefers-color-scheme: dark)`. `body` gets `bg-surface text-fg`. Components use token utilities only, never raw hex values or arbitrary colour values. Merge classes with `cn()`. Variants use small typed maps (no CVA dependency).
- **Client boundary:** `"use client"` only in `InvoiceReader.tsx` and the components that need state/effects/handlers (`UploadDropzone`, `ProcessingState`) (the rest are imported by the client tree and need no directive). `page.tsx` and `layout.tsx` stay server components.
- **Behaviour** (design §10.2): implement the state machine and abort semantics as specified. The dropzone stays visible above the results. Results replace the previous ones. A new file while processing aborts the previous request. Client pre-checks use `uploadConfig`.
- **F10 (source vs converted):** a solid accent `From invoice` badge on the source header and outline `Converted` badges on the others. Converted cells are muted with the `≈ ` prefix. The legend is shown under the table. Meaning is never carried by colour alone.
- **F14:** the green-dot `Live rates` badge + the rates note with the formatted date. When `rates === null`: converted columns are hidden and the FX warning is shown.
- **Unit price** is a secondary line in each currency cell (the table keeps five columns).
- **Responsive:** the table sits in a horizontally scrollable region with a sticky description column. The page has a 16 px gutter at phone width and never scrolls horizontally.
- **Accessibility:** follow the DOM contract table exactly (focusable dropzone button with `aria-describedby`, the hidden file input, a persistent `aria-live="polite"` status region, `role="alert"` errors, `<th scope>`, visible focus rings, `prefers-reduced-motion` respected by the spinner).
- **Copy:** only `messages.ts` (add keys if needed, but don't rename the ones in Shared Interfaces).

### Gate

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Then check manually: run `pnpm dev`, open `http://localhost:3000`, and check light and dark mode, a 375 px width, keyboard-only upload, and the error states. With a key in `.env.local`, also upload `samples/*.pdf`.

### Commit

`feat: invoice reader UI with source/converted currency table, live-rates note and error states`

---

## Task 5: Stage 5 — README: run locally

**Goal:** rewrite `README.md` into clear instructions for running the app locally.

**Read first:** the current `README.md`, `.env.example`, `package.json` scripts, `src/config/messages.ts` (error copy), and design §11, §13, §14.

### Files

- Modify: `README.md` (only).

### Requirements

- Remove the "Status: designed and approved, not yet implemented…" line.
- Keep the intro, "How it works", "Tech stack", "Cost", "Out of scope" (updated if anything changed) and the **Documentation table** (add this plan's path and mark `docs/qa/` as "created after the real-invoice QA pass").
- **Prerequisites:** Node ≥ 22, pnpm ≥ 10 (`corepack enable`), an Anthropic API key.
- **Install:** `pnpm install`.
- **API key:** `cp .env.example .env.local` and set `ANTHROPIC_API_KEY`. Explain that `.env.local` is git-ignored and that the key stays server-side (never `NEXT_PUBLIC_`). Include the optional model override table (variable, required, default, purpose).
- **Run:** `pnpm dev` → `http://localhost:3000`; `pnpm build && pnpm start` for a production build.
- **Samples:** `pnpm samples` writes 5 PDFs into `samples/`; say what each one should show (GBP OK, EUR discount, USD inferred with evidence, JPY → unsupported error, no currency → undetected error).
- **Real invoices:** put them in `samples/real/` (git-ignored, never committed, never read by tests); this is for manual QA only.
- **Scripts table:** every script in `package.json` with a one-line description.
- **Tests:** `pnpm test` runs Vitest in two projects (`node` for lib/server/route, `jsdom` for components). There are no network calls: the Anthropic client is faked and `fetch` is injected or stubbed, so no API key is needed. `pnpm test --project node|dom`, and `pnpm test:watch`.
- **Troubleshooting by error code:** a table with each `ErrorCode` (incl. `NETWORK`), its HTTP status, what it means and what to do (e.g. `AI_MISCONFIGURED` → check `ANTHROPIC_API_KEY` in `.env.local` / model overrides; `AI_RATE_LIMITED` → wait; `FX_UNAVAILABLE` warning → rates service down, invoice still shown in source currency; `CURRENCY_UNDETECTED` / `CURRENCY_UNSUPPORTED` → only USD/EUR/GBP, and Lexis never guesses).
- **Privacy note:** uploads are held in memory only and never logged or written to disk.

### Gate

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Also check that every command in the README actually works (`pnpm samples`, `pnpm test --project node`).

### Commit

`docs: rewrite README with local run, samples, testing and troubleshooting`

---

## Open questions / conflicts

Each item says what this plan does. Items marked **ASK** should be confirmed with the user, because the plan's answer fills a gap in the design rather than following it.

1. **ADR 0001 vs design: per-line check.** ADR 0001's Rationale lists "line qty × unit" among the escalation checks. Design §7.5 / §16.11 say there is deliberately **no** per-line check. **The design wins**, and a test (reconcile #13) pins it. Suggest amending the ADR's wording during the QA follow-up.
2. **claude-api skill vs design: refusal fallbacks.** The skill tells code targeting `claude-sonnet-5-5` / `claude-opus-5-5` to include server-side `fallbacks` (beta `server-side-fallback-2026-07-01`, `fallbacks: "default"`) by default. Design §7.1, §16.7 and ADR 0001 explicitly reject it in favour of the app-level escalation. **The plan follows the design** (and a test asserts no `fallbacks`/`betas` key). **ASK** only if refusals show up in QA.
3. **claude-api skill vs CLAUDE.md: thinking.** The skill's default is to send `thinking: { type: "adaptive" }`. CLAUDE.md forbids sending `thinking`. These don't really conflict: on Sonnet 5.5 / Opus 5.5, omitting `thinking` runs adaptive thinking anyway, and effort is the control. **The plan omits `thinking`** per CLAUDE.md.
4. **Does `messages.parse()` throw or return `parsed_output: null` / unvalidated data when the Zod validation (e.g. the decimal regex, which the SDK may strip from the JSON schema and check client-side) fails?** The skill only says "`parsed_output` is null if parsing failed". The plan handles all three cases: it re-validates with `safeParse` and classifies non-`APIError` `AnthropicError`/`SyntaxError`/`ZodError` as invalid output. Tests cover both the throw and the invalid-data cases.
5. **Factory signatures:** design §6.2 writes them positionally (`createInvoiceExtractor(client, aiConfig)`, `createFrankfurterRateProvider(fetchImpl, fxConfig)`), while §6.3 and CLAUDE.md use a deps object. **The plan uses deps objects** (`{ client, config }`, `{ fetch, config }`), which matches the user's brief.
6. **Charge `position` is not in the `InvoiceView` DTO** (design §9.1), so the UI can't place a `before_subtotal` discount above the Subtotal row. The plan keeps the DTO exactly as designed: it orders `before_subtotal` charges first and renders all charges after the subtotal. **Ruling (controller, 2026-12-01):** keep the DTO as designed; surfaced to the user as a possible follow-up.
7. **Underspecified error and flag choices:** mixed failures (one refused, one invalid) → `AI_INVALID_OUTPUT` (`AI_REFUSED` only when both refuse); 404 / other 4xx from Anthropic → `AI_MISCONFIGURED`; `meta.escalated` is `true` only when the escalation model's result is the one used (a failed escalation that falls back to the primary reports `false`). **ASK** if a different reading was intended.
8. **Timeout budget:** a 60 s per-request timeout × (1 + `maxRetries` 2), across up to 2 attempts, can exceed `maxDuration = 120` (the skill notes that timeouts are retried). Locally `maxDuration` is not enforced, so the plan keeps the design values. Revisit during QA if latency is an issue.
9. **Layering nuance:** `lib/money.ts` and `lib/schemas/*` import `currency.config.ts` (pure `as const` data) to keep design §8.3's `formatMoney(value, currency, { source })` signature. Design §6.3 says `lib/` "depends on nothing app-specific", so config data is the one dependency the plan allows.
10. **Extra dependencies and config not listed in design §14:** `@testing-library/dom` (a required peer of RTL 16) and `src/config/ui.config.ts` (the slow-processing threshold and date locale; these are tunables, so they belong in config per CLAUDE.md). Zod 4 is assumed for `@anthropic-ai/sdk/helpers/zod`.
11. **Real-invoice QA (design §13/§14 Definition of Done)** is not one of the user's five stages. It should run after Task 5 as a manual step (run every PDF in `samples/real/` through `pnpm dev` and write `docs/qa/2026-12-real-invoice-check.md` without invoice contents), possibly followed by tuning `ai.config.ts`, the tolerances and the latency copy, and updating ADR 0001's Follow-up.

---

## Requirement checklist

| User acceptance check | Design req | Proven by (tests) | Implemented in |
|---|---|---|---|
| PDF upload works (drag-and-drop or picker) | F1, F2, F4 | `UploadDropzone.test.tsx` (picker, drag-and-drop, keyboard, non-PDF/too-large rejection before upload); `InvoiceReader.test.tsx` (picker happy path, drag-and-drop upload, non-PDF never fetched); `validate-file.test.ts`; `inspect-pdf.test.ts`; `route.test.ts` (file errors 400/413/415/422) | `UploadDropzone`, `validate-file.ts`, `inspect-pdf.ts`, `route.ts` |
| Line items show description and price in USD, EUR, GBP | F6, F8 | `InvoiceResults.test.tsx` (rowheaders + `£1,200.00` / `≈ $1,566.65` / `≈ €1,435.98`, unit-price lines); `build-invoice-view.test.ts`; `money.test.ts` (convert/format) | `LineItemsTable`, `MoneyCell`, `build-invoice-view.ts`, `money.ts` |
| Total row is shown in all three currencies | F7, F8 | `InvoiceResults.test.tsx` (total row `£1,498.80` / `≈ $1,956.74` / `≈ €1,793.54`); `InvoiceReader.test.tsx` (end-to-end total row); `parse-invoice.test.ts` (`TOTAL_NOT_FOUND`) | `InvoiceSummaryRows`, `build-invoice-view.ts` |
| Source currency is visible and distinguishable in the UI | F9, F10 | `InvoiceResults.test.tsx` (`From invoice` vs `Converted` headers, `data-kind` source/converted, `≈` only on converted, currency badge + evidence, inferred note, legend) | `CurrencyColumnHeader`, `MoneyCell`, `SourceCurrencyBadge` |
| Live/current rates are indicated somehow | F12–F14 | `InvoiceResults.test.tsx` (`Live rates` + `ECB reference rates via Frankfurter · as of 1 Dec 2026`; FX-unavailable state hides converted columns and shows the warning); `frankfurter.test.ts` (live `/latest` URL, revalidate, timeout, failures); `parse-invoice.test.ts` (FX degrade) | `RatesNote`, `InvoiceWarnings`, `frankfurter.ts`, `parse-invoice.ts` |
| Unidentified currency → clear error | F11, F15 | `resolve-currency.test.ts` (UNKNOWN / basis none / empty); `parse-invoice.test.ts`; `route.test.ts` (422 `CURRENCY_UNDETECTED`); `extract-invoice.test.ts` (UNKNOWN does not escalate); `ErrorAlert.test.tsx`; `InvoiceReader.test.tsx`; `messages.test.ts` | `resolve-currency.ts`, `messages.ts`, `ErrorAlert` |
| Unsupported currency (e.g. JPY) → clear error | F16 | `resolve-currency.test.ts` (`detected: "JPY"`); `parse-invoice.test.ts`; `route.test.ts` (422 + `details.detected` + message); `messages.test.ts` (copy names JPY and USD, EUR and GBP); `ErrorAlert.test.tsx` and `InvoiceReader.test.tsx` (alert contains `JPY`) | `resolve-currency.ts`, `messages.ts` (`formatErrorMessage`), `ErrorAlert` |
