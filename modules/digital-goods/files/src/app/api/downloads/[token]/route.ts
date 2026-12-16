import { z } from "zod";
import { db } from "@/lib/db";
import { AppError, notFound } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { fileStream } from "@/modules/digital-goods/files";
import { DOWNLOADABLE_STATUSES } from "@/modules/digital-goods/library";
import { verifyDownload } from "@/modules/digital-goods/tokens";

/**
 * File download (DIG-01, DIG-02). The token must be valid, unexpired AND issued to the signed-in
 * user; the grant must belong to that user and its order must still be paid. The counter is
 * incremented with a conditional update, so parallel requests cannot exceed the limit.
 * Every failure looks the same to the caller (404) apart from "limit reached" for the owner.
 */
const Params = z.object({ token: z.string().min(1).max(300) }).strict();

const asciiName = (n: string) => n.replace(/[^A-Za-z0-9 ._-]/g, "_").slice(0, 100) || "download";

export const GET = withRoute({ access: "customer", rateLimit: "standard", params: Params }, async ({ req, actor, params }) => {
  if (actor.kind !== "user") throw new Error("unreachable");
  const v = verifyDownload(params.token);
  if (!v.ok || v.userId !== actor.id) throw notFound();
  const grant = await db.downloadGrant.findUnique({ where: { id: v.grantId }, include: { order: { select: { status: true } } } });
  if (!grant) throw notFound();
  assertCan(actor, "download:read", { type: "module", kind: "download", ownerId: grant.userId });
  if (!(DOWNLOADABLE_STATUSES as readonly string[]).includes(grant.order.status)) throw notFound();
  const asset = await db.digitalAsset.findUnique({ where: { productId: grant.productId } });
  if (!asset) throw notFound();
  const file = await fileStream(asset.storageKey);
  if (!file) throw notFound();

  const headers = {
    "content-type": asset.mimeType,
    "content-length": String(file.size),
    "content-disposition": `attachment; filename="${asciiName(asset.fileName)}"`,
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-store",
    "content-security-policy": "sandbox; default-src 'none'",
    "referrer-policy": "no-referrer",
  };

  // Next.js answers HEAD with this GET handler. A HEAD (download managers send one first) must not
  // use up a download (red-team RT-24): same checks, no body, no count.
  if (req.method === "HEAD") {
    await file.stream.cancel();
    if (grant.downloadsUsed >= grant.downloadLimit) throw new AppError(410, "You have used all downloads for this item.", "download_limit");
    return new Response(null, { status: 200, headers });
  }

  const used = await db.downloadGrant.updateMany({
    where: { id: grant.id, userId: actor.id, downloadsUsed: { lt: db.downloadGrant.fields.downloadLimit }, order: { status: { in: [...DOWNLOADABLE_STATUSES] } } },
    data: { downloadsUsed: { increment: 1 }, lastDownloadAt: new Date() },
  });
  if (used.count !== 1) {
    await file.stream.cancel();
    throw new AppError(410, "You have used all downloads for this item.", "download_limit");
  }

  return new Response(file.stream, { status: 200, headers });
});
