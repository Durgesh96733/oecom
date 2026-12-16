import type { PrismaClient } from "../../src/generated/prisma/client";

/** Nothing to seed: companies are created by customers and approved by the store admin. */
export default async function seed(_db: PrismaClient): Promise<void> {
  console.log("b2b-experience: no sample data (customers create companies; you approve them in admin)");
}
