import type { Tx } from "./db";
import type { CheckoutRequest, PaymentProvider, VerifiedPaymentEvent } from "./payments/provider";
import type { PricedCart, PricedLine } from "./pricing";
import type { Actor } from "./session";

/**
 * Extension points for modules. A module's `hooks` file default-exports a StoreHooks object; the
 * generator collects them in src/generated/hooks.ts. Hooks run on the SERVER only, inside the same
 * transactions as core logic, so a module can add rules but cannot bypass core checks:
 * core still validates quantities, re-prices, enforces step order and the order state machine.
 */
export interface LineInput {
  productId: string;
  variantId: string | null;
  quantity: number;
  /** The cart's buyer once known (after the account step); null for anonymous carts. */
  buyerId: string | null;
}

export interface ResolvedLine {
  unitPriceMinor: number;
  /** Display name for the line, e.g. "Tote — Large / Navy". */
  name: string;
  variantName: string | null;
  active: boolean;
}

export interface AdjustContext {
  cartId: string;
  stepData: Readonly<Record<string, unknown>>;
  /** Subtotal AFTER the discount (D17): e.g. free-shipping thresholds use what the customer pays. */
  subtotalMinor: number;
  discountMinor: number;
  currency: string;
  facts: ReadonlySet<string>;
}

export interface OrderPaidContext {
  orderId: string;
  started?: { subscriptionId: string; customerId: string | null; occurredAt?: Date } | null;
  renewalOf?: string | null;
}

/** D17: a discount for the whole cart. Core caps it at the subtotal and splits it across lines. */
export interface CartDiscount {
  amountMinor: number;
  /** Shown to the customer, e.g. "SPRING10 (10% off)". */
  label: string;
}

export interface DiscountContext {
  cartId: string;
  buyerId: string | null;
  currency: string;
  subtotalMinor: number;
  lines: readonly PricedLine[];
  facts: ReadonlySet<string>;
  /** True if any line is billed again later (a subscription plan): discounts would not carry over. */
  recurring: boolean;
}

/** Thrown by a hook when a provider event arrived too early; the webhook answers 500 so the provider retries. */
export class RetryLaterError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "RetryLaterError";
  }
}

/** Generic module-owned resource for authorization, e.g. { type: "module", kind: "address", ownerId }. */
export interface ModuleResource {
  type: "module";
  kind: string;
  ownerId: string | null;
}

