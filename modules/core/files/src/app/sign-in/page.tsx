import Link from "next/link";
import AuthForm from "@/components/client/AuthForm";
import { safeRedirect } from "@/lib/http/security";

export const metadata = { title: "Sign in" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 font-display text-3xl">Sign in</h1>
      {/* Only same-origin paths are accepted as redirect targets (safe-redirects). */}
      <AuthForm mode="sign-in" next={safeRedirect(next, "/account")} />
      <p className="mt-6 text-sm">New here? <Link className="underline" href="/sign-up">Create an account</Link></p>
    </div>
  );
}
