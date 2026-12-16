import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { MAX_DIGITAL_QUANTITY } from "@/modules/digital-goods/hooks";
import { libraryFor } from "@/modules/digital-goods/library";
import { addToCart, createUser, req, signIn } from "../helpers";
import { digitalProduct, pay, pendingOrder } from "./digital-goods-fixtures";

describe("DIG-03 nothing is delivered before payment, and only once", () => {
  it("no grant exists for an unpaid order; the library is empty", async () => {
    const u = await createUser();
    const p = await digitalProduct();
    await pendingOrder(u.id, p.id);
    expect(await db.downloadGrant.count({ where: { userId: u.id } })).toBe(0);
    expect(await libraryFor(u.id)).toEqual([]);
  });

  it("payment creates exactly one grant; a replayed or second event creates no more", async () => {
    const u = await createUser();
    const p = await digitalProduct();
    const o = await pendingOrder(u.id, p.id);
    expect(await pay(o, `evt_a_${o.id}`)).toBe("applied");
    expect(await pay(o, `evt_a_${o.id}`)).toBe("duplicate");
    expect(await pay(o, `evt_b_${o.id}`)).toBe("rejected");
    expect(await db.downloadGrant.count({ where: { orderId: o.id } })).toBe(1);
  });

  it("concurrent payment deliveries create one grant", async () => {
    const u = await createUser();
    const p = await digitalProduct();
    const o = await pendingOrder(u.id, p.id);
    await Promise.all([1, 2, 3, 4].map((i) => pay(o, `evt_race_${i}_${o.id}`).catch(() => "error")));
    expect(await db.downloadGrant.count({ where: { orderId: o.id } })).toBe(1);
  });

  it("a payment that does not match the order creates no grant", async () => {
    const u = await createUser();
    const p = await digitalProduct();
    const o = await pendingOrder(u.id, p.id);
    expect(await pay({ ...o, totalMinor: 1 })).toBe("rejected");
    expect(await db.downloadGrant.count({ where: { orderId: o.id } })).toBe(0);
  });

  it("the library lists only the caller's own grants, with links bound to them", async () => {
    const a = await createUser();
    const b = await createUser();
    const p = await digitalProduct();
    for (const u of [a, b]) await pay(await pendingOrder(u.id, p.id));
    const lib = await libraryFor(a.id);
    expect(lib).toHaveLength(1);
    const grant = await db.downloadGrant.findFirstOrThrow({ where: { userId: a.id } });
    expect(lib[0]?.id).toBe(grant.id);
    const token = lib[0]?.href?.split("/").pop() ?? "";
    expect(Buffer.from(token.split(".")[0] ?? "", "base64url").toString()).toContain(a.id);
  });

  it("the data export includes the caller's downloads only", async () => {
    const u = await createUser();
    const other = await createUser();
    const p = await digitalProduct();
    await pay(await pendingOrder(u.id, p.id));
    await pay(await pendingOrder(other.id, p.id));
    const { POST } = await import("@/app/api/account/export/route");
    const res = await POST(req("POST", "/api/account/export", { body: {}, cookie: await signIn(u.email) }));
    const data = JSON.parse(await res.text()) as Record<string, { downloads?: unknown[] } | undefined>;
    expect(data["digital-goods"]?.downloads).toHaveLength(1);
  });

  it("account deletion removes the user's grants", async () => {
    const u = await createUser();
    const p = await digitalProduct();
    await pay(await pendingOrder(u.id, p.id));
    const hooks = (await import("@/modules/digital-goods/hooks")).default;
    await db.$transaction((tx) => hooks.onAccountDeleted!(tx, u.id));
    expect(await db.downloadGrant.count({ where: { userId: u.id } })).toBe(0);
  });
});

describe("DIG-07 quantity and file rules are enforced on the server", () => {
  it("a digital product without a file cannot be added to the cart", async () => {
    const p = await digitalProduct({ withFile: false });
    await expect(addToCart(p.id, 1)).rejects.toThrow(/400/);
  });

  it(`more than ${MAX_DIGITAL_QUANTITY} cop${MAX_DIGITAL_QUANTITY === 1 ? "y" : "ies"} cannot be added`, async () => {
    const p = await digitalProduct();
    await expect(addToCart(p.id, MAX_DIGITAL_QUANTITY + 1)).rejects.toThrow(/400/);
    expect(await addToCart(p.id, MAX_DIGITAL_QUANTITY)).toBeTruthy();
  });

  it("a file removed after the item was added is caught when the order is placed", async () => {
    const hooks = (await import("@/modules/digital-goods/hooks")).default;
    const u = await createUser();
    const p = await digitalProduct();
    const o = await pendingOrder(u.id, p.id);
    await db.digitalAsset.delete({ where: { productId: p.id } });
    await expect(db.$transaction((tx) => hooks.onOrderCreated!(tx, { orderId: o.id, stepData: {}, actor: { kind: "user", id: u.id, role: "customer", emailVerified: true, mfa: false, guest: false } }))).rejects.toThrow(/not available/);
  });
});
