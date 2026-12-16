import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { GET as listGet, POST as createPost } from "@/app/api/account/addresses/route";
import { DELETE as addrDelete, GET as addrGet, PATCH as addrPatch } from "@/app/api/account/addresses/[id]/route";
import { db } from "@/lib/db";
import { createUser, params, req, signIn, step } from "../helpers";
import { ADDRESS, buyer, methods, physicalProduct } from "./physical-goods-fixtures";

/** U+202E RIGHT-TO-LEFT OVERRIDE, written as an escape so the source has no bidi characters. */
const RLO = "\u202E";

async function withAddress() {
  const u = await createUser();
  const cookie = await signIn(u.email);
  const res = await createPost(req("POST", "/api/account/addresses", { body: ADDRESS, cookie }));
  const { address } = (await res.json()) as { address: { id: string } };
  return { u, cookie, id: address.id };
}

describe("PHY-04 address IDOR", () => {
  it("another customer cannot read, edit or delete my address (404 each)", async () => {
    const alice = await withAddress();
    const bob = await signIn((await createUser()).email);
    const p = params({ id: alice.id });
    expect((await addrGet(req("GET", `/api/account/addresses/${alice.id}`, { cookie: bob }), p)).status).toBe(404);
    expect((await addrPatch(req("PATCH", `/api/account/addresses/${alice.id}`, { body: { ...ADDRESS, city: "Hacked" }, cookie: bob }), p)).status).toBe(404);
    expect((await addrDelete(req("DELETE", `/api/account/addresses/${alice.id}`, { cookie: bob }), p)).status).toBe(404);
    expect((await db.address.findUniqueOrThrow({ where: { id: alice.id } })).city).toBe("Springfield");
  });

  it("the list only contains my own addresses", async () => {
    const alice = await withAddress();
    await withAddress();
    const { addresses } = (await (await listGet(req("GET", "/api/account/addresses", { cookie: alice.cookie }))).json()) as { addresses: { id: string }[] };
    expect(addresses.map((a) => a.id)).toEqual([alice.id]);
  });

  it("another customer cannot ship to my saved address at checkout", async () => {
    await methods();
    const alice = await withAddress();
    const { product } = await physicalProduct();
    const { cookie } = await buyer(product.id);
    await step("cart-review", {}, cookie);
    await step("account", {}, cookie);
    expect([400, 404]).toContain((await step("shipping-address", { addressId: alice.id }, cookie)).status);
  });

  it("anonymous callers get 401", async () => {
    expect((await listGet(req("GET", "/api/account/addresses"))).status).toBe(401);
  });
});

describe("PHY-05 address input hygiene", () => {
  it("rejects unknown fields (mass assignment), oversized values and bad countries", async () => {
    const u = await createUser();
    const cookie = await signIn(u.email);
    const post = (body: unknown) => createPost(req("POST", "/api/account/addresses", { body, cookie }));
    expect((await post({ ...ADDRESS, userId: "someone-else" })).status).toBe(400);
    expect((await post({ ...ADDRESS, line1: "x".repeat(500) })).status).toBe(400);
    expect((await post({ ...ADDRESS, country: "ZZ" })).status).toBe(400);
  });

  it("caps saved addresses per account", async () => {
    const u = await createUser();
    await db.address.createMany({ data: Array.from({ length: 20 }, () => ({ ...ADDRESS, userId: u.id })) });
    const res = await createPost(req("POST", "/api/account/addresses", { body: ADDRESS, cookie: await signIn(u.email) }));
    expect(res.status).toBe(400);
  });

  it("control and bidi characters are stripped; markup is stored as text and rendered escaped", async () => {
    const u = await createUser();
    const cookie = await signIn(u.email);
    const res = await createPost(req("POST", "/api/account/addresses", { body: { ...ADDRESS, fullName: `Eve${RLO} <b>x</b>` }, cookie }));
    const { address } = (await res.json()) as { address: { fullName: string } };
    expect(address.fullName).toBe("Eve <b>x</b>");
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement("span", null, address.fullName))).toContain("&lt;b&gt;");
  });
});
