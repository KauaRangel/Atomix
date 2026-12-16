export type PictoriumSettings = {
  enabled: boolean;
  templateUrl: string;
};

export type PictoriumShape = 'poster' | 'landscape';

export const DEFAULT_PICTORIUM_TEMPLATE =
  'https://pictorium.elfhosted.com/api/poster/{type}/{tmdb_id|imdb_id|id}?u=be3e7c71-31ce-458c-8ad6-7fe94809fcc6&live=1&shape={shape}';

export function defaultPictoriumSettings(): PictoriumSettings {
  return {
    enabled: false,
    templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
  };
}

export function normalizePictoriumSettings(
  incoming: Partial<PictoriumSettings> | null | undefined,
): PictoriumSettings {
  const base = defaultPictoriumSettings();
  if (!incoming || typeof incoming !== 'object') {
    return base;
  }
  const templateUrl =
    typeof incoming.templateUrl === 'string' && incoming.templateUrl.trim()
      ? incoming.templateUrl.trim()
      : base.templateUrl;
  return {
    enabled: incoming.enabled === true,
    templateUrl,
  };
}

/** Valida template: https, path /api/poster/, placeholders obrigatórios, sem SSRF óbvio. */
export function validatePictoriumTemplate(templateUrl: string): {
  ok: boolean;
  message: string;
  url?: URL;
} {
  const raw = templateUrl.trim();
  // Placeholders com { } quebram o encoding de URL.href — validar no texto original.
  let parsed: URL;
  try {
    parsed = new URL(raw.replaceAll('{', '%7B').replaceAll('}', '%7D'));
  } catch {
    return { ok: false, message: 'URL inválida.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, message: 'A URL precisa usar HTTPS.' };
  }
  if (!isPublicHostname(parsed.hostname)) {
    return {
      ok: false,
      message: 'Host não permitido (endereços locais ou privados são bloqueados).',
    };
  }
  const pathForCheck = decodeURIComponent(parsed.pathname);
  if (!pathForCheck.includes('/api/poster/')) {
    return {
      ok: false,
      message: 'A URL precisa apontar para /api/poster/ do Pictorium.',
    };
  }
  if (pathForCheck.includes('/manifest.json') || /\/u\/[^/]+\/manifest/i.test(raw)) {
    return {
      ok: false,
      message: 'Use o endpoint /api/poster/, não o manifest.json.',
    };
  }
  if (!raw.includes('{type}') || !raw.includes('{shape}')) {
    return {
      ok: false,
      message: 'A URL precisa manter os placeholders {type} e {shape}.',
    };
  }
  if (
    !raw.includes('{tmdb_id') &&
    !raw.includes('{imdb_id') &&
    !raw.includes('{id}')
  ) {
    return {
      ok: false,
      message: 'A URL precisa de um placeholder de id ({tmdb_id}, {imdb_id} ou {id}).',
    };
  }
  return { ok: true, message: 'URL válida.', url: parsed };
}

export function buildPictoriumPosterUrl(options: {
  templateUrl: string;
  type: 'movie' | 'series';
  tmdbId: number;
  imdbId?: string | null;
  shape: PictoriumShape;
}): string | null {
  const validation = validatePictoriumTemplate(options.templateUrl);
  if (!validation.ok) {
    return null;
  }
  const id =
    options.tmdbId > 0
      ? String(options.tmdbId)
      : options.imdbId?.trim()
        ? options.imdbId.trim()
        : null;
  if (!id) {
    return null;
  }
  return options.templateUrl
    .replaceAll('{type}', options.type)
    .replaceAll('{shape}', options.shape)
    .replaceAll('{tmdb_id|imdb_id|id}', id)
    .replaceAll('{tmdb_id}', options.tmdbId > 0 ? String(options.tmdbId) : id)
    .replaceAll('{imdb_id}', options.imdbId?.trim() || id)
    .replaceAll('{id}', id);
}

function isPublicHostname(hostname: string) {
  const host = hostname.trim().toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0') {
    return false;
  }
  if (host === '::1' || host.startsWith('[')) {
    return false;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map(Number);
    if (parts.some((part) => part > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) {
      return false;
    }
    if (a === 169 && b === 254) {
      return false;
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return false;
    }
    if (a === 192 && b === 168) {
      return false;
    }
  }
  return true;
}
