import AddressStepForm from "@/components/client/AddressStepForm";
import { db } from "@/lib/db";
import { STORE_COUNTRY } from "@/lib/store";
import { COUNTRIES } from "@/modules/physical-goods/address";
import { storedAddress } from "@/modules/physical-goods/shipping";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default async function ShippingAddress({ status, actorId, stepData }: StepProps) {
  const stored = storedAddress(stepData);
  // Saved addresses are loaded for the signed-in user only (scoped query).
  const saved = status === "current" && actorId ? await db.address.findMany({ where: { userId: actorId }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
  return (
    <StepFrame title="Shipping address" status={status}>
      <AddressStepForm saved={saved.map((a) => ({ id: a.id, label: `${a.fullName}, ${a.line1}, ${a.city} ${a.postalCode}, ${a.country}` }))} countries={COUNTRIES} defaultCountry={STORE_COUNTRY} />
      {stored && status !== "current" ? <p className="text-sm text-muted">{String(stored.snapshot["fullName"] ?? "")}, {String(stored.snapshot["city"] ?? "")}, {stored.country}</p> : null}
    </StepFrame>
  );
}
