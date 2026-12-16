import Link from "next/link";

export default function AccountNav() {
  return (
    <nav aria-label="Account" className="flex gap-4 text-sm">
      <Link href="/account" className="underline">Orders</Link>
      <Link href="/account/security" className="underline">Security</Link>
    </nav>
  );
}
