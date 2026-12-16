import AuthForm from "@/components/client/AuthForm";

export const metadata = { title: "Create account" };

export default function SignUp() {
  return (
    <div className="mx-auto max-w-sm">
      <h1 className="mb-6 font-display text-3xl">Create an account</h1>
      <AuthForm mode="sign-up" next="/account" />
    </div>
  );
}
