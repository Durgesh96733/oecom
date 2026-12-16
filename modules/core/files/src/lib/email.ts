import "server-only";
import { env } from "./env";
import { log } from "./log";

/**
 * Outgoing e-mail. `console` prints to the server log (development/test only — env validation
 * refuses it elsewhere). `resend` posts to a fixed host with a timeout: no user-controlled URL is
 * ever fetched (ssrf-guard).
 */
export interface Mail {
  to: string;
  subject: string;
  text: string;
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export async function sendMail(mail: Mail): Promise<void> {
  // Placeholder addresses (guest accounts, D17) are on the reserved .invalid domain: never sent.
  if (/\.invalid$/i.test(mail.to.trim())) {
    log.warn("refused to send e-mail to a placeholder address");
    return;
  }
  const e = env();
  if (e.EMAIL_PROVIDER === "console") {
    // Links in dev mails are needed to test flows; never enabled outside development/test.
    console.log(`\n[dev e-mail] to=${mail.to}\nsubject: ${mail.subject}\n${mail.text}\n`);
    return;
  }
  const res = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${e.RESEND_API_KEY ?? ""}`, "content-type": "application/json" },
    body: JSON.stringify({ from: e.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
  });
  if (!res.ok) {
    log.error("email delivery failed", { status: res.status });
    throw new Error("email delivery failed");
  }
}
