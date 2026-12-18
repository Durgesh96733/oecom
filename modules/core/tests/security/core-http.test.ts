import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { GET as cartGet, POST as cartPost } from "@/app/api/cart/route";
import { POST as stepPost } from "@/app/api/checkout/step/[step]/route";
import ProductGrid from "@/components/slots/ProductGrid";
import { withRoute } from "@/lib/http/route";
import { safeRedirect } from "@/lib/http/security";
import { redact } from "@/lib/log";
import { proxy } from "@/proxy";
import config from "../../next.config";
import { params, product, req } from "../helpers";

describe("CORE-08 CSRF", () => {
  it("refuses state-changing requests from another origin, or with no origin at all", async () => {
    const p = await product();
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1 }, origin: "https://evil.example" }))).status).toBe(403);
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1 }, origin: null }))).status).toBe(403);
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1 }, origin: null, headers: { referer: "http://localhost:3000/products" } }))).status).toBe(200);
    expect((await cartPost(req("POST", "/api/cart", { body: { productId: p.id, quantity: 1 } }))).status).toBe(200);
  });

  it("GET requests are allowed without an origin", async () => {
    expect((await cartGet(req("GET", "/api/cart", { origin: null }))).status).toBe(200);
  });
});

describe("CORE-10 open redirects", () => {
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "\\\\evil", "javascript:alert(1)", "/ok\n/evil", "http:/evil", "", "x".repeat(600)])("rejects %j", (t) => {
    expect(safeRedirect(t, "/home")).toBe("/home");
  });
  it.each([["/account", "/account"], ["/checkout?step=2", "/checkout?step=2"], ["/a/../b", "/b"]])("keeps same-origin path %j", (t, want) => {
    expect(safeRedirect(t)).toBe(want);
  });
});

describe("CORE-09 output encoding and security headers", () => {
  it("product text is escaped, never interpreted as HTML", () => {
    const html = renderToStaticMarkup(createElement(ProductGrid, { products: [{ slug: "x", name: '<img src=x onerror="alert(1)">', priceMinor: 100, currency: "USD", imageUrl: null }] }));
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });

  it("every page gets a nonce-based CSP without unsafe-inline scripts", () => {
    const a = proxy(new NextRequest("http://localhost:3000/"));
    const b = proxy(new NextRequest("http://localhost:3000/"));
    const csp = a.headers.get("content-security-policy") ?? "";
    const scriptSrc = csp.split(";").find((d) => d.trim().startsWith("script-src")) ?? "";
    expect(scriptSrc.trim()).toMatch(/^script-src 'self' 'nonce-[A-Za-z0-9+/=]{20,}'$/);
    // No 'strict-dynamic' (lets nonced scripts load any origin), no wildcards, no unsafe-inline.
    for (const bad of ["strict-dynamic", "unsafe-inline", "*", "http:", "https:"]) expect(scriptSrc).not.toContain(bad);
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "default-src 'self'"]) expect(csp).toContain(d);
    expect(csp).not.toBe(b.headers.get("content-security-policy"));
  });

  it("API responses get a no-HTML policy with sandbox, which a route cannot override (RT-23)", () => {
    for (const path of ["/api/cart", "/api/downloads/x", "/api/auth/sign-in/email"]) {
      const csp = proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("content-security-policy") ?? "";
      for (const d of ["default-src 'none'", "frame-ancestors 'none'", "sandbox"]) expect(csp).toContain(d);
      expect(csp).not.toContain("script-src");
    }
    expect(proxy(new NextRequest("http://localhost:3000/apis-page")).headers.get("content-security-policy")).toContain("nonce-");
  });

  it("static security headers are configured for every path", async () => {
    const rules = (await config.headers?.()) ?? [];
    const all = rules.find((r) => r.source === "/:path*")?.headers.map((h) => h.key.toLowerCase()) ?? [];
    for (const h of ["x-content-type-options", "referrer-policy", "x-frame-options", "permissions-policy"]) expect(all).toContain(h);
    expect(config.poweredByHeader).toBe(false);
  });
});

describe("CORE-15/16 input limits, generic errors, rate limits, log redaction", () => {
  it("malformed JSON, prototype keys and wrong content types get generic 4xx answers", async () => {
    const p = await product();
    const bad = await cartPost(req("POST", "/api/cart", { raw: "{not json" }));
    expect(bad.status).toBe(400);
    const proto = await cartPost(req("POST", "/api/cart", { raw: `{"productId":"${p.id}","quantity":1,"__proto__":{"admin":true}}` }));
    expect(proto.status).toBe(400);
    expect(({} as Record<string, unknown>)["admin"]).toBeUndefined();
    expect((await cartPost(req("POST", "/api/cart", { raw: "a=1", headers: { "content-type": "application/x-www-form-urlencoded" } }))).status).toBe(415);
  });

  it("oversized bodies are refused before parsing", async () => {
    const res = await cartPost(req("POST", "/api/cart", { raw: JSON.stringify({ productId: "x".repeat(70_000), quantity: 1 }) }));
    expect(res.status).toBe(413);
  });

  it("internal errors never leak details", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handler = withRoute({ access: "public", rateLimit: "standard" }, async () => {
      throw new Error("SELECT * FROM user WHERE secret='hunter2' at /srv/app/src/lib/db.ts:42");
    });
    const res = await handler(req("GET", "/api/x"));
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toMatch(/SELECT|hunter2|\/srv|db\.ts|at /);
    expect(JSON.parse(text)).toMatchObject({ error: "Something went wrong.", code: "internal" });
    spy.mockRestore();
  });

  it("strict endpoints are rate limited per client", async () => {
    const ip = "203.0.113.77";
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await stepPost(req("POST", "/api/checkout/step/cart-review", { body: {}, ip }), params({ step: "cart-review" }))).status);
    expect(statuses.slice(0, 10)).not.toContain(429);
    expect(statuses[10]).toBe(429);
  });

  it("logs never contain e-mails, tokens or secrets", () => {
    const out = JSON.stringify(redact({ email: "a@b.com", password: "pw", note: "contact jane@example.com with Bearer abc.def and sk_live_0123456789abcdef", nested: { authorization: "x", cookie: "y", shippingMinor: 5 } }));
    expect(out).not.toMatch(/a@b\.com|jane@example\.com|abc\.def|sk_live_0123456789abcdef|"pw"/);
    expect(out).toContain('"shippingMinor":5');
  });
});
