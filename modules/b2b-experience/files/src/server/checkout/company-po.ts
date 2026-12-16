import "server-only";
import type { StepHandler } from "@/lib/checkout/types";
import { db } from "@/lib/db";
import { forbidden, unauthorized } from "@/lib/http/errors";
import { isApprovedCompanyBuyer } from "@/modules/b2b-experience/company";
import { PoInput } from "@/modules/b2b-experience/po";

/** Optional PO number for company buyers. Membership is re-checked here, not trusted from the step list. */
export const handler: StepHandler = {
  schema: PoInput,
  async handle(ctx, raw) {
    if (ctx.actor.kind !== "user") throw unauthorized();
    if (!(await isApprovedCompanyBuyer(db, ctx.actor.id))) throw forbidden();
    const { poNumber } = raw as { poNumber?: string };
    return { poNumber: poNumber && poNumber.length > 0 ? poNumber : null };
  },
};
