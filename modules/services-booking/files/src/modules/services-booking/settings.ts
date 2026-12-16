import { SETTINGS } from "@/generated/settings";

const n = (v: unknown, d: number) => (typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : d);
/** Owner's answers: default slot length and buffer between slots (minutes). */
export const SLOT_MINUTES = n(SETTINGS["slotMinutes"], 30);
export const BUFFER_MINUTES = n(SETTINGS["bufferMinutes"], 0);
export const LEAD_MINUTES = 120;
export const HORIZON_DAYS = 60;
/** Customers can reschedule or cancel up to this long before the start. */
export const CHANGE_CUTOFF_HOURS = 24;
/** Unpaid orders holding a slot, per customer (SVC-03). */
export const MAX_HELD_PER_CUSTOMER = 2;
export const SERVICE_KIND = "service";
