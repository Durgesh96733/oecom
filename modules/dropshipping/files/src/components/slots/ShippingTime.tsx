import { db } from "@/lib/db";

/** Shipping-time note for products sent by the supplier. */
export default async function ShippingTime({ product }: { product: { id: string } }) {
  const sp = await db.supplierProduct.findUnique({ where: { productId: product.id }, select: { shipMinDays: true, shipMaxDays: true } });
  if (!sp) return null;
  return <p className="text-sm text-muted">Ships directly from our supplier: usually arrives in {sp.shipMinDays}–{sp.shipMaxDays} days.</p>;
}
