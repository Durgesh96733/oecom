import Link from "next/link";
import { LAYOUT } from "@/generated/layout";
import { formatMoney } from "@/lib/money";

export interface ProductCard {
  slug: string;
  name: string;
  priceMinor: number;
  currency: string;
  imageUrl: string | null;
}

const LIST: Record<string, string> = {
  grid: "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3",
  list: "flex flex-col divide-y divide-line rounded-card border border-line bg-surface",
  masonry: "columns-1 gap-6 sm:columns-2 lg:columns-3 [&>li]:mb-6 [&>li]:break-inside-avoid",
};

/** Product text is rendered as React text nodes (auto-escaped). No raw HTML anywhere (output-encoding). Layout from the template. */
export default function ProductGrid({ products }: { products: ProductCard[] }) {
  if (products.length === 0) return <p className="text-muted">No products yet.</p>;
  const variant = LAYOUT.catalog;
  return (
    <ul className={LIST[variant] ?? LIST["grid"]} data-layout={variant}>
      {products.map((p, i) =>
        variant === "list" ? (
          <li key={p.slug}>
            <Link href={`/products/${encodeURIComponent(p.slug)}`} className="flex items-center justify-between gap-4 p-4 hover:bg-line/20">
              <span className="font-medium">{p.name}</span>
              <span className="tabular-nums">{formatMoney(p.priceMinor, p.currency)}</span>
            </Link>
          </li>
        ) : (
          <li key={p.slug}>
            <Link href={`/products/${encodeURIComponent(p.slug)}`} className="block rounded-card border border-line bg-surface p-4 hover:border-brand">
              <div className={`${variant === "masonry" && i % 3 === 1 ? "aspect-[3/4]" : "aspect-[4/3]"} rounded-card bg-line/40`} aria-hidden="true" />
              <h3 className="mt-3 font-medium">{p.name}</h3>
              <p className="text-muted">{formatMoney(p.priceMinor, p.currency)}</p>
            </Link>
          </li>
        ),
      )}
    </ul>
  );
}
