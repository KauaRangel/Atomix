export type LoginWallItem = {
  id: string;
  title: string;
  season: number | null;
  tmdbId: number | null;
  popularity?: number | null;
  localArtwork?: {
    poster?: string | null;
    backdrop?: string | null;
    landscape?: string | null;
    logo?: string | null;
    preferred?: {
      poster?: string | null;
      backdrop?: string | null;
      landscape?: string | null;
      logo?: string | null;
    };
  };
};

export type LoginWallLibrary = {
  id: string;
  enabled: boolean;
  items: LoginWallItem[];
};

export type LoginPoster = {
  title: string;
  src: string;
};

/** Cena cinematográfica da biblioteca (tela de perfis). */
export type LoginScene = {
  title: string;
  backdrop: string;
  logo: string | null;
};

const LIMIT = 36;
const SCENE_LIMIT = 24;

/** Escolhe pôsteres já registrados na biblioteca, sem olhar o disco. */
export function selectLoginPosters(libraries: LoginWallLibrary[]): LoginPoster[] {
  const chosen = new Map<string, { title: string; src: string; score: number }>();
  for (const library of libraries) {
    if (!library.enabled) {
      continue;
    }
    for (const item of library.items) {
      const recorded = item.localArtwork?.preferred?.poster || item.localArtwork?.poster;
      const title = item.title.trim();
      if (!recorded || !title) {
        continue;
      }
      const key =
        item.tmdbId != null
          ? `${item.season == null ? 'movie' : 'series'}:${item.tmdbId}`
          : item.season == null
            ? item.id
            : `${library.id}:${title.toLocaleLowerCase('pt-BR')}`;
      const score = (item.popularity ?? 0) + (item.season == null ? 1 : 0);
      const current = chosen.get(key);
      if (current && current.score >= score) {
        continue;
      }
      const params = new URLSearchParams({ item: item.id, kind: 'poster' });
      chosen.set(key, {
        title,
        src: `/media/artwork?${params.toString()}`,
        score,
      });
    }
  }
  return [...chosen.values()]
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR'))
    .slice(0, LIMIT)
    .map(({ title, src }) => ({ title, src }));
}

/**
 * Arte de fundo da biblioteca para a tela “Quem está assistindo?”.
 * Prefere backdrop/landscape; se faltar, usa pôster do mesmo título.
 * Só arquivos já indexados no Atomix — nunca inventa capa de fora.
 */
export function selectLoginScenes(libraries: LoginWallLibrary[]): LoginScene[] {
  const chosen = new Map<
    string,
    { title: string; backdrop: string; logo: string | null; score: number; rank: number }
  >();
  for (const library of libraries) {
    if (!library.enabled) {
      continue;
    }
    for (const item of library.items) {
      const art = item.localArtwork;
      const preferred = art?.preferred;
      const title = item.title.trim();
      if (!title) {
        continue;
      }
      const wideFile =
        preferred?.backdrop ||
        art?.backdrop ||
        preferred?.landscape ||
        art?.landscape ||
        null;
      const posterFile = preferred?.poster || art?.poster || null;
      const file = wideFile || posterFile;
      if (!file) {
        continue;
      }
      const kind: 'backdrop' | 'landscape' | 'poster' = wideFile
        ? backdropKind(wideFile, art)
        : 'poster';
      const rank = kind === 'poster' ? 0 : kind === 'landscape' ? 1 : 2;
      const key =
        item.tmdbId != null
          ? `${item.season == null ? 'movie' : 'series'}:${item.tmdbId}`
          : item.season == null
            ? item.id
            : `${library.id}:${title.toLocaleLowerCase('pt-BR')}`;
      const score = (item.popularity ?? 0) + (item.season == null ? 1 : 0) + rank * 10;
      const current = chosen.get(key);
      if (current && current.score >= score) {
        continue;
      }
      const backdropParams = new URLSearchParams({ item: item.id, kind });
      const logoFile = preferred?.logo || art?.logo || null;
      const logo = logoFile
        ? `/media/artwork?${new URLSearchParams({ item: item.id, kind: 'logo' }).toString()}`
        : null;
      chosen.set(key, {
        title,
        backdrop: `/media/artwork?${backdropParams.toString()}`,
        logo,
        score,
        rank,
      });
    }
  }
  return [...chosen.values()]
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'pt-BR'))
    .slice(0, SCENE_LIMIT)
    .map(({ title, backdrop, logo }) => ({ title, backdrop, logo }));
}

function backdropKind(
  file: string,
  art: LoginWallItem['localArtwork'] | undefined,
): 'backdrop' | 'landscape' {
  const preferred = art?.preferred;
  if (file === preferred?.landscape || file === art?.landscape) {
    if (file !== preferred?.backdrop && file !== art?.backdrop) {
      return 'landscape';
    }
  }
  return 'backdrop';
}
