import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildStoreConfig, ComposeError, composeStore, mergePrismaSchema, SchemaMergeError, type ModuleManifest } from "../../src/index.js";
import { answers, modulesDir, realCatalog } from "../helpers.js";

const catalog = await realCatalog();
// Double quotes are already refused by the display-name allowlist; the apostrophe tests escaping.
const project = { name: "shop", displayName: "Bob's Shop & Co", packageManager: "pnpm" };
const text = (c: Uint8Array | string) => (typeof c === "string" ? c : new TextDecoder().decode(c));

async function compose(a = answers()) {
  const { config, profile } = buildStoreConfig({ generatorVersion: "0.1.0", project, answers: a, template: { source: "builtin", id: "atelier" }, catalog });
  return composeStore({ config, profile, catalog, modulesDir, generatorVersion: "0.1.0" });
}

describe("mergePrismaSchema (decision D6)", () => {
  const frag = (module: string, t: string) => ({ module, file: "schema/x.prisma.fragment", text: t });
  it("merges models, applies extensions, and writes the provider header", () => {
    const out = mergePrismaSchema(
      [frag("a", "model User {\n  id String @id\n  meta String @default(\"{}\")\n}\n"), frag("b", "model Thing {\n  id String @id\n}\n")],
      [{ module: "b", model: "User", field: "things", definition: "Thing[]" }],
      "postgresql",
    );
    expect(out).toContain('provider = "postgresql"');
    expect(out).toMatch(/model User \{[\s\S]*things Thing\[\][\s\S]*\}/);
  });
  it.each([
    ["duplicate model", [frag("a", "model X {\n id Int @id\n}"), frag("b", "model X {\n id Int @id\n}")], []],
    ["extension of unknown model", [frag("a", "model X {\n id Int @id\n}")], [{ module: "b", model: "Nope", field: "f", definition: "Int" }]],
    ["duplicate field via extension", [frag("a", "model X {\n id Int @id\n}")], [{ module: "b", model: "X", field: "id", definition: "Int" }]],
    ["generator block in a fragment", [frag("a", 'generator client {\n provider = "x"\n}')], []],
    ["datasource block in a fragment", [frag("a", 'datasource db {\n provider = "sqlite"\n}')], []],
    ["text outside a block", [frag("a", "oops\nmodel X {\n id Int @id\n}")], []],
    ["unclosed block", [frag("a", "model X {\n id Int @id\n")], []],
    ["nested braces", [frag("a", "model X {\n id Int @id {\n}\n}")], []],
  ])("rejects %s", (_n, frags, exts) => {
    expect(() => mergePrismaSchema(frags, exts as never, "sqlite")).toThrow(SchemaMergeError);
  });
});

