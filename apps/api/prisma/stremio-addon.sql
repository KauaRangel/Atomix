CREATE TABLE IF NOT EXISTS "StremioAddon" (
  "id" TEXT NOT NULL,
  "manifestUrl" TEXT NOT NULL,
  "transportUrl" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "version" TEXT,
  "logo" TEXT,
  "types" JSONB NOT NULL,
  "resources" JSONB NOT NULL,
  "idPrefixes" JSONB,
  "catalogs" JSONB,
  "behaviorHints" JSONB,
  "config" JSONB,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "lastCheckedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StremioAddon_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "StremioAddon_transportUrl_key" ON "StremioAddon"("transportUrl");
CREATE INDEX IF NOT EXISTS "StremioAddon_enabled_idx" ON "StremioAddon"("enabled");
