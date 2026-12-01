# CLAUDE.md — Lexis

PDF invoice reader: upload one PDF, Claude extracts line items/total/currency, the UI shows every amount in USD, EUR and GBP (source values from the invoice, the rest converted at current Frankfurter/ECB rates).

**Source of truth:** `docs/superpowers/specs/2026-12-01-invoice-reader-design.md`. Implementation steps: `docs/superpowers/plans/` (if it doesn't exist yet, write the plan from the design first). Model decision: `docs/decisions/0001-ai-model-selection.md`. If code and design disagree, stop and ask — don't silently diverge.

## Commands

```bash
pnpm dev | build | lint | typecheck | test | format | samples
```

Done means: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` all pass.

## Architecture rules

- `src/config/` holds **every** tunable and every user-facing string (`messages.ts`). No magic numbers, model ids, URLs or copy elsewhere.
- `src/components/ui/` = generic primitives (no invoice knowledge). `src/features/invoice/` = invoice UI, hook, client helpers.
- `src/server/**` and `src/config/env.ts` start with `import "server-only"`. Only `src/app/api/**` imports from `src/server/`.
- `src/lib/` is pure and isomorphic (no I/O).
- Server services are factories that take their dependencies (`createX(deps)`); `route.ts` wires real implementations. Tests inject fakes.
- All money math uses `decimal.js` via `src/lib/money.ts`. Never use JS `number` for amounts. Amounts cross boundaries as decimal strings.
- Errors: throw `AppError(code)` from `src/lib/errors.ts`; map to HTTP in one place (`route.ts` + `toHttpStatus`). The client renders copy from `messages.ts` by code.

## Claude API rules

- Use `client.messages.parse()` with `output_config: { effort, format: zodOutputFormat(ExtractionSchema) }` from `@anthropic-ai/sdk/helpers/zod`.
- PDF `document` block (base64) **before** the instruction text.
- Never send `thinking`, `temperature`/`top_p`/`top_k`, or an assistant prefill — rejected by Sonnet 5.5 / Opus 5.5.
- Check `stop_reason` (`refusal`, `max_tokens`) and `parsed_output === null` before using the result.
- Catch SDK errors with typed classes (`Anthropic.AuthenticationError`, `RateLimitError`, `APIConnectionError`, `APIError`), most specific first — never string-match messages.
- Model ids are exactly `claude-sonnet-5-5` and `claude-opus-5-5` (no date suffixes), read from `ai.config.ts`.

## Conventions

- TypeScript strict + `noUncheckedIndexedAccess`; no `any`; prefer `type` imports.
- Tailwind v4 CSS-first: tokens in `@theme` in `src/app/globals.css`; components use token utilities, never raw hex. Merge classes with `cn()` (`src/lib/cn.ts`).
- Components: one per file, PascalCase filename, named export, props typed with an interface. Server components by default; `"use client"` only where needed (`InvoiceReader` tree).
- Tests colocated as `*.test.ts(x)`. No live network calls in tests.
- Never log invoice contents or the API key. Never write uploads to disk.
