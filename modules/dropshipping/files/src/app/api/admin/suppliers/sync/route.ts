import { audit } from "@/lib/audit";
import { AppError } from "@/lib/http/errors";
import { withRoute } from "@/lib/http/route";
import { assertCan } from "@/lib/policy";
import { runSync, supplierFetcher } from "@/modules/dropshipping/sync";

/** "Sync now" (store admin with 2FA; audited). The supplier URL comes only from configuration. */
export const POST = withRoute({ access: "admin", rateLimit: "strict" }, async ({ actor, ip }) => {
  assertCan(actor, "admin:access", { type: "admin" });
  const fetcher = supplierFetcher();
  if (!fetcher) throw new AppError(409, "No supplier is configured (SUPPLIER_API_BASE_URL and SUPPLIER_API_KEY).", "not_configured");
  await audit({ actor, action: "module.dropshipping.sync_started", target: "supplier", ip });
  const r = await runSync(fetcher);
  if ("status" in r && r.status === "busy") throw new AppError(409, "A sync is already running.", "busy");
  return { status: r.status };
});
