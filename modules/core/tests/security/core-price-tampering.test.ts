import { describe, expect, it } from "vitest";
import { POST as cartPost } from "@/app/api/cart/route";
import { lineQuantityLimit } from "@/lib/cart";
import { db } from "@/lib/db";
import { lineTotal, MAX_MINOR, MoneyError, percentOf, sum } from "@/lib/money";
import { addToCart, completeSteps, createUser, placeOrderVia, product, req, signIn, joinCookies } from "../helpers";

describe("CORE-01/02 price, currency and quantity tampering", () => {
  it.each([
    [{ quantity: 1, price: 1 }, "extra price field"],
    [{ quantity: 1, totalMinor: 1 }, "extra total field"],
    [{ quantity: 1, currency: "JPY" }, "extra currency field"],
    [{ quantity: -1 }, "negative quantity"],
    [{ quantity: 0.5 }, "fractional quantity"],
    [{ quantity: lineQuantityLimit() + 1 }, "quantity above this store's maximum (99, or 10,000 with wholesale)"],
    [{ quantity: 1e20 }, "huge quantity"],
    [{ quantity: "1" }, "string quantity"],
  ])("cart rejects %j (%s)", async (extra, _label) => {
    const p = await product();
    const res = await cartPost(req("POST", "/api/cart", { body: { productId: p.id, ...extra } }));
    expect(res.status).toBe(400);
  });

  it("the order total comes from the database, not from anything the client sent", async () => {
    const p = await product({ priceMinor: 4_999 });
    const user = await createUser();
    const session = await signIn(user.email);
    let cookie = await addToCart(p.id, 3, session);
    cookie = joinCookies(cookie);
    // Price changes after the item was added: the server re-prices at order time.
    await db.product.update({ where: { id: p.id }, data: { priceMinor: 5_100 } });
    await completeSteps(cookie);
    const res = await placeOrderVia(cookie);
    expect(res.status).toBe(200);
    const { orderId } = (await res.json()) as { orderId: string };
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    expect(order.totalMinor).toBe(15_300);
    expect(order.lines[0]?.unitPriceMinor).toBe(5_100);
    expect(order.currency).toBe("USD");
  });

  it("inactive products cannot be added or bought", async () => {
    const p = await product({ active: false });
    const res = await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1 } }));
    expect(res.status).toBe(400);
  });

  it("money math refuses overflow, negatives and fractions", () => {
    expect(() => lineTotal(Number.MAX_SAFE_INTEGER, 2)).toThrow(MoneyError);
    expect(() => lineTotal(-100, 1)).toThrow(MoneyError);
    expect(() => lineTotal(10.5, 1)).toThrow(MoneyError);
    expect(() => sum([1, Number.NaN])).toThrow(MoneyError);
    expect(percentOf(1_000, 1_800)).toBe(180);
    expect(lineTotal(1_999, 3)).toBe(5_997);
  });

  it("every amount the math allows fits a PostgreSQL integer column (no database error past the limit)", () => {
    expect(MAX_MINOR).toBeLessThanOrEqual(2 ** 31 - 1);
    expect(sum([MAX_MINOR])).toBe(MAX_MINOR);
    expect(() => sum([MAX_MINOR, 1])).toThrow(MoneyError);
    expect(() => lineTotal(MAX_MINOR, 2)).toThrow(MoneyError);
  });
});
