import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { loadCatalog, type ModuleManifest, type TemplateFile } from "../src/index.js";

export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
export const modulesDir = fileURLToPath(new URL("../../../modules/", import.meta.url));

let cached: ModuleManifest[] | null = null;
export async function realCatalog(): Promise<ModuleManifest[]> {
  cached ??= await loadCatalog(modulesDir);
  return cached;
}

/* ---------------------------------------------------------------- tar builder (tests only) */

export interface TarSpec {
  path: string;
  data?: Uint8Array | string;
  /** ustar typeflag: '0' file, '1' hardlink, '2' symlink, '3' char, '4' block, '5' dir, '6' fifo, 'L' GNU long name */
  type?: string;
  linkname?: string;
  pax?: Record<string, string>;
}

const enc = new TextEncoder();

function header(name: string, size: number, type: string, linkname = ""): Uint8Array {
  const h = new Uint8Array(512);
  const put = (s: string, off: number, len: number) => h.set(enc.encode(s).subarray(0, len), off);
  const oct = (n: number, off: number, len: number) => put(n.toString(8).padStart(len - 1, "0") + "\0", off, len);
  let prefix = "";
  let nm = name;
  if (enc.encode(name).length > 100) {
    const cut = name.lastIndexOf("/", 155);
    prefix = name.slice(0, cut);
    nm = name.slice(cut + 1);
  }
  put(nm, 0, 100);
  oct(0o644, 100, 8);
  oct(0, 108, 8);
  oct(0, 116, 8);
  oct(size, 124, 12);
  oct(0, 136, 12);
  put(type, 156, 1);
  put(linkname, 157, 100);
  put("ustar\0", 257, 6);
  put("00", 263, 2);
  put(prefix, 345, 155);
  h.fill(0x20, 148, 156);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
  return h;
}

function paxData(rec: Record<string, string>): Uint8Array {
  let out = "";
  for (const [k, v] of Object.entries(rec)) {
    const body = ` ${k}=${v}\n`;
    let len = body.length + 1;
    while (String(len).length + body.length !== len) len = String(len).length + body.length;
    out += `${len}${body}`;
  }
  return enc.encode(out);
}

const pad = (n: number) => new Uint8Array((512 - (n % 512)) % 512);

export function makeTar(entries: TarSpec[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const e of entries) {
    if (e.pax) {
      const pd = paxData(e.pax);
      parts.push(header("PaxHeader", pd.length, "x"), pd, pad(pd.length));
    }
    const data = typeof e.data === "string" ? enc.encode(e.data) : (e.data ?? new Uint8Array());
    const type = e.type ?? "0";
    const size = type === "0" ? data.length : 0;
    parts.push(header(e.pax?.path ? "short" : e.path, size, type, e.linkname));
    if (size) parts.push(data, pad(size));
  }
  parts.push(new Uint8Array(1024));
  return Buffer.concat(parts);
}

export const gz = (b: Uint8Array) => gzipSync(b);

/* ---------------------------------------------------------------- template fixtures */

export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
export const WOFF2 = enc.encode("wOF2\0\0\0\0");

export function validTemplateManifest(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "test-tpl",
    name: "Test Template",
    version: "1.0.0",
    description: "A test template used by the security tests.",
    supports: { productTypes: ["physical"] },
    tokens: { "color.primary": "#112233", "font.heading": "Inter", "radius.md": "8px" },
    layoutVariants: { home: "hero-grid", productPage: "gallery-left" },
    stylesheets: ["styles/theme.css"],
    fonts: ["fonts/inter.woff2"],
    preview: "preview.png",
    ...over,
  };
}

export function validTemplateFiles(manifestOver: Record<string, unknown> = {}): TemplateFile[] {
  return [
    { path: "template.json", bytes: enc.encode(JSON.stringify(validTemplateManifest(manifestOver))) },
    { path: "styles/theme.css", bytes: enc.encode(".btn { color: var(--color-primary); background: url(bg.png); }") },
    { path: "styles/bg.png", bytes: PNG },
    { path: "fonts/inter.woff2", bytes: WOFF2 },
    { path: "preview.png", bytes: PNG },
    { path: "README.md", bytes: enc.encode("# Test template\n") },
  ];
}

export const answers = (over: Record<string, unknown> = {}) => ({
  productTypes: ["physical"],
  businessModels: ["one-time"],
  customerType: "b2c",
  niche: { preset: "generic" },
  region: "none",
  followUps: {},
  ...over,
});
