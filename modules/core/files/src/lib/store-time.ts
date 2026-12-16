import "server-only";
import { env } from "./env";
import { STORE_COUNTRY, STORE_LOCALE } from "./store";

/**
 * The store's local time zone, for time windows shown to customers (delivery and booking slots).
 * STORE_TIME_ZONE (validated at start-up) wins; otherwise a default for the store's country.
 * Times are stored in UTC; only their display uses this.
 */
const BY_COUNTRY: Record<string, string> = {
  IN: "Asia/Kolkata", US: "America/New_York", GB: "Europe/London", DE: "Europe/Berlin", FR: "Europe/Paris",
  ES: "Europe/Madrid", IT: "Europe/Rome", NL: "Europe/Amsterdam", AU: "Australia/Sydney", CA: "America/Toronto",
  JP: "Asia/Tokyo", SG: "Asia/Singapore", AE: "Asia/Dubai", BR: "America/Sao_Paulo",
};

export function storeTimeZone(): string {
  const v = env()["STORE_TIME_ZONE"];
  return typeof v === "string" && v ? v : (BY_COUNTRY[STORE_COUNTRY] ?? "UTC");
}

/** "Tue 9 Dec, 09:00–12:00" in the store's time zone and locale. */
export function formatWindow(start: Date, end: Date): string {
  const tz = storeTimeZone();
  const day = new Intl.DateTimeFormat(STORE_LOCALE, { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(start);
  const t = new Intl.DateTimeFormat(STORE_LOCALE, { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day}, ${t.format(start)}–${t.format(end)}`;
}
