import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { AppError, badRequest, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { inspectUpload, MAX_UPLOAD_BYTES, removeFile, storeFile } from "@/modules/digital-goods/files";

/**
 * Admin upload of a product's downloadable file (DIG-04, DIG-05). Admin role + 2FA (route access),
 * multipart only, size-capped while streaming, type decided by the file's bytes and an allow-list,
 * stored outside the web root under a random name. Replaces the previous file. Audited.
 */
const Params = z.object({ id: z.string().min(1).max(64) }).strict();
const LIMIT = MAX_UPLOAD_BYTES + 64 * 1024; // room for multipart framing

async function readCapped(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared)) throw new AppError(411, "Content-Length is required.", "length_required");
  if (declared > LIMIT) throw new AppError(413, "That file is too large.", "too_large");
  const reader = req.body?.getReader();
  if (!reader) throw badRequest();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > declared) {
      await reader.cancel();
      throw badRequest("The upload was not the declared size.", "length_mismatch");
    }
    if (total > LIMIT) {
      await reader.cancel();
      throw new AppError(413, "That file is too large.", "too_large");
    }
    chunks.push(value);
  }
  // A body that is shorter than declared was cut off somewhere: never store a truncated file.
  if (total !== declared) throw badRequest("The upload was incomplete.", "incomplete_upload");
  return new Uint8Array(Buffer.concat(chunks));
}

export const POST = withRoute({ access: "admin", rateLimit: "strict", params: Params }, async ({ req, actor, params, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().startsWith("multipart/form-data")) throw new AppError(415, "Send the file as a form upload.", "unsupported_media_type");
  const product = await db.product.findUnique({ where: { id: params.id }, select: { id: true, kind: true } });
  if (!product) throw notFound();
  if (product.kind !== "digital") throw badRequest("Only digital products have files.", "not_digital");

  const raw = await readCapped(req);
  const form = await new Response(raw, { headers: { "content-type": ct } }).formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || [...form.keys()].length !== 1) throw badRequest("The upload could not be read. Send one file field named \"file\", up to 10 MB.", "bad_form");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) throw new AppError(413, "That file is empty or too large.", "too_large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = inspectUpload(file.name, bytes);
  if (!info) throw new AppError(415, "That file type is not allowed. Use PDF, EPUB, ZIP, MP3, MP4, PNG or JPEG, with a matching extension.", "file_type");

  const stored = await storeFile(bytes);
  let previous: { storageKey: string } | null;
  try {
    previous = await db.$transaction(async (tx) => {
      const old = await tx.digitalAsset.findUnique({ where: { productId: product.id }, select: { storageKey: true } });
      const data = { storageKey: stored.storageKey, fileName: info.fileName, mimeType: info.mime, sizeBytes: bytes.byteLength, sha256: stored.sha256 };
      await tx.digitalAsset.upsert({ where: { productId: product.id }, create: { productId: product.id, ...data }, update: data });
      await audit({ actor, action: "module.digital-goods.file_uploaded", target: `product:${product.id}`, detail: { fileName: info.fileName, mime: info.mime, size: bytes.byteLength, sha256: stored.sha256 }, ip }, tx);
      return old;
    });
  } catch (e) {
    await removeFile(stored.storageKey);
    throw e;
  }
  if (previous) await removeFile(previous.storageKey);
  return { file: { fileName: info.fileName, mimeType: info.mime, sizeBytes: bytes.byteLength, sha256: stored.sha256 } };
});
