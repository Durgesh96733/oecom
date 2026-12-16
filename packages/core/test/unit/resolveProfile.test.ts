import { describe, expect, it } from "vitest";
import { resolveProfile, type ModuleManifest } from "../../src/index.js";
import { answers, realCatalog } from "../helpers.js";

const catalog = await realCatalog();
const ids = (r: ReturnType<typeof resolveProfile>) => r.modules.map((m) => m.id);
const steps = (r: ReturnType<typeof resolveProfile>) => r.checkout.map((s) => s.id);
const errorIds = (r: ReturnType<typeof resolveProfile>) => r.errors.map((e) => e.id);
const warnIds = (r: ReturnType<typeof resolveProfile>) => r.warnings.map((e) => e.id);

describe("resolveProfile — activation table (docs/phase-0 §4.1)", () => {
  it.each([
    [{ productTypes: ["physical"] }, ["core", "physical-goods", "b2c-experience", "niche-generic"]],
    [{ productTypes: ["digital"] }, ["core", "digital-goods", "b2c-experience", "niche-generic"]],
    [{ productTypes: ["services"] }, ["core", "services-booking", "b2c-experience", "niche-generic"]],
    [{ productTypes: ["perishable"] }, ["core", "perishable-goods", "physical-goods", "b2c-experience", "niche-generic"]],
    [{ businessModels: ["subscription"] }, ["subscriptions"]],
    [{ businessModels: ["dropshipping"] }, ["dropshipping", "physical-goods"]],
    [{ businessModels: ["print-on-demand"] }, ["print-on-demand", "physical-goods"]],
    [{ businessModels: ["marketplace"] }, ["marketplace"]],
    [{ businessModels: ["b2b-wholesale"], customerType: "b2b" }, ["b2b-wholesale", "b2b-experience"]],
    [{ customerType: "both" }, ["b2c-experience", "b2b-experience"]],
    [{ niche: { preset: "fashion" } }, ["niche-fashion"]],
    [{ region: "in" }, ["region-in"]],
  ])("%j activates %j", (over, expected) => {
    const r = resolveProfile(answers(over), catalog);
    expect(r.errors).toEqual([]);
    for (const id of expected) expect(ids(r)).toContain(id);
  });

  it("b2b-wholesale pulls in b2b-experience through requires even without b2b customer answer path", () => {
    const r = resolveProfile(answers({ businessModels: ["b2b-wholesale"], customerType: "both" }), catalog);
    expect(ids(r)).toEqual(expect.arrayContaining(["b2b-wholesale", "b2b-experience", "b2c-experience"]));
  });

  it("niche packs are mutually exclusive and unsupported presets fall back to generic with a warning", () => {
    const r = resolveProfile(answers({ niche: { preset: "beauty" } }), catalog);
    expect(ids(r).filter((i) => i.startsWith("niche-"))).toEqual(["niche-generic"]);
    expect(warnIds(r)).toContain("W-NICHE-PACK-PLANNED");
  });
});

