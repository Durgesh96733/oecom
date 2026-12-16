import { notFound, redirect } from "next/navigation";
import { SLOTS } from "@/generated/slots";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";
import { slotGroup } from "@/lib/slots";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account");
  const order = id.length <= 64 ? await db.order.findUnique({ where: { id }, include: { lines: true } }) : null;
  // 404 for both "does not exist" and "belongs to someone else".
  if (!order || !authorize(actor, "order:read", { type: "order", ownerId: order.userId })) notFound();
  const Detail = SLOTS["orderDetail.main"];
  return (
    <div className="flex flex-col gap-6">
      <Detail order={order} />
      {slotGroup("orderDetail.", ["orderDetail.main"]).map(([key, Slot]) => <Slot key={key} orderId={order.id} />)}
    </div>
  );
}
