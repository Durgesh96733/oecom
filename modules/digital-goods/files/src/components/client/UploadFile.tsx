"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function UploadFile({ productId }: { productId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      action={async (f) => {
        const file = f.get("file");
        if (!(file instanceof File) || file.size === 0) return setMsg("Choose a file.");
        const body = new FormData();
        body.set("file", file);
        const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/files`, { method: "POST", credentials: "same-origin", body });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.ok) {
          setMsg("Uploaded.");
          router.refresh();
        } else setMsg(data.error ?? "Upload failed.");
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <input type="file" name="file" required accept=".pdf,.epub,.zip,.mp3,.mp4,.m4v,.png,.jpg,.jpeg" className="text-sm" />
      <button className="rounded-card bg-brand px-3 py-1 text-sm text-white">Upload</button>
      {msg && <span role="status" className="text-sm">{msg}</span>}
    </form>
  );
}
