# ADR 0001 — AI model for invoice extraction

- **Date:** 2026-12-01
- **Status:** Accepted
- **Decision:** Claude Sonnet 5.5 (`claude-sonnet-5-5`) at effort `low` as the primary model; one escalation retry on Claude Opus 5.5 (`claude-opus-5-5`) at effort `medium` when the primary result fails validation.

## Context

One PDF invoice per request (digital or scanned, ≤ 10 MB, ≤ 20 pages, typically 1–3 pages). The model returns structured JSON: source currency (or `UNKNOWN`), line items, subtotal, charges, total. Currency conversion is done in code, not by the model. Volume: tens to a few hundred invoices per month, uploaded by hand. Number accuracy and refusing to guess the currency matter more than speed; the UI should still feel interactive (aim < ~15 s).

All candidate models accept base64 PDF `document` blocks (every page is sent as image + extracted text, so scans work) and support structured outputs via `client.messages.parse()` + `zodOutputFormat`.

## Options (pricing from platform.claude.com, checked 2026-12-01)

Token assumptions: per page ≤ 1,568 image tokens + ~1.5–3K text tokens (0 for scans); ~1K prompt/schema overhead. Typical 2-page invoice ≈ 7K input; output ≈ 1.5K (`low`) / 3K (`medium`) incl. thinking. Worst case 20 dense pages ≈ 92K input / 12K output.

| Model | $/MTok in / out | $ per invoice typical / worst | $ per 1,000 typical | Latency (est.) | Notes |
|---|---|---|---|---|---|
| Haiku 5.5 @ low | 0.10 / 0.50 | 0.0015 / 0.015 | ~1.50 | ~3–6 s | Cheapest; no published evidence on scan/numeric fidelity; no server-side fallbacks; price ×5 beyond 100K-token prompts |
| **Sonnet 5.5 @ low** | 2 / 10 | 0.029 / 0.30 | ~29–44 | ~6–12 s | Docs recommend `low` for extraction; default effort is `high` so set it explicitly; `thinking: disabled` → 400 |
| Opus 5.5 @ low/medium | 4 / 20 | 0.058–0.088 / 0.61 | ~58–88 | ~10–20 s | Strongest documented numeric/visual fidelity; thinking always on, effort is the only control (default `medium`) |
| Fable 5.2 @ high | 8 / 40 | ~0.22 / ~1.3 | ~215 | moderate | Overkill |

Latency figures are estimates (docs only give relative labels). At 300 invoices/month: Haiku ≈ $0.45, Sonnet ≈ $9–13, Opus ≈ $17–26.

Propositions presented to the user:

- **A. Sonnet 5.5 @ low + one Opus 5.5 @ medium retry on validation failure** ← chosen
- B. Sonnet 5.5 @ low only
- C. Haiku 5.5 @ low
- D. Opus 5.5 @ low

## Rationale

At this volume the cost difference between tiers is a few dollars a month, so accuracy dominates. Sonnet 5.5 is fast, explicitly recommended at `low` effort for extraction, and costs ~3 cents per invoice. Haiku's savings don't justify the unverified OCR/numeric risk on a tool whose whole point is correct numbers. Opus 5.5's extra fidelity is bought only when it's needed: when the arithmetic checks (line qty × unit, line sum vs subtotal, subtotal + charges vs total) fail, when output is invalid/truncated, or when Sonnet refuses.

## Consequences

- Request config: `client.messages.parse({ model, max_tokens: 16000, output_config: { effort, format: zodOutputFormat(ExtractionSchema) }, system, messages })`; PDF block before instruction text; no `thinking`, sampling params or prefill.
- Handle `stop_reason` `refusal` / `max_tokens` and `parsed_output === null` before using results.
- Models and efforts live in `src/config/ai.config.ts` (env-overridable) — switching tiers is a config change.
- Prompt caching and the Batch API are not used: almost every token is the unique PDF, uploads are minutes/hours apart (cache misses), and Batch is asynchronous (breaks the interactive UI) for a saving of cents.
- Server-side `fallbacks` (beta) not used; app-level escalation covers refusals while staying on the stable `messages.parse` helper. Revisit if refusals are observed in practice.

## Follow-up

Before relying on it, run 10–20 real invoices (including scans) through Sonnet @ low and Opus @ low and compare (< $2). Unverified: real latencies, thinking-token counts per effort, per-page text tokens for typical invoices.
