import Link from "next/link";
import StepSubmit from "@/components/client/StepSubmit";
import { optionalSlot } from "@/lib/slots";
import StepFrame from "./StepFrame";
import type { StepProps } from "./types";

export default function AccountStep({ status, signedIn, emailVerified, guest }: StepProps) {
  // A module may offer guest checkout here (slot "accountStep.guest", D17).
  const Guest = optionalSlot("accountStep.guest");
  return (
    <StepFrame title="Your account" status={status}>
      {!signedIn ? (
        <>
          <p className="text-sm"><Link className="underline" href="/sign-in?next=/checkout">Sign in</Link> or <Link className="underline" href="/sign-up">create an account</Link> to continue.</p>
          {Guest && status === "current" ? <Guest /> : null}
        </>
      ) : guest ? (
        <StepSubmit stepId="account" label="Continue as guest" />
      ) : !emailVerified ? (
        <p className="text-sm">Please confirm your e-mail address first (check your inbox).</p>
      ) : (
        <StepSubmit stepId="account" label="Continue as signed-in customer" />
      )}
    </StepFrame>
  );
}
