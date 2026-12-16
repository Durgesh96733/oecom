import { describe, expect, it } from "vitest";
import { POST as syncNow } from "@/app/api/admin/suppliers/sync/route";
import { db } from "@/lib/db";
import { checkResponse, checkUrl, guardedLookup, isBlockedAddress, safeGetJson } from "@/modules/dropshipping/net-guard";
import { runSync } from "@/modules/dropshipping/sync";
import { createUser, req, signIn } from "../helpers";

const lookupWith = (addresses: string[]) =>
  new Promise<{ err: unknown; out: unknown }>((resolve) =>
    guardedLookup((_h, _o, cb) => cb(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }))))("supplier.example", {}, (err: unknown, out: unknown) => resolve({ err, out })),
  );

describe("DRP-01 the supplier sync cannot be pointed at internal services", () => {
  it("blocks private, loopback, link-local, metadata, CGNAT, reserved and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
      "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:a9fe:a9fe", "64:ff9b::a9fe:a9fe", "2002:a9fe:a9fe::1", "ff02::1", "not-an-ip"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it("refuses non-https, credentials, literal internal IPs and internal host names before connecting", () => {
    for (const u of ["http://supplier.example/x", "https://user:pw@supplier.example/", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest/meta-data", "https://localhost/", "https://db.internal/", "file:///etc/passwd", "gopher://x"]) {
      expect(() => checkUrl(u), u).toThrow();
    }
    expect(checkUrl("https://supplier.example/feed").hostname).toBe("supplier.example");
  });

  it("checks every DNS answer at connect time (DNS rebinding: one bad address blocks the host)", async () => {
    expect((await lookupWith(["93.184.216.34"])).err).toBeNull();
    expect((await lookupWith(["93.184.216.34", "10.0.0.5"])).err).toMatchObject({ code: "EBLOCKED" });
    expect((await lookupWith(["169.254.169.254"])).err).toMatchObject({ code: "EBLOCKED" });
    expect((await lookupWith([])).err).toBeTruthy();
  });

  it("a real request to a host resolving to loopback is refused", async () => {
    await expect(safeGetJson("https://localhost/", {})).rejects.toThrow(/blocked/);
    await expect(safeGetJson("https://127.0.0.1:9/", {})).rejects.toThrow(/blocked/);
  });

  it("redirects are not followed; only JSON 200 answers are read", () => {
    for (const s of [301, 302, 307, 308]) expect(() => checkResponse(s, "application/json")).toThrow(/redirect/);
    expect(() => checkResponse(500, "application/json")).toThrow();
    expect(() => checkResponse(200, "text/html")).toThrow();
    expect(() => checkResponse(200, "application/json; charset=utf-8")).not.toThrow();
  });

  it("a refused fetch is recorded as a short generic error (no key, no response body)", async () => {
    const run = await runSync(async () => safeGetJson("https://169.254.169.254/latest", { authorization: "Bearer sk-secret-supplier" }));
    expect(run).toMatchObject({ status: "failed" });
    const row = await db.supplierSyncRun.findFirstOrThrow({ orderBy: { startedAt: "desc" } });
    expect(row.error).toMatch(/^Refused: /);
    expect(row.error).not.toContain("sk-secret");
  });

  it("'Sync now' is admin-only (with 2FA) and needs a configured supplier", async () => {
    const call = (cookie: string) => syncNow(req("POST", "/api/admin/suppliers/sync", { body: {}, cookie }));
    expect((await call(await signIn((await createUser()).email))).status).toBe(403);
    const admin = await createUser({ role: "admin" });
    const cookie = await signIn(admin.email);
    await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });
    const r = await call(cookie);
    expect(r.status).toBe(409);
    expect(((await r.json()) as { code: string }).code).toBe("not_configured");
  });
});
