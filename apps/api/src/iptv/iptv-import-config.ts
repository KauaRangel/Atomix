/**
 * Limites e knobs da importação M3U — uma fonte de verdade para API, upload e sync.
 * Valores via env; defaults pensados para listas grandes com streaming em disco.
 */

function envInt(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name]?.trim();
  const parsed = raw ? Number(raw) : fallback;
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function envBool(name: string, fallback: boolean) {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) {
    return fallback;
  }
  if (['1', 'true', 'yes', 'on'].includes(raw)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(raw)) {
    return false;
  }
  return fallback;
}

/** Limite de upload/download de playlist (bytes). Default 512 MiB. */
export function iptvUploadMaxBytes() {
  return envInt(
    'ATOMIX_IPTV_UPLOAD_MAX_BYTES',
    512 * 1024 * 1024,
    5 * 1024 * 1024,
    2 * 1024 * 1024 * 1024,
  );
}

/** Máximo de entradas por importação. Default 200_000. */
export function iptvMaxImportEntries() {
  return envInt('ATOMIX_IPTV_MAX_ENTRIES', 200_000, 1_000, 2_000_000);
}

/** Tamanho do lote de upsert no PostgreSQL. */
export function iptvImportUpsertBatchSize() {
  return envInt('ATOMIX_IPTV_IMPORT_BATCH_SIZE', 250, 25, 2_000);
}

/** Concorrência de probe de streams (quando habilitado). */
export function iptvImportProbeConcurrency() {
  return envInt('ATOMIX_IPTV_IMPORT_PROBE_CONCURRENCY', 4, 1, 16);
}

/**
 * Se true, sonda cada stream antes de gravar (comportamento clássico).
 * Listas grandes (acima de deferProbeBytes) adiam a sonda automaticamente.
 */
export function iptvImportProbeEnabled() {
  return envBool('ATOMIX_IPTV_IMPORT_PROBE', true);
}

/** Acima deste tamanho de arquivo, a importação grava sem probe (integridade depois). */
export function iptvDeferProbeBytes() {
  return envInt(
    'ATOMIX_IPTV_DEFER_PROBE_BYTES',
    32 * 1024 * 1024,
    1 * 1024 * 1024,
    512 * 1024 * 1024,
  );
}

/** Espaço livre mínimo exigido além do tamanho do upload (bytes). */
export function iptvUploadMinFreeBytes() {
  return envInt(
    'ATOMIX_IPTV_UPLOAD_MIN_FREE_BYTES',
    256 * 1024 * 1024,
    32 * 1024 * 1024,
    8 * 1024 * 1024 * 1024,
  );
}

export function iptvImportPublicLimits() {
  return {
    uploadMaxBytes: iptvUploadMaxBytes(),
    uploadMaxMb: Math.round(iptvUploadMaxBytes() / (1024 * 1024)),
    maxEntries: iptvMaxImportEntries(),
    upsertBatchSize: iptvImportUpsertBatchSize(),
    probeEnabled: iptvImportProbeEnabled(),
    deferProbeBytes: iptvDeferProbeBytes(),
    deferProbeMb: Math.round(iptvDeferProbeBytes() / (1024 * 1024)),
    probeConcurrency: iptvImportProbeConcurrency(),
  };
}
