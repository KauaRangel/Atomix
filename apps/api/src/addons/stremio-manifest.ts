export type StremioResourceName = 'catalog' | 'meta' | 'stream' | 'subtitles';

export type StremioManifestResource =
  | StremioResourceName
  | {
      name: StremioResourceName | string;
      types?: string[];
      idPrefixes?: string[];
    };

export type StremioManifest = {
  id: string;
  name: string;
  description?: string;
  version?: string;
  logo?: string;
  background?: string;
  types: string[];
  resources: StremioManifestResource[];
  idPrefixes?: string[];
  catalogs?: Array<{
    type: string;
    id: string;
    name?: string;
    extra?: unknown[];
  }>;
  behaviorHints?: Record<string, unknown>;
  config?: unknown[];
};

export type ParsedAddonCapabilities = {
  resources: StremioResourceName[];
  types: string[];
  idPrefixes: string[];
  hasCatalog: boolean;
  hasMeta: boolean;
  hasStream: boolean;
  hasSubtitles: boolean;
};

const KNOWN: StremioResourceName[] = ['catalog', 'meta', 'stream', 'subtitles'];

export function normalizeTransportUrl(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('url_vazia');
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('url_invalida');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('protocolo');
  }
  url.hash = '';
  let path = url.pathname.replace(/\/+$/, '');
  if (path.toLowerCase().endsWith('/manifest.json')) {
    path = path.slice(0, -'/manifest.json'.length);
  }
  url.pathname = path || '/';
  return url.toString().replace(/\/$/, '');
}

export function manifestUrlFromTransport(transportUrl: string) {
  const base = normalizeTransportUrl(transportUrl);
  return `${base}/manifest.json`;
}

export function parseStremioManifest(payload: unknown): StremioManifest {
  if (!payload || typeof payload !== 'object') {
    throw new Error('manifesto_invalido');
  }
  const data = payload as Record<string, unknown>;
  const id = typeof data.id === 'string' ? data.id.trim() : '';
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!id || !name) {
    throw new Error('manifesto_incompleto');
  }
  const types = Array.isArray(data.types)
    ? data.types.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  const resources = Array.isArray(data.resources) ? data.resources : [];
  if (resources.length === 0) {
    throw new Error('sem_recursos');
  }
  return {
    id,
    name,
    description: typeof data.description === 'string' ? data.description : '',
    version: typeof data.version === 'string' ? data.version : undefined,
    logo: typeof data.logo === 'string' ? data.logo : undefined,
    background: typeof data.background === 'string' ? data.background : undefined,
    types,
    resources: resources as StremioManifestResource[],
    idPrefixes: Array.isArray(data.idPrefixes)
      ? data.idPrefixes.filter((item): item is string => typeof item === 'string')
      : undefined,
    catalogs: Array.isArray(data.catalogs)
      ? (data.catalogs as StremioManifest['catalogs'])
      : undefined,
    behaviorHints:
      data.behaviorHints && typeof data.behaviorHints === 'object'
        ? (data.behaviorHints as Record<string, unknown>)
        : undefined,
    config: Array.isArray(data.config) ? data.config : undefined,
  };
}

export function resourceName(resource: StremioManifestResource): string {
  return typeof resource === 'string' ? resource : resource.name;
}

export function addonCapabilities(manifest: StremioManifest): ParsedAddonCapabilities {
  const names = [
    ...new Set(
      manifest.resources
        .map(resourceName)
        .filter((name): name is StremioResourceName =>
          KNOWN.includes(name as StremioResourceName),
        ),
    ),
  ];
  return {
    resources: names,
    types: manifest.types,
    idPrefixes: manifest.idPrefixes ?? [],
    hasCatalog: names.includes('catalog'),
    hasMeta: names.includes('meta'),
    hasStream: names.includes('stream'),
    hasSubtitles: names.includes('subtitles'),
  };
}

export function addonSupportsResource(
  manifest: StremioManifest,
  resource: StremioResourceName,
  contentType?: string,
) {
  for (const entry of manifest.resources) {
    const name = resourceName(entry);
    if (name !== resource) {
      continue;
    }
    if (typeof entry === 'string' || !contentType) {
      return true;
    }
    if (!entry.types || entry.types.length === 0) {
      return true;
    }
    return entry.types.includes(contentType);
  }
  return false;
}
