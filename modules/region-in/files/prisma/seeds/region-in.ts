import type { PrismaClient } from "../../src/generated/prisma/client";

/** Sample GST rates: 5% for food (perishable), 18% otherwise; a generic HSN code for samples. */
export default async function seed(db: PrismaClient): Promise<void> {
  await db.product.updateMany({ where: { kind: "perishable" }, data: { gstRateBp: 500 } });
  await db.product.updateMany({ where: { hsnCode: null }, data: { hsnCode: "9999" } });
  console.log("region-in: set sample GST rates and HSN codes (review them for your products)");
}

/** Products created by other modules' seeds get the same defaults. */
export async function afterAll(db: PrismaClient): Promise<void> {
  await db.product.updateMany({ where: { kind: "perishable", gstRateBp: 1800 }, data: { gstRateBp: 500 } });
  await db.product.updateMany({ where: { hsnCode: null }, data: { hsnCode: "9999" } });
}
