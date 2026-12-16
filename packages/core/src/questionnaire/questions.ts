import { BUSINESS_MODELS, CUSTOMER_TYPES, NICHE_PRESETS, PRODUCT_TYPES, REGIONS } from "../config/answers.js";

/**
 * The four core axes (+ region), asked before any module follow-ups. Follow-ups come from the
 * active modules' manifests via resolveProfile().followUps, filtered by their askWhen conditions.
 */
export interface CoreQuestion {
  id: "productTypes" | "businessModels" | "customerType" | "niche" | "nicheLabel" | "region";
  prompt: string;
  type: "select" | "multiselect" | "text";
  options?: { value: string; label: string; hint?: string }[];
  default: string | string[];
  maxLength?: number;
}

const LABELS: Record<string, string> = {
  physical: "Physical products", digital: "Digital products (downloads, licenses)", services: "Services & bookings", perishable: "Perishable / food",
  "one-time": "One-time purchases", subscription: "Subscriptions", "b2b-wholesale": "B2B wholesale", dropshipping: "Dropshipping",
  marketplace: "Marketplace (multi-vendor, preview)", "print-on-demand": "Print-on-demand (preview)",
  b2c: "Consumers (B2C)", b2b: "Businesses (B2B)", both: "Both",
  generic: "General store", fashion: "Fashion", electronics: "Electronics", courses: "Courses", "pet-care": "Pet care",
  beauty: "Beauty", grocery: "Grocery", art: "Art",
  none: "No region pack", in: "India (Razorpay, UPI, GST, COD)",
};
const opts = (vals: readonly string[]) => vals.map((value) => ({ value, label: LABELS[value] ?? value }));

export const CORE_QUESTIONS: readonly CoreQuestion[] = [
  { id: "productTypes", prompt: "What do you sell? (pick one or more)", type: "multiselect", options: opts(PRODUCT_TYPES), default: ["physical"] },
  { id: "businessModels", prompt: "How do you sell it? (pick up to 3)", type: "multiselect", options: opts(BUSINESS_MODELS), default: ["one-time"] },
  { id: "customerType", prompt: "Who are your customers?", type: "select", options: opts(CUSTOMER_TYPES), default: "b2c" },
  { id: "niche", prompt: "Which niche fits best?", type: "select", options: opts(NICHE_PRESETS), default: "generic" },
  { id: "nicheLabel", prompt: "Describe your niche in a few words (optional, shown in the store)", type: "text", default: "", maxLength: 60 },
  { id: "region", prompt: "Region pack?", type: "select", options: opts(REGIONS), default: "none" },
];
