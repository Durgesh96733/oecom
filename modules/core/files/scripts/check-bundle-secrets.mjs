// Fails the build if any secret value, or any server-only marker, appears in files served to
// browsers (no-secrets-in-client-bundle). Runs after `next build`.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

try { process.loadEnvFile(".env"); } catch { /* CI provides the environment */ }

const SECRET_NAMES = ["DATABASE_URL", "AUTH_SECRET", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "RESEND_API_KEY", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "FIELD_ENCRYPTION_KEY", "DOWNLOAD_SIGNING_SECRET", "SUPPLIER_API_KEY", "POD_API_KEY"];
// Strings that only exist in server code; finding them in a client chunk means server code leaked.
const SERVER_MARKERS = ["argon2", "PrismaClient", "stripe.webhooks", "betterAuth(", "AuditLog"];

export function scan(dir, secrets, markers) {
  const hits = [];
  if (!existsSync(dir)) return hits;
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|css|html|json|map|txt)$/.test(f)) {
        const text = readFileSync(p, "utf8");
        for (const [name, value] of secrets) if (text.includes(value)) hits.push(`${p}: contains the value of ${name}`);
        for (const m of markers) if (text.includes(m)) hits.push(`${p}: contains server-only code ("${m}")`);
      }
    }
  };
  walk(dir);
  return hits;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  const secrets = SECRET_NAMES.map((n) => [n, process.env[n] ?? ""]).filter(([, v]) => v.length >= 8);
  const hits = scan(join(".next", "static"), secrets, SERVER_MARKERS);
  for (const h of hits) console.error("✗ " + h);
  console.log(`bundle check: ${secrets.length} secret value(s) and ${SERVER_MARKERS.length} markers checked, ${hits.length} problem(s)`);
  process.exit(hits.length ? 1 : 0);
}
