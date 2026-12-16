import "server-only";
import { SETTINGS } from "@/generated/settings";
import type { Tx } from "@/lib/db";

/** The owner's default minimum order quantity (1–100,000, validated by the generator). */
export const DEFAULT_MOQ = typeof SETTINGS["moqDefault"] === "number" && SETTINGS["moqDefault"] >= 1 ? Math.floor(SETTINGS["moqDefault"]) : 1;
export const REQUIRE_APPROVAL = SETTINGS["requireApproval"] !== false;
export const MAX_OPEN_PER_COMPANY = 20;

export const moqOf = (p: { wholesaleMoq: number | null }) => Math.max(1, p.wholesaleMoq ?? DEFAULT_MOQ);

/**
 * The wholesale unit price for `quantity`, or null. A tier applies only when the quantity is at
 * least the tier's minimum AND the product's MOQ (B2B-03); the highest such tier wins.
 */
export async function tierPrice(tx: Tx, productId: string, quantity: number): Promise<number | null> {
  const product = await tx.product.findUnique({ where: { id: productId }, select: { wholesaleMoq: true } });
  if (!product || quantity < moqOf(product)) return null;
  const tier = await tx.priceTier.findFirst({ where: { productId, minQuantity: { lte: quantity } }, orderBy: { minQuantity: "desc" } });
  return tier ? tier.unitPriceMinor : null;
}

/** Net payment terms chosen by the owner ("none" = pay at checkout). */
const TERMS: Record<string, number> = { "net-15": 15, "net-30": 30, "net-60": 60 };
export const NET_TERMS_DAYS: number | null = typeof SETTINGS["netTerms"] === "string" ? (TERMS[SETTINGS["netTerms"]] ?? null) : null;
