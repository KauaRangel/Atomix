import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service.js';

export type ImportUpsertRow = {
  sourceId: string;
  feedId: string | null;
  importRunId: string;
  contentType: string;
  name: string;
  groupTitle: string | null;
  tvgId: string | null;
  logoUrl: string | null;
  streamUrl: string;
  season: number | null;
  episode: number | null;
  year: number | null;
  catalogKey: string;
  integrityStatus: string | null;
  integrityHttpCode: number | null;
  integrityReason: string | null;
};

/**
 * Upsert em lote por (sourceId, catalogKey).
 * Preserva tmdbId/identify* de linhas existentes; atualiza stream e metadados M3U.
 */
export async function upsertImportEntryBatch(
  prisma: PrismaService,
  rows: ImportUpsertRow[],
) {
  if (rows.length === 0) {
    return;
  }
  const now = new Date();
  const values = rows.map((row) => {
    const checkedAt = row.integrityStatus ? now : null;
    return Prisma.sql`(
      ${randomUUID()},
      ${row.sourceId},
      ${row.feedId},
      ${row.contentType},
      ${row.name},
      ${row.groupTitle},
      ${row.tvgId},
      ${row.logoUrl},
      ${row.streamUrl},
      ${row.season},
      ${row.episode},
      ${row.year},
      ${row.catalogKey},
      true,
      false,
      ${null},
      ${row.importRunId},
      ${row.integrityStatus},
      ${row.integrityHttpCode},
      ${row.integrityReason},
      ${checkedAt},
      ${now},
      ${now}
    )`;
  });

  await prisma.$executeRaw`
    INSERT INTO "IptvEntry" (
      "id",
      "sourceId",
      "feedId",
      "contentType",
      "name",
      "groupTitle",
      "tvgId",
      "logoUrl",
      "streamUrl",
      "season",
      "episode",
      "year",
      "catalogKey",
      "available",
      "hidden",
      "hiddenReason",
      "importRunId",
      "integrityStatus",
      "integrityHttpCode",
      "integrityReason",
      "integrityCheckedAt",
      "createdAt",
      "updatedAt"
    )
    VALUES ${Prisma.join(values)}
    ON CONFLICT ("sourceId", "catalogKey") DO UPDATE SET
      "feedId" = COALESCE(EXCLUDED."feedId", "IptvEntry"."feedId"),
      "contentType" = EXCLUDED."contentType",
      "name" = EXCLUDED."name",
      "groupTitle" = EXCLUDED."groupTitle",
      "tvgId" = EXCLUDED."tvgId",
      "logoUrl" = EXCLUDED."logoUrl",
      "streamUrl" = EXCLUDED."streamUrl",
      "season" = EXCLUDED."season",
      "episode" = EXCLUDED."episode",
      "year" = COALESCE(EXCLUDED."year", "IptvEntry"."year"),
      "available" = true,
      "hidden" = false,
      "hiddenReason" = NULL,
      "importRunId" = EXCLUDED."importRunId",
      "integrityStatus" = COALESCE(EXCLUDED."integrityStatus", "IptvEntry"."integrityStatus"),
      "integrityHttpCode" = COALESCE(EXCLUDED."integrityHttpCode", "IptvEntry"."integrityHttpCode"),
      "integrityReason" = COALESCE(EXCLUDED."integrityReason", "IptvEntry"."integrityReason"),
      "integrityCheckedAt" = COALESCE(EXCLUDED."integrityCheckedAt", "IptvEntry"."integrityCheckedAt"),
      "updatedAt" = CURRENT_TIMESTAMP
  `;
}
