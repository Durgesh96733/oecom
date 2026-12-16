import { readdir } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { POST as upload } from "@/app/api/admin/products/[id]/files/route";
import { db } from "@/lib/db";
import { inspectUpload, MAX_UPLOAD_BYTES, storageRoot } from "@/modules/digital-goods/files";
import { createUser, params, signIn } from "../helpers";
import { digitalProduct, PDF, uploadReq } from "./digital-goods-fixtures";

/** U+202E RIGHT-TO-LEFT OVERRIDE, written as an escape so the source has no bidi characters. */
const RLO = "\u202E";

async function adminCookie(mfa = true) {
  const a = await createUser({ role: "admin" });
  const cookie = await signIn(a.email);
  if (mfa) await db.user.update({ where: { id: a.id }, data: { twoFactorEnabled: true } });
  return cookie;
}
const send = async (productId: string, file: { name: string; bytes: Uint8Array } | null, cookie?: string, extra?: Record<string, string>) =>
  upload(await uploadReq(productId, file, cookie, extra), params({ id: productId }));

describe("DIG-05 only admins with 2FA can upload, and uploads are audited", () => {
  it("anonymous 401, customer 403, admin without 2FA 403 — and nothing is stored", async () => {
    const p = await digitalProduct({ withFile: false });
    const f = { name: "a.pdf", bytes: PDF };
    expect((await send(p.id, f)).status).toBe(401);
    expect((await send(p.id, f, await signIn((await createUser()).email))).status).toBe(403);
    expect((await send(p.id, f, await adminCookie(false))).status).toBe(403);
    expect(await db.digitalAsset.count({ where: { productId: p.id } })).toBe(0);
  });

  it("an admin with 2FA uploads; the old file is replaced and the change is audited", async () => {
    const p = await digitalProduct();
    const before = await db.digitalAsset.findUniqueOrThrow({ where: { productId: p.id } });
    const res = await send(p.id, { name: "Chapter 1 (final).pdf", bytes: PDF }, await adminCookie());
    expect(res.status).toBe(200);
    const after = await db.digitalAsset.findUniqueOrThrow({ where: { productId: p.id } });
    expect(after.storageKey).not.toBe(before.storageKey);
    expect(after.storageKey).toMatch(/^[0-9a-f]{32}$/);
    expect(after.fileName).toBe("Chapter 1 final.pdf");
    expect(await readdir(storageRoot())).not.toContain(before.storageKey);
    expect(await db.auditLog.count({ where: { action: "module.digital-goods.file_uploaded", target: `product:${p.id}` } })).toBe(1);
  });

  it("refuses a cross-site upload (CSRF origin check)", async () => {
    const p = await digitalProduct();
    const r = await uploadReq(p.id, { name: "a.pdf", bytes: PDF }, await adminCookie());
    const headers = new Headers(r.headers);
    headers.set("origin", "https://evil.example");
    expect((await upload(new Request(r.url, { method: "POST", headers, body: await r.arrayBuffer() }), params({ id: p.id }))).status).toBe(403);
  });
});

describe("DIG-04 file type, size and name hardening", () => {
  it.each([
    ["HTML disguised as PDF", "invoice.pdf", Buffer.from("<html><script>alert(1)</script></html>")],
    ["SVG", "logo.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ["Windows executable", "setup.pdf", Buffer.from("MZ\x90\x00\x03\x00\x00\x00", "latin1")],
    ["PDF bytes with .html extension", "page.html", PDF],
    ["PDF bytes with double extension", "file.pdf.exe", PDF],
    ["no extension", "README", PDF],
  ])("refuses %s", async (_n, name, bytes) => {
    const p = await digitalProduct({ withFile: false });
    expect((await send(p.id, { name, bytes }, await adminCookie())).status).toBe(415);
    expect(await db.digitalAsset.count({ where: { productId: p.id } })).toBe(0);
  });

  it("refuses oversized uploads before reading them, and lying Content-Length", async () => {
    const p = await digitalProduct({ withFile: false });
    const cookie = await adminCookie();
    const big = await uploadReq(p.id, { name: "a.pdf", bytes: PDF }, cookie);
    const h = new Headers(big.headers);
    h.set("content-length", String(MAX_UPLOAD_BYTES + 1_000_000));
    expect((await upload(new Request(big.url, { method: "POST", headers: h, body: await big.arrayBuffer() }), params({ id: p.id }))).status).toBe(413);
    const lie = await uploadReq(p.id, { name: "a.pdf", bytes: PDF }, cookie);
    const h2 = new Headers(lie.headers);
    h2.set("content-length", "10");
    expect((await upload(new Request(lie.url, { method: "POST", headers: h2, body: await lie.arrayBuffer() }), params({ id: p.id }))).status).toBe(400);
    expect(await db.digitalAsset.count({ where: { productId: p.id } })).toBe(0);
    const real = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    real.set(PDF);
    expect((await send(p.id, { name: "huge.pdf", bytes: real }, cookie)).status).toBe(413);
  });

  it("refuses extra form fields, a missing file, JSON bodies and non-digital products", async () => {
    const cookie = await adminCookie();
    const p = await digitalProduct({ withFile: false });
    expect((await send(p.id, { name: "a.pdf", bytes: PDF }, cookie, { storageKey: "../../x" })).status).toBe(400);
    expect((await send(p.id, null, cookie, { other: "x" })).status).toBe(400);
    const physical = await db.product.create({ data: { slug: `phys-${p.id}`, kind: "physical", name: "Mug", priceMinor: 100, currency: "USD" } });
    expect((await send(physical.id, { name: "a.pdf", bytes: PDF }, cookie)).status).toBe(400);
    expect((await send("does-not-exist", { name: "a.pdf", bytes: PDF }, cookie)).status).toBe(404);
  });

  it("names cannot traverse paths or inject headers; storage path never uses them", () => {
    for (const evil of ["../../../etc/passwd.pdf", "..\\..\\win.ini.pdf", 'a"; filename=evil.html.pdf', "a\r\nSet-Cookie: x=1.pdf", `${RLO}fdp.exe.pdf`]) {
      const info = inspectUpload(evil, PDF);
      expect(info).not.toBeNull();
      expect(info?.fileName).toMatch(/^[A-Za-z0-9 ._-]+\.pdf$/);
      expect(info?.fileName).not.toContain("..");
    }
  });

  it("detects types by content and requires a matching extension", () => {
    expect(inspectUpload("a.zip", Buffer.from("PK\x03\x04rest", "latin1"))?.mime).toBe("application/zip");
    expect(inspectUpload("a.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.mime).toBe("image/png");
    expect(inspectUpload("a.jpg", PDF)).toBeNull();
    expect(inspectUpload("a.zip", PDF)).toBeNull();
  });
});
