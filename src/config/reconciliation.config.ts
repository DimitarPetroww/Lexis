export interface ReconciliationConfig {
  /** Minimum tolerance per check, as a decimal string. */
  baseTolerance: string;
  /** Tolerance added per line item, as a decimal string. */
  perLineTolerance: string;
}

export const reconciliationConfig: ReconciliationConfig = Object.freeze({
  baseTolerance: "0.01",
  perLineTolerance: "0.01",
});
