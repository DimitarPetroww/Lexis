# Lexis — PDF Invoice Reader

Upload a PDF invoice and see its contents — every line item, the extras (tax, discount, shipping) and the total — in **USD, EUR and GBP** side by side. The values in the invoice's own currency come straight from the PDF; the other two are converted at current ECB reference rates (via [Frankfurter](https://frankfurter.dev)).

Single-user, local tool. Extraction is done by Claude (Anthropic API).

## Quick start

Takes about five minutes from clone to a working upload.

### 1. Prerequisites

- **Node.js ≥ 22**
- **pnpm ≥ 10** (run `corepack enable` once if you don't have it)
- An **Anthropic API key** (create one in the [Anthropic Console](https://console.anthropic.com))

### 2. Install

```bash
pnpm install
```

### 3. Add your API key

```bash
cp .env.example .env.local
```

Open `.env.local` and set `ANTHROPIC_API_KEY=...`.

`.env.local` is git-ignored, so the key is never committed. The key is only ever read on the server; never prefix it with `NEXT_PUBLIC_`, which would expose it to the browser.

Settings:

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | none | Anthropic API key (server-side only) |
| `LEXIS_AI_PRIMARY_MODEL` | no | `claude-sonnet-5-5` | First extraction model |
| `LEXIS_AI_ESCALATION_MODEL` | no | `claude-opus-5-5` | Retry model on validation failure |

Blank override values are ignored. All other settings (limits, efforts, timeouts, currencies, tolerances, copy) live in `src/config/`.

### 4. Run

```bash
pnpm dev
```

Open <http://localhost:3000>. For a production build instead: `pnpm build && pnpm start`.

### 5. Try a sample

```bash
pnpm samples
```

This writes 5 PDFs into the git-ignored `samples/` folder (and creates `samples/real/`). Drop them onto the page:

| File | What you should see |
|---|---|
| `samples/gbp-vat.pdf` | Success. GBP is the source column ("From invoice"); USD and EUR are converted. |
| `samples/eur-discount.pdf` | Success. EUR source, with a discount row, converted to USD and GBP. |
| `samples/usd-dollar-us-address.pdf` | Success. USD is inferred from the `$` sign and US addresses, so the page shows the currency as inferred, with the evidence it used. |
| `samples/jpy-unsupported.pdf` | Error "Currency not supported" (JPY). |
| `samples/no-currency.pdf` | Error "Currency not identified". |

If the rates service is down you still get the invoice, in its source currency only, with a warning.

### Real invoices (manual QA)

Put your own PDFs in `samples/real/`. This folder is git-ignored, never committed and never read by the tests; it is for manual QA only. The real-invoice QA pass on `samples/real/` is still pending (it needs an API key); its write-up will go to `docs/qa/`, which doesn't exist yet.

## How it works

1. Drop a PDF (≤ 10 MB, ≤ 20 pages; digital or scanned) onto the page. The browser posts it to the Route Handler `POST /api/invoices/parse`.
2. The server validates it and sends it to **Claude Sonnet 5.5** (effort `low`), which returns structured JSON: source currency, line items, subtotal, charges, total.
3. The server checks the arithmetic. If the total doesn't add up (or the output is invalid, or the model refuses), it retries once with **Claude Opus 5.5** (effort `medium`).
4. If the currency can't be identified, or isn't USD/EUR/GBP, you get a clear error. The tool never guesses.
5. Current exchange rates are fetched from Frankfurter and every amount is converted; the source column is marked **From invoice**, the others **Converted**. If Frankfurter fails, the invoice is shown in its source currency only, with a warning.

Privacy: uploads are held in memory for the request only. They are never logged and never written to disk.

## Architecture

### Request flow

```
Browser                                         Server (Node runtime)
───────                                         ─────────────────────
UploadDropzone (first file only)
  → validateFile: .pdf + MIME, not empty, ≤ 10 MB
  → useInvoiceUpload (reducer; a new file aborts
    the in-flight request via AbortController)
  → POST /api/invoices/parse ──────────────────→ route.ts
    (multipart, field "file")                     1. Content-Length > 11 MiB → 413
                                                  2. validateUpload: .pdf + MIME, size, %PDF- magic bytes
                                                  3. inspectPdf (pdf-lib): loads, not encrypted, 1–20 pages
                                                  4. getDeps(): lazy env + API key check
                                                  5. parser.parse:
                                                     extract (Claude)
                                                     → NOT_AN_INVOICE → TOTAL_NOT_FOUND
                                                     → resolve currency (UNDETECTED / UNSUPPORTED)
                                                     → reconcile (warnings only)
                                                     → Frankfurter rates (failure = warning)
                                                     → buildInvoiceView
  ← { ok: true, data } ←───────────────────────── JSON envelope, or
    { ok: false, error: { code, message, details? } }
```

All money math (sums, checks, conversion) happens on the server with `decimal.js`; amounts travel as decimal strings. The browser re-validates the envelope with Zod and only formats.

### Module map

| Path | Contents |
|---|---|
| `src/app` | Page shell; `api/invoices/parse/route.ts` (the endpoint) and `deps.ts`, the only place real services are wired |
| `src/config` | Every tunable and all user-facing copy (`messages.ts`); `env.ts` is server-only |
| `src/lib` | Pure, isomorphic code: money, errors, the API result envelope, `schemas/` (Zod) |
| `src/server` | Server-only factories in `ai/`, `fx/`, `pdf/`, `invoice/`, plus `errors/to-app-error` and `log` |
| `src/features/invoice` | Client components, the `useInvoiceUpload` hook, the API client and `validate-file` |
| `src/components/ui` | Generic UI primitives with no invoice knowledge |
| `scripts/` | The sample-invoice generator (`pnpm samples`) |

### Layering rules

- Only `src/app/api` imports from `src/server/`; every file there starts with `import "server-only"`.
- Services are `createX(deps)` factories. `deps.ts` passes the real Anthropic client, `fetch` and clock; tests inject a fake Claude client, a fake `fetch` and a fixed clock.

### The Claude call

- `client.messages.parse()` with `output_config: { effort, format: zodOutputFormat(ExtractionSchema) }`; the PDF goes in as a base64 `document` block before the instruction text. Amounts come back as decimal strings.
- First attempt: **Sonnet 5.5** at effort `low`. At most one escalation to **Opus 5.5** at effort `medium`.
- Escalation triggers: a refusal; truncated or invalid output; a missing total; a failed total check.
- No escalation for: a subtotal mismatch (a warning only); a document that isn't an invoice; any currency answer (currency errors are decided after extraction).

### Currency and FX

- Values in the invoice's currency are shown exactly as extracted from the PDF. The other two currencies are amount × rate, rounded half-up to 2 decimal places, per amount.
- Rates are ECB reference rates from Frankfurter `/v1/latest`, cached for 1 hour (`fetch` revalidate).
- A currency with basis `inferred` is shown with an "inferred" note and the evidence the model gave.
- `UNKNOWN` or basis `none` → `CURRENCY_UNDETECTED`. A code other than USD/EUR/GBP → `CURRENCY_UNSUPPORTED`, which names the code when it is a three-letter code.

### Error model

One `AppError(code)` class (`src/lib/errors.ts`), one status map (`toHttpStatus`) applied only in `route.ts`, and client copy in `src/config/messages.ts` keyed by code. Every code is listed in [Troubleshooting](#troubleshooting).

## Known limitations

- **PDF only**, ≤ 10 MB and ≤ 20 pages. Encrypted or password-protected PDFs are rejected. One file at a time: if several are dropped, only the first is used.
- **USD, EUR and GBP only.** Invoices with several currencies are not supported. A bare `$` with no other context is rejected, not guessed.
- **Rates** are ECB daily reference rates, published once per working day, so at weekends you see the last working day's rates. They are cached for up to 1 hour and are not real-time market rates. If Frankfurter is down, only the source currency is shown.
- **Rounding:** converted values are rounded per amount, so converted lines may not sum exactly to the converted total, and a converted unit price × quantity may differ from the converted line amount by a few cents.
- **Checks:** there is no per-line quantity × unit-price check (by design). Only the subtotal and total sums are checked, with a tolerance of max(0.01, 0.01 × number of line items), and a mismatch is a warning, not an error. Charges that aren't included in the total are shown but left out of the sums.
- **Discount position** isn't kept in the view, so a discount applied before the subtotal is listed with the other charges below the Subtotal row.
- **Extraction is AI-based** and can be wrong, especially on poor scans. Quantities that aren't plain numbers are shown as "—".
- **Very long invoices** (hundreds of lines) may hit the 16k output-token cap, or the 60 s per-attempt timeout plus SDK retries (2). These show as `AI_INVALID_OUTPUT` or `AI_UNAVAILABLE`.
- **Latency and cost** are estimates from ADR 0001 (about 6–12 s on Sonnet 5.5, more when the request escalates to Opus 5.5) until the real-invoice QA pass, which is still pending.
- **Local and single-user:** no auth, rate limiting, persistence or history.
- **Privacy:** the PDF is sent to the Anthropic API. Nothing is stored or logged locally. Don't set `ANTHROPIC_LOG=debug`: the SDK would then log request bodies, including the PDF.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app locally with hot reload |
| `pnpm build` | Production build |
| `pnpm start` | Serve the production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Run all tests once (Vitest) |
| `pnpm test:watch` | Vitest in watch mode |
| `pnpm format` | Prettier (rewrites files) |
| `pnpm samples` | Generate the 5 sample invoice PDFs into `samples/` |

The full check before finishing any change: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`.

## Tests

`pnpm test` runs Vitest in two projects:

- `node`: lib, server and route tests
- `dom` (jsdom): component tests

Run one with `pnpm test --project node` or `pnpm test --project dom`. Use `pnpm test:watch` while developing. The Vitest config is `vitest.config.mts`.

There are no network calls and no API key is needed: the Anthropic client is faked, and `fetch` is injected or stubbed.

## Troubleshooting

Errors show a title and description in the UI. The HTTP status comes from `toHttpStatus` in `src/lib/errors.ts`; copy is in `src/config/messages.ts`.

| Code | HTTP | Meaning | What to do |
|---|---|---|---|
| `FILE_MISSING` | 400 | No file in the request | Choose a PDF and try again |
| `FILE_NOT_PDF` | 415 | The file isn't a PDF | Upload a `.pdf` file |
| `FILE_TOO_LARGE` | 413 | Over 10 MB | Use a smaller PDF |
| `PDF_UNREADABLE` | 422 | Damaged, empty or password-protected | Re-export the invoice to PDF |
| `PDF_TOO_MANY_PAGES` | 422 | More than 20 pages | Upload a shorter invoice |
| `NOT_AN_INVOICE` | 422 | No invoice, bill or receipt found | Check you picked the right file |
| `TOTAL_NOT_FOUND` | 422 | No total amount found | Check the PDF shows a total |
| `CURRENCY_UNDETECTED` | 422 | The invoice doesn't show its currency | Use a PDF that prints a currency code or an unambiguous symbol |
| `CURRENCY_UNSUPPORTED` | 422 | The invoice is in a currency other than USD, EUR or GBP | Not supported; use an invoice in USD, EUR or GBP |
| `AI_REFUSED` | 422 | The model declined to read the document | Try a different file |
| `AI_INVALID_OUTPUT` | 502 | The result couldn't be read reliably, even after the retry | Try again, or use a clearer copy |
| `AI_RATE_LIMITED` | 503 | The Anthropic API is rate-limiting you | Wait a minute and try again |
| `AI_UNAVAILABLE` | 502 | The Anthropic API couldn't be reached | Try again in a moment |
| `AI_MISCONFIGURED` | 500 | Missing or invalid AI settings | Check `ANTHROPIC_API_KEY` in `.env.local` and any model overrides, then restart `pnpm dev` |
| `INTERNAL` | 500 | Unexpected server error | Try again |
| `NETWORK` | none (client only) | The browser couldn't reach the server | Check that `pnpm dev` is running and your connection works |

Not an error code: an **"exchange rates unavailable" warning** (`FX_UNAVAILABLE`) means the rates service is down. The invoice is still shown, in its source currency only. Try again in a moment.

## Tech stack

TypeScript · Next.js (App Router) · Tailwind CSS v4 · `@anthropic-ai/sdk` (structured outputs + Zod) · `decimal.js` · `pdf-lib` · Vitest + React Testing Library.

## Cost

Estimated at roughly **$0.03 per typical invoice** on Sonnet 5.5, plus up to ~$0.09 when a retry on Opus 5.5 is needed. These are estimates from token assumptions in `docs/decisions/0001-ai-model-selection.md`, not measured costs; they will be checked in the real-invoice QA pass.

## Documentation

| Document | Contents |
|---|---|
| `docs/superpowers/specs/2026-12-01-invoice-reader-design.md` | Full design: requirements traceability, architecture, schemas, API contract, UI, testing |
| `docs/superpowers/plans/2026-12-01-invoice-reader.md` | Step-by-step implementation plan |
| `docs/decisions/0001-ai-model-selection.md` | Model research, cost comparison and the decision |
| `docs/qa/` | Real-invoice QA write-up (not created yet; the QA pass is pending) |
| `CLAUDE.md` | Conventions for anyone (human or Claude) implementing in this repo |

## Out of scope

Accounts, persistence, batch upload, non-PDF formats, other currencies, payments, deployment.
