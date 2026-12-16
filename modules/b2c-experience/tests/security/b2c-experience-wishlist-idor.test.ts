import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { POST as add } from "@/app/api/wishlist/route";
import { DELETE as remove } from "@/app/api/wishlist/[id]/route";
import { db } from "@/lib/db";
import type { Actor } from "@/lib/session";
import { addToCart, createUser, params, product, req, signIn } from "../helpers";
import { guest } from "./b2c-experience-fixtures";

const ctx = vi.hoisted(() => ({ actor: { kind: "anonymous" } as Actor }));
vi.mock("@/lib/page", () => ({ pageContext: async () => ({ actor: ctx.actor, cartToken: null }) }));

const addItem = (cookie: string, productId: string) => add(req("POST", "/api/wishlist", { body: { productId }, cookie }));
const del = (cookie: string, id: string) => remove(req("DELETE", `/api/wishlist/${id}`, { cookie }), params({ id }));

describe("B2C-04 wishlists are private to their owner", () => {
  it("another customer can neither delete nor see my items; my own delete works", async () => {
    const [a, b] = [await createUser(), await createUser()];
    const [ca, cb] = [await signIn(a.email), await signIn(b.email)];
    const p = await product({ name: "Secret gift" });
    const id = ((await (await addItem(ca, p.id)).json()) as { id: string }).id;
    expect((await del(cb, id)).status).toBe(404);
    expect(await db.wishlistItem.count({ where: { id } })).toBe(1);

    ctx.actor = { kind: "user", id: b.id, role: "customer", emailVerified: true, mfa: false, guest: false };
    const { default: AccountWishlist } = await import("@/components/slots/AccountWishlist");
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement("div", null, await AccountWishlist()))).not.toContain("Secret gift");

    expect((await del(ca, id)).status).toBe(200);
    expect(await db.wishlistItem.count({ where: { id } })).toBe(0);
  });

  it("anonymous visitors and guests are refused; unknown or inactive products are not found; adding twice is harmless", async () => {
    const p = await product({ kind: "physical" });
    expect((await addItem("", p.id)).status).toBe(401);
    const g = await guest(await addToCart(p.id, 1));
    if (g.res.ok) expect((await addItem(g.cookie, p.id)).status).toBe(403);
    const c = await signIn((await createUser()).email);
    expect((await addItem(c, "does-not-exist")).status).toBe(404);
    expect((await addItem(c, (await product({ active: false })).id)).status).toBe(404);
    const first = (await (await addItem(c, p.id)).json()) as { id: string };
    const second = (await (await addItem(c, p.id)).json()) as { id: string };
    expect(second.id).toBe(first.id);
    expect((await addItem(c, p.id)).status).toBe(200);
  });
});
