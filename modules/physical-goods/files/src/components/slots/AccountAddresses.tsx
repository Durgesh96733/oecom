import RemoveAddress from "@/components/client/RemoveAddress";
import { db } from "@/lib/db";
import { pageContext } from "@/lib/page";

/** Re-checks the viewer is the account owner before listing (defence in depth). */
export default async function AccountAddresses({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const addresses = await db.address.findMany({ where: { userId: actor.id }, orderBy: { createdAt: "desc" } });
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Saved addresses</h2>
      {addresses.length === 0 ? <p className="text-muted">No saved addresses.</p> : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {addresses.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-4 p-4 text-sm">
              <span>{a.fullName}, {a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city} {a.postalCode}, {a.country}</span>
              <RemoveAddress id={a.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
