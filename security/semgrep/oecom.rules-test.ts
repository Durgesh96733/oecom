// Semgrep rule tests, run with: node scripts/test-semgrep-rules.mjs
// Lines annotated as rule hits must be flagged; lines annotated ok must not. Not compiled or shipped.
// ruleid: oecom-child-process-outside-exec
import { exec } from "node:child_process";
// ruleid: oecom-child-process-outside-exec
import * as cp from "child_process";

// ruleid: oecom-no-shell
exec("ls");
// ruleid: oecom-no-shell
cp.execSync("id");
// ruleid: oecom-no-shell
const o = { shell: true };
// ok: oecom-no-shell
const m = /x/.exec("x");

// ruleid: oecom-weak-random-for-secrets
const token = Math.random();
// ruleid: oecom-no-eval-or-function
const q = eval("1");
// ruleid: oecom-no-eval-or-function
const f = new Function("return 1");
// ruleid: oecom-no-dynamic-import
const mod = await import(userPath);
// ok: oecom-no-dynamic-import
const fixed = await import("node:fs");

// ruleid: oecom-no-raw-sql
const r = db.$queryRaw`SELECT 1`;
// ruleid: oecom-no-raw-sql
const r2 = db.$executeRawUnsafe(sql);
// ok: oecom-no-raw-sql
const r3 = db.order.findMany({ where: { userId } });

// ruleid: oecom-client-price-trust
const price = req.body.price;
// ruleid: oecom-client-price-trust
const total = (await req.json()).total;
