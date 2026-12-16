-- Listas próprias Atomix: ocultação, importações e campos auxiliares.

ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT;
ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "importRunId" TEXT;

CREATE INDEX IF NOT EXISTS "IptvEntry_hidden_idx" ON "IptvEntry"("hidden");
CREATE INDEX IF NOT EXISTS "IptvEntry_importRunId_idx" ON "IptvEntry"("importRunId");

CREATE TABLE IF NOT EXISTS "IptvImportRun" (
  "id" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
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
  "details" JSONB,
  "error" TEXT,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IptvImportRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "IptvImportRun_sourceId_idx" ON "IptvImportRun"("sourceId");
CREATE INDEX IF NOT EXISTS "IptvImportRun_status_idx" ON "IptvImportRun"("status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'IptvImportRun_sourceId_fkey'
  ) THEN
    ALTER TABLE "IptvImportRun"
      ADD CONSTRAINT "IptvImportRun_sourceId_fkey"
      FOREIGN KEY ("sourceId") REFERENCES "IptvSource"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
