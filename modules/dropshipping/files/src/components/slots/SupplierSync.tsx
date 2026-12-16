import { ActivateDraft, SyncNow } from "@/components/client/SupplierActions";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { STORE_CURRENCY } from "@/lib/store";
import { supplierFetcher } from "@/modules/dropshipping/sync";

/** Supplier sync status, drafts to price, and paid orders to place with the supplier. Re-checks admin access. */
export default async function SupplierSync() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const [runs, drafts, mapped] = await Promise.all([
    db.supplierSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
    db.supplierProduct.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    db.supplierProduct.findMany({ select: { productId: true, sku: true } }),
  ]);
  const products = await db.product.findMany({ where: { id: { in: drafts.map((d) => d.productId) } }, select: { id: true, name: true, active: true, priceMinor: true } });
  const inactive = drafts.filter((d) => products.find((p) => p.id === d.productId)?.active === false).slice(0, 30);
  const toPlace = await db.order.findMany({
    where: { status: { in: ["paid", "confirmed_unpaid"] }, lines: { some: { productId: { in: mapped.map((m) => m.productId) } } } },
    orderBy: { createdAt: "asc" },
    take: 30,
    select: { id: true, number: true, lines: { select: { productId: true, quantity: true, nameSnapshot: true } } },
  });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Supplier</h2>
      <div className="mt-2 flex items-center gap-3 text-sm">
        {supplierFetcher() ? <SyncNow /> : <span className="text-muted">No supplier configured (set SUPPLIER_API_BASE_URL and SUPPLIER_API_KEY).</span>}
      </div>
      <ul className="mt-3 text-xs text-muted">
        {runs.map((r) => <li key={r.id}>{r.startedAt.toISOString().slice(0, 16).replace("T", " ")} · {r.status} · new {r.imported}, updated {r.updated}, rejected {r.rejected}, deactivated {r.deactivated}{r.error ? ` · ${r.error}` : ""}</li>)}
      </ul>
      <h3 className="mt-4 text-sm font-medium">Drafts and paused products ({inactive.length})</h3>
      <ul className="mt-2 divide-y divide-line text-sm">
        {inactive.map((d) => {
          const p = products.find((x) => x.id === d.productId);
          if (!p) return null;
          return (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{p.name} · SKU {d.sku} · cost {formatMoney(d.costMinor, STORE_CURRENCY)} · stock {d.stock}</span>
              <ActivateDraft productId={d.productId} currency={STORE_CURRENCY} suggestedMinor={p.priceMinor} />
            </li>
          );
        })}
      </ul>
      <h3 className="mt-4 text-sm font-medium">Orders to place with the supplier</h3>
      <ul className="mt-2 divide-y divide-line text-sm">
        {toPlace.map((o) => (
          <li key={o.id} className="py-2">{o.number}: {o.lines.filter((l) => mapped.some((m) => m.productId === l.productId)).map((l) => `${l.quantity} × ${mapped.find((m) => m.productId === l.productId)?.sku} (${l.nameSnapshot})`).join(", ")}</li>
        ))}
      </ul>
    </section>
  );
}
