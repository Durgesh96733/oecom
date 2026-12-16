import Link from "next/link";

export default function AdminNav() {
  return (
    <nav aria-label="Admin" className="flex gap-4 text-sm">
      <Link href="/admin" className="underline">Overview</Link>
    </nav>
  );
}
