import { describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { POST as cartPost } from "@/app/api/cart/route";
import { POST as exportPost } from "@/app/api/account/export/route";
import { POST as deletePost } from "@/app/api/account/delete/route";
import { POST as testPay } from "@/app/api/dev/test-payment/route";
import { db } from "@/lib/db";
import { assertCan, authorize, POLICY_RULES } from "@/lib/policy";
import { addToCart, completeSteps, createUser, placeOrderVia, product, req, signIn } from "../helpers";

const user = (id: string, role: "customer" | "admin" = "customer", mfa = false) => ({ kind: "user" as const, id, role, emailVerified: true, mfa, guest: false });

describe("CORE-04/05/12 central authorization", () => {
  it("denies unknown actions and malformed resources (deny by default)", () => {
    expect(authorize(user("a"), "nope:do" as never, { type: "admin" })).toBe(false);
    expect(authorize(user("a"), "order:read", { type: "account", id: "a" })).toBe(false);
    expect(Object.keys(POLICY_RULES).length).toBeGreaterThan(0);
  });

  it("orders: owner yes, other customer no (404), anonymous no (401)", () => {
    const res = { type: "order" as const, ownerId: "alice" };
    expect(authorize(user("alice"), "order:read", res)).toBe(true);
    expect(authorize(user("bob"), "order:read", res)).toBe(false);
    expect(() => assertCan(user("bob"), "order:read", res)).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => assertCan({ kind: "anonymous" }, "order:read", res)).toThrow(expect.objectContaining({ status: 401 }));
  });

  it("admin access needs the admin role AND two-factor authentication", () => {
    expect(authorize(user("a", "admin", false), "admin:access", { type: "admin" })).toBe(false);
    expect(authorize(user("a", "customer", true), "admin:access", { type: "admin" })).toBe(false);
    expect(authorize(user("a", "admin", true), "admin:access", { type: "admin" })).toBe(true);
  });

  it("IDOR: user B cannot act on user A's order", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const p = await product();
    const aliceCookie = await addToCart(p.id, 1, await signIn(alice.email));
    await completeSteps(aliceCookie);
    const { orderId } = (await (await placeOrderVia(aliceCookie)).json()) as { orderId: string };
    const res = await testPay(req("POST", "/api/dev/test-payment", { body: { orderId }, cookie: await signIn(bob.email) }));
    expect(res.status).toBe(404);
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("pending_payment");
  });

  it("IDOR: user B cannot use user A's cart token after it is bound to A", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const p = await product();
    const aliceCookie = await addToCart(p.id, 1, await signIn(alice.email));
    await completeSteps(aliceCookie);
    const cartCookie = aliceCookie.split("; ").find((c) => c.startsWith("cart=")) ?? "";
    const bobSession = await signIn(bob.email);
    const res = await placeOrderVia(`${bobSession}; ${cartCookie}`);
    expect([403, 404, 409]).toContain(res.status);
  });

  it("data export contains only the caller's own data", async () => {
    const alice = await createUser();
    const res = await exportPost(req("POST", "/api/account/export", { body: {}, cookie: await signIn(alice.email) }));
    const data = (await res.json()) as { user: { email: string }; orders: unknown[] };
    expect(res.status).toBe(200);
    expect(data.user.email).toBe(alice.email);
    expect(JSON.stringify(data)).not.toContain("password");
  });

  it("account deletion requires the exact confirmation and only deletes the caller", async () => {
    const alice = await createUser();
    const cookie = await signIn(alice.email);
    expect((await deletePost(req("POST", "/api/account/delete", { body: { confirm: "yes" }, cookie }))).status).toBe(400);
    expect((await deletePost(req("POST", "/api/account/delete", { body: { confirm: "DELETE MY ACCOUNT" }, cookie }))).status).toBe(200);
    expect(await db.user.findUnique({ where: { id: alice.id } })).toBeNull();
  });

  it("anonymous callers get 401 on customer routes", async () => {
    expect((await exportPost(req("POST", "/api/account/export", { body: {} }))).status).toBe(401);
  });

  it("mass assignment: role cannot be set at sign-up and unknown fields are rejected", async () => {
    const email = `mass-${crypto.randomUUID()}@example.test`;
    await authPost(req("POST", "/api/auth/sign-up/email", { body: { email, password: "correct-horse-battery-staple-42", name: "X", role: "admin" } }));
    const u = await db.user.findUnique({ where: { email } });
    expect(u?.role ?? "customer").toBe("customer");
    const p = await product();
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1, userId: "someone" } }))).status).toBe(400);
  });
});
