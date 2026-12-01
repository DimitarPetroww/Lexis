export interface FxConfig {
  providerName: string;
  baseUrl: string;
  timeoutMs: number;
  revalidateSeconds: number;
}

export const fxConfig: FxConfig = Object.freeze({
  providerName: "Frankfurter",
  baseUrl: "https://api.frankfurter.dev/v1",
  timeoutMs: 5_000,
  /** ECB publishes once per working day, so an hour-old copy is still current. */
  revalidateSeconds: 3600,
});
