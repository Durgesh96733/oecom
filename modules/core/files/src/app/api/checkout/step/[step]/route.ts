import { z } from "zod";
import { readCartToken } from "@/lib/cart";
import { submitStep } from "@/lib/checkout/engine";
import { readJsonBody, withRoute } from "@/lib/http/route";

const Params = z.object({ step: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/) }).strict();

export const POST = withRoute({ access: "public", rateLimit: "strict", params: Params }, async ({ req, actor, params }) => {
  // The step's own strict schema validates the body inside the engine.
  const input = await readJsonBody(req, 16 * 1024);
  return submitStep(actor, readCartToken(req.headers), params.step, input);
});
