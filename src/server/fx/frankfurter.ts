import "server-only";
import { z } from "zod";
import type { CurrencyCode } from "@/config/currency.config";
import type { FxConfig } from "@/config/fx.config";
import { isDecimalString, type DecimalString } from "@/lib/money";
import { isIsoDate } from "@/lib/patterns";
import { systemClock, type Clock } from "@/server/clock";

export type FetchLike = (
  input: string,
  init?: RequestInit & { next?: { revalidate?: number | false } },
) => Promise<Response>;

export interface RateQuote {
  base: CurrencyCode;
  /** ECB reference date, "YYYY-MM-DD". */
  date: string;
  fetchedAt: string;
  rates: Partial<Record<CurrencyCode, DecimalString>>;
}

export interface RateProvider {
  getRates(
    base: CurrencyCode,
    symbols: readonly CurrencyCode[],
  ): Promise<RateQuote>;
}

export type RateProviderFailure = "http" | "shape" | "timeout" | "network";

export class RateProviderError extends Error {
  override readonly name = "RateProviderError" as const;
  readonly reason: RateProviderFailure;

  constructor(reason: RateProviderFailure, options?: { cause?: unknown }) {
    super(reason, options);
    this.reason = reason;
  }
}

export interface FrankfurterDeps {
  fetch: FetchLike;
  config: FxConfig;
  clock?: Clock;
}

const FrankfurterLatestSchema = z.object({
  base: z.string(),
  date: z.string().refine(isIsoDate),
  rates: z.record(z.string(), z.number().positive()),
});

function isTimeoutError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "TimeoutError"
  );
}

/**
 * Frankfurter (ECB reference rates), design §8.2. JSON numbers become decimal
 * strings immediately with String(n); this is the only place a JS number
 * touches money data.
 */
export function createFrankfurterRateProvider(
  deps: FrankfurterDeps,
): RateProvider {
  const { config } = deps;
  const clock = deps.clock ?? systemClock;

  return {
    async getRates(base, symbols) {
      // Literal comma: Frankfurter expects `symbols=A,B`.
      const url = `${config.baseUrl}/latest?base=${base}&symbols=${symbols.join(",")}`;

      let response: Response;
      try {
        response = await deps.fetch(url, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(config.timeoutMs),
          next: { revalidate: config.revalidateSeconds },
        });
      } catch (error) {
        // AbortSignal.timeout rejects with a DOMException named "TimeoutError".
        const reason = isTimeoutError(error) ? "timeout" : "network";
        throw new RateProviderError(reason, { cause: error });
      }

      if (!response.ok) {
        // Release the unread body; a failed cancel changes nothing here.
        response.body?.cancel().catch(() => undefined);
        throw new RateProviderError("http");
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        throw new RateProviderError("shape", { cause: error });
      }

      const parsed = FrankfurterLatestSchema.safeParse(body);
      if (!parsed.success || parsed.data.base !== base) {
        throw new RateProviderError("shape");
      }

      const rates: Partial<Record<CurrencyCode, DecimalString>> = {};
      for (const symbol of symbols) {
        const rate = parsed.data.rates[symbol];
        const value = rate === undefined ? undefined : String(rate);
        if (value === undefined || !isDecimalString(value)) {
          throw new RateProviderError("shape");
        }
        rates[symbol] = value;
      }

      return {
        base,
        date: parsed.data.date,
        fetchedAt: new Date(clock.now()).toISOString(),
        rates,
      };
    },
  };
}
