import { PrismaClient } from "@prisma/client";

// One PrismaClient per process (Next.js dev hot-reload would otherwise open many pools).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ["warn", "error"],
    // Serverless runtime uses the pooled URL (Vercel + Prisma Postgres); migrations keep the direct DATABASE_URL.
    datasourceUrl: process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL,
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
