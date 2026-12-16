import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { processPaymentEvent } from "@/lib/payments/process";
import { storeFile } from "@/modules/digital-goods/files";
import { APP, freshIp, params, product } from "../helpers";

export const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< >>\nendobj\ntrailer\n<< >>\n%%EOF\n", "latin1");

export async function digitalProduct(opts: { withFile?: boolean; priceMinor?: number } = {}) {
  const p = await product({ kind: "digital", priceMinor: opts.priceMinor ?? 1_000, stock: null });
  if (opts.withFile !== false) {
    const s = await storeFile(PDF);
    await db.digitalAsset.create({ data: { productId: p.id, storageKey: s.storageKey, fileName: "guide.pdf", mimeType: "application/pdf", sizeBytes: PDF.byteLength, sha256: s.sha256 } });
  }
  return p;
}

/** A pending order for `userId`, created directly (checkout itself is covered by core tests). */
export async function pendingOrder(userId: string, productId: string, quantity = 1, unit = 1_000) {
  return db.order.create({
    data: {
      number: `ORD-${randomUUID().slice(0, 8)}`, userId, status: "pending_payment", currency: "USD",
      subtotalMinor: unit * quantity, taxMinor: 0, shippingMinor: 0, totalMinor: unit * quantity,
      idempotencyKey: randomUUID(), paymentProvider: "test", providerSessionId: `test_${randomUUID()}`, expiresAt: new Date(Date.now() + 60_000),
      lines: { create: [{ productId, nameSnapshot: "Digital item", unitPriceMinor: unit, quantity, lineTotalMinor: unit * quantity }] },
    },
  });
}

/** Delivers a verified "payment succeeded" event for the order through core's real processing. */
export async function pay(order: { id: string; providerSessionId: string | null; totalMinor: number }, eventId = `evt_${randomUUID()}`) {
  return processPaymentEvent("test", { id: eventId, type: "payment_succeeded", orderId: order.id, sessionId: order.providerSessionId, amountMinor: order.totalMinor, currency: "USD" });
}

export async function paidGrant(userId: string, productId: string, quantity = 1) {
  const o = await pendingOrder(userId, productId, quantity);
  if ((await pay(o)) !== "applied") throw new Error("payment not applied");
  return { order: o, grant: await db.downloadGrant.findFirstOrThrow({ where: { orderId: o.id } }) };
}

export async function download(token: string, cookie?: string) {
  const { GET } = await import("@/app/api/downloads/[token]/route");
  const headers = new Headers({ "x-forwarded-for": freshIp() });
  if (cookie) headers.set("cookie", cookie);
  return GET(new Request(`${APP}/api/downloads/${token}`, { headers }), params({ token }));
}

/** A multipart upload request with a correct Content-Length, as a browser sends it. */
export async function uploadReq(productId: string, file: { name: string; bytes: Uint8Array } | null, cookie?: string, extra: Record<string, string> = {}) {
  const fd = new FormData();
  if (file) fd.set("file", new File([new Uint8Array(file.bytes)], file.name));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  const tmp = new Request(APP, { method: "POST", body: fd });
  const body = new Uint8Array(await tmp.arrayBuffer());
  const headers = new Headers({ origin: APP, "x-forwarded-for": freshIp(), "content-type": tmp.headers.get("content-type") ?? "", "content-length": String(body.byteLength) });
  if (cookie) headers.set("cookie", cookie);
  return new Request(`${APP}/api/admin/products/${productId}/files`, { method: "POST", headers, body });
}
