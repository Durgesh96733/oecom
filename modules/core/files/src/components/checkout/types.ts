import type { PricedCart } from "@/lib/pricing";

export interface StepProps {
  status: "done" | "current" | "locked";
  cart: PricedCart;
  signedIn: boolean;
  emailVerified: boolean;
  /** D17: the signed-in account is a guest (checkout-only) account. */
  guest?: boolean;
  /** Signed-in user id, for steps that load the user's own saved data (e.g. addresses). */
  actorId: string | null;
  /** What earlier steps stored on the server, for display only. */
  stepData: Readonly<Record<string, unknown>>;
}
