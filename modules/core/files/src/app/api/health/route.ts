/** Liveness probe. Reveals nothing about versions or configuration. */
export function GET() {
  return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
