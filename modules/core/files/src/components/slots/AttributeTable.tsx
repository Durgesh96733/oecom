import { db } from "@/lib/db";
import { describeAttributes } from "@/lib/attributes";

/** Niche attributes as a definition list. Values are React text (escaped); undeclared keys are never shown. */
export default async function AttributeTable({ product }: { product: { id: string } }) {
  const rows = await db.productAttribute.findMany({ where: { productId: product.id }, select: { key: true, value: true } });
  const items = describeAttributes(rows);
  if (items.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 rounded-card border border-line p-4 text-sm">
      {items.map((i) => (
        <div key={i.key} className="contents">
          <dt className="text-muted">{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
