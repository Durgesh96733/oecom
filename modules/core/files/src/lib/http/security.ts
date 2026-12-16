/**
 * Request-level browser protections: CSRF origin check (csrf-protection), safe redirects
 * (safe-redirects) and client IP resolution for rate limiting.
 */

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * State-changing requests must come from our own origin. Browsers always send Origin on
 * cross-site POSTs; if it is missing we fall back to Referer; if both are missing we refuse.
 */
export function isSameOriginRequest(req: Request, appUrl: string): boolean {
  if (!UNSAFE_METHODS.has(req.method.toUpperCase())) return true;
  const expected = new URL(appUrl).origin;
  const origin = req.headers.get("origin");
  if (origin) return origin === expected;
  const referer = req.headers.get("referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === expected;
  } catch {
    return false;
  }
}

/**
 * Returns a same-origin relative path, or the fallback. Rejects absolute URLs, protocol-relative
 * ("//evil"), backslash tricks ("/\\evil"), control characters and anything that resolves elsewhere.
 */
export function safeRedirect(target: unknown, fallback = "/"): string {
  if (typeof target !== "string" || target.length === 0 || target.length > 512) return fallback;
  if (!target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) return fallback;
  for (let i = 0; i < target.length; i++) {
    const c = target.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0x5c) return fallback;
  }
  try {
    const u = new URL(target, "http://store.invalid");
    if (u.origin !== "http://store.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/** Only trusts X-Forwarded-For when TRUST_PROXY=true (the operator's proxy sets it). */
export function clientIp(req: Request, trustProxy: boolean): string {
  if (trustProxy) {
    const first = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (first && /^[0-9a-fA-F:.]{2,45}$/.test(first)) return first;
  }
  return "unknown";
}
