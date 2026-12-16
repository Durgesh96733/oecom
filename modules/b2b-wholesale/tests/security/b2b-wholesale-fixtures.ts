import { db } from "@/lib/db";
import { priceCart } from "@/lib/pricing";
import { addToCart, product } from "../helpers";

/** A product with retail price 1000, tiers 900 from 10 and 800 from 50, and an optional MOQ. */
export async function tiered(opts: { moq?: number | null; retail?: number } = {}) {
  const p = await product({ priceMinor: opts.retail ?? 1_000, stock: null });
  await db.product.update({ where: { id: p.id }, data: { wholesaleMoq: opts.moq ?? null } });
  await db.priceTier.createMany({ data: [{ productId: p.id, minQuantity: 10, unitPriceMinor: 900 }, { productId: p.id, minQuantity: 50, unitPriceMinor: 800 }] });
  return p;
}

/** Unit price the server computes for this buyer's cart line (the cart is bound to the buyer like the account step does). */
export async function unitFor(cookie: string, userId: string | null, productId: string, quantity: number) {
  const c = await addToCart(productId, quantity, cookie);
  const cart = await db.cart.findFirstOrThrow({ where: { lines: { some: { productId } } }, orderBy: { updatedAt: "desc" } });
  if (userId) await db.cart.update({ where: { id: cart.id }, data: { userId } });
  const priced = await priceCart(cart.id);
  return { unit: priced.lines.find((l) => l.productId === productId)?.unitPriceMinor, cookie: c, cartId: cart.id };
}
