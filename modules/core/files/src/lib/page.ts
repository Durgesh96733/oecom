import "server-only";
import { headers } from "next/headers";
import { readCartToken } from "./cart";
import { getActor } from "./session";

/** Server components: the current actor and cart token, from the incoming request. */
export async function pageContext() {
  const h = await headers();
  return { actor: await getActor(h), cartToken: readCartToken(h) };
}
