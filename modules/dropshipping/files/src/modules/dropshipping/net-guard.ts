import "server-only";
import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";

/**
 * SSRF guard (DRP-01) for the supplier sync: the only outbound request this module makes.
 * - https only, no credentials in the URL, no redirects (any 3xx is an error)
 * - every address the host resolves to is checked WHEN CONNECTING (also defeats DNS rebinding);
 *   private, loopback, link-local, CGNAT, multicast, reserved and metadata ranges are refused,
 *   for IPv4, IPv6 and IPv4-mapped IPv6
 * - timeout and a response size cap; JSON only
 */
const V4_BLOCKED: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16], [0xac100000, 12],
  [0xc0000000, 24], [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24],
  [0xe0000000, 4], [0xf0000000, 4],
];

function v4ToInt(ip: string): number {
  return ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}

function v4Blocked(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_BLOCKED.some(([base, bits]) => (bits === 0 ? true : (n >>> (32 - bits)) === (base >>> (32 - bits))));
}

/** Expands an IPv6 address to 8 groups of 16 bits. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0] ?? "";
  let tail: [number, number] | null = null;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s)?.[1];
  if (v4) {
    const n = v4ToInt(v4);
    tail = [n >>> 16, n & 0xffff];
    s = s.slice(0, -v4.length) + "0:0";
  }
  const [head, rest] = s.split("::");
  const a = head ? head.split(":") : [];
  const b = rest !== undefined ? (rest ? rest.split(":") : []) : [];
  const fill = rest !== undefined ? 8 - a.length - b.length : 0;
  const parts = [...a, ...Array(Math.max(0, fill)).fill("0"), ...b].map((x) => parseInt(x || "0", 16));
  if (parts.length !== 8 || parts.some((x) => Number.isNaN(x) || x < 0 || x > 0xffff)) return null;
  if (tail) parts.splice(6, 2, ...tail);
  return parts;
}

export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return v4Blocked(ip);
  if (kind !== 6) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  const [a = 0, b = 0, , , , , g6 = 0, g7 = 0] = g;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    // IPv4-mapped / -compatible: judge the embedded IPv4 address
    return v4Blocked(`${g6 >>> 8}.${g6 & 255}.${g7 >>> 8}.${g7 & 255}`);
  }
  if (a === 0x64 && b === 0xff9b) return true; // NAT64
  if ((a & 0xfe00) === 0xfc00) return true; // unique local fc00::/7 (incl. fd00:ec2::254 metadata)
  if ((a & 0xffc0) === 0xfe80) return true; // link-local
  if ((a & 0xff00) === 0xff00) return true; // multicast
  if (a === 0x2001 && b === 0x0db8) return true; // documentation
  if (a === 0x2002) return true; // 6to4 (can embed private IPv4)
  return false;
}

type Resolver = (hostname: string, options: LookupOptions & { all: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/** A `lookup` for node:https that refuses hosts resolving to any blocked address. */
export function guardedLookup(resolve: Resolver = dnsLookup as unknown as Resolver) {
  return (hostname: string, options: LookupOptions, cb: (...args: unknown[]) => void) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err);
      const [first] = addresses;
      if (!first || addresses.some((a) => isBlockedAddress(a.address))) return cb(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }));
      if (options.all) return cb(null, addresses);
      cb(null, first.address, first.family);
    });
  };
}

export class FetchRefused extends Error {}

/** Validates a URL before any connection: https, no credentials, and no blocked literal IP host. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new FetchRefused("invalid url");
  }
  if (u.protocol !== "https:") throw new FetchRefused("https only");
  if (u.username || u.password) throw new FetchRefused("no credentials in urls");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isBlockedAddress(host)) throw new FetchRefused("blocked address");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) throw new FetchRefused("blocked host");
  return u;
}

export function checkResponse(status: number, contentType: string | undefined): void {
  if (status >= 300 && status < 400) throw new FetchRefused("redirects are not followed");
  if (status !== 200) throw new FetchRefused(`status ${status}`);
  const type = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (type !== "application/json" && !(type.startsWith("application/") && type.endsWith("+json"))) throw new FetchRefused("not json");
}

export async function safeGetJson(raw: string, headers: Record<string, string>, opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<unknown> {
  const u = checkUrl(raw);
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const options: RequestOptions = { method: "GET", headers: { accept: "application/json", ...headers }, lookup: guardedLookup() as unknown as RequestOptions["lookup"], timeout: opts.timeoutMs ?? 15_000 };
  return new Promise((resolve, reject) => {
    const req = httpsRequest(u, options, (res) => {
      try {
        checkResponse(res.statusCode ?? 0, res.headers["content-type"]);
      } catch (e) {
        res.resume();
        return reject(e);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > maxBytes) {
          req.destroy(new FetchRefused("response too large"));
          return;
        }
        chunks.push(c);
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new FetchRefused("invalid json"));
        }
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new FetchRefused("timeout")));
    req.on("error", reject);
    req.end();
  });
}
