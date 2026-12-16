import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { probe } from "../../../../scripts/dast-probe.mjs";

type Result = { name: string; ok: boolean };

/** The DAST probe must FAIL against an insecure server (otherwise a green CI run means nothing). */
describe("scripts/dast-probe.mjs", () => {
  it("fails against a server without the store's protections", async () => {
    const server = createServer((_req, res) => {
      res.setHeader("x-powered-by", "Express");
      res.setHeader("set-cookie", "sid=1");
      res.end("ok AUTH_SECRET=x");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const results = (await probe(`http://127.0.0.1:${port}`)) as Result[];
    server.close();
    const failed = new Set(results.filter((r) => !r.ok).map((r) => r.name));
    for (const name of ["CSP: scripts need a nonce", "CSRF: POST without Origin refused", "no X-Powered-By", "not served: /.env", "sign-in is rate limited", "cookies are HttpOnly + SameSite"]) {
      expect(failed.has(name), name).toBe(true);
    }
  }, 90_000);
});
