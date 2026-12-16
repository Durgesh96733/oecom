import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { lineQuantityLimit } from "@/lib/cart";
import { addToCart, product } from "../helpers";
import { company } from "./b2b-experience-fixtures";
import { tiered, unitFor } from "./b2b-wholesale-fixtures";

describe("B2B-03 minimum order quantity and tiers", () => {
  it("tiers start at the tier minimum; the highest reached tier wins", async () => {
    const { m } = await company({ roles: ["buyer"] });
    const p = await tiered();
    for (const [q, unit] of [[9, 1000], [10, 900], [49, 900], [50, 800], [500, 800]] as const) {
      expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, q)).unit).toBe(unit);
    }
  });

  it("below the product MOQ the retail price applies, even above a tier minimum", async () => {
    const { m } = await company({ roles: ["buyer"] });
    const p = await tiered({ moq: 25 });
    expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 24)).unit).toBe(1000);
    expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 25)).unit).toBe(900);
  });

  it("a tier above the retail price never raises the price", async () => {
    const { m } = await company({ roles: ["buyer"] });
    const p = await tiered({ retail: 850 });
    expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 10)).unit).toBe(850);
    expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 50)).unit).toBe(800);
  });

  it("wholesale stores allow up to 10,000 per line, and no more", async () => {
    expect(lineQuantityLimit()).toBe(10_000);
    const p = await product({ stock: null });
    expect(await addToCart(p.id, 10_000)).toBeTruthy();
    await expect(addToCart(p.id, 10_001)).rejects.toThrow(/400/);
  });

  it("a total that would overflow is refused, never wrapped", async () => {
    const { m } = await company({ roles: ["buyer"] });
    const p = await product({ priceMinor: 1_000_000_000, stock: null });
    await expect(unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 10_000)).rejects.toThrow();
    expect(await db.order.count({ where: { userId: m.buyer.user.id } })).toBe(0);
  });
});
