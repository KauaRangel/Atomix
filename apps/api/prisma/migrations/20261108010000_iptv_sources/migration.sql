-- Fontes M3U/M3U8 e entradas (canais ao vivo + VOD).

CREATE TABLE IF NOT EXISTS "IptvSource" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "url" TEXT,
  "filePath" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastSyncAt" TIMESTAMP(3),
  "lastSyncStatus" TEXT,
  "lastError" TEXT,
  "entryCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IptvSource_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "IptvEntry" (
  "id" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "groupTitle" TEXT,
  "tvgId" TEXT,
  "logoUrl" TEXT,
  "streamUrl" TEXT NOT NULL,
  "season" INTEGER,
  "episode" INTEGER,
  "year" INTEGER,
  "tmdbId" INTEGER,
  "catalogKey" TEXT NOT NULL,
  "available" BOOLEAN NOT NULL DEFAULT true,
  "rawAttrs" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IptvEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IptvEntry_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "IptvSource"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "IptvEntry_sourceId_catalogKey_key" ON "IptvEntry"("sourceId", "catalogKey");
CREATE INDEX IF NOT EXISTS "IptvEntry_sourceId_idx" ON "IptvEntry"("sourceId");
CREATE INDEX IF NOT EXISTS "IptvEntry_contentType_available_idx" ON "IptvEntry"("contentType", "available");
CREATE INDEX IF NOT EXISTS "IptvEntry_tmdbId_idx" ON "IptvEntry"("tmdbId");
CREATE INDEX IF NOT EXISTS "IptvEntry_catalogKey_idx" ON "IptvEntry"("catalogKey");
