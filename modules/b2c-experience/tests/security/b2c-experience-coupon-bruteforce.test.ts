import { describe, expect, it } from "vitest";
import { POST as createCoupon } from "@/app/api/admin/coupons/route";
import { db } from "@/lib/db";
import { generateCode, NOT_VALID } from "@/modules/b2c-experience/coupons";
import { createUser, freshIp, req, signIn } from "../helpers";
import { apply, coupon, shopper } from "./b2c-experience-fixtures";

const body = async (r: Response) => (await r.json()) as { error?: string; code?: string };

describe("B2C-02 promo codes cannot be guessed", () => {
  it("at most 5 attempts per minute per cart — the 6th is refused even with a valid code", async () => {
    const good = await coupon();
    const s = await shopper();
    for (let i = 0; i < 5; i++) expect((await apply(s.cookie, `WRONG${i}XX`, freshIp())).status).toBe(400);
    expect((await apply(s.cookie, good.code, freshIp())).status).toBe(429);
  });

  it("at most 5 attempts per minute per IP, across carts", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await apply((await shopper()).cookie, `NOPE${i}AB`, ip)).status).toBe(400);
    expect((await apply((await shopper()).cookie, (await coupon()).code, ip)).status).toBe(429);
  });

  it("unknown, inactive, expired, not-yet-started and used-up codes all get the same answer", async () => {
    const codes = [
      "DOESNOTEXIST",
      (await coupon({ active: false })).code,
      (await coupon({ endsAt: new Date(Date.now() - 1000) })).code,
      (await db.coupon.update({ where: { id: (await coupon()).id }, data: { startsAt: new Date(Date.now() + 86_400_000) } })).code,
      (await coupon({ maxUses: 1 }).then((c) => db.coupon.update({ where: { id: c.id }, data: { uses: 1 } }))).code,
      "bad code!",
    ];
    const answers = [];
    for (const code of codes) {
      const r = await apply((await shopper()).cookie, code);
      answers.push([r.status, await body(r)]);
    }
    for (const a of answers) expect(a).toEqual([400, { error: NOT_VALID, code: "coupon_invalid", requestId: expect.any(String) }]);
  });

  it("generated codes: 12 characters from a 32-letter alphabet (60 bits), no repeats", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2_000; i++) {
      const c = generateCode();
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
      seen.add(c);
    }
    expect(seen.size).toBe(2_000);
  });

  it("only the store admin with 2FA creates codes; creation is audited", async () => {
    const make = (cookie: string) => createCoupon(req("POST", "/api/admin/coupons", { body: { type: "percent", value: 15, maxUses: 1 }, cookie }));
    expect((await make(await signIn((await createUser()).email))).status).toBe(403);
    const admin = await createUser({ role: "admin" });
    const cookie = await signIn(admin.email);
    expect((await make(cookie)).status).toBe(403); // no 2FA yet
    await db.user.update({ where: { id: admin.id }, data: { twoFactorEnabled: true } });
    const r = await make(cookie);
    expect(r.status).toBe(200);
    const { id, code } = (await r.json()) as { id: string; code: string };
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    expect(await db.coupon.findUniqueOrThrow({ where: { id } })).toMatchObject({ type: "percent", value: 1500, maxUses: 1 });
    expect(await db.auditLog.count({ where: { action: "module.b2c-experience.coupon_created", target: `coupon:${id}` } })).toBe(1);
    for (const bad of [{ type: "percent", value: 101 }, { type: "fixed", value: 0 }, { type: "percent", value: 10, code: "a b" }, { type: "percent", value: 10, endsAt: new Date(Date.now() - 1000).toISOString() }]) {
      expect([400, 409]).toContain((await createCoupon(req("POST", "/api/admin/coupons", { body: bad, cookie }))).status);
    }
  });
});
