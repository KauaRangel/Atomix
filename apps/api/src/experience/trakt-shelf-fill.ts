import type { CatalogItem } from '../catalog/catalog.types.js';
import type { TraktListItem } from '../trakt/trakt.types.js';

/** Mescla arte/metadados do título TMDB sem apagar o que o stub/local já tinha. */
export function mergeTraktItemWithTitleRecord(
  item: CatalogItem,
  record: CatalogItem,
): CatalogItem {
  return {
    ...item,
    title: item.title?.trim() ? item.title : record.title,
    overview: item.overview?.trim() ? item.overview : record.overview,
    releaseDate: item.releaseDate ?? record.releaseDate,
    year: item.year ?? record.year,
    rating: item.rating ?? record.rating,
    voteCount: item.voteCount ?? record.voteCount,
    popularity: item.popularity ?? record.popularity,
    originalLanguage: item.originalLanguage ?? record.originalLanguage,
    genreIds: item.genreIds.length > 0 ? item.genreIds : record.genreIds,
    posterPath: item.posterPath ?? record.posterPath,
    backdropPath: item.backdropPath ?? record.backdropPath,
    posterUrl: item.posterUrl ?? record.posterUrl,
    backdropUrl: item.backdropUrl ?? record.backdropUrl,
    landscapeUrl: item.landscapeUrl ?? record.landscapeUrl,
    logoUrl: item.logoUrl ?? record.logoUrl,
  };
}

export type TraktFillOptions = {
  /** Quantidade de cards a preencher. */
  limit: number;
  /**
   * true = checa disponibilidade (hoje: local/IPTV; fonte tmdb/both).
   * false = só o que já está no pool local/IPTV.
   */
  usePlayable: boolean;
};

export type TraktFillPlan = {
  /** Candidatos na ordem do Trakt, prontos para checagem (ou já só locais). */
  candidates: CatalogItem[];
  /**
   * Limite a passar para filterPlayable / early-stop.
   * Sempre o `limit` da prateleira — nunca o tamanho da lista.
   */
  fillLimit: number;
  /** true se ainda há títulos na lista além dos candidatos enviados à checagem. */
  moreBehindCandidates: boolean;
};

/**
 * Monta a fila de candidatos para a prévia/prateleira Trakt.
 * Não consulta disponibilidade — só escolhe o que vale checar, na ordem original.
 *
 * - usePlayable=false: só hits locais, até `limit` (não enfileira o resto da lista).
 * - usePlayable=true: enfileira stubs/locais na ordem; a checagem playable
 *   (com fillLimit) para quando encher os cards.
 */
export function planTraktShelfFill(
  wanted: TraktListItem[],
  localByKey: Map<string, CatalogItem>,
  stubFromEntry: (entry: TraktListItem) => CatalogItem,
  options: TraktFillOptions,
): TraktFillPlan {
  const fillLimit = Math.max(1, Math.floor(options.limit) || 1);
  const candidates: CatalogItem[] = [];

  if (!options.usePlayable) {
    for (let index = 0; index < wanted.length; index += 1) {
      const entry = wanted[index]!;
      const hit = localByKey.get(`${entry.type}:${entry.tmdbId}`);
      if (!hit) {
        continue;
      }
      candidates.push(hit);
      if (candidates.length >= fillLimit) {
        return {
          candidates,
          fillLimit,
          moreBehindCandidates: index + 1 < wanted.length,
        };
      }
    }
    return {
      candidates,
      fillLimit,
      moreBehindCandidates: false,
    };
  }

  for (const entry of wanted) {
    const key = `${entry.type}:${entry.tmdbId}`;
    const hit = localByKey.get(key);
    candidates.push(hit ?? stubFromEntry(entry));
  }
  return {
    candidates,
    fillLimit,
    moreBehindCandidates: false,
  };
}

/** Após preencher `fillLimit` playable, ainda há candidatos não checados? */
export function traktFillMayHaveMore(
  selectedCount: number,
  fillLimit: number,
  candidatesLength: number,
  moreBehindCandidates: boolean,
) {
  if (selectedCount < fillLimit) {
    return false;
  }
  if (moreBehindCandidates) {
    return true;
  }
  return candidatesLength > fillLimit;
}
