import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { financialYear, isValidGstin, splitInclusive, splitTax, stateFromRegion } from "@/modules/region-in/gst";
import hooks from "@/modules/region-in/hooks";
import { gstInvoice } from "@/modules/region-in/invoice";
import { getActor } from "@/lib/session";
import { createUser, product, signIn, step } from "../helpers";

// Independently computed (mod-36 check digit); 27AAPFU0939F1ZV is the widely published example.
const MH = "27AAPFU0939F1ZV";
const KA = "29AAACB1234C1ZB";
const DL = "07AABCU9603R1ZP";

async function order(userId: string, over: Partial<{ placeOfSupply: string | null; shippingMinor: number; lines: { gross: number; bp: number }[] }> = {}) {
  const p = await product({ currency: "INR" });
  const lines = over.lines ?? [{ gross: 11_800, bp: 1800 }];
  const shipping = over.shippingMinor ?? 0;
  return db.order.create({
    data: {
      number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId, status: "pending_payment", currency: "INR",
      subtotalMinor: lines.reduce((a, l) => a + l.gross, 0), taxMinor: 0, shippingMinor: shipping, totalMinor: lines.reduce((a, l) => a + l.gross, 0) + shipping,
      idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date(Date.now() + 60_000), placeOfSupply: over.placeOfSupply ?? "27",
      lines: { create: lines.map((l) => ({ productId: p.id, nameSnapshot: "Item", unitPriceMinor: l.gross, quantity: 1, lineTotalMinor: l.gross, gstRateBp: l.bp, hsnCode: "6109" })) },
    },
  });
}
async function withSellerGstin<T>(gstin: string | undefined, f: () => Promise<T>): Promise<T> {
  const before = process.env["STORE_GSTIN"];
  if (gstin) process.env["STORE_GSTIN"] = gstin;
  else delete process.env["STORE_GSTIN"];
  resetEnvCache();
  try {
    return await f();
  } finally {
    if (before === undefined) delete process.env["STORE_GSTIN"];
    else process.env["STORE_GSTIN"] = before;
    resetEnvCache();
  }
}
const paid = (orderId: string) => db.$transaction((tx) => hooks.onOrderPaid!(tx, { orderId }));

