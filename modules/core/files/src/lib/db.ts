import "server-only";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";

/**
 * One Prisma client per process. SQLite (libSQL) in development, PostgreSQL in staging/production.
 * Only Prisma's query builders are used anywhere in this app: raw SQL is banned by lint rules.
 */
function create(): PrismaClient {
  const url = env().DATABASE_URL;
  const adapter = url.startsWith("file:") ? new PrismaLibSql({ url }) : new PrismaPg({ connectionString: url });
  return new PrismaClient({ adapter });
}

const g = globalThis as unknown as { __storeDb?: PrismaClient };
export const db: PrismaClient = g.__storeDb ?? create();
if (process.env.NODE_ENV !== "production") g.__storeDb = db;

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
