/** A calendar date as "YYYY-MM-DD" (the ECB reference-date format). */
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** An ISO 4217-shaped currency code: exactly three uppercase letters. */
export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

/**
 * True for "YYYY-MM-DD" strings that name a real calendar day ("2026-02-30"
 * matches the pattern but is not a date, and would crash date formatting).
 */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
  );
}
