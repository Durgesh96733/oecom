import "server-only";
import type { Tx } from "@/lib/db";

/** A method serves a country if it lists it, or if it is a "*" (rest of world) method. */
export function serves(method: { countries: string; active: boolean }, country: string): boolean {
  if (!method.active) return false;
  if (method.countries === "*") return true;
  return method.countries.split(",").map((c) => c.trim()).includes(country);
}

/** Methods for a destination. Domestic/listed methods win over "*" methods. */
export async function methodsFor(tx: Tx, country: string, currency: string) {
  const all = await tx.shippingMethod.findMany({ where: { active: true, currency }, orderBy: { priceMinor: "asc" } });
  const listed = all.filter((m) => m.countries !== "*" && serves(m, country));
  return listed.length > 0 ? listed : all.filter((m) => m.countries === "*");
}

/** Shipping cost for a method and subtotal, from the database only. */
export function shippingCost(method: { priceMinor: number; freeOverMinor: number | null }, subtotalMinor: number): number {
  return method.freeOverMinor !== null && subtotalMinor >= method.freeOverMinor ? 0 : method.priceMinor;
}

/** Shape of what the checkout steps store on the server. */
export interface StoredAddress {
  addressId: string | null;
  country: string;
  snapshot: Record<string, string | undefined>;
}
export interface StoredMethod {
  methodId: string;
}
export const storedAddress = (data: Readonly<Record<string, unknown>>) => data["shipping-address"] as StoredAddress | undefined;
export const storedMethod = (data: Readonly<Record<string, unknown>>) => data["shipping-method"] as StoredMethod | undefined;
