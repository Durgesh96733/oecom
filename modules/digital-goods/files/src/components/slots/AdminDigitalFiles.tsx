import UploadFile from "@/components/client/UploadFile";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";
import { authorize } from "@/lib/policy";

/** Digital products and their files. Re-checks admin access itself (defence in depth). */
export default async function AdminDigitalFiles() {
  const { actor } = await pageContext();
  if (!authorize(actor, "admin:access", { type: "admin" })) return null;
  const products = await db.product.findMany({ where: { kind: "digital" }, select: { id: true, name: true, digitalAsset: { select: { fileName: true, sizeBytes: true } } }, orderBy: { name: "asc" }, take: 50 });
  return (
    <section className="rounded-card border border-line bg-surface p-5">
      <h2 className="font-medium">Digital files</h2>
      {products.length === 0 ? <p className="mt-3 text-sm text-muted">No digital products.</p> : (
        <ul className="mt-3 divide-y divide-line">
          {products.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span>{p.name} — {p.digitalAsset ? p.digitalAsset.fileName : <em>no file (cannot be sold)</em>}</span>
              <UploadFile productId={p.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
