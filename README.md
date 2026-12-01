# Lexis — PDF Invoice Reader

Upload a PDF invoice and see its contents — every line item, the extras (tax, discount, shipping) and the total — in **USD, EUR and GBP** side by side. The values in the invoice's own currency come straight from the PDF; the other two are converted at current ECB reference rates (via [Frankfurter](https://frankfurter.dev)).

Single-user, local tool. Extraction is done by Claude (Anthropic API).

> **Status:** designed and approved, not yet implemented. Session 2 writes the implementation plan (`docs/superpowers/plans/`) from the design, then builds it.

## How it works

1. Drop a PDF (≤ 10 MB, ≤ 20 pages; digital or scanned) onto the page.
2. The server validates it and sends it to **Claude Sonnet 5.5** (effort `low`), which returns structured JSON: source currency, line items, subtotal, charges, total.
3. The server checks the arithmetic. If it doesn't add up (or the output is invalid), it retries once with **Claude Opus 5.5** (effort `medium`).
4. If the currency can't be identified, or isn't USD/EUR/GBP, you get a clear error — the tool never guesses.
5. Current exchange rates are fetched from Frankfurter and every amount is converted; the source column is marked **From invoice**, the others **Converted**.

## Setup

Requirements: Node ≥ 22, pnpm ≥ 10, an Anthropic API key.

```bash
pnpm install
cp .env.example .env.local     # then set ANTHROPIC_API_KEY
pnpm dev                       # http://localhost:3000
```

### Environment

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | — | Anthropic API key (server-side only) |
| `LEXIS_AI_PRIMARY_MODEL` | no | `claude-sonnet-5-5` | First extraction model |
| `LEXIS_AI_ESCALATION_MODEL` | no | `claude-opus-5-5` | Retry model on validation failure |

All other settings (limits, efforts, timeouts, currencies, tolerances, copy) live in `src/config/`.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app locally |
| `pnpm build` / `pnpm start` | Production build / serve |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` / `pnpm test:watch` | Vitest (no live API calls) |
| `pnpm format` | Prettier |
| `pnpm samples` | Generate sample invoice PDFs into `samples/` for manual checks |

## Tech stack

TypeScript · Next.js (App Router) · Tailwind CSS v4 · `@anthropic-ai/sdk` (structured outputs + Zod) · `decimal.js` · `pdf-lib` · Vitest + React Testing Library.

## Cost

Roughly **$0.03 per typical invoice** on Sonnet 5.5; ~$0.09 extra when a retry on Opus 5.5 is needed. See `docs/decisions/0001-ai-model-selection.md`.

## Documentation

| Document | Contents |
|---|---|
| `docs/superpowers/specs/2026-12-01-invoice-reader-design.md` | Full design: requirements traceability, architecture, schemas, API contract, UI, testing |
| `docs/decisions/0001-ai-model-selection.md` | Model research, cost comparison and the decision |
| `docs/superpowers/plans/` | Step-by-step implementation plan (created at the start of Session 2) |
| `docs/qa/` | Real-invoice QA results (created at the end of Session 2) |
| `CLAUDE.md` | Conventions for anyone (human or Claude) implementing in this repo |

## Out of scope

Accounts, persistence, batch upload, non-PDF formats, other currencies, payments, deployment.
