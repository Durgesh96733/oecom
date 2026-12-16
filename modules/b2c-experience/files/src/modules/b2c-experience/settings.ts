import { SETTINGS } from "@/generated/settings";

/** Owner's answers (store.config.json). Guest checkout is on unless the owner said no. */
export const GUEST_CHECKOUT: boolean = SETTINGS["guestCheckout"] !== false;
/** "pre": reviews wait for approval; "post": published at once, admin can hide them. */
export const REVIEW_MODERATION: "pre" | "post" = SETTINGS["reviewModeration"] === "post" ? "post" : "pre";
/** Product kinds a guest may buy: things that are shipped, nothing bound to an account. */
export const GUEST_KINDS: ReadonlySet<string> = new Set(["physical", "perishable"]);
