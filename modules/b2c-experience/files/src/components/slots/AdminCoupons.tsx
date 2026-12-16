import CouponForm from "@/components/client/CouponForm";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { STORE_CURRENCY } from "@/lib/store";

/** Promo codes, plus recent guest orders with their contact e-mail. Re-checks admin access itself. */
export default async function AdminCoupons() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const [coupons, guestOrders] = await Promise.all([
    db.coupon.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
    db.order.findMany({ where: { user: { isAnonymous: true } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, number: true, status: true, totalMinor: true, currency: true, user: { select: { guestEmail: true } } } }),
  ]);
  return (
    <>
      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="font-medium">Promo codes</h2>
        <div className="mt-3"><CouponForm currency={STORE_CURRENCY} /></div>
        <ul className="mt-4 divide-y divide-line text-sm">
          {coupons.map((c) => (
            <li key={c.id} className="py-2">
              <strong>{c.code}</strong> · {c.type === "percent" ? `${c.value / 100}%` : formatMoney(c.value, c.currency ?? STORE_CURRENCY)} off
              {c.minSubtotalMinor > 0 ? ` · min ${formatMoney(c.minSubtotalMinor, STORE_CURRENCY)}` : ""} · used {c.uses}{c.maxUses !== null ? ` of ${c.maxUses}` : ""}
              {c.oncePerCustomer ? " · once per customer" : ""}{c.endsAt ? ` · until ${c.endsAt.toISOString().slice(0, 10)}` : ""}{c.active ? "" : " · inactive"}
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-card border border-line bg-surface p-5">
        <h2 className="font-medium">Guest orders</h2>
        {guestOrders.length === 0 ? <p className="mt-2 text-sm text-muted">None yet.</p> : (
          <ul className="mt-3 divide-y divide-line text-sm">
            {guestOrders.map((o) => <li key={o.id} className="py-2">{o.number} · {o.status.replace("_", " ")} · {formatMoney(o.totalMinor, o.currency)} · contact {o.user?.guestEmail ?? "—"}</li>)}
          </ul>
        )}
      </section>
    </>
  );
}
