import { pageContext } from "@/lib/page";
import { libraryFor } from "@/modules/digital-goods/library";

const size = (n: number | null) => (n === null ? "" : n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The viewer's downloads. Re-checks that the viewer owns the account (defence in depth). */
export default async function Library({ userId }: { userId: string }) {
  const { actor } = await pageContext();
  if (actor.kind !== "user" || actor.id !== userId) return null;
  const items = await libraryFor(actor.id);
  return (
    <section>
      <h2 className="mb-4 text-lg font-medium">Your downloads</h2>
      {items.length === 0 ? <p className="text-muted">Nothing here yet. Paid downloads appear here.</p> : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-2 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  <span className="font-medium">{i.name}</span> <span className="text-muted">— order {i.orderNumber}{i.fileName ? `, ${i.fileName} ${size(i.sizeBytes)}` : ""}</span>
                </span>
                {i.href ? (
                  <a href={i.href} rel="nofollow noreferrer" className="rounded-card bg-brand px-3 py-1 text-white">
                    Download ({i.remaining} of {i.limit} left)
                  </a>
                ) : (
                  <span className="text-muted">{i.remaining === 0 ? "No downloads left" : "File unavailable"}</span>
                )}
              </div>
              {i.licenseKeys.length > 0 && (
                <ul className="font-mono text-xs">
                  {i.licenseKeys.map((k) => (
                    <li key={k.id}>License key: {k.key ?? "unavailable"}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
