import { describe, expect, it } from "vitest";
import { POST as decide } from "@/app/api/approvals/[id]/[decision]/route";
import { POST as requestApproval } from "@/app/api/approvals/route";
import { db } from "@/lib/db";
import { addToCart, params, placeOrderVia, product, req } from "../helpers";
import { company, completeCompanySteps } from "./b2b-experience-fixtures";

async function buyerAtCheckout(limitMinor: number, priceMinor = 5_000) {
  const c = await company({ limitMinor });
  const cookie = await addToCart((await product({ priceMinor, stock: null })).id, 1, c.m.buyer.cookie);
  await completeCompanySteps(cookie, "PO-1");
  return { ...c, cookie };
}
const ask = (cookie: string) => requestApproval(req("POST", "/api/approvals", { body: {}, cookie }));
const decideAs = (cookie: string, id: string, decision: "approve" | "reject") => decide(req("POST", `/api/approvals/${id}/${decision}`, { body: {}, cookie }), params({ id, decision }));

describe("B2B-04 order approval", () => {
  it("a buyer above the limit cannot pay without approval; within the limit they can", async () => {
    const over = await buyerAtCheckout(1_000);
    const res = await placeOrderVia(over.cookie);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("approval_required");
    expect(await db.order.count({ where: { userId: over.m.buyer.user.id } })).toBe(0);
    const within = await buyerAtCheckout(10_000);
    expect((await placeOrderVia(within.cookie)).status).toBe(200);
  });

  it("the buyer cannot approve their own request; an approver of the same company can, once", async () => {
    const c = await buyerAtCheckout(1_000);
    const r = await ask(c.cookie);
    expect(r.status).toBe(200);
    const { approval } = (await r.json()) as { approval: { id: string } };
    expect((await decideAs(c.m.buyer.cookie, approval.id, "approve")).status).toBe(403);
    expect((await decideAs(c.m.approver.cookie, approval.id, "approve")).status).toBe(200);
    expect((await decideAs(c.m.admin.cookie, approval.id, "reject")).status).toBe(409);
    expect((await placeOrderVia(c.cookie)).status).toBe(200);
    expect(await db.auditLog.count({ where: { target: `approval:${approval.id}` } })).toBe(2);
  });

  it("an admin or approver cannot approve a request they made themselves", async () => {
    const c = await company({ limitMinor: 1_000 });
    await db.companyMember.update({ where: { id: c.m.approver.member.id }, data: { role: "buyer" } });
    const cookie = await addToCart((await product({ priceMinor: 5_000, stock: null })).id, 1, c.m.approver.cookie);
    await completeCompanySteps(cookie);
    const { approval } = (await (await ask(cookie)).json()) as { approval: { id: string } };
    await db.companyMember.update({ where: { id: c.m.approver.member.id }, data: { role: "approver" } });
    expect((await decideAs(c.m.approver.cookie, approval.id, "approve")).status).toBe(403);
  });

  it("changing the cart after approval needs a new approval (B2B-02)", async () => {
    const c = await buyerAtCheckout(1_000);
    const { approval } = (await (await ask(c.cookie)).json()) as { approval: { id: string } };
    expect((await decideAs(c.m.approver.cookie, approval.id, "approve")).status).toBe(200);
    const more = await addToCart((await product({ priceMinor: 10_000, stock: null })).id, 3, c.cookie);
    await completeCompanySteps(more);
    const res = await placeOrderVia(more);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("approval_required");
  });

  it("changing the checkout details after approval (address, PO…) needs a new approval, even at the same total (RT-27)", async () => {
    const c = await buyerAtCheckout(1_000);
    const { approval } = (await (await ask(c.cookie)).json()) as { approval: { id: string } };
    expect((await decideAs(c.m.approver.cookie, approval.id, "approve")).status).toBe(200);
    // Same cart, same total — only the PO (step data) changes; a shipping address change works the same way.
    await completeCompanySteps(c.cookie, "PO-OTHER");
    const res = await placeOrderVia(c.cookie);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("approval_required");
  });

  it("a rejected request blocks payment and cannot be re-asked for the same cart", async () => {
    const c = await buyerAtCheckout(1_000);
    const { approval } = (await (await ask(c.cookie)).json()) as { approval: { id: string } };
    expect((await decideAs(c.m.admin.cookie, approval.id, "reject")).status).toBe(200);
    expect((await placeOrderVia(c.cookie)).status).toBe(409);
    expect((await ask(c.cookie)).status).toBe(409);
  });

  it("approvers and admins pay above the limit without approval; approval requests need a completed checkout", async () => {
    const c = await company({ limitMinor: 1_000 });
    const cookie = await addToCart((await product({ priceMinor: 5_000, stock: null })).id, 1, c.m.approver.cookie);
    await completeCompanySteps(cookie);
    expect((await placeOrderVia(cookie)).status).toBe(200);
    const fresh = await addToCart((await product({ priceMinor: 5_000, stock: null })).id, 1, c.m.buyer.cookie);
    expect((await ask(fresh)).status).toBe(409);
  });
});
