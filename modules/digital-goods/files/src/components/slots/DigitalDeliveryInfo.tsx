import { DOWNLOAD_LIMIT, MAX_DIGITAL_QUANTITY } from "@/modules/digital-goods/hooks";

export default function DigitalDeliveryInfo({ product }: { product: { kind: string } }) {
  if (product.kind !== "digital") return null;
  return (
    <aside className="rounded-card border border-line p-4 text-sm">
      <p>Instant download after payment, from your account library.</p>
      <p className="text-muted">Up to {DOWNLOAD_LIMIT} downloads{MAX_DIGITAL_QUANTITY === 1 ? ", one copy per order" : ""}. Sign-in required.</p>
    </aside>
  );
}
