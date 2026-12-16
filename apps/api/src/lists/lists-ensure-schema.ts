import type { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';

/**
 * Cria tabelas da fundação de descoberta/importação de listas.
 * Idempotente — seguro em onModuleInit da API.
 */
export async function ensureListsSchema(prisma: PrismaService, logger?: Logger) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS "ListProviderConnection" (
      "id" TEXT NOT NULL,
      "provider" TEXT NOT NULL,
      "accountId" TEXT,
      "profileId" TEXT,
      "status" TEXT NOT NULL DEFAULT 'disconnected',
      "displayName" TEXT,
      "externalUserId" TEXT,
      "credentialsEnc" TEXT,
      "scopes" TEXT,
      "connectedAt" TIMESTAMP(3),
      "lastError" TEXT,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ListProviderConnection_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "ListProviderConnection_provider_accountId_profileId_key"
      ON "ListProviderConnection"("provider", "accountId", "profileId")`,
    `CREATE INDEX IF NOT EXISTS "ListProviderConnection_provider_idx"
      ON "ListProviderConnection"("provider")`,
    `CREATE INDEX IF NOT EXISTS "ListProviderConnection_accountId_idx"
      ON "ListProviderConnection"("accountId")`,
    `CREATE TABLE IF NOT EXISTS "ImportedList" (
      "id" TEXT NOT NULL,
      "connectionId" TEXT,
      "provider" TEXT NOT NULL,
      "externalId" TEXT NOT NULL,
      "listUrl" TEXT,
      "originalName" TEXT NOT NULL,
      "originalDescription" TEXT,
      "creatorName" TEXT,
      "contentKind" TEXT,
      "shelfId" TEXT NOT NULL,
      "syncMode" TEXT NOT NULL DEFAULT 'manual',
      "syncPaused" BOOLEAN NOT NULL DEFAULT false,
      "lastSyncedAt" TIMESTAMP(3),
      "lastSyncStatus" TEXT,
      "lastError" TEXT,
      "itemCount" INTEGER,
      "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ImportedList_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "ImportedList_provider_externalId_shelfId_key"
      ON "ImportedList"("provider", "externalId", "shelfId")`,
    `CREATE INDEX IF NOT EXISTS "ImportedList_shelfId_idx" ON "ImportedList"("shelfId")`,
    `CREATE INDEX IF NOT EXISTS "ImportedList_provider_idx" ON "ImportedList"("provider")`,
    `CREATE INDEX IF NOT EXISTS "ImportedList_connectionId_idx" ON "ImportedList"("connectionId")`,
    `CREATE TABLE IF NOT EXISTS "ImportedListSnapshot" (
      "id" TEXT NOT NULL,
      "importedListId" TEXT NOT NULL,
      "contentHash" TEXT NOT NULL,
      "itemCount" INTEGER NOT NULL DEFAULT 0,
      "items" JSONB NOT NULL,
      "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ImportedListSnapshot_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE INDEX IF NOT EXISTS "ImportedListSnapshot_importedListId_fetchedAt_idx"
      ON "ImportedListSnapshot"("importedListId", "fetchedAt")`,
  ];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      logger?.debug(
        `ensureListsSchema: ${error instanceof Error ? error.message : 'falha'}`,
      );
    }
  }

  // FKs em bloco separado (podem já existir).
  const fks = [
    `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ImportedList_connectionId_fkey'
      ) THEN
        ALTER TABLE "ImportedList"
          ADD CONSTRAINT "ImportedList_connectionId_fkey"
          FOREIGN KEY ("connectionId") REFERENCES "ListProviderConnection"("id")
          ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    END $$`,
    `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ImportedListSnapshot_importedListId_fkey'
      ) THEN
        ALTER TABLE "ImportedListSnapshot"
          ADD CONSTRAINT "ImportedListSnapshot_importedListId_fkey"
          FOREIGN KEY ("importedListId") REFERENCES "ImportedList"("id")
          ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$`,
  ];

  for (const sql of fks) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (error) {
      logger?.debug(
        `ensureListsSchema FK: ${error instanceof Error ? error.message : 'falha'}`,
      );
    }
  }
}
