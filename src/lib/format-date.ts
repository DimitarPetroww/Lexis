import { uiConfig } from "@/config/ui.config";

const rateDateFormat = new Intl.DateTimeFormat(uiConfig.dateLocale, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-12-01" → "1 Dec 2026" (read and printed in UTC, so no off-by-one). */
export function formatRateDate(isoDate: string): string {
  return rateDateFormat.format(new Date(`${isoDate}T00:00:00Z`));
}
