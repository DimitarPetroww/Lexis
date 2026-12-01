import type { FetchLike } from "@/server/fx/frankfurter";

export type FetchCall = {
  url: string;
  init: (RequestInit & { next?: { revalidate?: number | false } }) | undefined;
};

/** A recording fake `fetch`. Every call is pushed to `calls` before `handler` runs. */
export function createFakeFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
): { fetch: FetchLike; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetch: FetchLike = async (input, init) => {
    calls.push({ url: input, init });
    return handler(input, init);
  };
  return { fetch, calls };
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
}

/** A Frankfurter `/latest` body (`amount` 1.0, default date "2026-12-01"). */
export function frankfurterBody(
  base: string,
  rates: Record<string, number>,
  date = "2026-12-01",
): object {
  return { amount: 1.0, base, date, rates };
}

/** A fetch that never resolves; it rejects with `init.signal.reason` once the signal aborts. */
export function hangingFetchUntilAbort(): FetchLike {
  return (_input, init) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
    });
}
