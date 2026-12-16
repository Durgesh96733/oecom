import { describe, expect, it } from "vitest";
import { POST as activate } from "@/app/api/admin/suppliers/products/[id]/activate/route";
import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { runSync } from "@/modules/dropshipping/sync";
import { createUser, params, req, signIn } from "../helpers";

const item = (sku: string, over: Record<string, unknown> = {}) => ({ sku, title: "Supplier lamp", description: "", costMinor: 1_000, currency: STORE_CURRENCY, stock: 5, shipMinDays: 5, shipMaxDays: 9, ...over });
const sku = () => `P-${crypto.randomUUID().slice(0, 8)}`;
async function admin() {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}

describe("DRP-03 the supplier feed never sets what customers pay", () => {
  it("new SKUs arrive as inactive drafts; later feeds change cost and stock, never price, name or the active flag", async () => {
    const s = sku();
    await runSync(async () => [item(s)]);
    const sp = await db.supplierProduct.findUniqueOrThrow({ where: { sku: s } });
    expect(await db.product.findUniqueOrThrow({ where: { id: sp.productId } })).toMatchObject({ active: false, stock: 5 });
    await db.product.update({ where: { id: sp.productId }, data: { priceMinor: 5_000, name: "Owner's name", active: true } });
    await runSync(async () => [item(s, { costMinor: 1_200, stock: 9, title: "Supplier's new name", priceMinor: 1, retailPriceMinor: 1, active: false })]);
    expect(await db.product.findUniqueOrThrow({ where: { id: sp.productId } })).toMatchObject({ priceMinor: 5_000, name: "Owner's name", active: true, stock: 9 });
    expect(await db.supplierProduct.findUniqueOrThrow({ where: { sku: s } })).toMatchObject({ costMinor: 1_200 });
    expect(await db.auditLog.count({ where: { action: "module.dropshipping.cost_changed", target: `product:${sp.productId}` } })).toBe(1);
  });

  it("if cost reaches the retail price, the product is paused (audited) instead of being sold at a loss", async () => {
    const s = sku();
    await runSync(async () => [item(s)]);
    const sp = await db.supplierProduct.findUniqueOrThrow({ where: { sku: s } });
    await db.product.update({ where: { id: sp.productId }, data: { priceMinor: 2_000, active: true } });
    const r = await runSync(async () => [item(s, { costMinor: 2_000 })]);
    expect(r).toMatchObject({ deactivated: 1 });
    expect((await db.product.findUniqueOrThrow({ where: { id: sp.productId } })).active).toBe(false);
    expect(await db.auditLog.count({ where: { action: "module.dropshipping.deactivated_no_margin", target: `product:${sp.productId}` } })).toBe(1);
  });

  it("only the store admin with 2FA publishes a draft, and only above cost (audited)", async () => {
    const s = sku();
    await runSync(async () => [item(s, { costMinor: 3_000 })]);
    const { productId } = await db.supplierProduct.findUniqueOrThrow({ where: { sku: s } });
    const pub = (cookie: string, priceMinor: number) => activate(req("POST", `/api/admin/suppliers/products/${productId}/activate`, { body: { priceMinor }, cookie }), params({ id: productId }));
    expect((await pub(await signIn((await createUser()).email), 9_000)).status).toBe(403);
    const cookie = await admin();
    expect((await pub(cookie, 3_000)).status).toBe(400);
    expect((await pub(cookie, 4_500)).status).toBe(200);
    expect(await db.product.findUniqueOrThrow({ where: { id: productId } })).toMatchObject({ active: true, priceMinor: 4_500 });
    expect(await db.auditLog.count({ where: { action: "module.dropshipping.product_activated", target: `product:${productId}` } })).toBe(1);
  });

  it("duplicate SKUs in one feed: the first wins", async () => {
    const s = sku();
    const r = await runSync(async () => [item(s, { costMinor: 1_000 }), item(s, { costMinor: 1 })]);
    expect(r).toMatchObject({ imported: 1, rejected: 1 });
    expect((await db.supplierProduct.findUniqueOrThrow({ where: { sku: s } })).costMinor).toBe(1_000);
  });

  it("SKUs that differ only in case or punctuation do not collide or abort the run (RT-34)", async () => {
    const base = crypto.randomUUID().slice(0, 6);
    const r = await runSync(async () => [item(`${base}.A`), item(`${base}-a`), item(`${base}_A`)]);
    expect(r).toMatchObject({ status: "ok", imported: 3, rejected: 0 });
    expect(await db.supplierSyncRun.count({ where: { status: "running" } })).toBe(0);
  });

  it("a run started less than 5 minutes ago blocks a second one", async () => {
    const running = await db.supplierSyncRun.create({ data: { status: "running" } });
    expect(await runSync(async () => [])).toEqual({ status: "busy" });
    await db.supplierSyncRun.update({ where: { id: running.id }, data: { status: "failed" } });
  });
});
