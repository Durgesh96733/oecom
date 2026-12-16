import type { Condition } from "../manifest/types.js";

/**
 * Global combination rules (docs/phase-0/README.md §4.2). Expressed in the same declarative
 * condition language as module manifests, so they are data, testable, and documented in one place.
 *
 * Priority when rules collide: security > legal/region > product type > business model >
 * customer type > niche > template > user overrides. Rejections always win over warnings.
 */
export interface CombinationRule {
  id: string;
  kind: "reject" | "warn";
  when: Condition;
  message: string;
}

export const COMBINATION_RULES: readonly CombinationRule[] = [
  {
    id: "R-PHYSICAL-MODEL-NEEDS-PHYSICAL-GOODS",
    kind: "reject",
    when: {
      allOf: [{ businessModels: ["dropshipping", "print-on-demand"] }, { not: { productTypes: ["physical", "perishable"] } }],
    },
    message:
      "Dropshipping and print-on-demand ship physical goods. Add 'physical' to product types or choose a different business model.",
  },
  {
    id: "R-WHOLESALE-NEEDS-B2B",
    kind: "reject",
    when: { allOf: [{ businessModels: ["b2b-wholesale"] }, { customerType: ["b2c"] }] },
    message: "Wholesale needs company buyers. Choose customer type 'b2b' or 'both'.",
  },
  {
    id: "R-MARKETPLACE-WHOLESALE-V01",
    kind: "reject",
    when: { allOf: [{ businessModels: ["marketplace"] }, { businessModels: ["b2b-wholesale"] }] },
    message:
      "Marketplace + wholesale needs two layers of tenant isolation (vendor and company). It is planned after v0.1 and not offered yet.",
  },
  {
    id: "R-MARKETPLACE-DROPSHIP-V01",
    kind: "reject",
    when: { allOf: [{ businessModels: ["marketplace"] }, { businessModels: ["dropshipping"] }] },
    message: "Marketplace + dropshipping mixes vendor-owned and supplier-owned fulfilment. Planned after v0.1, not offered yet.",
  },
  {
    id: "W-GUEST-CHECKOUT-DISABLED-DIGITAL",
    kind: "warn",
    when: { allOf: [{ customerType: ["b2c", "both"] }, { productTypes: ["digital"] }] },
    message:
      "Guest checkout is turned off for carts with digital items: downloads must be bound to an account. Physical-only carts can still check out as guest.",
  },
  {
    id: "W-GUEST-CHECKOUT-DISABLED-SUBSCRIPTION",
    kind: "warn",
    when: { allOf: [{ customerType: ["b2c", "both"] }, { businessModels: ["subscription"] }] },
    message: "Guest checkout is turned off for subscriptions: customers need an account to manage or cancel their plan.",
  },
  {
    id: "W-COD-PHYSICAL-ONLY",
    kind: "warn",
    when: { allOf: [{ region: ["in"] }, { anyOf: [{ productTypes: ["digital", "services"] }, { businessModels: ["subscription"] }] }] },
    message: "Cash on delivery is offered only for carts that contain physical items only.",
  },
  {
    id: "W-PERISHABLE-DROPSHIP-COLD-CHAIN",
    kind: "warn",
    when: { allOf: [{ productTypes: ["perishable"] }, { businessModels: ["dropshipping"] }] },
    message: "The store cannot verify your suppliers' cold chain. Check storage and delivery times with each supplier.",
  },
  {
    id: "W-SUBSCRIPTION-SERVICES-NO-CREDITS",
    kind: "warn",
    when: { allOf: [{ productTypes: ["services"] }, { businessModels: ["subscription"] }] },
    message: "Memberships work, but per-period booking credits are not included in v0.1.",
  },
  {
    id: "W-NICHE-PACK-PLANNED",
    kind: "warn",
    when: { niche: ["beauty", "grocery", "art"] },
    message: "A dedicated pack for this niche is planned; the generic niche pack is used for now.",
  },
];
