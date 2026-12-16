#!/usr/bin/env node
/**
 * DAST probe: black-box checks against a RUNNING generated store, with no credentials. It complements
 * ZAP and Nuclei (generic scanners) with checks specific to this app's security design: headers,
 * CSRF, request parsing, blocked endpoints, rate limits, leaked files and open redirects.
 *
 *   node scripts/dast-probe.mjs http://localhost:3000
 *
 * Exit code 1 if any check fails. Read-only, apart from a few requests that the store must refuse.
 */
/** Runs every check against `base` and returns the results. */
export async function probe(base) {
  const BASE = base.replace(/\/+$/, "");
  const results = [];
  const check = (name, ok, detail = "") => results.push({ name, ok: Boolean(ok), detail });
  const req = (path, init = {}) => fetch(`${BASE}${path}`, { redirect: "manual", ...init });
  const json = (body, origin = BASE) => ({ method: "POST", headers: { "content-type": "application/json", ...(origin ? { origin } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const noStack = (text) => !/\bat [\w.<>]+ \(|node_modules|\/src\/|prisma\.\w+\(|Error: [A-Z]\w+Error/.test(text);

  // 1. Security headers on HTML
  {
    const r = await req("/");
    const h = (n) => r.headers.get(n) ?? "";
    const csp = h("content-security-policy");
    check("home page loads", r.status === 200, `status ${r.status}`);
    check("CSP: scripts need a nonce", /script-src[^;]*'nonce-/.test(csp) && !/script-src[^;]*'unsafe-inline'/.test(csp), csp.slice(0, 120));
    check("CSP: no unsafe-eval in production", !/'unsafe-eval'/.test(csp) || process.env.DAST_DEV === "1", "");
    check("CSP: frame-ancestors 'none'", /frame-ancestors 'none'/.test(csp));
    check("CSP: object-src 'none' and base-uri restricted", /object-src 'none'/.test(csp) && /base-uri '(self|none)'/.test(csp));
    check("X-Content-Type-Options: nosniff", h("x-content-type-options") === "nosniff");
    check("Referrer-Policy set", /strict-origin|no-referrer/.test(h("referrer-policy")), h("referrer-policy"));
    check("Permissions-Policy set", h("permissions-policy").length > 0);
    check("no X-Powered-By", !r.headers.has("x-powered-by"));
    const nonces = [...new Set([...(await r.text()).matchAll(/nonce="([^"]+)"/g)].map((m) => m[1]))];
    const r2 = await req("/");
    const again = [...(await r2.text()).matchAll(/nonce="([^"]+)"/g)].map((m) => m[1]);
    check("CSP nonce changes per response", nonces.length > 0 && !again.includes(nonces[0]), `${nonces.length} nonce(s)`);
  }

  // 2. CSRF: state-changing requests need our Origin
  {
    const body = { productId: "x", quantity: 1 };
    check("CSRF: POST without Origin refused", (await req("/api/cart", json(body, null))).status === 403);
    check("CSRF: POST from another origin refused", (await req("/api/cart", json(body, "https://evil.example"))).status === 403);
    check("CSRF: auth POST from another origin refused", (await req("/api/auth/sign-in/email", json({ email: "a@b.c", password: "x" }, "https://evil.example"))).status === 403);
  }

  // 3. Request parsing
  {
    check("prototype keys refused", (await req("/api/cart", json('{"productId":"x","quantity":1,"__proto__":{"admin":true}}'))).status === 400);
    check("unknown fields refused (no mass assignment)", (await req("/api/cart", json({ productId: "x", quantity: 1, priceMinor: 1 }))).status === 400);
    check("oversized body refused (413)", (await req("/api/cart", json(JSON.stringify({ productId: "x".repeat(70_000), quantity: 1 })))).status === 413);
    const ct = await req("/api/cart", { method: "POST", headers: { origin: BASE, "content-type": "text/plain" }, body: "productId=x" });
    check("non-JSON body refused (415)", ct.status === 415);
    const bad = await req("/api/cart", json("{not json"));
    const t = await bad.text();
    check("malformed JSON → 400 without internals", bad.status === 400 && noStack(t), t.slice(0, 120));
  }

  // 4. Closed and missing endpoints, leaked files
  for (const [path, method] of [["/api/auth/sign-in/anonymous", "POST"], ["/api/auth/delete-anonymous-user", "POST"]]) {
    const r = await req(path, json({}));
    check(`${method} ${path} closed`, r.status === 404 || r.status === 403, `status ${r.status}`);
  }
  for (const path of ["/.env", "/.env.local", "/.git/config", "/prisma/dev.db", "/dev.db", "/package.json", "/prisma/schema.prisma", "/_next/../.env", "/api/../.env", "/next.config.ts", "/store.config.json"]) {
    const r = await req(path);
    const t = await r.text();
    check(`not served: ${path}`, r.status === 404 || r.status === 400 || (r.status === 200 && !/AUTH_SECRET|DATABASE_URL|"dependencies"|datasource|\[core\]/.test(t)), `status ${r.status}`);
  }
  {
    const r = await req("/api/does-not-exist");
    check("unknown API path → 404", r.status === 404);
    const p = await req("/products/..%2f..%2f.env");
    check("path traversal in product slug → 404", p.status === 404, `status ${p.status}`);
    const h = await req("/api/health");
    const ht = await h.text();
    check("health endpoint reveals no versions or config", h.ok && !/version|node|prisma|secret|database/i.test(ht), ht.slice(0, 80));
  }

  // 5. Webhooks and dev endpoints
  {
    const w = await req("/api/webhooks/payments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "checkout.session.completed" }) });
    check("unsigned payment webhook refused", w.status >= 400 && w.status < 500, `status ${w.status}`);
    const d = await req("/api/dev/test-payment", json({ orderId: "x" }));
    check("dev payment endpoint needs a signed-in owner", d.status === 401 || d.status === 404, `status ${d.status}`);
  }

  // 6. Admin and account pages without a session
  for (const path of ["/admin", "/account", "/account/orders/x"]) {
    const r = await req(path);
    const t = r.status === 200 ? await r.text() : "";
    check(`${path} not shown to visitors`, r.status !== 200 || !/Recent orders|Unpaid orders|Your orders/.test(t), `status ${r.status}`);
  }

  // 7. Open redirects
  for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"]) {
    const r = await req(`/sign-in?next=${encodeURIComponent(next)}`);
    const t = await r.text();
    const loc = r.headers.get("location") ?? "";
    // The URL itself is echoed in Next's router state; what matters is the redirect target the page uses.
    const target = /\\?"next\\?":\\?"([^"\\]*)/.exec(t)?.[1] ?? "";
    check(`no open redirect via next=${next}`, !loc.includes("evil.example") && target.startsWith("/") && !target.startsWith("//") && !target.includes("evil.example") && !target.startsWith("/\\"), `target ${target || "(none)"}`);
  }

  // 8. Rate limiting on a sensitive route
  {
    let limited = false;
    for (let i = 0; i < 15 && !limited; i++) {
      const r = await req("/api/auth/sign-in/email", json({ email: "probe@example.test", password: "wrong-password-123456" }));
      if (r.status === 429) limited = true;
    }
    check("sign-in is rate limited", limited);
  }

  // 9. Cookies set by the store are HttpOnly and SameSite
  {
    const r = await req("/api/cart", json({ productId: "does-not-exist", quantity: 1 }));
    const cookies = r.headers.getSetCookie?.() ?? [];
    check("cookies are HttpOnly + SameSite", cookies.every((c) => /HttpOnly/i.test(c) && /SameSite=(Lax|Strict)/i.test(c)), cookies.map((c) => c.split(";")[0].split("=")[0]).join(", ") || "none set");
  }

  // 10. Guest order links (b2c stores): a forged token is "not found"
  {
    const r = await req("/order-status/abcdefghijklmnop?t=1999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    check("forged guest order link → 404", r.status === 404, `status ${r.status}`);
  }

  return results;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const base = process.argv[2] ?? "http://localhost:3000";
  const results = await probe(base);
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail && !r.ok ? `  (${r.detail})` : ""}`);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed against ${base}`);
  process.exit(failed.length ? 1 : 0);
}
