export type LogoProviderAnalysis = {
  found: boolean;
  provider: 'tmdb' | 'other' | 'none';
  host: string | null;
  /** Caminho TMDB completo (`/abc.jpg`), se aplicável. */
  posterPath: string | null;
  /** Identificador do arquivo de imagem (sem extensão), sem confundir com tmdbId. */
  imageFileId: string | null;
};

/** Extrai o caminho TMDB (`/abc.jpg`) de um tvg-logo que aponta para image.tmdb.org. */
export function tmdbPosterPathFromUrl(logoUrl: string | null | undefined): string | null {
  return analyzeLogoUrl(logoUrl).posterPath;
}

/**
 * Analisa tvg-logo: provedor conhecido, path e id do arquivo de imagem.
 * O id da imagem NÃO é o ID numérico do filme no TMDB.
 */
export function analyzeLogoUrl(logoUrl: string | null | undefined): LogoProviderAnalysis {
  if (!logoUrl?.trim()) {
    return {
      found: false,
      provider: 'none',
      host: null,
      posterPath: null,
      imageFileId: null,
    };
  }
  try {
    const url = new URL(logoUrl.trim());
    const host = url.hostname.toLowerCase();
    if (host.includes('image.tmdb.org')) {
      const match = url.pathname.match(/\/t\/p\/[^/]+(\/[^/?#]+)$/);
      const posterPath = match?.[1] ?? null;
      const leaf = posterPath?.replace(/^\//, '') ?? null;
      const imageFileId = leaf ? leaf.replace(/\.[^.]+$/, '') : null;
      return {
        found: true,
        provider: 'tmdb',
        host,
        posterPath,
        imageFileId,
      };
    }
    return {
      found: true,
      provider: 'other',
      host,
      posterPath: null,
      imageFileId: null,
    };
  } catch {
    return {
      found: false,
      provider: 'none',
      host: null,
      posterPath: null,
      imageFileId: null,
    };
  }
}

/**
 * Ano de lançamento em nomes M3U: só confia em (YYYY) ou ano no final do nome.
 * Evita tratar "1907" em "A Rebelião de 1907" como ano de estreia.
 */
export function movieYearFromM3uName(name: string): number | null {
  const paren = /\(((?:19|20)\d{2})\)/.exec(name);
  if (paren) {
    const year = Number(paren[1]);
    return year >= 1900 && year <= 2100 ? year : null;
  }
  const trailing = /(?:^|[\s._\-–—])((?:19|20)\d{2})\s*$/.exec(name.trim());
  if (trailing) {
    const year = Number(trailing[1]);
    // Listas VOD atuais: anos de estreia realistas.
    return year >= 1950 && year <= 2100 ? year : null;
  }
  return null;
}
