import type { IdentifyConfidence, IdentifyMethod } from './iptv-poster-match.js';
import { analyzeLogoUrl } from './tmdb-logo-path.js';

export type IdentifyDiagnostics = {
  contentLabel: string;
  originalName: string;
  imageFound: boolean;
  provider: string;
  imageFileId: string | null;
  posterPath: string | null;
  titleSearch: 'realizada' | 'dispensada' | 'falhou';
  imageAnalysis: 'realizada' | 'dispensada' | 'falhou' | 'nao_aplicavel';
  matchFound: boolean;
  finalTitle: string | null;
  tmdbId: number | null;
  method: IdentifyMethod | null;
  confidence: IdentifyConfidence | null;
  notes: string[];
};

export function buildIdentifyDiagnostics(input: {
  contentLabel: string;
  originalName: string;
  logoUrl: string | null | undefined;
  titleSearch: IdentifyDiagnostics['titleSearch'];
  imageAnalysis: IdentifyDiagnostics['imageAnalysis'];
  matchFound: boolean;
  finalTitle?: string | null;
  tmdbId?: number | null;
  method?: IdentifyMethod | null;
  confidence?: IdentifyConfidence | null;
  notes?: string[];
}): IdentifyDiagnostics {
  const logo = analyzeLogoUrl(input.logoUrl);
  return {
    contentLabel: input.contentLabel,
    originalName: input.originalName,
    imageFound: logo.found,
    provider:
      logo.provider === 'tmdb' ? 'TMDB' : logo.provider === 'other' ? logo.host ?? 'outro' : 'nenhum',
    imageFileId: logo.imageFileId,
    posterPath: logo.posterPath,
    titleSearch: input.titleSearch,
    imageAnalysis: input.imageAnalysis,
    matchFound: input.matchFound,
    finalTitle: input.finalTitle ?? null,
    tmdbId: input.tmdbId ?? null,
    method: input.method ?? null,
    confidence: input.confidence ?? null,
    notes: input.notes ?? [],
  };
}

/** Texto multilinha para logs de diagnóstico (não vai para a UI principal). */
export function formatIdentifyDiagnostics(diag: IdentifyDiagnostics): string {
  const methodLabel = methodDisplay(diag.method, diag.imageFound && diag.provider === 'TMDB');
  return [
    `Conteúdo: ${diag.contentLabel}`,
    `Nome original: ${diag.originalName}`,
    `Imagem encontrada: ${diag.imageFound ? 'Sim' : 'Não'}`,
    `Provedor identificado: ${diag.provider}`,
    `Identificador da imagem: ${diag.imageFileId ?? '—'}`,
    `Pesquisa pelo título: ${labelSearch(diag.titleSearch)}`,
    `Análise da imagem: ${labelImage(diag.imageAnalysis)}`,
    `Correspondência encontrada: ${diag.matchFound ? 'Sim' : 'Não'}`,
    `Identificação final: ${diag.finalTitle ?? '—'}`,
    `Método utilizado: ${methodLabel}`,
    `Confiança: ${confidenceLabel(diag.confidence)}`,
    ...(diag.notes.length > 0 ? [`Notas: ${diag.notes.join('; ')}`] : []),
  ].join('\n');
}

function labelSearch(value: IdentifyDiagnostics['titleSearch']) {
  if (value === 'realizada') return 'Realizada';
  if (value === 'falhou') return 'Falhou';
  return 'Dispensada';
}

function labelImage(value: IdentifyDiagnostics['imageAnalysis']) {
  if (value === 'realizada') return 'Realizada';
  if (value === 'falhou') return 'Falhou';
  if (value === 'nao_aplicavel') return 'Não aplicável';
  return 'Dispensada';
}

function confidenceLabel(value: IdentifyConfidence | null) {
  if (value === 'high') return 'Alta';
  if (value === 'medium') return 'Média';
  if (value === 'low') return 'Baixa';
  return '—';
}

function methodDisplay(method: IdentifyMethod | null, usedImage: boolean) {
  if (!method) return 'Nenhum';
  if (method === 'poster_title') return 'Nome + metadados da imagem';
  if (method === 'poster_exact') return usedImage ? 'Metadados da imagem' : 'Pôster';
  if (method === 'alt_title') return 'Título alternativo';
  if (method === 'name_year') return 'Nome + ano';
  if (method === 'external_id') return 'ID externo';
  if (method === 'manual') return 'Manual';
  return 'Nome';
}
