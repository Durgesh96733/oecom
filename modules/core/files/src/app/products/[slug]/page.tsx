import { notFound } from "next/navigation";
import { LAYOUT } from "@/generated/layout";
import { SLOTS } from "@/generated/slots";
import { db } from "@/lib/db";
import { optionalSlot, slotGroup } from "@/lib/slots";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) notFound();
  const product = await db.product.findUnique({ where: { slug }, select: { id: true, kind: true, name: true, description: true, priceMinor: true, currency: true, stock: true, active: true } });
  if (!product || !product.active) notFound();
  const Gallery = SLOTS["productPage.gallery"];
  const BuyBox = SLOTS["productPage.buyBox"];
  const Purchase = optionalSlot("productPage.variantPicker");
  const extras = slotGroup("productPage.", ["productPage.gallery", "productPage.buyBox", "productPage.variantPicker"]);
  const buy = <BuyBox product={product} purchase={Purchase ? <Purchase product={product} /> : undefined} />;
  const more = extras.map(([key, Slot]) => <Slot key={key} product={product} />);
  // Arranged by the template's product page layout variant.
  switch (LAYOUT.productPage) {
    case "gallery-top":
      return (
        <div className="flex flex-col gap-8" data-layout="gallery-top">
          <div className="mx-auto w-full max-w-3xl [&>div]:aspect-[16/9]"><Gallery name={product.name} /></div>
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">{buy}{more}</div>
        </div>
      );
    case "spec-table":
      return (
        <div className="grid gap-10 md:grid-cols-3" data-layout="spec-table">
          <Gallery name={product.name} />
          <div className="flex flex-col gap-6 md:col-span-2">{buy}{more}</div>
        </div>
      );
    case "split":
      return (
        <div className="grid gap-10 md:grid-cols-2" data-layout="split">
          <Gallery name={product.name} />
          <div className="flex flex-col gap-6 md:sticky md:top-6 md:self-start">{buy}{more}</div>
        </div>
      );
    default:
      return (
        <div className="grid gap-10 md:grid-cols-2" data-layout="gallery-left">
          <Gallery name={product.name} />
          <div className="flex flex-col gap-6">{buy}{more}</div>
        </div>
      );
  }
}
