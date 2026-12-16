import { SETTINGS } from "@/generated/settings";

/** Owner's answer: let customers choose a delivery window (default yes). */
export const DELIVERY_SLOTS: boolean = SETTINGS["deliverySlots"] !== false;
/** A window must start at least this long after the order is placed. */
export const LEAD_MINUTES = 120;
/** Windows can be booked at most this far ahead. */
export const HORIZON_DAYS = 14;
/** Unpaid orders holding a window, per customer (PER-02). */
export const MAX_HELD_PER_CUSTOMER = 2;
/** Items closer than this to their best-before date are not sold. */
export const MIN_SHELF_DAYS = 1;