describe("resolveProfile — Definition of Done variance pair", () => {
  const digital = resolveProfile(answers({ productTypes: ["digital"], niche: { preset: "courses" } }), catalog);
  const wholesale = resolveProfile(
    answers({ productTypes: ["physical"], businessModels: ["b2b-wholesale"], customerType: "b2b", niche: { preset: "electronics" }, region: "in" }),
    catalog,
  );

  it("both resolve", () => {
    expect(digital.ok).toBe(true);
    expect(wholesale.ok).toBe(true);
  });
  it("digital has NO shipping step and has the digital-goods module (license keys / downloads)", () => {
    expect(steps(digital)).not.toContain("shipping-address");
    expect(steps(digital)).not.toContain("shipping-method");
    expect(ids(digital)).toContain("digital-goods");
    expect(digital.securityProfile.controls).toEqual(expect.arrayContaining(["signed-expiring-downloads", "download-limits", "csprng-license-keys"]));
  });
  it("wholesale has company PO, shipping, quote routes (an alternative to paying, not a step) and tenant isolation", () => {
    expect(steps(wholesale)).toEqual(["cart-review", "account", "company-po", "gst-details", "shipping-address", "shipping-method", "review", "payment", "confirmation"]);
    const w = catalog.find((m) => m.id === "b2b-wholesale");
    expect(w?.contributes.routes.map((r) => r.path)).toEqual(expect.arrayContaining(["/api/quotes", "/api/quotes/[id]/[decision]", "/api/admin/quotes/[id]/offer", "/api/approvals"]));
    expect(wholesale.securityProfile.controls).toContain("tenant-isolation-company");
  });
  it("the two profiles differ in modules, checkout and controls", () => {
    expect(ids(digital)).not.toEqual(ids(wholesale));
    expect(steps(digital)).not.toEqual(steps(wholesale));
    expect(digital.securityProfile.controls).not.toEqual(wholesale.securityProfile.controls);
  });
  it("subscription profile activates subscriptions with self-service routes and no extra checkout step (D15)", () => {
    const r = resolveProfile(answers({ businessModels: ["subscription"] }), catalog);
    expect(r.modules.map((m) => m.id)).toContain("subscriptions");
    expect(steps(r)).not.toContain("plan-select");
    const subs = catalog.find((m) => m.id === "subscriptions");
    expect(subs?.contributes.routes.map((x) => x.path)).toEqual(expect.arrayContaining(["/api/subscriptions/[id]/cancel", "/api/subscriptions/[id]/resume", "/api/subscriptions/[id]/payment-method"]));
  });
});

describe("resolveProfile — rejections and warnings (docs/phase-0 §4.2)", () => {
  it.each([
    [{ productTypes: ["digital"], businessModels: ["dropshipping"] }, "R-PHYSICAL-MODEL-NEEDS-PHYSICAL-GOODS"],
    [{ productTypes: ["services"], businessModels: ["print-on-demand"] }, "R-PHYSICAL-MODEL-NEEDS-PHYSICAL-GOODS"],
    [{ businessModels: ["b2b-wholesale"], customerType: "b2c" }, "R-WHOLESALE-NEEDS-B2B"],
    [{ businessModels: ["marketplace", "b2b-wholesale"], customerType: "both" }, "R-MARKETPLACE-WHOLESALE-V01"],
    [{ businessModels: ["marketplace", "dropshipping"] }, "R-MARKETPLACE-DROPSHIP-V01"],
  ])("%j is rejected with %s and an explanation", (over, id) => {
    const r = resolveProfile(answers(over), catalog);
    expect(r.ok).toBe(false);
    expect(errorIds(r)).toContain(id);
    expect(r.errors[0]?.message.length).toBeGreaterThan(20);
    expect(r.modules).toEqual([]);
  });

  it.each([
    [{ productTypes: ["digital"] }, "W-GUEST-CHECKOUT-DISABLED-DIGITAL"],
    [{ businessModels: ["subscription"] }, "W-GUEST-CHECKOUT-DISABLED-SUBSCRIPTION"],
    [{ productTypes: ["physical", "digital"], region: "in" }, "W-COD-PHYSICAL-ONLY"],
    [{ productTypes: ["perishable"], businessModels: ["dropshipping"] }, "W-PERISHABLE-DROPSHIP-COLD-CHAIN"],
    [{ productTypes: ["services"], businessModels: ["subscription"] }, "W-SUBSCRIPTION-SERVICES-NO-CREDITS"],
    [{ businessModels: ["marketplace"] }, "W-STUB-MARKETPLACE"],
  ])("%j warns %s (auto-resolved, never silent)", (over, id) => {
    const r = resolveProfile(answers(over), catalog);
    expect(r.ok).toBe(true);
    expect(warnIds(r)).toContain(id);
  });

  it("COD question is only asked when physical goods are sold", () => {
    const digitalIn = resolveProfile(answers({ productTypes: ["digital"], region: "in" }), catalog);
    const physicalIn = resolveProfile(answers({ productTypes: ["physical"], region: "in" }), catalog);
    expect(digitalIn.followUps.map((q) => q.id)).not.toContain("codEnabled");
    expect(physicalIn.followUps.map((q) => q.id)).toContain("codEnabled");
  });
});

