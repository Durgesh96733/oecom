import "server-only";
import { SETTINGS } from "@/generated/settings";
import type { Tx } from "@/lib/db";
import type { StoreHooks } from "@/lib/hooks";
import { badRequest } from "@/lib/http/errors";
import { decryptLicenseKey, encryptLicenseKey, generateLicenseKey, hashLicenseKey } from "./licenses";

const owns = (actor: { kind: string; id?: string }, ownerId: string | null) => actor.kind === "user" && ownerId !== null && actor.id === ownerId;

export const DOWNLOAD_LIMIT = typeof SETTINGS["downloadLimit"] === "number" ? SETTINGS["downloadLimit"] : 5;
export const LICENSE_KEYS = SETTINGS["licenseKeys"] === true;
/** Without license keys a second copy is worth nothing, so quantity is fixed at one (DIG-07). */
export const MAX_DIGITAL_QUANTITY = LICENSE_KEYS ? 10 : 1;

async function checkDigitalLine(tx: Tx, productId: string, quantity: number): Promise<void> {
  const p = await tx.product.findUnique({ where: { id: productId }, select: { kind: true, name: true, digitalAsset: { select: { id: true } } } });
  if (!p || p.kind !== "digital") return;
  if (!p.digitalAsset) throw badRequest(`"${p.name}" is not available for download yet.`, "no_digital_file");
  if (quantity > MAX_DIGITAL_QUANTITY) throw badRequest(MAX_DIGITAL_QUANTITY === 1 ? `You can buy one copy of "${p.name}".` : `You can buy up to ${MAX_DIGITAL_QUANTITY} licences at once.`, "digital_quantity");
}

/**
 * digital-goods hooks:
 * - a digital product can only be sold if it has a file; quantity is bounded (checked when the
 *   line is added AND again inside the order transaction, so a file removed later is caught)
 * - grants (and license keys) are created ONLY in the payment transaction, once per order line;
 *   `orderLineId` is unique, so a replayed webhook cannot create a second grant
 */
const hooks: StoreHooks = {
  module: "digital-goods",

  async validateLine(tx, line) {
    await checkDigitalLine(tx, line.productId, line.quantity);
  },

  cartFacts(lines) {
    return lines.some((l) => l.kind === "digital") ? ["cart-has-digital"] : [];
  },

  async onOrderCreated(tx, ctx) {
    const lines = await tx.orderLine.findMany({ where: { orderId: ctx.orderId }, select: { productId: true, quantity: true } });
    for (const l of lines) await checkDigitalLine(tx, l.productId, l.quantity);
  },

  async onOrderPaid(tx, { orderId }) {
    const order = await tx.order.findUnique({ where: { id: orderId }, select: { userId: true, lines: { select: { id: true, productId: true, quantity: true, product: { select: { kind: true } } } } } });
    if (!order?.userId) return;
    for (const line of order.lines) {
      if (line.product.kind !== "digital") continue;
      if (await tx.downloadGrant.findUnique({ where: { orderLineId: line.id } })) continue;
      const grant = await tx.downloadGrant.create({ data: { orderId, orderLineId: line.id, userId: order.userId, productId: line.productId, downloadLimit: DOWNLOAD_LIMIT } });
      if (!LICENSE_KEYS) continue;
      for (let i = 0; i < line.quantity; i++) {
        const key = generateLicenseKey();
        await tx.licenseKey.create({ data: { grantId: grant.id, keyHash: hashLicenseKey(key), keyCiphertext: encryptLicenseKey(key) } });
      }
    }
  },

  async exportData(tx, userId) {
    const grants = await tx.downloadGrant.findMany({
      where: { userId },
      select: { orderId: true, productId: true, downloadLimit: true, downloadsUsed: true, lastDownloadAt: true, createdAt: true, licenseKeys: { select: { keyCiphertext: true, status: true, createdAt: true } } },
    });
    return {
      downloads: grants.map(({ licenseKeys, ...g }) => ({ ...g, licenseKeys: licenseKeys.map((k) => ({ key: decryptLicenseKey(k.keyCiphertext), status: k.status, createdAt: k.createdAt })) })),
    };
  },

  async onAccountDeleted(tx, userId) {
    // Grants are personal: they go with the account (license keys cascade).
    await tx.downloadGrant.deleteMany({ where: { userId } });
  },

  policies: {
    "download:read": (a, r) => owns(a, r.ownerId),
  },
};

export default hooks;
