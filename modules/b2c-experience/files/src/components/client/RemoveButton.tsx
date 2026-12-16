"use client";
import { useRouter } from "next/navigation";
import { sendJson } from "./b2c-send";

/** DELETE `url`, then refresh. */
export default function RemoveButton({ url, label }: { url: string; label: string }) {
  const router = useRouter();
  return <button className="text-sm underline" onClick={async () => { await sendJson("DELETE", url); router.refresh(); }}>{label}</button>;
}
