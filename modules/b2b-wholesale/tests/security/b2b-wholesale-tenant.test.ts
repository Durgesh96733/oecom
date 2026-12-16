import { describe, expect, it } from "vitest";
import { POST as decideApproval } from "@/app/api/approvals/[id]/[decision]/route";
import { POST as decideQuote } from "@/app/api/quotes/[id]/[decision]/route";
import { db } from "@/lib/db";
import { createUser, params, req, signIn } from "../helpers";
import { company } from "./b2b-experience-fixtures";
import { tiered, unitFor } from "./b2b-wholesale-fixtures";

describe("B2B-01 wholesale data stays inside the company", () => {
  it("retail customers and members of pending companies pay retail; approved members get tiers", async () => {
    const p = await tiered();
    const retail = await createUser();
    expect((await unitFor(await signIn(retail.email), retail.id, p.id, 60)).unit).toBe(1000);
    expect((await unitFor("", null, p.id, 60)).unit).toBe(1000);
    const pending = await company({ status: "pending", roles: ["buyer"] });
    expect((await unitFor(pending.m.buyer.cookie, pending.m.buyer.user.id, p.id, 60)).unit).toBe(1000);
    const approved = await company({ roles: ["buyer"] });
    expect((await unitFor(approved.m.buyer.cookie, approved.m.buyer.user.id, p.id, 60)).unit).toBe(800);
  });

  it("a suspended company loses wholesale prices at once", async () => {
    const { company: c, m } = await company({ roles: ["buyer"] });
    const p = await tiered();
    await db.company.update({ where: { id: c.id }, data: { status: "suspended" } });
    expect((await unitFor(m.buyer.cookie, m.buyer.user.id, p.id, 60)).unit).toBe(1000);
  });

  it("another company's approvals and quotes are invisible (404), whatever the role", async () => {
    const a = await company();
    const b = await company();
    const approval = await db.approval.create({ data: { companyId: a.company.id, requestedById: a.m.buyer.user.id, cartId: crypto.randomUUID(), cartVersion: 1, totalMinor: 100, currency: "USD", stepDataHash: "x", linesJson: "[]" } });
    const quote = await db.quote.create({ data: { companyId: a.company.id, requestedById: a.m.buyer.user.id, currency: "USD", linesJson: "[]", stepDataJson: "{}" } });
    for (const role of ["admin", "approver"] as const) {
      expect((await decideApproval(req("POST", `/api/approvals/${approval.id}/approve`, { body: {}, cookie: b.m[role].cookie }), params({ id: approval.id, decision: "approve" }))).status).toBe(404);
      expect((await decideQuote(req("POST", `/api/quotes/${quote.id}/decline`, { body: {}, cookie: b.m[role].cookie }), params({ id: quote.id, decision: "decline" }))).status).toBe(404);
    }
    expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).status).toBe("pending");
    expect((await db.quote.findUniqueOrThrow({ where: { id: quote.id } })).status).toBe("requested");
  });
});