export interface StoreHooks {
  module: string;
  /** True if this module understands `variantId` on cart lines. Core refuses variant ids otherwise. */
  variants?: boolean;
  /** Raise the per-line quantity limit (default 99, at most 10,000), e.g. for wholesale. */
  maxLineQuantity?: number;
  /** Facts about the cart's buyer for checkout step conditions, e.g. "buyer-is-company". Read fresh each time. */
  buyerFacts?(tx: Tx, buyerId: string): Promise<readonly string[]>;
  /** Refuse to place an order for this exact cart version and server-priced total (throw an AppError). */
  beforePlaceOrder?(tx: Tx, ctx: { cartId: string; cartVersion: number; actor: Actor & { kind: "user" }; priced: PricedCart; stepData: Readonly<Record<string, unknown>> }): Promise<void>;
  /** Refuse a cart line by throwing an AppError (e.g. variant does not belong to the product). */
  validateLine?(tx: Tx, line: LineInput): Promise<void>;
  /** Price and name for a line. Return null to use the product's own. */
  resolveLine?(tx: Tx, line: LineInput): Promise<ResolvedLine | null>;
  /**
   * Adjust an already resolved line (after every module's resolveLine and core's checks), e.g. a
   * wholesale tier. Core never lets the adjusted unit price exceed the resolved one, and keeps an
   * inactive line inactive.
   */
  adjustLine?(tx: Tx, line: LineInput, resolved: ResolvedLine): Promise<ResolvedLine>;
  /** Reserve stock inside the order transaction. Return true if handled; throw conflict() if unavailable. */
  reserveStock?(tx: Tx, line: LineInput): Promise<boolean>;
  /** Give stock back (order expired/cancelled). Return true if handled. */
  releaseStock?(tx: Tx, line: LineInput): Promise<boolean>;
  /** Facts used by checkout step conditions, e.g. "cart-has-physical". */
  cartFacts?(lines: readonly { kind: string }[]): readonly string[];
  /** Server-computed charges from checkout step data. Never from request input. */
  adjust?(tx: Tx, ctx: AdjustContext): Promise<{ shippingMinor?: number; taxMinor?: number }>;
  /**
   * Runs inside the payment transaction right after an order becomes paid (once per order).
   * `started`: the provider subscription a recurring checkout created. `renewalOf`: set when the
   * order is a renewal created from an earlier order (D15).
   */
  onOrderPaid?(tx: Tx, ctx: OrderPaidContext): Promise<void>;
  /** D15: bill this order's lines every interval? First non-null answer wins. From the database only. */
  checkoutRecurring?(tx: Tx, orderId: string): Promise<CheckoutRequest["recurring"]>;
  /**
   * D15: the first payment a module expects for this order when it differs from the order total
   * (only a configured free trial: 0). Null = the order total. Core still rejects any other amount.
   */
  expectedFirstPaymentMinor?(tx: Tx, orderId: string): Promise<number | null>;
  /** D15: apply a verified provider subscription event. Return "applied"/"rejected"/"ignored". */
  onSubscriptionEvent?(tx: Tx, ev: VerifiedPaymentEvent): Promise<"applied" | "rejected" | "ignored" | null>;
  /** D15: copy this module's order data (e.g. shipping address) to a renewal order. */
  onOrderCopied?(tx: Tx, ctx: { fromOrderId: string; toOrderId: string }): Promise<void>;
  /**
   * D17: the cart's discount, or null. At most one module may return one (the first wins). Read
   * only from the database (e.g. a code stored on the cart); runs inside the order transaction.
   */
  discount?(tx: Tx, ctx: DiscountContext): Promise<CartDiscount | null>;
  /** D17: is this product billed repeatedly (e.g. a subscription plan)? Any `true` counts. */
  isRecurringProduct?(tx: Tx, productId: string): Promise<boolean>;
  /** D17: may a guest (checkout-only account) buy a cart with these product kinds? Any `true` allows. */
  guestCheckout?(kinds: readonly string[]): boolean;
  /** D17: an unpaid order was expired or cancelled (stock is being released): give back what it held. */
  onOrderReleased?(tx: Tx, ctx: { orderId: string }): Promise<void>;
  /** Runs inside the order transaction right after the order is created. */
  onOrderCreated?(tx: Tx, ctx: { orderId: string; stepData: Readonly<Record<string, unknown>>; actor: Actor; cartId?: string | null }): Promise<void>;
  /** Data this module holds about a user, added to their data export (data-export-delete). */
  exportData?(tx: Tx, userId: string): Promise<Record<string, unknown>>;
  /** Erase or redact this module's personal data inside the account-deletion transaction. */
  onAccountDeleted?(tx: Tx, userId: string): Promise<void>;
  /**
   * D16: a pay-later method (e.g. "cod", "invoice"). The order is placed without online payment and
   * becomes paid when an admin records the payment. `eligible` runs INSIDE the order transaction
   * with the server-priced cart and returns null (allowed) or the reason shown to the customer.
   */
  offlinePayment?: {
    method: string;
    label: string;
    description: string;
    dueDays?: number;
    eligible(tx: Tx, ctx: { actor: Actor & { kind: "user" }; priced: PricedCart; cartKinds: readonly string[]; stepData: Readonly<Record<string, unknown>> }): Promise<string | null>;
  };
  /** D16: a payment provider this module implements (selected with PAYMENT_PROVIDER). */
  paymentProvider?: { name: string; create(): PaymentProvider };
  /** Authorization rules for module actions, keyed "<kind>:<verb>". Deny by default still applies. */
  policies?: Readonly<Record<string, (actor: Actor, resource: ModuleResource) => boolean>>;
}
