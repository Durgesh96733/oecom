import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request security headers (csp-nonce, security-headers). A fresh nonce is generated for
 * every request; Next.js applies it to its own scripts. No inline script runs without it.
 * Static headers (nosniff, frame options, referrer, permissions) are also set in next.config.ts.
 */
// API responses are JSON or file downloads and never render HTML: they get the strictest policy,
// so a response that is somehow opened as a page (e.g. an uploaded file) cannot run anything.
// The proxy's header wins over one set by a route handler, so routes cannot relax (or tighten) it.
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; sandbox";

export function proxy(req: NextRequest) {
  const https = (process.env.APP_URL ?? "").startsWith("https://");
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const res = NextResponse.next();
    res.headers.set("content-security-policy", API_CSP);
    if (https) res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains");
    return res;
  }
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    // Same-origin scripts (Next's chunks) and nonced inline scripts only. No 'strict-dynamic': it would
    // let a nonced script load scripts from ANY origin, which scanners rightly report as a wildcard.
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-inline'" : ""}`,
    // Inline style *attributes* cannot run script; Next's route announcer needs them.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers: requestHeaders } });
  res.headers.set("content-security-policy", csp);
  if (https) res.headers.set("strict-transport-security", "max-age=63072000; includeSubDomains");
  return res;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico).*)" }],
};
