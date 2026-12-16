import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { PATCH as moderate } from "@/app/api/admin/reviews/[id]/route";
import { POST as postReview } from "@/app/api/reviews/route";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/session";
import { STORE_CURRENCY } from "@/lib/store";
import { REVIEW_MODERATION } from "@/modules/b2c-experience/settings";
import { cleanText, publicName } from "@/modules/b2c-experience/text";
import { addToCart, createUser, params, product, req, signIn } from "../helpers";
import { guest } from "./b2c-experience-fixtures";

const [BIDI, NUL, ZWSP] = [String.fromCharCode(0x202e), String.fromCharCode(0), String.fromCharCode(0x200b)];

const ctx = vi.hoisted(() => ({ actor: { kind: "anonymous" } as Actor }));
vi.mock("@/lib/page", () => ({ pageContext: async () => ({ actor: ctx.actor, cartToken: null }) }));

const PAYLOAD = `<script>alert(1)</script><img src=x onerror=alert(2)>"'><svg onload=alert(3)>`;

/** A verified customer who bought `productId` (a paid order line). */
async function buyer(productId: string, name = "Asha Rao") {
  const u = await createUser();
  await db.user.update({ where: { id: u.id }, data: { name } });
  await db.order.create({ data: { number: `ORD-${crypto.randomUUID().slice(0, 8)}`, userId: u.id, status: "paid", currency: STORE_CURRENCY, subtotalMinor: 100, taxMinor: 0, shippingMinor: 0, totalMinor: 100, idempotencyKey: crypto.randomUUID(), paymentProvider: "test", expiresAt: new Date(), lines: { create: [{ productId, nameSnapshot: "x", unitPriceMinor: 100, quantity: 1, lineTotalMinor: 100 }] } } });
  return { u, cookie: await signIn(u.email) };
}
const review = (cookie: string, productId: string, over: Record<string, unknown> = {}) => postReview(req("POST", "/api/reviews", { body: { productId, rating: 5, title: "Great", body: "Lovely.", ...over }, cookie }));

describe("B2C-03 reviews: verified buyers only, stored and shown as plain text", () => {
  it("only customers with a paid order for the product; one review each; guests and non-buyers refused", async () => {
    const p = await product({ kind: "physical" });
    expect((await review(await signIn((await createUser()).email), p.id)).status).toBe(403);
    const unverified = await createUser();
    const uc = await signIn(unverified.email);
    await db.user.update({ where: { id: unverified.id }, data: { emailVerified: false } });
    expect((await review(uc, p.id)).status).toBe(403);
    const b = await buyer(p.id);
    expect((await review(b.cookie, p.id)).status).toBe(200);
    expect((await review(b.cookie, p.id)).status).toBe(409);
    const g = await guest(await addToCart(p.id, 1));
    if (g.res.ok) expect((await review(g.cookie, p.id)).status).toBe(403);
    // rating bounds and unknown fields
    for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { status: "published" }, { author: "Admin" }]) expect((await review(b.cookie, p.id, bad)).status).toBe(400);
  });

  it("script payloads are stored as text and rendered escaped; control and bidi characters are removed", async () => {
    const p = await product({ kind: "physical" });
    const b = await buyer(p.id, "<b>Mallory</b> Evil");
    const r = await review(b.cookie, p.id, { title: `Nice${BIDI}txt.exe${PAYLOAD}`, body: `Line${NUL}one\r\n\r\n\r\n\r\n${PAYLOAD}${ZWSP}` });
    expect(r.status).toBe(200);
    const row = await db.review.findFirstOrThrow({ where: { productId: p.id } });
    for (const c of [BIDI, NUL, ZWSP]) expect(row.title).not.toContain(c);
    for (const c of [NUL, ZWSP, "\r"]) expect(row.body).not.toContain(c);
    expect(row.body).not.toMatch(/\n{3,}/);
    expect(row.status).toBe(REVIEW_MODERATION === "pre" ? "pending" : "published");
    await db.review.update({ where: { id: row.id }, data: { status: "published" } });

    ctx.actor = { kind: "anonymous" };
    const { default: Reviews } = await import("@/components/slots/Reviews");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(createElement("div", null, await Reviews({ product: { id: p.id } })));
    expect(html).not.toMatch(/<script|<img|<svg|<[^>]*\son(error|load)=/i);
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("Mallory</b>");
    expect(html).not.toContain("@example.test");
  });

  it("public name: first name and initial, never an e-mail; cleanText caps length", () => {
    expect(publicName("Asha Rao")).toBe("Asha R.");
    expect(publicName("someone@example.com")).toBe("Customer");
    expect(publicName("  ")).toBe("Customer");
    expect(cleanText("a".repeat(5_000), 2_000)).toHaveLength(2_000);
  });

  it("pending reviews are not shown; only the store admin with 2FA moderates (audited)", async () => {
    const p = await product({ kind: "physical" });
    const b = await buyer(p.id);
    const id = ((await (await review(b.cookie, p.id, { body: "pending one" })).json()) as { id: string }).id;
    await db.review.update({ where: { id }, data: { status: "pending" } });
    ctx.actor = { kind: "anonymous" };
    const { default: Reviews } = await import("@/components/slots/Reviews");
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement("div", null, await Reviews({ product: { id: p.id } })))).not.toContain("pending one");
    const mod = (cookie: string) => moderate(req("PATCH", `/api/admin/reviews/${id}`, { body: { status: "published" }, cookie }), params({ id }));
    expect((await mod(b.cookie)).status).toBe(403);
    const admin = await createUser({ role: "admin" });
    const ac = await signIn(admin.email);
    expect((await mod(ac)).status).toBe(403);
    await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });
    expect((await mod(ac)).status).toBe(200);
    expect(await db.auditLog.count({ where: { action: "module.b2c-experience.review_moderated", target: `review:${id}` } })).toBe(1);
  });
});
