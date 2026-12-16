-- Preserva tentativas de identificação TMDB entre syncs (sem apagar vínculos).

ALTER TABLE "IptvEntry" ADD COLUMN IF NOT EXISTS "identifyStatus" TEXT;

CREATE INDEX IF NOT EXISTS "IptvEntry_identifyStatus_idx" ON "IptvEntry"("identifyStatus");
