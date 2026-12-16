import { redirect } from "next/navigation";
import TwoFactorSetup from "@/components/client/TwoFactorSetup";
import { pageContext } from "@/lib/page";

export const metadata = { title: "Security" };

export default async function Security() {
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account/security");
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-6 font-display text-3xl">Security</h1>
      <TwoFactorSetup enabled={actor.mfa} />
    </div>
  );
}
