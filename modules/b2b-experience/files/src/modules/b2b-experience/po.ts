import "server-only";
import { z } from "zod";

/** Purchase-order numbers: letters, digits, space and . / - _ # only, up to 40 characters. */
export const PoInput = z
  .object({ poNumber: z.string().trim().max(40).regex(/^[A-Za-z0-9 ./_#-]*$/, "PO number has invalid characters").optional() })
  .strict();

export function storedPo(stepData: Readonly<Record<string, unknown>>): string | null {
  const v = stepData["company-po"];
  if (!v || typeof v !== "object") return null;
  const po = (v as { poNumber?: unknown }).poNumber;
  return typeof po === "string" && po.length > 0 && po.length <= 40 && /^[A-Za-z0-9 ./_#-]+$/.test(po) ? po : null;
}
