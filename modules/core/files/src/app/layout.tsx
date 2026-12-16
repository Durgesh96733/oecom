import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import SignOut from "@/components/client/SignOut";
import { getActor } from "@/lib/session";
import { STORE_NAME } from "@/lib/store";
import "@/styles/globals.css";

export const metadata: Metadata = { title: { default: STORE_NAME, template: `%s · ${STORE_NAME}` } };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading headers makes every page dynamic, so each response gets its own CSP nonce.
  const h = await headers();
  const actor = await getActor(h);
  return (
    <html lang="en">
      <body className="min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link href="/" className="font-display text-xl">{STORE_NAME}</Link>
            <nav aria-label="Main" className="flex items-center gap-5 text-sm">
              <Link href="/products">Shop</Link>
              <Link href="/cart">Cart</Link>
              {actor.kind === "user" ? (<><Link href="/account">Account</Link><SignOut /></>) : <Link href="/sign-in">Sign in</Link>}
            </nav>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-6 py-10">{children}</main>
      </body>
    </html>
  );
}
