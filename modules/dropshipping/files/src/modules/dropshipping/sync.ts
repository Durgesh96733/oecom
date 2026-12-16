import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { STORE_CURRENCY } from "@/lib/store";
import { FeedItem, MAX_FEED_ITEMS, suggestedPrice } from "./feed";
import { FetchRefused, safeGetJson } from "./net-guard";

export type Fetcher = () => Promise<unknown>;

/** The configured supplier feed, or null when no supplier is configured. */
export function supplierFetcher(): Fetcher | null {
  const e = env();
  const base = e["SUPPLIER_API_BASE_URL"];
  const key = e["SUPPLIER_API_KEY"];
  if (typeof base !== "string" || !base || typeof key !== "string" || !key) return null;
  return () => safeGetJson(`${base.replace(/\/+$/, "")}/products`, { authorization: `Bearer ${key}` });
}

// SKUs that differ only in punctuation or case ("A.B", "a-b") must not collide: add a short hash.
const slugFor = (sku: string) => `sup-${sku.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}-${createHash("sha256").update(sku).digest("hex").slice(0, 8)}`;

/**
 * Applies a supplier feed (DRP-02/03). The feed sets cost, stock and shipping days only; retail price,
 * name, description and the active flag stay with the owner. New SKUs become inactive drafts.
 * Products whose cost reaches their retail price are deactivated (never sold at a loss).
 */
export async function runSync(fetchFeed: Fetcher, now = new Date()) {
  const busy = await db.supplierSyncRun.findFirst({ where: { status: "running", startedAt: { gt: new Date(now.getTime() - 5 * 60_000) } } });
  if (busy) return { status: "busy" as const };
  const run = await db.supplierSyncRun.create({ data: { status: "running" } });
  const finish = (data: { status: string; imported?: number; updated?: number; rejected?: number; deactivated?: number; error?: string }) =>
    db.supplierSyncRun.update({ where: { id: run.id }, data: { ...data, finishedAt: new Date() } });

  let raw: unknown;
  try {
    raw = await fetchFeed();
  } catch (e) {
    log.warn("supplier sync: fetch failed", { reason: e instanceof FetchRefused ? e.message : "network" });
    return finish({ status: "failed", error: e instanceof FetchRefused ? `Refused: ${e.message}.` : "Could not reach the supplier." });
  }
  const list = z.array(z.unknown()).max(MAX_FEED_ITEMS).safeParse(Array.isArray(raw) ? raw : (raw as { products?: unknown } | null)?.products);
  if (!list.success) return finish({ status: "failed", error: "The supplier's answer was not a valid product list." });

  let imported = 0, updated = 0, rejected = 0, deactivated = 0;
  const seen = new Set<string>();
  for (const candidate of list.data) {
    const p = FeedItem.safeParse(candidate);
    if (!p.success || p.data.currency !== STORE_CURRENCY || seen.has(p.data.sku)) {
      rejected++;
      continue;
    }
    const item = p.data;
    seen.add(item.sku);
    // One bad item (e.g. a database constraint) must not abort the run or leave it "running".
    await db.$transaction(async (tx) => {
      const existing = await tx.supplierProduct.findUnique({ where: { sku: item.sku } });
      if (!existing) {
        const product = await tx.product.create({
          data: { slug: slugFor(item.sku), name: item.title, description: item.description, kind: "physical", priceMinor: suggestedPrice(item.costMinor), currency: STORE_CURRENCY, stock: item.stock, active: false },
        });
        await tx.supplierProduct.create({ data: { sku: item.sku, productId: product.id, costMinor: item.costMinor, stock: item.stock, shipMinDays: item.shipMinDays, shipMaxDays: item.shipMaxDays, lastSyncedAt: now } });
        imported++;
        return;
      }
      await tx.supplierProduct.update({ where: { id: existing.id }, data: { costMinor: item.costMinor, stock: item.stock, shipMinDays: item.shipMinDays, shipMaxDays: item.shipMaxDays, lastSyncedAt: now } });
      const product = await tx.product.update({ where: { id: existing.productId }, data: { stock: item.stock } });
      if (existing.costMinor !== item.costMinor) {
        await audit({ actor: null, action: "module.dropshipping.cost_changed", target: `product:${product.id}`, detail: { sku: item.sku, from: existing.costMinor, to: item.costMinor } }, tx);
      }
      if (product.active && item.costMinor >= product.priceMinor) {
        await tx.product.update({ where: { id: product.id }, data: { active: false } });
        await audit({ actor: null, action: "module.dropshipping.deactivated_no_margin", target: `product:${product.id}`, detail: { sku: item.sku, cost: item.costMinor, price: product.priceMinor } }, tx);
        deactivated++;
      }
      updated++;
    }).catch((e: unknown) => {
      log.warn("supplier sync: item skipped", { sku: item.sku, err: e });
      rejected++;
    });
  }
  return finish({ status: "ok", imported, updated, rejected, deactivated });
}
