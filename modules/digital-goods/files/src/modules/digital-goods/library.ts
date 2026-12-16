import "server-only";
import { db } from "@/lib/db";
import { decryptLicenseKey } from "./licenses";
import { signDownload } from "./tokens";

/** Statuses in which a buyer may download: refunded/cancelled orders lose access (DIG-02). */
export const DOWNLOADABLE_STATUSES = ["paid", "fulfilled"] as const;

/** The caller's own library: scoped by the session user id, never by input. */
export async function libraryFor(userId: string) {
  const grants = await db.downloadGrant.findMany({
    where: { userId, order: { status: { in: [...DOWNLOADABLE_STATUSES] } } },
    include: { order: { select: { number: true } }, licenseKeys: { where: { status: "active" }, select: { id: true, keyCiphertext: true } } },
    orderBy: { createdAt: "desc" },
  });
  const products = await db.product.findMany({ where: { id: { in: grants.map((g) => g.productId) } }, select: { id: true, name: true, digitalAsset: { select: { fileName: true, sizeBytes: true } } } });
  return grants.map((g) => {
    const p = products.find((x) => x.id === g.productId);
    const remaining = Math.max(0, g.downloadLimit - g.downloadsUsed);
    return {
      id: g.id,
      orderNumber: g.order.number,
      name: p?.name ?? "Removed product",
      fileName: p?.digitalAsset?.fileName ?? null,
      sizeBytes: p?.digitalAsset?.sizeBytes ?? null,
      remaining,
      limit: g.downloadLimit,
      // A fresh, user-bound link on every page view; none once the limit is used up.
      href: remaining > 0 && p?.digitalAsset ? `/api/downloads/${signDownload(g.id, userId)}` : null,
      licenseKeys: g.licenseKeys.map((k) => ({ id: k.id, key: decryptLicenseKey(k.keyCiphertext) })),
    };
  });
}
