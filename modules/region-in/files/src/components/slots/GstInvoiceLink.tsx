import Link from "next/link";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Link to the GST tax invoice once the order is paid and numbered. Owner only. */
export default async function GstInvoiceLink({ orderId }: { orderId: string }) {
  const { actor } = await pageContext();
  const o = await db.order.findUnique({ where: { id: orderId }, select: { userId: true, gstInvoiceNumber: true } });
  if (!o?.gstInvoiceNumber || !authorize(actor, "order:read", { type: "order", ownerId: o.userId })) return null;
  return <Link className="underline" href={`/account/orders/${orderId}/gst-invoice`}>GST tax invoice {o.gstInvoiceNumber}</Link>;
}
