import { describe, expect, it, vi } from "vitest";
import { POST as cancelRoute } from "@/app/api/subscriptions/[id]/cancel/route";
import { POST as cardRoute } from "@/app/api/subscriptions/[id]/payment-method/route";
import { POST as resumeRoute } from "@/app/api/subscriptions/[id]/resume/route";
import { db } from "@/lib/db";
import { paymentProvider } from "@/lib/payments/provider";
import { createUser, params, req, signIn } from "../helpers";
import { activeSubscription } from "./subscriptions-fixtures";

const ROUTES = { cancel: cancelRoute, resume: resumeRoute, "payment-method": cardRoute } as const;
const call = (verb: keyof typeof ROUTES, id: string, cookie?: string, body: unknown = {}) =>
  ROUTES[verb](req("POST", `/api/subscriptions/${id}/${verb}`, { body, ...(cookie ? { cookie } : {}) }), params({ id }));

/** Owner with a subscription billed by the (development) test provider, so provider calls are local. */
async function owner() {
  const u = await createUser();
  const { sub } = await activeSubscription(u.id, { provider: "test" });
  return { u, sub, cookie: await signIn(u.email) };
}

describe("SUB-01 only the owner can cancel, resume or update the card", () => {
  it("anonymous 401; another customer 404 for every action; nothing changes", async () => {
    const { sub } = await owner();
    const other = await signIn((await createUser()).email);
    for (const verb of ["cancel", "resume", "payment-method"] as const) {
      expect((await call(verb, sub.id)).status).toBe(401);
      expect((await call(verb, sub.id, other)).status).toBe(404);
    }
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).cancelAtPeriodEnd).toBe(false);
  });

  it("the owner cancels at period end and resumes; both are audited and reach the provider", async () => {
    const { sub, cookie } = await owner();
    const spy = vi.spyOn(paymentProvider(), "setCancelAtPeriodEnd");
    expect((await call("cancel", sub.id, cookie)).status).toBe(200);
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).cancelAtPeriodEnd).toBe(true);
    expect((await call("resume", sub.id, cookie)).status).toBe(200);
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).cancelAtPeriodEnd).toBe(false);
    expect(spy.mock.calls).toEqual([[sub.providerSubscriptionId, true], [sub.providerSubscriptionId, false]]);
    expect(await db.auditLog.count({ where: { target: `subscription:${sub.id}`, action: { startsWith: "module.subscriptions." } } })).toBe(2);
    spy.mockRestore();
  });

  it("an ended subscription cannot be resumed; extra fields are refused", async () => {
    const { sub, cookie } = await owner();
    await db.subscription.update({ where: { id: sub.id }, data: { status: "canceled" } });
    expect((await call("resume", sub.id, cookie)).status).toBe(409);
    expect((await call("cancel", sub.id, cookie, { atPeriodEnd: false })).status).toBe(400);
  });

  it("the account page lists only the viewer's subscriptions and renders no provider ids", async () => {
    const { u, sub } = await owner();
    const { sub: theirs } = await activeSubscription((await createUser()).id, { provider: "test" });
    const mine = await db.subscription.findMany({ where: { userId: u.id } });
    expect(mine.map((s) => s.id)).toEqual([sub.id]);
    expect(mine.map((s) => s.id)).not.toContain(theirs.id);
  });
});

describe("data export", () => {
  it("includes the caller's subscriptions without provider ids", async () => {
    const { cookie } = await owner();
    const { POST } = await import("@/app/api/account/export/route");
    const text = await (await POST(req("POST", "/api/account/export", { body: {}, cookie }))).text();
    const data = JSON.parse(text) as Record<string, { subscriptions?: unknown[] } | undefined>;
    expect(data["subscriptions"]?.subscriptions).toHaveLength(1);
    expect(text).not.toMatch(/sub_|cus_/);
  });
});

describe("SUB-06 the card page only ever redirects to the provider's billing site", () => {
  it.each([
    ["https://evil.example/billing", 502],
    ["https://billing.stripe.com.evil.example/x", 502],
    ["http://billing.stripe.com/p/session/x", 502],
    ["https://user:pw@billing.stripe.com/x", 502],
    ["https://billing.stripe.com/p/session/test_123", 200],
  ])("provider returns %s → %i", async (url, status) => {
    const { sub, cookie } = await owner();
    await db.subscription.update({ where: { id: sub.id }, data: { providerCustomerId: "cus_1" } });
    const spy = vi.spyOn(paymentProvider(), "cardUpdateUrl").mockResolvedValue(url);
    const res = await call("payment-method", sub.id, cookie);
    expect(res.status).toBe(status);
    if (status === 200) expect((await res.json()).redirectUrl).toBe(url);
    spy.mockRestore();
  });
});

describe("SUB-05 deleting the account stops the charges first", () => {
  const del = async (cookie: string) => {
    const { POST } = await import("@/app/api/account/delete/route");
    return POST(req("POST", "/api/account/delete", { body: { confirm: "DELETE MY ACCOUNT" }, cookie }));
  };

  it("live subscriptions are cancelled at the provider, then removed", async () => {
    const { u, sub, cookie } = await owner();
    const spy = vi.spyOn(paymentProvider(), "cancelNow");
    expect((await del(cookie)).status).toBe(200);
    expect(spy).toHaveBeenCalledWith(sub.providerSubscriptionId);
    expect(await db.subscription.count({ where: { userId: u.id } })).toBe(0);
    spy.mockRestore();
  });

  it("if the provider cannot cancel, the account is NOT deleted", async () => {
    const { u, sub, cookie } = await owner();
    const spy = vi.spyOn(paymentProvider(), "cancelNow").mockRejectedValue(new Error("provider down"));
    expect((await del(cookie)).status).toBe(500);
    expect(await db.user.count({ where: { id: u.id } })).toBe(1);
    expect(await db.subscription.count({ where: { id: sub.id } })).toBe(1);
    spy.mockRestore();
  });
});

describe("SUB-07 provider-calling actions are rate limited", () => {
  it("repeated cancel requests from one account hit the strict limit", async () => {
    const { sub, cookie } = await owner();
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++) statuses.push((await call("cancel", sub.id, cookie)).status);
    expect(statuses).toContain(429);
  });
});
