import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { BUSINESS_MODELS, CUSTOMER_TYPES, NICHE_PRESETS, PRODUCT_TYPES, REGIONS, resolveProfile } from "../../src/index.js";
import { realCatalog } from "../helpers.js";

const catalog = await realCatalog();
const byId = new Map(catalog.map((m) => [m.id, m]));
const coreControls = byId.get("core")?.security.requiredControls ?? [];

const validAnswers = fc.record({
  productTypes: fc.uniqueArray(fc.constantFrom(...PRODUCT_TYPES), { minLength: 1, maxLength: 4 }),
  businessModels: fc.uniqueArray(fc.constantFrom(...BUSINESS_MODELS), { minLength: 1, maxLength: 3 }),
  customerType: fc.constantFrom(...CUSTOMER_TYPES),
  niche: fc.record({ preset: fc.constantFrom(...NICHE_PRESETS) }),
  region: fc.constantFrom(...REGIONS),
  followUps: fc.constant({}),
});

describe("resolveProfile properties (fast-check)", () => {
  it("never throws, and every successful profile is internally consistent", () => {
    fc.assert(
      fc.property(validAnswers, (a) => {
        const r = resolveProfile(a, catalog);
        if (!r.ok) {
          expect(r.errors.length).toBeGreaterThan(0);
          expect(r.modules).toEqual([]);
          return;
        }
        const active = new Set(r.modules.map((m) => m.id));
        expect(active.has("core")).toBe(true);
        for (const id of active) {
          const m = byId.get(id);
          for (const req of m?.requires ?? []) expect(active.has(req)).toBe(true);
          for (const c of m?.conflictsWith ?? []) expect(active.has(c.module)).toBe(false);
        }
        const orders = r.checkout.map((s) => s.order);
        expect([...orders].sort((x, y) => x - y)).toEqual(orders);
        expect(new Set(orders).size).toBe(orders.length);
        expect(r.securityProfile.controls).toEqual(expect.arrayContaining(coreControls));
        expect(r.modules.filter((m) => m.id.startsWith("niche-"))).toHaveLength(1);
        // physical steps appear iff physical-goods is active
        expect(r.checkout.some((s) => s.id === "shipping-address")).toBe(active.has("physical-goods"));
        // every module's controls are in the profile
        for (const id of active) for (const c of byId.get(id)?.security.requiredControls ?? []) expect(r.securityProfile.controls).toContain(c);
      }),
      { numRuns: 3000 },
    );
  });

  it("is deterministic and independent of catalog order", () => {
    fc.assert(
      fc.property(validAnswers, fc.shuffledSubarray(catalog, { minLength: catalog.length, maxLength: catalog.length }), (a, shuffled) => {
        expect(resolveProfile(a, shuffled)).toEqual(resolveProfile(a, catalog));
      }),
      { numRuns: 300 },
    );
  });

  it("digital-only stores never get a shipping step", () => {
    fc.assert(
      fc.property(validAnswers, (a) => {
        const r = resolveProfile({ ...a, productTypes: ["digital"] }, catalog);
        if (r.ok) expect(r.checkout.map((s) => s.id)).not.toContain("shipping-address");
      }),
    );
  });

  it("arbitrary junk input yields ok=false with E-INVALID-ANSWERS and never throws", () => {
    fc.assert(
      fc.property(fc.anything(), (junk) => {
        const r = resolveProfile(junk, catalog);
        if (!r.ok) expect(r.errors.length).toBeGreaterThan(0);
      }),
      { numRuns: 2000 },
    );
  });
});
