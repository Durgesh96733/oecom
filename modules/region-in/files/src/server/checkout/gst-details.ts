import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";
import { badRequest } from "@/lib/http/errors";
import { isValidGstin } from "@/modules/region-in/gst";

/** Optional GSTIN of a business buyer (claims input tax credit). Format + check digit validated (IN-04). */
export const handler: StepHandler = {
  schema: z.object({ gstin: z.string().trim().toUpperCase().max(15).optional() }).strict(),
  async handle(_ctx, raw) {
    const { gstin } = raw as { gstin?: string };
    if (!gstin) return { gstin: null };
    if (!isValidGstin(gstin)) throw badRequest("That GSTIN is not valid. Check the 15 characters.", "bad_gstin");
    return { gstin };
  },
};
