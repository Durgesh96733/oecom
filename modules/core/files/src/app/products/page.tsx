import { SLOTS } from "@/generated/slots";
import { parseFilters, whereForFilters } from "@/lib/attributes";
import { db } from "@/lib/db";
import { optionalSlot } from "@/lib/slots";

export const metadata = { title: "Shop" };

export default async function Products({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const Grid = SLOTS["catalog.grid"];
  const Filters = optionalSlot("catalog.filters");
  const filters = parseFilters(await searchParams);
  const products = await db.product.findMany({ where: { active: true, ...whereForFilters(filters) }, orderBy: { name: "asc" }, take: 60, select: { slug: true, name: true, priceMinor: true, currency: true, imageUrl: true } });
  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-display text-3xl">All products</h1>
      {Filters && <Filters selected={filters} />}
      <Grid products={products} />
    </div>
  );
}
