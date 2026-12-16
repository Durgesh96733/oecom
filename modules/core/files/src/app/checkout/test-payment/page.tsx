import { notFound } from "next/navigation";
import SimulatePayment from "@/components/client/SimulatePayment";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Development/test stand-in for the hosted payment page. 404 everywhere else. */
export default async function TestPayment({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const e = env();
  if (e.PAYMENT_PROVIDER !== "test" || (e.APP_ENV !== "development" && e.APP_ENV !== "test")) notFound();
  const { order: id } = await searchParams;
  const { actor } = await pageContext();
  const order = id ? await db.order.findUnique({ where: { id } }) : null;
  if (!order || !authorize(actor, "order:pay-simulated", { type: "order", ownerId: order.userId })) notFound();
  return (
    <div className="mx-auto max-w-md rounded-card border border-dashed border-line p-6">
      <p className="text-sm uppercase tracking-widest text-muted">Test payment — no real money</p>
      <h1 className="mt-2 text-2xl">Pay {formatMoney(order.totalMinor, order.currency)}</h1>
      <div className="mt-6"><SimulatePayment orderId={order.id} /></div>
    </div>
  );
}
