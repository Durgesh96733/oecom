"use client";

export interface PostResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T & { error?: string };
}

/** Same-origin JSON POST. The browser adds the Origin header our CSRF check requires. */
export async function postJson<T = Record<string, unknown>>(url: string, body: unknown): Promise<PostResult<T>> {
  const res = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}
