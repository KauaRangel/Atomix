-- Tabelas aditivas para segmentos de reprodução e tarefas de análise.
-- Não altera contas, perfis nem configurações já existentes.

CREATE TABLE IF NOT EXISTS "MediaSegment" (
  "id" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaSegment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "MediaSegment_itemId_idx" ON "MediaSegment"("itemId");

CREATE TABLE IF NOT EXISTS "ActivityTask" (
  "id" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityTask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ActivityTask_status_idx" ON "ActivityTask"("status");
