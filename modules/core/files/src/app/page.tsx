import Link from "next/link";
import { LAYOUT } from "@/generated/layout";
import { SLOTS } from "@/generated/slots";
import { db } from "@/lib/db";
import { STORE_NAME } from "@/lib/store";

/** Home page, arranged by the template's home layout variant. */
export default async function Home() {
  const Hero = SLOTS["home.hero"];
  const Grid = SLOTS["catalog.grid"];
  const variant = LAYOUT.home;
  const products = await db.product.findMany({ where: { active: true }, orderBy: { createdAt: "desc" }, take: variant === "catalog-first" ? 12 : 6, select: { slug: true, name: true, priceMinor: true, currency: true, imageUrl: true } });
  const grid = (
    <section>
      <h2 className="mb-6 font-display text-2xl">{variant === "catalog-first" ? "Products" : "New arrivals"}</h2>
      <Grid products={products} />
    </section>
  );
  if (variant === "catalog-first") {
    return (
      <div className="flex flex-col gap-10" data-layout={variant}>
        <div className="flex flex-wrap items-baseline justify-between gap-4"><h1 className="font-display text-3xl">{STORE_NAME}</h1><Link className="underline" href="/products">Full catalog</Link></div>
        {grid}
      </div>
    );
  }
  if (variant === "minimal") {
    return (
      <div className="flex flex-col gap-10" data-layout={variant}>
        <h1 className="font-display text-4xl">{STORE_NAME}</h1>
        {grid}
      </div>
    );
  }
  if (variant === "editorial") {
    return (
      <div className="flex flex-col gap-16" data-layout={variant}>
        <section className="max-w-3xl py-12">
          <h1 className="hero-title font-display text-5xl md:text-6xl">{STORE_NAME}</h1>
          <p className="mt-6 text-lg text-muted">Thoughtfully chosen pieces, shipped with care.</p>
          <Link href="/products" className="mt-8 inline-block underline">Explore the collection →</Link>
        </section>
        {grid}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-12" data-layout={variant}>
      <Hero storeName={STORE_NAME} />
      {grid}
    </div>
  );
}
