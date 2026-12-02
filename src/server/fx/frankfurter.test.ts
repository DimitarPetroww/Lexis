import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fxConfig, type FxConfig } from "@/config/fx.config";
import {
  RateProviderError,
  createFrankfurterRateProvider,
  type FetchLike,
  type RateProviderFailure,
} from "@/server/fx/frankfurter";
import {
  createFakeFetch,
  frankfurterBody,
  hangingFetchUntilAbort,
  jsonResponse,
} from "../../../test/support/fake-fetch";

const NOW_ISO = "2026-12-01T12:34:56.000Z";
const clock = { now: () => Date.parse(NOW_ISO) };

const realFetchSpy = vi.fn(() => {
  throw new Error("the real global fetch must never be called");
});

beforeEach(() => {
  realFetchSpy.mockClear();
  vi.stubGlobal("fetch", realFetchSpy);
});

afterEach(() => {
  expect(realFetchSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

const provider = (fetch: FetchLike, config: FxConfig = { ...fxConfig }) =>
  createFrankfurterRateProvider({ fetch, config, clock });

async function expectFailure(
  promise: Promise<unknown>,
  reason: RateProviderFailure,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(RateProviderError);
  expect(caught instanceof RateProviderError ? caught.reason : null).toBe(
    reason,
  );
  expect(caught instanceof RateProviderError ? caught.name : null).toBe(
    "RateProviderError",
  );
}

describe("createFrankfurterRateProvider", () => {
  it("requests the latest rates with the literal-comma URL, cache hint and abort signal", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(frankfurterBody("GBP", { USD: 1.30554, EUR: 1.19665 })),
    );
    await provider(fake.fetch).getRates("GBP", ["USD", "EUR"]);
    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call?.url).toBe(
      "https://api.frankfurter.dev/v1/latest?base=GBP&symbols=USD,EUR",
    );
    expect(call?.init?.next?.revalidate).toBe(3600);
    expect(call?.init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns base, date, fetchedAt from the clock and rates as decimal strings", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(frankfurterBody("GBP", { USD: 1.30554, EUR: 1.19665 })),
    );
    const quote = await provider(fake.fetch).getRates("GBP", ["USD", "EUR"]);
    expect(quote).toEqual({
      base: "GBP",
      date: "2026-12-01",
      fetchedAt: NOW_ISO,
      rates: { USD: "1.30554", EUR: "1.19665" },
    });
    expect(typeof quote.rates.USD).toBe("string");
  });

  it("builds the URL from the configured base URL and the given symbols", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(frankfurterBody("USD", { EUR: 0.91684, GBP: 0.76596 })),
    );
    const quote = await provider(fake.fetch, {
      ...fxConfig,
      baseUrl: "https://fx.example.test/v9",
      revalidateSeconds: 60,
    }).getRates("USD", ["EUR", "GBP"]);
    expect(fake.calls[0]?.url).toBe(
      "https://fx.example.test/v9/latest?base=USD&symbols=EUR,GBP",
    );
    expect(fake.calls[0]?.init?.next?.revalidate).toBe(60);
    expect(quote.rates).toEqual({ EUR: "0.91684", GBP: "0.76596" });
  });

  it("converts each rate with String(n) (shortest round-trip, no float noise added)", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(frankfurterBody("GBP", { USD: 1.3, EUR: 1 })),
    );
    const quote = await provider(fake.fetch).getRates("GBP", ["USD", "EUR"]);
    expect(quote.rates).toEqual({ USD: "1.3", EUR: "1" });
  });

  it("ignores extra symbols in the response", async () => {
    const fake = createFakeFetch(() =>
      jsonResponse(
        frankfurterBody("GBP", { USD: 1.30554, EUR: 1.19665, JPY: 190.1 }),
      ),
    );
    const quote = await provider(fake.fetch).getRates("GBP", ["USD", "EUR"]);
    expect(quote.rates).toEqual({ USD: "1.30554", EUR: "1.19665" });
  });

  it.each([404, 500, 503])(
    "a %d response rejects with reason http",
    async (status) => {
      const fake = createFakeFetch(() =>
        jsonResponse({ message: "nope" }, { status }),
      );
      await expectFailure(
        provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
        "http",
      );
    },
  );

  it("cancels the unread body of a non-2xx response before rejecting with http", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ cancel });
    const fake = createFakeFetch(() => new Response(body, { status: 503 }));
    await expectFailure(
      provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
      "http",
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("still rejects with http when cancelling the body fails", async () => {
    const body = new ReadableStream({
      cancel: () => Promise.reject(new Error("cancel failed")),
    });
    const fake = createFakeFetch(() => new Response(body, { status: 500 }));
    await expectFailure(
      provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
      "http",
    );
  });

  it.each<[string, unknown]>([
    ["missing rates", { amount: 1, base: "GBP", date: "2026-12-01" }],
    [
      "a rate given as a string",
      {
        amount: 1,
        base: "GBP",
        date: "2026-12-01",
        rates: { USD: "abc", EUR: 1.19665 },
      },
    ],
    ["a missing requested symbol", frankfurterBody("GBP", { USD: 1.30554 })],
    ["a base mismatch", frankfurterBody("USD", { USD: 1.30554, EUR: 1.19665 })],
    [
      "a missing date",
      { amount: 1, base: "GBP", rates: { USD: 1.3, EUR: 1.1 } },
    ],
    ["a non-object body", [1, 2, 3]],
    ["null", null],
    [
      "a non-ISO date",
      frankfurterBody("GBP", { USD: 1.3, EUR: 1.1 }, "01/12/2026"),
    ],
    [
      "a date with a time part",
      frankfurterBody("GBP", { USD: 1.3, EUR: 1.1 }, "2026-12-01T00:00:00Z"),
    ],
    [
      "an impossible calendar date",
      frankfurterBody("GBP", { USD: 1.3, EUR: 1.1 }, "2026-02-30"),
    ],
    ["an empty date", frankfurterBody("GBP", { USD: 1.3, EUR: 1.1 }, "")],
    ["a zero rate", frankfurterBody("GBP", { USD: 0, EUR: 1.19665 })],
    ["a negative rate", frankfurterBody("GBP", { USD: -1.3, EUR: 1.19665 })],
    [
      "a negative rate for an unrequested symbol",
      frankfurterBody("GBP", { USD: 1.3, EUR: 1.19665, JPY: -190.1 }),
    ],
  ])(
    "a bad JSON shape (%s) rejects with reason shape",
    async (_label, body) => {
      const fake = createFakeFetch(() => jsonResponse(body));
      await expectFailure(
        provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
        "shape",
      );
    },
  );

  it("an invalid JSON body rejects with reason shape", async () => {
    const fake = createFakeFetch(
      () =>
        new Response("<html>not json</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    );
    await expectFailure(
      provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
      "shape",
    );
  });

  it("times out after config.timeoutMs with reason timeout (real timers)", async () => {
    const started = Date.now();
    await expectFailure(
      provider(hangingFetchUntilAbort(), {
        ...fxConfig,
        timeoutMs: 20,
      }).getRates("GBP", ["USD", "EUR"]),
      "timeout",
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("a fetch rejection (TypeError: fetch failed) rejects with reason network", async () => {
    const fake = createFakeFetch(() =>
      Promise.reject(new TypeError("fetch failed")),
    );
    await expectFailure(
      provider(fake.fetch).getRates("GBP", ["USD", "EUR"]),
      "network",
    );
  });
});

describe("RateProviderError", () => {
  it("carries its reason and name", () => {
    const error = new RateProviderError("shape");
    expect(error).toBeInstanceOf(Error);
    expect(error.reason).toBe("shape");
    expect(error.name).toBe("RateProviderError");
  });
});
