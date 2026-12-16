import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { STORE_CURRENCY } from "@/lib/store";
import { FeedItem, plainText } from "@/modules/dropshipping/feed";
import { runSync } from "@/modules/dropshipping/sync";

const [BIDI, NUL] = [String.fromCharCode(0x202e), String.fromCharCode(0)];

const item = (over: Record<string, unknown> = {}) => ({ sku: `X-${crypto.randomUUID().slice(0, 8)}`, title: "Lamp", description: "Nice.", costMinor: 1_000, currency: STORE_CURRENCY, stock: 5, shipMinDays: 5, shipMaxDays: 9, ...over });

describe("DRP-02 supplier text is stored and shown as plain text", () => {
  it("tags, scripts, control and bidi characters are removed; lengths capped", async () => {
    const sku = `XSS-${crypto.randomUUID().slice(0, 8)}`;
    await runSync(async () => [item({ sku, title: `<script>alert(1)</script>Lamp${BIDI}<img src=x onerror=alert(2)>`, description: `<b>Bright</b>${NUL} <a href="javascript:alert(3)">link</a>${"x".repeat(30_000).slice(0, 15_000)}` })]);
    const sp = await db.supplierProduct.findUniqueOrThrow({ where: { sku } });
    const p = await db.product.findUniqueOrThrow({ where: { id: sp.productId } });
    expect(p.name).not.toMatch(/[<>]/);
    expect(p.name).not.toContain(BIDI);
    expect(p.description).not.toMatch(/[<>]|javascript:alert\(3\)">/);
    expect(p.description).not.toContain(NUL);
    expect(p.description.length).toBeLessThanOrEqual(5_000);
    expect(p.active).toBe(false);
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement("p", null, p.name))).not.toMatch(/<script|<img/);
  });

  it("plainText(): idempotent and never leaves a tag opener behind", () => {
    for (const s of ["<<script>script>alert(1)<</script>/script>", "<img src=x onerror=alert(1)", "a < b > c", "<svg/onload=alert(1)>"]) {
      const once = plainText(s, 500);
      expect(once).not.toMatch(/<[a-z/!]/i);
      expect(plainText(once, 500)).toBe(once);
    }
  });

  it("malformed items are rejected one by one and counted; the rest are applied", async () => {
    const good = item();
    const bad = [
      item({ sku: "../etc" }), item({ costMinor: -5 }), item({ costMinor: 1.5 }), item({ stock: -1 }), item({ stock: 2.5 }),
      item({ currency: (STORE_CURRENCY as string) === "USD" ? "EUR" : "USD" }), item({ shipMinDays: 9, shipMaxDays: 2 }), item({ costMinor: 99_999_999_999 }),
      { ...item(), title: "" }, null, "string", item({ sku: good.sku }),
    ];
    const r = await runSync(async () => [good, ...bad]);
    expect(r).toMatchObject({ status: "ok", imported: 1, rejected: bad.length });
    expect(FeedItem.safeParse({ ...good, extra: "<script>" }).success).toBe(true); // unknown keys are dropped, not stored
  });

  it("non-list answers and oversized lists fail the run without changes", async () => {
    expect(await runSync(async () => ({ not: "a list" }))).toMatchObject({ status: "failed" });
    expect(await runSync(async () => Array.from({ length: 5_001 }, () => item()))).toMatchObject({ status: "failed" });
  });
});
