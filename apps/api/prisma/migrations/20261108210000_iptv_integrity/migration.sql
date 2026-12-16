-- Integridade de listas M3U: status por entrada + histórico de verificações.

ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityStatus" TEXT;
ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityHttpCode" INTEGER;
ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityReason" TEXT;
ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "integrityCheckedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "IptvEntry_integrityStatus_idx" ON "IptvEntry"("integrityStatus");

CREATE TABLE IF NOT EXISTS "IptvIntegrityRun" (
  "id" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "activityId" TEXT,
  "status" TEXT NOT NULL,
  "total" INTEGER NOT NULL DEFAULT 0,
  "processed" INTEGER NOT NULL DEFAULT 0,
  "ok" INTEGER NOT NULL DEFAULT 0,
  "invalid" INTEGER NOT NULL DEFAULT 0,
  "temporary" INTEGER NOT NULL DEFAULT 0,
  "auth" INTEGER NOT NULL DEFAULT 0,
  "incompatible" INTEGER NOT NULL DEFAULT 0,
  "unchecked" INTEGER NOT NULL DEFAULT 0,
  "removed" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "durationMs" INTEGER,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IptvIntegrityRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "IptvIntegrityRun_sourceId_idx" ON "IptvIntegrityRun"("sourceId");
CREATE INDEX IF NOT EXISTS "IptvIntegrityRun_status_idx" ON "IptvIntegrityRun"("status");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'IptvIntegrityRun_sourceId_fkey'
  ) THEN
    ALTER TABLE "IptvIntegrityRun"
      ADD CONSTRAINT "IptvIntegrityRun_sourceId_fkey"
      FOREIGN KEY ("sourceId") REFERENCES "IptvSource"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
