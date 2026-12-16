import { createHash, randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { PrismaClient } from "../../src/generated/prisma/client";
import { STORE_CURRENCY } from "../../src/lib/store";
import { samplePrice } from "../../src/lib/sample-price";

/** A tiny valid PDF so the sample products can be bought and downloaded end to end. */
function samplePdf(title: string): Buffer {
  const text = title.replace(/[()\\]/g, "");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${44 + text.length} >>\nstream\nBT /F1 18 Tf 24 72 Td (${text}) Tj ET\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** Sample downloadable products with files in private storage. */
export default async function seed(db: PrismaClient): Promise<void> {
  const dir = resolve(process.env["STORAGE_DIR"] ?? "./storage", "digital");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const samples = [
    { slug: "field-guide-ebook", name: "Field Guide (eBook)", description: "A 120-page guide, delivered as a PDF.", priceMinor: samplePrice(1_200) },
    { slug: "starter-templates", name: "Starter Templates", description: "Printable planning templates (PDF).", priceMinor: samplePrice(900) },
  ];
  for (const s of samples) {
    const product = await db.product.upsert({ where: { slug: s.slug }, create: { ...s, kind: "digital", currency: STORE_CURRENCY, stock: null }, update: {} });
    if (await db.digitalAsset.findUnique({ where: { productId: product.id } })) continue;
    const bytes = samplePdf(s.name);
    const storageKey = randomBytes(16).toString("hex");
    await writeFile(join(dir, storageKey), bytes, { flag: "wx", mode: 0o600 });
    await db.digitalAsset.create({ data: { productId: product.id, storageKey, fileName: `${s.slug}.pdf`, mimeType: "application/pdf", sizeBytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") } });
  }
  console.log(`digital-goods: seeded ${samples.length} downloadable products`);
}
