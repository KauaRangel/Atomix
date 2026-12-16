export const IPTV_INTEGRITY_STATUSES = [
  'ok',
  'temporary',
  'invalid',
  'auth',
  'incompatible',
  'unchecked',
] as const;

export type IptvIntegrityStatus = (typeof IPTV_INTEGRITY_STATUSES)[number];

export type IptvIntegrityProbeResult = {
  status: IptvIntegrityStatus;
  httpCode: number | null;
  reason: string;
  contentType: string | null;
  elapsedMs: number;
  stage?: string;
  responseKind?: string | null;
  serverMessage?: string | null;
  finalUrl?: string | null;
};

export type IptvIntegrityStats = {
  total: number;
  processed: number;
  ok: number;
  invalid: number;
  temporary: number;
  auth: number;
  incompatible: number;
  unchecked: number;
  removed: number;
};

export type IptvIntegrityRunDetails = {
  movies: number;
  series: number;
  episodes: number;
  live: number;
  unknown: number;
  httpErrors: number;
  jsonErrors: number;
  invalidManifests: number;
  missingSegments: number;
  timeouts: number;
  emptyResponses: number;
};

export function emptyIntegrityStats(total = 0): IptvIntegrityStats {
  return {
    total,
    processed: 0,
    ok: 0,
    invalid: 0,
    temporary: 0,
    auth: 0,
    incompatible: 0,
    unchecked: 0,
    removed: 0,
  };
}

export function emptyRunDetails(): IptvIntegrityRunDetails {
  return {
    movies: 0,
    series: 0,
    episodes: 0,
    live: 0,
    unknown: 0,
    httpErrors: 0,
    jsonErrors: 0,
    invalidManifests: 0,
    missingSegments: 0,
    timeouts: 0,
    emptyResponses: 0,
  };
}

export function integrityStatusLabel(status: IptvIntegrityStatus | string | null | undefined) {
  switch (status) {
    case 'ok':
      return 'Funcionando';
    case 'temporary':
      return 'Indisponível';
    case 'invalid':
      return 'Com problemas';
    case 'auth':
      return 'Não foi possível verificar (autenticação)';
    case 'incompatible':
      return 'Com problemas (formato)';
    case 'unchecked':
      return 'Não foi possível verificar';
    default:
      return 'Não verificada';
  }
}

export function integrityBucket(status: string | null | undefined) {
  switch (status) {
    case 'ok':
      return 'working';
    case 'invalid':
    case 'incompatible':
      return 'problems';
    case 'temporary':
      return 'unavailable';
    case 'auth':
    case 'unchecked':
      return 'unverifiable';
    default:
      return 'unverified';
  }
}

/** Somente inválidos permanentes entram na limpeza sugerida. */
export function isCleanupCandidate(status: string | null | undefined) {
  return status === 'invalid';
}
