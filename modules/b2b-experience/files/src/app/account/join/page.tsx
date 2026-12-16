import { redirect } from "next/navigation";
import JoinCompany from "@/components/client/JoinCompany";
import { pageContext } from "@/lib/page";

export const metadata = { title: "Join your company" };

/** The invitation token is in the URL fragment (#…), which browsers never send to the server or in Referer headers. */
export default async function Join() {
  const { actor } = await pageContext();
  if (actor.kind !== "user") redirect("/sign-in?next=/account/join");
  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl">Join your company</h1>
      <JoinCompany />
    </div>
  );
}
