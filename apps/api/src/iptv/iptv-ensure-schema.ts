import type { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';

/**
 * Alinha colunas/tabelas IPTV necessárias à identificação e feeds.
 * Idempotente — seguro em onModuleInit da API.
 */
export async function ensureIptvSchema(prisma: PrismaService, logger?: Logger) {
  const statements = [
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT`,
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "importRunId" TEXT`,
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "feedId" TEXT`,
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "identifyMethod" TEXT`,
    `ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "identifyConfidence" TEXT`,
    `CREATE INDEX IF NOT EXISTS "IptvEntry_hidden_idx" ON "IptvEntry"("hidden")`,
    `CREATE INDEX IF NOT EXISTS "IptvEntry_importRunId_idx" ON "IptvEntry"("importRunId")`,
    `CREATE INDEX IF NOT EXISTS "IptvEntry_feedId_idx" ON "IptvEntry"("feedId")`,
    `CREATE INDEX IF NOT EXISTS "IptvEntry_identifyMethod_idx" ON "IptvEntry"("identifyMethod")`,
    `CREATE TABLE IF NOT EXISTS "IptvFeed" (
      "id" TEXT NOT NULL,
      "sourceId" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "originKind" TEXT NOT NULL,
      "originUrl" TEXT,
      "originLabel" TEXT,
      "enabled" BOOLEAN NOT NULL DEFAULT true,
      "lastImportAt" TIMESTAMP(3),
      "lastImportStatus" TEXT,
      "lastError" TEXT,
      "entryCount" INTEGER NOT NULL DEFAULT 0,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "IptvFeed_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE INDEX IF NOT EXISTS "IptvFeed_sourceId_idx" ON "IptvFeed"("sourceId")`,
    `CREATE INDEX IF NOT EXISTS "IptvFeed_enabled_idx" ON "IptvFeed"("enabled")`,
    `CREATE TABLE IF NOT EXISTS "IptvImportRun" (
      "id" TEXT NOT NULL,
      "sourceId" TEXT NOT NULL,
      "feedId" TEXT,
      "feedName" TEXT,
      "activityId" TEXT,
      "status" TEXT NOT NULL,
      "originKind" TEXT NOT NULL,
      "originLabel" TEXT,
      "totalFound" INTEGER NOT NULL DEFAULT 0,
      "approved" INTEGER NOT NULL DEFAULT 0,
      "rejected" INTEGER NOT NULL DEFAULT 0,
      "problems" INTEGER NOT NULL DEFAULT 0,
      "unavailable" INTEGER NOT NULL DEFAULT 0,
      "unverifiable" INTEGER NOT NULL DEFAULT 0,
      "pendingIdentify" INTEGER NOT NULL DEFAULT 0,
      "identified" INTEGER NOT NULL DEFAULT 0,
      "byPoster" INTEGER NOT NULL DEFAULT 0,
      "byNameYear" INTEGER NOT NULL DEFAULT 0,
      "byName" INTEGER NOT NULL DEFAULT 0,
      "ambiguous" INTEGER NOT NULL DEFAULT 0,
      "details" JSONB,
      "error" TEXT,
      "startedAt" TIMESTAMP(3),
      "finishedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "IptvImportRun_pkey" PRIMARY KEY ("id")
    )`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "feedId" TEXT`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "feedName" TEXT`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "byPoster" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "byNameYear" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "byName" INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE "IptvImportRun" ADD COLUMN IF NOT EXISTS "ambiguous" INTEGER NOT NULL DEFAULT 0`,
    `CREATE INDEX IF NOT EXISTS "IptvImportRun_sourceId_idx" ON "IptvImportRun"("sourceId")`,
    `CREATE INDEX IF NOT EXISTS "IptvImportRun_feedId_idx" ON "IptvImportRun"("feedId")`,
    `CREATE INDEX IF NOT EXISTS "IptvImportRun_status_idx" ON "IptvImportRun"("status")`,
  ];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      logger?.debug(
        `ensureIptvSchema: ${error instanceof Error ? error.message : 'falha'}`,
      );
    }
  }
}
