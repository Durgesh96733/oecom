"use client";

/** Same-origin JSON request (POST/DELETE/PATCH). The browser adds the Origin header our CSRF check requires. */
export async function sendJson(method: "POST" | "DELETE" | "PATCH", url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: { error?: string } & Record<string, unknown> }> {
  const res = await fetch(url, { method, credentials: "same-origin", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}
