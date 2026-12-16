"use client";
import { useRouter } from "next/navigation";
import { postJson } from "./post";

export default function SignOut() {
  const router = useRouter();
  return (
    <button type="button" className="text-sm underline" onClick={async () => { await postJson("/api/auth/sign-out", {}); router.push("/"); router.refresh(); }}>
      Sign out
    </button>
  );
}
