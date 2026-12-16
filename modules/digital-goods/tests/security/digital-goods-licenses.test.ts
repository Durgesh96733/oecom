import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { createUser, req } from "../helpers";
import { digitalProduct, pay, pendingOrder } from "./digital-goods-fixtures";

// This file runs with license keys switched on, whatever the store owner chose.
vi.mock("@/generated/settings", async (orig) => ({ SETTINGS: { ...((await orig()) as { SETTINGS: Record<string, unknown> }).SETTINGS, licenseKeys: true } }));

const { KEY_RE, generateLicenseKey, decryptLicenseKey } = await import("@/modules/digital-goods/licenses");
const { POST: validate } = await import("@/app/api/licenses/validate/route");
const check = (key: unknown, ip?: string) => validate(req("POST", "/api/licenses/validate", { body: { key }, ...(ip ? { ip } : {}) }));

async function paidWithKeys(quantity: number) {
  const u = await createUser();
  const p = await digitalProduct();
  const o = await pendingOrder(u.id, p.id, quantity);
  expect(await pay(o)).toBe("applied");
  const keys = await db.licenseKey.findMany({ where: { grant: { orderId: o.id } } });
  return { u, o, keys, plain: keys.map((k) => decryptLicenseKey(k.keyCiphertext) ?? "") };
}

describe("DIG-06 license keys", () => {
  it("one key per unit, well-formed, unique, and never stored in plaintext", async () => {
    const { keys, plain } = await paidWithKeys(3);
    expect(keys).toHaveLength(3);
    expect(new Set(plain).size).toBe(3);
    for (const [i, k] of keys.entries()) {
      expect(plain[i]).toMatch(KEY_RE);
      expect(JSON.stringify(k)).not.toContain(plain[i]);
      expect(JSON.stringify(k)).not.toContain(plain[i]?.replace(/-/g, ""));
    }
  });

  it("generation is random: 2,000 keys, no duplicates, every symbol used", () => {
    const all = Array.from({ length: 2_000 }, generateLicenseKey);
    expect(new Set(all).size).toBe(2_000);
    expect(new Set(all.join("").replace(/-/g, "")).size).toBe(32);
  });

  it("a tampered ciphertext does not decrypt (authenticated encryption)", async () => {
    const { keys } = await paidWithKeys(1);
    const c = keys[0]?.keyCiphertext ?? "";
    // Change one character well inside the last (ciphertext/tag) part: the final base64 character can
    // carry only padding bits, so changing it may not change any byte (this test was flaky before).
    const parts = c.split(".");
    const last = parts.at(-1) ?? "";
    const i = Math.floor(last.length / 2);
    for (const ch of ["A", "B"]) {
      const flipped = [...parts.slice(0, -1), last.slice(0, i) + (last[i] === ch ? (ch === "A" ? "C" : "D") : ch) + last.slice(i + 1)].join(".");
      expect(decryptLicenseKey(flipped)).toBeNull();
    }
    expect(decryptLicenseKey("v1.x.y")).toBeNull();
    // a truncated authentication tag is refused (no 4-byte tags)
    const [v, iv, tag, ct] = c.split(".");
    expect(decryptLicenseKey([v, iv, Buffer.from(tag ?? "", "base64url").subarray(0, 4).toString("base64url"), ct].join("."))).toBeNull();
  });

  it("validation answers only { valid }, accepts formatting variations, and rejects revoked/refunded", async () => {
    const { o, keys, plain } = await paidWithKeys(1);
    const key = plain[0] ?? "";
    const res = await check(key.toLowerCase().replace(/-/g, "- "));
    expect(await res.json()).toEqual({ valid: true });
    expect((await (await check("AAAAA-AAAAA-AAAAA-AAAAA-AAAAA")).json())).toEqual({ valid: false });
    expect((await (await check("not a key")).json())).toEqual({ valid: false });
    await db.order.update({ where: { id: o.id }, data: { status: "refunded" } });
    expect(await (await check(key)).json()).toEqual({ valid: false });
    await db.order.update({ where: { id: o.id }, data: { status: "paid" } });
    await db.licenseKey.update({ where: { id: keys[0]?.id ?? "" }, data: { status: "revoked" } });
    expect(await (await check(key)).json()).toEqual({ valid: false });
  });

  it("strict input: unknown fields, wrong types and huge values are refused", async () => {
    expect((await validate(req("POST", "/api/licenses/validate", { body: { key: "A", extra: 1 } }))).status).toBe(400);
    expect((await check(123)).status).toBe(400);
    expect((await check("A".repeat(65))).status).toBe(400);
  });

  it("guessing is rate limited per client", async () => {
    const ip = "203.0.113.77";
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++) statuses.push((await check(`GUESS-${i}`, ip)).status);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  });

  it("replayed payment does not issue extra keys", async () => {
    const { o } = await paidWithKeys(2);
    expect(await pay(o)).not.toBe("applied");
    expect(await db.licenseKey.count({ where: { grant: { orderId: o.id } } })).toBe(2);
  });
});
