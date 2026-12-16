import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";

/** Stored line snapshots (approvals and quotes). Parsed strictly on every read. */
export const SnapLine = z.object({ productId: z.string(), variantId: z.string().nullable(), name: z.string(), variantName: z.string().nullable(), quantity: z.number().int().min(1), unitPriceMinor: z.number().int().min(0) }).strict();
export type SnapLine = z.infer<typeof SnapLine>;
export const parseLines = (json: string) => z.array(SnapLine).min(1).max(50).parse(JSON.parse(json));
export const parseOffer = (json: string | null) => (json ? z.array(z.number().int().min(0)).max(50).parse(JSON.parse(json)) : null);
export const parseStepData = (json: string) => z.record(z.string(), z.unknown()).parse(JSON.parse(json));

/** Stable fingerprint of the checkout step data an approval was given for. */
export const stepDataHash = (data: Readonly<Record<string, unknown>>) => createHash("sha256").update(JSON.stringify(data)).digest("hex");

/** Human-readable checkout details for approvers (strings and numbers only, shallow). */
export function describeStepData(data: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = [];
  for (const [step, v] of Object.entries(data)) {
    if (!v || typeof v !== "object" || step === "account" || step === "cart-review" || step === "review") continue;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x === "string" || typeof x === "number") out.push(`${k}: ${String(x).slice(0, 80)}`);
      else if (x && typeof x === "object") out.push(`${k}: ${Object.values(x as Record<string, unknown>).filter((y) => typeof y === "string" || typeof y === "number").join(", ").slice(0, 160)}`);
    }
  }
  return out;
}

/** Approval snapshot: priced lines plus the checkout details the approver is approving. */
export function parseApprovalSnapshot(json: string): { lines: SnapLine[]; details: string[] } {
  return z.object({ lines: z.array(SnapLine).min(1).max(50), details: z.array(z.string().max(200)).max(50) }).strict().parse(JSON.parse(json));
}
