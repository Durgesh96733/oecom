import { describe, expect, it, vi } from "vitest";
import { POST as accept } from "@/app/api/company/invites/accept/route";
import { POST as invite } from "@/app/api/company/invites/route";
import { db } from "@/lib/db";
import { createUser, req, signIn } from "../helpers";
import { company } from "./b2b-experience-fixtures";

/** Sends an invitation and returns the token from the (development console) e-mail. */
async function sendInvite(cookie: string, email: string, role = "buyer") {
  const spy = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const res = await invite(req("POST", "/api/company/invites", { body: { email, role }, cookie }));
  const text = spy.mock.calls.map((c) => String(c[0])).join("\n");
  spy.mockRestore();
  return { res, token: text.match(/\/account\/join#([A-Za-z0-9_-]{43})/)?.[1] ?? "" };
}
const join = (cookie: string, token: string) => accept(req("POST", "/api/company/invites/accept", { body: { token }, cookie }));

describe("B2BX-04 invitations", () => {
  it("only admins of approved companies invite; the token is stored only as a hash", async () => {
    const { m } = await company();
    expect((await sendInvite(m.buyer.cookie, "x@example.test")).res.status).toBe(403);
    const pending = await company({ status: "pending", roles: ["admin"] });
    expect((await sendInvite(pending.m.admin.cookie, "x@example.test")).res.status).toBe(403);
    const { res, token } = await sendInvite(m.admin.cookie, "New.Person@Example.test");
    expect(res.status).toBe(200);
    expect(token).toHaveLength(43);
    const rows = await db.companyInvite.findMany({ where: { email: "new.person@example.test" } });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("a forwarded link does not work for another account; the invited account joins once", async () => {
    const { company: c, m } = await company();
    const invitee = await createUser();
    const { token } = await sendInvite(m.admin.cookie, invitee.email, "approver");
    const stranger = await createUser();
    expect((await join(await signIn(stranger.email), token)).status).toBe(404);
    const cookie = await signIn(invitee.email);
    expect((await join(cookie, token)).status).toBe(200);
    expect(await db.companyMember.findUniqueOrThrow({ where: { userId: invitee.id } })).toMatchObject({ companyId: c.id, role: "approver" });
    expect((await join(cookie, token)).status).toBe(404);
  });

  it("expired, malformed or unknown tokens are refused; a member of another company cannot join", async () => {
    const { m } = await company();
    const invitee = await createUser();
    const { token } = await sendInvite(m.admin.cookie, invitee.email);
    await db.companyInvite.updateMany({ where: { email: invitee.email.toLowerCase() }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const cookie = await signIn(invitee.email);
    expect((await join(cookie, token)).status).toBe(404);
    expect((await join(cookie, "short")).status).toBe(400);
    expect((await join(cookie, "A".repeat(43))).status).toBe(404);
    const other = await company({ roles: ["buyer"] });
    const t2 = (await sendInvite(m.admin.cookie, other.m.buyer.user.email)).token;
    expect((await join(other.m.buyer.cookie, t2)).status).toBe(409);
  });

  it("at most 20 open invitations per company", async () => {
    const { m } = await company({ roles: ["admin"] });
    for (let i = 0; i < 20; i++) {
      await db.companyInvite.create({ data: { companyId: (await db.companyMember.findUniqueOrThrow({ where: { userId: m.admin.user.id } })).companyId, email: `x${i}@example.test`, role: "buyer", tokenHash: crypto.randomUUID(), expiresAt: new Date(Date.now() + 86_400_000), createdById: m.admin.user.id } });
    }
    expect((await sendInvite(m.admin.cookie, "one-more@example.test")).res.status).toBe(409);
  });
});