describe("IN-04 GST", () => {
  it("validates GSTIN format, state and check digit", () => {
    for (const g of [MH, KA, DL, MH.toLowerCase()]) expect(isValidGstin(g)).toBe(true);
    for (const g of ["27AAPFU0939F1ZW", "99AAPFU0939F1ZV", "27AAPFU0939F1Z", "27AAPFU0939F1ZV1", "27aapfu0939f1zv' OR 1=1", "", "<script>"]) expect(isValidGstin(g)).toBe(false);
  });

  it("splits GST-inclusive prices exactly (integers; parts always add up)", () => {
    expect(splitInclusive(11_800, 1800)).toEqual({ taxable: 10_000, tax: 1_800 });
    expect(splitInclusive(10_500, 500)).toEqual({ taxable: 10_000, tax: 500 });
    expect(splitInclusive(999, 0)).toEqual({ taxable: 999, tax: 0 });
    for (let g = 0; g < 3000; g += 7) for (const bp of [0, 300, 500, 1200, 1800, 2800]) {
      const { taxable, tax } = splitInclusive(g, bp);
      expect(taxable + tax).toBe(g);
      expect(tax).toBeGreaterThanOrEqual(0);
      const s = splitTax(tax, true);
      expect(s.cgst + s.sgst).toBe(tax);
    }
    expect(() => splitInclusive(100, 1234)).toThrow();
    expect(() => splitInclusive(-1, 1800)).toThrow();
  });

  it("CGST+SGST within the seller's state, IGST across states", () => {
    expect(splitTax(1801, true)).toEqual({ cgst: 900, sgst: 901, igst: 0 });
    expect(splitTax(1801, false)).toEqual({ cgst: 0, sgst: 0, igst: 1801 });
    expect(stateFromRegion("Maharashtra")).toBe("27");
    expect(stateFromRegion(" mh ")).toBe("27");
    expect(stateFromRegion("Atlantis")).toBeNull();
  });

  it("financial years run April to March (Indian time)", () => {
    expect(financialYear(new Date("2026-12-08T10:00:00Z"))).toBe("2026-27");
    expect(financialYear(new Date("2027-03-31T18:00:00Z"))).toBe("2026-27");
    expect(financialYear(new Date("2027-03-31T18:31:00Z"))).toBe("2027-28"); // 00:01 IST on 1 April
  });

  it("invoice numbers are sequential and unique, even when payments arrive together", async () => {
    await withSellerGstin(MH, async () => {
      const u = await createUser();
      const orders = await Promise.all(Array.from({ length: 6 }, () => order(u.id)));
      await Promise.all(orders.map((o) => paid(o.id)));
      const numbers = (await db.order.findMany({ where: { id: { in: orders.map((o) => o.id) } }, select: { gstInvoiceNumber: true } })).map((o) => o.gstInvoiceNumber ?? "");
      expect(new Set(numbers).size).toBe(6);
      for (const n of numbers) expect(n).toMatch(/^INV\/\d{4}-\d{2}\/\d{6}$/);
      // No gaps: six consecutive numbers.
      const seq = numbers.map((n) => Number(n.slice(-6))).sort((a, b) => a - b);
      expect(seq.at(-1)! - seq[0]!).toBe(5);
      const first = await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } });
      expect(first.gstInvoiceDate).toBeInstanceOf(Date);
      await paid(orders[0]!.id); // paying again (or any later change, e.g. shipping) keeps the number and date
      await db.order.update({ where: { id: orders[0]!.id }, data: { status: "fulfilled" } });
      const again = await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } });
      expect([again.gstInvoiceNumber, again.gstInvoiceDate?.getTime()]).toEqual([first.gstInvoiceNumber, first.gstInvoiceDate?.getTime()]);
    });
  });

  it("no seller GSTIN: no tax invoice is issued", async () => {
    await withSellerGstin(undefined, async () => {
      const u = await createUser();
      const o = await order(u.id);
      await paid(o.id);
      expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).gstInvoiceNumber).toBeNull();
    });
  });

  it("the invoice is the owner's only, built from the order's snapshot, intra- vs inter-state", async () => {
    await withSellerGstin(MH, async () => {
      const u = await createUser();
      const o = await order(u.id, { lines: [{ gross: 11_800, bp: 1800 }, { gross: 10_500, bp: 500 }], shippingMinor: 5_900 });
      await paid(o.id);
      const owner = await getActor(new Headers({ cookie: await signIn(u.email) }));
      const inv = await gstInvoice(owner, o.id);
      expect(inv?.intra).toBe(true);
      expect(inv?.totals).toEqual({ taxable: 25_000, cgst: 1_600, sgst: 1_600, igst: 0, gross: 28_200 });
      expect(await gstInvoice(await getActor(new Headers({ cookie: await signIn((await createUser()).email) })), o.id)).toBeNull();
      expect(await gstInvoice({ kind: "anonymous" }, o.id)).toBeNull();
      // Changing today's product rate does not change an issued invoice.
      await db.product.updateMany({ data: { gstRateBp: 2800 } });
      expect((await gstInvoice(owner, o.id))?.totals.cgst).toBe(1_600);
      const ka = await order(u.id, { placeOfSupply: "29" });
      await paid(ka.id);
      const inter = await gstInvoice(owner, ka.id);
      expect(inter?.intra).toBe(false);
      expect(inter?.totals.igst).toBe(1_800);
    });
  });

  it("the GSTIN step stores only a valid GSTIN; place of supply follows it", async () => {
    expect(hooks.onOrderCreated).toBeDefined();
    const u = await createUser();
    const o = await order(u.id, { placeOfSupply: null });
    await db.$transaction((tx) => hooks.onOrderCreated!(tx, { orderId: o.id, stepData: { "gst-details": { gstin: KA } }, actor: { kind: "user", id: u.id, role: "customer", emailVerified: true, mfa: false, guest: false } }));
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toMatchObject({ placeOfSupply: "29", buyerGstin: KA });
    const { handler } = await import("@/server/checkout/gst-details");
    await expect(handler.handle({} as never, { gstin: "27AAPFU0939F1ZW" })).rejects.toThrow(/not valid/);
    expect(await handler.handle({} as never, { gstin: MH })).toEqual({ gstin: MH });
    expect(step).toBeDefined();
  });
});
