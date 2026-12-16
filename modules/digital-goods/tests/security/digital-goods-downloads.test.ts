import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { signDownload } from "@/modules/digital-goods/tokens";
import { createUser, signIn } from "../helpers";
import { digitalProduct, download, paidGrant, PDF } from "./digital-goods-fixtures";

async function owner() {
  const u = await createUser();
  const p = await digitalProduct();
  const { grant, order } = await paidGrant(u.id, p.id);
  return { u, p, grant, order, cookie: await signIn(u.email) };
}

describe("DIG-01 download links are signed, expiring and bound to the buyer", () => {
  it("the owner downloads the file with safe headers", async () => {
    const { u, grant, cookie } = await owner();
    const res = await download(signDownload(grant.id, u.id), cookie);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="guide.pdf"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
  });

  it("anonymous callers get 401; another signed-in customer gets 404 even with a valid token", async () => {
    const { u, grant } = await owner();
    const token = signDownload(grant.id, u.id);
    expect((await download(token)).status).toBe(401);
    const other = await signIn((await createUser()).email);
    expect((await download(token, other)).status).toBe(404);
    expect((await db.downloadGrant.findUniqueOrThrow({ where: { id: grant.id } })).downloadsUsed).toBe(0);
  });

  it("a token for someone else's grant, signed for me, is refused (grant ownership is checked too)", async () => {
    const { grant } = await owner();
    const me = await createUser();
    expect((await download(signDownload(grant.id, me.id), await signIn(me.email))).status).toBe(404);
  });

  it("only the canonical encoding of a valid token is accepted (RT-28)", async () => {
    const { u, grant, cookie } = await owner();
    const good = signDownload(grant.id, u.id);
    const [p, s] = good.split(".") as [string, string];
    // The last base64url character of a 32-byte signature has 2 unused bits: these spellings decode
    // to the same bytes. Each must be refused, not just the canonical one accepted.
    const ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = ALPH.indexOf(s.at(-1) as string);
    const variants = [1, 2, 3].map((d) => `${p}.${s.slice(0, -1)}${ALPH[(last & ~3) | ((last + d) & 3)]}`);
    expect(variants.every((v) => Buffer.from(v.split(".")[1] as string, "base64url").equals(Buffer.from(s, "base64url")))).toBe(true);
    for (const v of variants) expect((await download(v, cookie)).status).toBe(404);
    expect((await download(good, cookie)).status).toBe(200);
  });

  it("tampered, truncated, forged and expired tokens are refused", async () => {
    const { u, grant, cookie } = await owner();
    const good = signDownload(grant.id, u.id);
    const [p, s] = good.split(".") as [string, string];
    const otherPayload = Buffer.from(`${grant.id}.${u.id}.${Math.floor(Date.now() / 1000) + 99_999}`).toString("base64url");
    for (const bad of [`${otherPayload}.${s}`, `${p}.${s.slice(0, -2)}${s.endsWith("AA") ? "QA" : "AA"}`, p, "x".repeat(30), `${p}.${"A".repeat(43)}`, "../../etc/passwd"]) {
      expect((await download(bad, cookie)).status).toBe(404);
    }
    const expired = signDownload(grant.id, u.id, Date.now() - 16 * 60_000);
    expect((await download(expired, cookie)).status).toBe(404);
  });
});

describe("DIG-02 download limits and refunds", () => {
  it("stops at the limit, and parallel requests cannot exceed it", async () => {
    const { u, grant, cookie } = await owner();
    await db.downloadGrant.update({ where: { id: grant.id }, data: { downloadLimit: 3 } });
    const token = signDownload(grant.id, u.id);
    const results = await Promise.all(Array.from({ length: 8 }, () => download(token, cookie)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(3);
    expect(statuses.filter((s) => s === 410)).toHaveLength(5);
    expect((await db.downloadGrant.findUniqueOrThrow({ where: { id: grant.id } })).downloadsUsed).toBe(3);
    for (const r of results) await r.body?.cancel();
  });

  it("a refunded or cancelled order no longer downloads", async () => {
    for (const status of ["refunded", "cancelled"]) {
      const { u, grant, order, cookie } = await owner();
      await db.order.update({ where: { id: order.id }, data: { status } });
      expect((await download(signDownload(grant.id, u.id), cookie)).status).toBe(404);
    }
  });

  it("HEAD requests (answered by the GET handler) do not use up downloads (RT-24)", async () => {
    const { u, grant, cookie } = await owner();
    const { GET } = await import("@/app/api/downloads/[token]/route");
    const token = signDownload(grant.id, u.id);
    for (let i = 0; i < 3; i++) {
      const res = await GET(new Request(`http://localhost:3000/api/downloads/${token}`, { method: "HEAD", headers: { cookie, "x-forwarded-for": "198.51.100.9" } }), { params: Promise.resolve({ token }) });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition")).toContain("attachment");
      expect(await res.text()).toBe("");
    }
    expect((await db.downloadGrant.findUniqueOrThrow({ where: { id: grant.id } })).downloadsUsed).toBe(0);
  });

  it("a missing file is a 404 and does not use up a download", async () => {
    const { u, p, grant, cookie } = await owner();
    await db.digitalAsset.update({ where: { productId: p.id }, data: { storageKey: "0".repeat(32) } });
    expect((await download(signDownload(grant.id, u.id), cookie)).status).toBe(404);
    expect((await db.downloadGrant.findUniqueOrThrow({ where: { id: grant.id } })).downloadsUsed).toBe(0);
  });
});
