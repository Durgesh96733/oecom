import { notFound } from "next/navigation";
import { SLOTS } from "@/generated/slots";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { slotGroup } from "@/lib/slots";

export const metadata = { title: "Thank you" };

export default async function Success({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order: id } = await searchParams;
  const { actor } = await pageContext();
  if (!id || id.length > 64) notFound();
  const order = await db.order.findUnique({ where: { id }, include: { lines: true } });
  // Same answer for "missing" and "not yours" (object-level authorization).
  if (!order || !authorize(actor, "order:read", { type: "order", ownerId: order.userId })) notFound();
  const Detail = SLOTS["orderDetail.main"];
  return (
    <div className="mx-auto max-w-2xl">
      <p className="mb-6 text-lg">
        {order.status === "paid"
          ? "Thank you — your payment was received."
          : order.status === "confirmed_unpaid"
            ? `Thank you — your order is confirmed. You will pay later (${order.paymentProvider === "cod" ? "cash on delivery" : order.paymentDueAt ? `invoice due ${order.paymentDueAt.toISOString().slice(0, 10)}` : order.paymentProvider}).`
            : "We are waiting for confirmation of your payment. This page will show the update shortly."}
      </p>
      <Detail order={order} />
      <div className="mt-6 flex flex-col gap-6">{slotGroup("orderDetail.", ["orderDetail.main"]).map(([key, Slot]) => <Slot key={key} orderId={order.id} />)}</div>
    </div>
  );
}