describe("composeStore", () => {
  it("produces a complete project from the core module", async () => {
    const files = await compose();
    const paths = files.map((f) => f.path);
    for (const p of ["package.json", "prisma/schema.prisma", "prisma/schema.postgres.prisma", "src/generated/checkout-steps.tsx", "src/generated/slots.tsx", "src/lib/policy.ts", "src/proxy.ts", "tests/security/core-webhooks.test.ts", "store.config.json", "SECURITY.md"]) {
      expect(paths).toContain(p);
    }
    expect(paths.some((p) => p.endsWith(".tpl"))).toBe(false);
  });

  it("renders templates with context-appropriate escaping", async () => {
    const files = await compose();
    const pkg = JSON.parse(text(files.find((f) => f.path === "package.json")?.content ?? "{}")) as { name: string };
    expect(pkg.name).toBe("shop");
    const store = text(files.find((f) => f.path === "src/lib/store.ts")?.content ?? "");
    expect(store).toContain('STORE_NAME = "Bob\\u0027s Shop & Co"');
  });

  it("contains no code from stub modules (no dead code)", async () => {
    const files = await compose(answers({ productTypes: ["physical"], businessModels: ["print-on-demand"] }));
    const modules = text(files.find((f) => f.path === "src/generated/modules.ts")?.content ?? "");
    expect(modules).toMatch(/ACTIVE_MODULES = \[[^\]]*"physical-goods"/);
    expect(modules).not.toMatch(/ACTIVE_MODULES = \[[^\]]*"print-on-demand"/);
    expect(modules).toMatch(/PLANNED_MODULES = \["print-on-demand"\]/);
    expect(files.some((f) => f.path.includes("print-on-demand"))).toBe(false);
    const steps = text(files.find((f) => f.path === "src/generated/checkout-steps.tsx")?.content ?? "");
    expect(steps).not.toContain("plan-select");
  });

  it("checkout steps are emitted in pipeline order with review before payment", async () => {
    const order = async (a: ReturnType<typeof answers>) =>
      [...text((await compose(a)).find((f) => f.path === "src/generated/checkout-steps.tsx")?.content ?? "").matchAll(/id: "([a-z-]+)"/g)].map((m) => m[1]);
    expect(await order(answers({ productTypes: ["digital"] }))).toEqual(["cart-review", "account", "review", "payment", "confirmation"]);
    expect(await order(answers({ productTypes: ["physical"] }))).toEqual(["cart-review", "account", "shipping-address", "shipping-method", "review", "payment", "confirmation"]);
  });

  it("variance: physical and digital stores each get only their own data model, hooks, slots, routes and seeds", async () => {
    const phys = await compose(answers({ productTypes: ["physical"] }));
    const dig = await compose(answers({ productTypes: ["digital"] }));
    const file = (fs: typeof phys, p: string) => text(fs.find((f) => f.path === p)?.content ?? "");
    for (const model of ["Variant", "Address", "ShippingMethod", "Shipment"]) {
      expect(file(phys, "prisma/schema.prisma")).toContain(`model ${model} {`);
      expect(file(dig, "prisma/schema.prisma")).not.toContain(`model ${model} {`);
    }
    expect(file(phys, "src/generated/hooks.ts")).toContain("@/modules/physical-goods/hooks");
    expect(file(dig, "src/generated/hooks.ts")).toContain("@/modules/digital-goods/hooks");
    expect(file(phys, "src/generated/hooks.ts")).not.toContain("digital-goods");
    for (const model of ["DigitalAsset", "DownloadGrant", "LicenseKey"]) {
      expect(file(dig, "prisma/schema.prisma")).toContain(`model ${model} {`);
      expect(file(phys, "prisma/schema.prisma")).not.toContain(`model ${model} {`);
    }
    expect(file(dig, "src/generated/slots.tsx")).toContain('"account.library"');
    expect(file(dig, "src/generated/env-decls.ts")).toContain("DOWNLOAD_SIGNING_SECRET");
    expect(file(phys, "src/generated/env-decls.ts")).not.toContain("DOWNLOAD_SIGNING_SECRET");
    expect(dig.some((f) => f.path === "src/app/api/downloads/[token]/route.ts")).toBe(true);
    expect(phys.some((f) => f.path.includes("digital-goods") || f.path.includes("downloads"))).toBe(false);
    expect(file(phys, "src/generated/slots.tsx")).toContain('"productPage.variantPicker"');
    expect(file(phys, "prisma/seed.ts")).toContain("./seeds/physical-goods");
    expect(phys.some((f) => f.path === "src/app/api/admin/orders/[id]/ship/route.ts")).toBe(true);
    expect(dig.some((f) => f.path.includes("physical-goods"))).toBe(false);
  });

  it("docker/build.env has a placeholder for every required variable of the active modules, and nothing else", async () => {
    const file = async (pt: string[]) => text((await compose(answers({ productTypes: pt }))).find((f) => f.path === "docker/build.env")?.content ?? "");
    const dig = await file(["digital"]);
    const phys = await file(["physical"]);
    expect(dig).toMatch(/^DOWNLOAD_SIGNING_SECRET='build-time-only-not-a-real-secret-[a-z-]+-0123456789abcdef'$/m);
    expect(phys).not.toContain("DOWNLOAD_SIGNING_SECRET");
    for (const f of [dig, phys]) {
      expect(f).toMatch(/^AUTH_SECRET='build-time-only/m);
      expect(f).toContain("PAYMENT_PROVIDER='test'");
      expect(f).toMatch(/^DATABASE_URL='postgresql:\/\//m); // the image's Prisma client is generated for PostgreSQL
      expect(f).not.toMatch(/STRIPE|RESEND/);
      for (const line of f.split("\n").filter((l) => l && !l.startsWith("#"))) expect(line).toMatch(/^[A-Z0-9_]+='[A-Za-z0-9:/._-]+'$/);
    }
  });

  it("variance: the subscription business model adds plans, subscription state and self-service, nothing else changes the checkout", async () => {
    const once = await compose(answers({ productTypes: ["physical"] }));
    const subs = await compose(answers({ productTypes: ["physical"], businessModels: ["subscription"] }));
    const file = (fs: typeof once, p: string) => text(fs.find((f) => f.path === p)?.content ?? "");
    for (const model of ["Plan", "Subscription"]) {
      expect(file(subs, "prisma/schema.prisma")).toContain(`model ${model} {`);
      expect(file(once, "prisma/schema.prisma")).not.toContain(`model ${model} {`);
    }
    expect(file(subs, "src/generated/hooks.ts")).toContain("@/modules/subscriptions/hooks");
    expect(file(subs, "src/generated/slots.tsx")).toContain('"account.subscriptions"');
    expect(subs.some((f) => f.path === "src/app/api/subscriptions/[id]/cancel/route.ts")).toBe(true);
    expect(once.some((f) => f.path.includes("subscriptions"))).toBe(false);
    expect(file(subs, "src/generated/checkout-steps.tsx")).toBe(file(once, "src/generated/checkout-steps.tsx"));
  });

  it("variance: B2B wholesale adds companies, tiers, approvals, quotes and the PO step; a B2C store has none of it", async () => {
    const b2c = await compose(answers({ productTypes: ["physical"] }));
    const b2b = await compose(answers({ productTypes: ["physical"], businessModels: ["b2b-wholesale"], customerType: "b2b" }));
    const file = (fs: typeof b2c, p: string) => text(fs.find((f) => f.path === p)?.content ?? "");
    for (const model of ["Company", "CompanyMember", "CompanyInvite", "PriceTier", "Approval", "Quote"]) {
      expect(file(b2b, "prisma/schema.prisma")).toContain(`model ${model} {`);
      expect(file(b2c, "prisma/schema.prisma")).not.toContain(`model ${model} {`);
    }
    expect(file(b2b, "src/generated/checkout-steps.tsx")).toContain('id: "company-po"');
    expect(file(b2c, "src/generated/checkout-steps.tsx")).not.toContain("company-po");
    expect(file(b2b, "src/generated/slots.tsx")).toContain('"checkout.b2bActions"');
    expect(b2b.some((f) => f.path === "src/app/api/quotes/[id]/[decision]/route.ts")).toBe(true);
    expect(b2c.some((f) => f.path.includes("b2b") || f.path.includes("company") || f.path.includes("quotes"))).toBe(false);
  });

  it("templates: tokens become CSS variables, only stylesheets/fonts/images are copied, variants reach the store", async () => {
    const { validateTemplateFiles } = await import("../../src/template-source/validate.js");
    const enc = (s: string) => new TextEncoder().encode(s);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const manifest = { schemaVersion: 1, id: "test-look", name: "Test Look", version: "1.0.0", description: "A template used by the unit tests.", supports: {}, tokens: { "color.primary": "#123456", "color.mutedText": "#777777" }, layoutVariants: { catalog: "list", productPage: "split" }, stylesheets: ["css/main.css"], fonts: ["fonts/a.woff2"], preview: "preview.png" };
    const t = validateTemplateFiles([
      { path: "template.json", bytes: enc(JSON.stringify(manifest)) },
      { path: "css/main.css", bytes: enc("body { background: url(img/bg.png); }") },
      { path: "fonts/a.woff2", bytes: enc("wOF2....") },
      { path: "css/img/bg.png", bytes: png },
      { path: "preview.png", bytes: png },
      { path: "README.md", bytes: enc("hi") },
    ]);
    const { config, profile } = buildStoreConfig({ generatorVersion: "0.1.0", project, answers: answers(), template: { source: "builtin", id: "test-look" }, catalog });
    const files = await composeStore({ config, profile, catalog, modulesDir, generatorVersion: "0.1.0", template: t });
    const at = (p: string) => files.find((f) => f.path === p);
    const css = text(at("src/styles/template.css")?.content ?? "");
    expect(css).toContain("--color-primary: #123456;");
    expect(css).toContain("--color-muted-text: #777777;");
    expect(css).toContain('@import "./template/css/main.css";');
    for (const p of ["css/main.css", "fonts/a.woff2", "css/img/bg.png"]) expect(at(`src/styles/template/${p}`)).toBeDefined();
    for (const p of ["template.json", "preview.png", "README.md"]) expect(at(`src/styles/template/${p}`)).toBeUndefined();
    const layout = text(at("src/generated/layout.ts")?.content ?? "");
    expect(layout).toContain('"catalog": "list"');
    expect(layout).toContain('"productPage": "split"');
    expect(layout).toContain('"home": "hero-grid"');
  });

  it("without a template the store gets the default look and default layout", async () => {
    const files = await compose(answers());
    const css = text(files.find((f) => f.path === "src/styles/template.css")?.content ?? "");
    expect(css).not.toContain("@import");
    expect(text(files.find((f) => f.path === "src/generated/layout.ts")?.content ?? "")).toContain('"catalog": "grid"');
    expect(files.some((f) => f.path.startsWith("src/styles/template/"))).toBe(false);
  });

  it("niche packs: the active pack's attributes are generated; packs differ", async () => {
    const attrs = async (preset: string) => text((await compose({ ...answers(), niche: { preset } } as ReturnType<typeof answers>)).find((f) => f.path === "src/generated/attributes.ts")?.content ?? "");
    expect(await attrs("fashion")).toContain('"key": "size"');
    expect(await attrs("electronics")).toContain('"key": "connectivity"');
    expect(await attrs("electronics")).not.toContain('"key": "size"');
    expect(await attrs("grocery")).toContain('"key": "collection"');
  });

  it("refuses two modules writing the same file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mods-"));
    const core = catalog.find((m) => m.id === "core") as ModuleManifest;
    const other: ModuleManifest = { ...structuredClone(core), id: "zz-other", kind: "capability", activatesWhen: "always", contributes: { ...structuredClone(core.contributes), checkoutSteps: [], layouts: {}, routes: [], env: [], dataModels: { fragments: [], extends: [] } } };
    for (const m of ["core", "zz-other"]) mkdirSync(join(dir, m, "files"), { recursive: true });
    mkdirSync(join(dir, "core", "schema"), { recursive: true });
    writeFileSync(join(dir, "core", "schema", "core.prisma.fragment"), "model A {\n  id String @id\n}\n");
    writeFileSync(join(dir, "core", "files", "README.md"), "core");
    writeFileSync(join(dir, "zz-other", "files", "readme.md"), "other");
    const { config, profile } = buildStoreConfig({ generatorVersion: "0.1.0", project, answers: answers(), template: { source: "builtin", id: "atelier" }, catalog: [core, other] });
    await expect(composeStore({ config, profile, catalog: [core, other], modulesDir: dir, generatorVersion: "0.1.0" })).rejects.toThrow(ComposeError);
  });
});
