import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { pageContext } from "@/lib/page";
import { GUEST_LINK_DAYS, guestOrderToken } from "@/modules/b2c-experience/guest-link";

/** For a guest's own order: a signed link to check the order later (the guest session ends after 8 hours). */
export default async function GuestOrderLink({ orderId }: { orderId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || !actor.guest) return null;
  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, userId: true } });
  if (!order || order.userId !== actor.id) return null;
  const url = `${env().APP_URL}/order-status/${encodeURIComponent(order.id)}?t=${guestOrderToken(order.id)}`;
  return (
    <section className="rounded-card border border-line bg-surface p-5 text-sm">
      <h2 className="font-medium">Keep this link</h2>
      <p className="mt-1">You checked out as a guest. Bookmark this link to see your order status for the next {GUEST_LINK_DAYS} days:</p>
      <p className="mt-2 break-all"><a className="underline" href={url}>{url}</a></p>
    </section>
  );
}
