"use client";
import { useRouter } from "next/navigation";

export default function RemoveAddress({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-sm underline"
      onClick={async () => {
        const res = await fetch(`/api/account/addresses/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
        if (res.ok) router.refresh();
      }}
    >
      Remove
    </button>
  );
}
