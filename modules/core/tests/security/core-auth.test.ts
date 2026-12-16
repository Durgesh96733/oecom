import { describe, expect, it } from "vitest";
import { POST as authPost } from "@/app/api/auth/[...all]/route";
import { db } from "@/lib/db";
import { createUser, PASSWORD, req } from "../helpers";

const signUp = (email: string, password = PASSWORD, ip?: string) => authPost(req("POST", "/api/auth/sign-up/email", { body: { email, password, name: "Someone" }, ...(ip ? { ip } : {}) }));
const signIn = (email: string, password: string, ip?: string) => authPost(req("POST", "/api/auth/sign-in/email", { body: { email, password }, ...(ip ? { ip } : {}) }));

describe("CORE-06 authentication abuse", () => {
  it("sign-up gives the same answer for new and already-registered addresses (no enumeration)", async () => {
    const existing = await createUser();
    const a = await signUp(`new-${crypto.randomUUID()}@example.test`);
    const b = await signUp(existing.email);
    expect(a.status).toBe(200);
    expect(b.status).toBe(a.status);
    expect(await b.json()).toEqual(await a.json());
    expect(b.headers.getSetCookie()).toEqual(a.headers.getSetCookie());
  });

  it("sign-in gives the same answer for an unknown address and a wrong password", async () => {
    const u = await createUser();
    const unknown = await signIn(`nobody-${crypto.randomUUID()}@example.test`, "wrong-password-123456");
    const wrong = await signIn(u.email, "wrong-password-123456");
    expect(unknown.status).toBe(wrong.status);
    expect((await unknown.json()).message).toBe((await wrong.json()).message);
  });

  it("sign-up never signs the user in before e-mail verification", async () => {
    const res = await signUp(`v-${crypto.randomUUID()}@example.test`);
    expect(res.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(false);
  });

  it("unverified accounts cannot sign in", async () => {
    const u = await createUser({ verified: false });
    expect((await signIn(u.email, PASSWORD)).ok).toBe(false);
  });

  it("short passwords are refused", async () => {
    const res = await signUp(`short-${crypto.randomUUID()}@example.test`, "short");
    expect(res.status).toBe(400);
  });

  it("passwords are stored as Argon2id hashes", async () => {
    const u = await createUser();
    const acc = await db.account.findFirstOrThrow({ where: { userId: u.id } });
    expect(acc.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it("brute force: the 6th attempt in a minute for one account is rate limited", async () => {
    const u = await createUser();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await signIn(u.email, `wrong-password-${i}xxxxx`)).status);
    expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it("cross-site sign-in POST is refused", async () => {
    const res = await authPost(req("POST", "/api/auth/sign-in/email", { body: { email: "a@b.c", password: "x" }, origin: "https://evil.example" }));
    expect(res.status).toBe(403);
  });
});
