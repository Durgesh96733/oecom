import "server-only";
import { z } from "zod";
import type { StepHandler } from "@/lib/checkout/types";

/** The customer must explicitly accept the terms before paying. */
export const handler: StepHandler = {
  schema: z.object({ acceptTerms: z.literal(true) }).strict(),
  async handle() {
    return { acceptedTermsAt: new Date().toISOString() };
  },
};
