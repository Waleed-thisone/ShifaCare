import { PrismaClient } from "@prisma/client";

// Clean a pasted connection string: trim whitespace/newlines and strip
// surrounding quotes that copy-paste into dashboards often adds.
function cleanUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  let v = raw.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  return v || undefined;
}

// Prisma singleton (globalThis cache survives Next.js dev hot-reloads).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const databaseUrl = cleanUrl(process.env.DATABASE_URL);

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient(
    databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined,
  );

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