describe("resolveProfile — robustness", () => {
  it("returns errors instead of throwing for invalid answers", () => {
    for (const bad of [null, 42, "x", [], {}, answers({ productTypes: [] }), answers({ productTypes: ["weapons"] }), answers({ extra: 1 }), answers({ customerType: "B2C" })]) {
      const r = resolveProfile(bad, catalog);
      expect(r.ok).toBe(false);
      expect(errorIds(r)).toContain("E-INVALID-ANSWERS");
    }
  });

  it("is independent of catalog order", () => {
    const a = answers({ productTypes: ["physical", "digital"], businessModels: ["subscription", "one-time"], customerType: "both", region: "in" });
    const forward = resolveProfile(a, catalog);
    const reversed = resolveProfile(a, [...catalog].reverse());
    expect(reversed).toEqual(forward);
  });

  it("security profile always includes every core control", () => {
    const core = catalog.find((m) => m.id === "core");
    const r = resolveProfile(answers(), catalog);
    expect(r.securityProfile.controls).toEqual(expect.arrayContaining(core?.security.requiredControls ?? ["missing"]));
  });
});

describe("resolveProfile — conflicts and collisions (synthetic catalog)", () => {
  const base = catalog.find((m) => m.id === "core") as ModuleManifest;
  const mk = (id: string, over: Partial<ModuleManifest> = {}): ModuleManifest => ({
    ...structuredClone(base),
    id,
    kind: "capability",
    activatesWhen: "always",
    requires: [],
    conflictsWith: [],
    contributes: { ...structuredClone(base.contributes), checkoutSteps: [], layouts: {}, routes: [] },
    ...over,
  });

  it("reject conflicts stop resolution with an explanation", () => {
    const r = resolveProfile(answers(), [mk("a", { conflictsWith: [{ module: "b", reason: "cannot both own payments", resolution: "reject" }] }), mk("b")]);
    expect(errorIds(r)).toEqual(["E-MODULE-CONFLICT"]);
  });

  it("prefer-self drops the other module with a warning", () => {
    const r = resolveProfile(answers(), [mk("a", { conflictsWith: [{ module: "b", reason: "a supersedes b here", resolution: "prefer-self" }] }), mk("b")]);
    expect(ids(r)).toEqual(["a"]);
    expect(warnIds(r)).toContain("W-CONFLICT-DROPPED-B");
  });

  it("dropping a module that a survivor requires is an error", () => {
    const r = resolveProfile(answers(), [
      mk("a", { conflictsWith: [{ module: "b", reason: "a supersedes b here", resolution: "prefer-self" }] }),
      mk("b"),
      mk("c", { requires: ["b"] }),
    ]);
    expect(errorIds(r)).toContain("E-REQUIREMENT-REMOVED");
  });

  it("unknown requirement is an error", () => {
    expect(errorIds(resolveProfile(answers(), [mk("a", { requires: ["ghost"] })]))).toContain("E-UNKNOWN-REQUIREMENT");
  });

  it("checkout order and layout slot collisions fail loudly", () => {
    const step = { id: "s1", order: 33, component: "x.tsx", when: "always" as const };
    const r = resolveProfile(answers(), [
      mk("a", { contributes: { ...mk("a").contributes, checkoutSteps: [step], layouts: { "home.hero": "a.tsx" } } }),
      mk("b", { contributes: { ...mk("b").contributes, checkoutSteps: [{ ...step, id: "s2" }], layouts: { "home.hero": "b.tsx" } } }),
    ]);
    expect(errorIds(r)).toEqual(expect.arrayContaining(["E-CHECKOUT-ORDER-COLLISION", "E-LAYOUT-SLOT-COLLISION"]));
  });

  it("duplicate module ids are an error", () => {
    expect(errorIds(resolveProfile(answers(), [mk("a"), mk("a")]))).toContain("E-DUPLICATE-MODULE");
  });

  it("over-deep conditions are reported, not thrown", () => {
    const deep = { not: { not: { not: { not: { not: "always" } } } } } as unknown as ModuleManifest["activatesWhen"];
    expect(errorIds(resolveProfile(answers(), [mk("a", { activatesWhen: deep })]))).toContain("E-CONDITION");
  });
});
