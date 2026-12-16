import { describe, expect, it, vi } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as exportData } from "@/app/api/account/export/route";
import { POST as testPay } from "@/app/api/dev/test-payment/route";
import { db } from "@/lib/db";
import { sendMail } from "@/lib/email";
import { getActor } from "@/lib/session";
import { STORE_CURRENCY } from "@/lib/store";
import { guestOrderToken, verifyGuestOrderToken } from "@/modules/b2c-experience/guest-link";
import { GUEST_CHECKOUT } from "@/modules/b2c-experience/settings";
import { addToCart, completeAllSteps, cookiesFrom, createUser, joinCookies, placeOrderWith, product, req, signIn, step } from "../helpers";
import { guest } from "./b2c-experience-fixtures";

const physical = () => product({ kind: "physical", currency: STORE_CURRENCY, stock: 5, priceMinor: 2_500 });

describe.skipIf(!GUEST_CHECKOUT)("B2C-05 guest checkout", () => {
  it("Better Auth's own anonymous endpoints are closed", async () => {
    for (const path of ["/api/auth/sign-in/anonymous", "/api/auth/delete-anonymous-user", "/api/auth/sign-in/anonymous/"]) {
      expect((await authPost(req("POST", path, { body: {} }))).status).toBe(404);
    }
    expect(await db.user.count({ where: { isAnonymous: true, guestEmail: null } })).toBe(0);
  });

  it("a guest account is created only for a visitor with a physical-only cart", async () => {
    expect((await guest("")).res.status).toBe(409); // no cart
    const digital = await product({ kind: "core-test" });
    expect((await guest(await addToCart(digital.id, 1))).res.status).toBe(403);
    const mixed = await addToCart((await physical()).id, 1, await addToCart(digital.id, 1));
    expect((await guest(mixed)).res.status).toBe(403);
    const signedIn = await addToCart((await physical()).id, 1, await signIn((await createUser()).email));
    expect((await guest(signedIn)).res.status).toBe(409);

    const g = await guest(await addToCart((await physical()).id, 1), "Someone@Example.test");
    expect(g.res.status).toBe(200);
    const actor = await getActor(new Headers({ cookie: g.cookie }));
    expect(actor).toMatchObject({ kind: "user", guest: true, emailVerified: false, role: "customer" });
    const row = await db.user.findUniqueOrThrow({ where: { id: (actor as { id: string }).id } });
    expect(row.email).toMatch(/@guest\.invalid$/);
    expect(row.guestEmail).toBe("someone@example.test");
    expect((await guest(g.cookie)).res.status).toBe(409); // already a guest
  });

  it("guests can check out and pay, but every other signed-in route refuses them", async () => {
    const p = await physical();
    const g = await guest(await addToCart(p.id, 2));
    await completeAllSteps(g.cookie, { currency: STORE_CURRENCY });
    const placed = await placeOrderWith(g.cookie);
    expect(placed.status).toBe(200);
    const { orderId } = (await placed.json()) as { orderId: string };
    expect((await testPay(req("POST", "/api/dev/test-payment", { body: { orderId }, cookie: g.cookie }))).status).toBe(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("paid");
    expect((await exportData(req("POST", "/api/account/export", { body: {}, cookie: g.cookie }))).status).toBe(403);
    // even if the row were made an admin, a guest is never treated as one
    const id = (await db.order.findUniqueOrThrow({ where: { id: orderId } })).userId!;
    await db.user.update({ where: { id }, data: { role: "admin", emailVerified: true, twoFactorEnabled: true } });
    expect(await getActor(new Headers({ cookie: g.cookie }))).toMatchObject({ role: "customer", emailVerified: false, guest: true });
  });

  it("a digital item added after starting as a guest blocks the account step", async () => {
    const g = await guest(await addToCart((await physical()).id, 1));
    const withDigital = await addToCart((await product({ kind: "core-test", currency: STORE_CURRENCY })).id, 1, g.cookie);
    expect((await step("cart-review", {}, withDigital)).status).toBe(200);
    const r = await step("account", {}, withDigital);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { code: string }).code).toBe("guest_not_allowed");
  });

  it("someone signing in on the same browser gets the cart without the guest's details, and never the guest's orders", async () => {
    const cartCookie = await addToCart((await physical()).id, 1);
    const g = await guest(cartCookie);
    await completeAllSteps(g.cookie, { currency: STORE_CURRENCY });
    const { orderId } = (await (await placeOrderWith(g.cookie)).json()) as { orderId: string };
    expect((await testPay(req("POST", "/api/dev/test-payment", { body: { orderId }, cookie: g.cookie }))).status).toBe(200);
    const guestId = (await db.order.findUniqueOrThrow({ where: { id: orderId } })).userId!;
    // The guest starts another purchase in the same cart and enters an address…
    await addToCart((await physical()).id, 1, g.cookie);
    await completeAllSteps(g.cookie, { currency: STORE_CURRENCY });
    // …then someone else signs in on that browser (same cart cookie, new session).
    const other = await createUser();
    const theirs = joinCookies(cartCookie, await signIn(other.email));
    expect((await step("cart-review", {}, theirs)).status).toBe(200);
    expect((await step("account", {}, theirs)).status).toBe(200);
    const cart = await db.cart.findFirstOrThrow({ where: { userId: other.id } });
    const progress = await db.checkoutSession.findUniqueOrThrow({ where: { cartId: cart.id } });
    expect(JSON.parse(progress.data)).not.toHaveProperty("shipping-address");
    expect(await db.order.count({ where: { userId: other.id } })).toBe(0);
    expect(await db.order.count({ where: { userId: guestId } })).toBe(1);
  });

  it("signed order links: only the right order, untampered and unexpired", async () => {
    const t = guestOrderToken("order123abc");
    expect(verifyGuestOrderToken("order123abc", t)).toBe(true);
    expect(verifyGuestOrderToken("order123abd", t)).toBe(false);
    const [exp, mac] = t.split(".");
    expect(verifyGuestOrderToken("order123abc", `${Number(exp) + 1}.${mac}`)).toBe(false);
    const other = (ch: string) => (ch === "A" ? "B" : "A");
    expect(verifyGuestOrderToken("order123abc", `${exp}.${mac!.slice(0, -1)}${other(mac!.slice(-1))}`)).toBe(false);
    expect(verifyGuestOrderToken("order123abc", `${exp}.${mac!.slice(0, 10)}${other(mac![10]!)}${mac!.slice(11)}`)).toBe(false);
    expect(verifyGuestOrderToken("order123abc", `${exp}.${mac!.slice(0, 20)}`)).toBe(false);
    expect(verifyGuestOrderToken("order123abc", guestOrderToken("order123abc", Date.now() - 31 * 86_400_000))).toBe(false);
    const { default: Page } = await import("@/app/order-status/[id]/page");
    await expect(Page({ params: Promise.resolve({ id: "order123abc" }), searchParams: Promise.resolve({ t: "1.x" }) })).rejects.toThrow();
  });

  it("nothing is ever e-mailed to a placeholder (.invalid) address", async () => {
    const spy = vi.spyOn(console, "log");
    await sendMail({ to: "guest-x@guest.invalid", subject: "s", text: "t" });
    expect(spy.mock.calls.some((c) => String(c[0]).includes("guest.invalid"))).toBe(false);
    spy.mockRestore();
  });

  it("cookie helper sanity: the guest route sets a session cookie", async () => {
    const g = await guest(await addToCart((await physical()).id, 1));
    expect(cookiesFrom(g.res)).toMatch(/session_token=/);
  });
});
