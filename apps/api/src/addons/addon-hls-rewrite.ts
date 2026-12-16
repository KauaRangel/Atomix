/** Reescreve playlists HLS de addon para passar segmentos pelo proxy do Atomix. */

const URI_ATTR = /(URI|SESSION-KEY)=("?)([^",\s]+)\2/gi;

export function isHlsPlaylistBody(body: string) {
  return /^\s*#EXTM3U/im.test(body);
}

export function absolutizePlaylistUri(uri: string, baseUrl: string) {
  const trimmed = uri.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

export function addonHlsProxyUri(
  proxyPath: string,
  aliasKey: string,
  token: string | null | undefined,
) {
  const params = new URLSearchParams();
  params.set('h', aliasKey);
  const trimmed = token?.trim();
  if (trimmed) {
    params.set('token', trimmed);
  }
  const path = proxyPath.startsWith('/') ? proxyPath : `/${proxyPath}`;
  return `${path}?${params.toString()}`;
}

/**
 * Converte URIs do m3u8 em URLs curtas do proxy `/playback/addon/:id?h=…`.
 * `registerAlias` devolve a chave curta para a URL absoluta (evita query gigante).
 */
export function rewriteAddonHlsPlaylist(
  body: string,
  baseUrl: string,
  proxyPath: string,
  token: string | null | undefined,
  registerAlias: (absoluteUrl: string) => string | null,
) {
  return body
    .split(/\r?\n/)
    .map((line) =>
      rewritePlaylistLine(line, baseUrl, proxyPath, token, registerAlias),
    )
    .join('\n');
}

function rewritePlaylistLine(
  line: string,
  baseUrl: string,
  proxyPath: string,
  token: string | null | undefined,
  registerAlias: (absoluteUrl: string) => string | null,
) {
  const trimmed = line.trim();
  if (!trimmed) {
    return line;
  }
  if (trimmed.startsWith('#')) {
    return rewriteAttributeLine(line, baseUrl, proxyPath, token, registerAlias);
  }
  return proxifyUri(trimmed, baseUrl, proxyPath, token, registerAlias) ?? line;
}

function rewriteAttributeLine(
  line: string,
  baseUrl: string,
  proxyPath: string,
  token: string | null | undefined,
  registerAlias: (absoluteUrl: string) => string | null,
) {
  return line.replace(URI_ATTR, (full, key: string, quote: string, value: string) => {
    const proxied = proxifyUri(value, baseUrl, proxyPath, token, registerAlias);
    if (!proxied) {
      return full;
    }
    return `${key}=${quote}${proxied}${quote}`;
  });
}

function proxifyUri(
  uri: string,
  baseUrl: string,
  proxyPath: string,
  token: string | null | undefined,
  registerAlias: (absoluteUrl: string) => string | null,
) {
  const absolute = absolutizePlaylistUri(uri, baseUrl);
  if (!absolute) {
    return null;
  }
  const alias = registerAlias(absolute);
  if (!alias) {
    return null;
  }
  return addonHlsProxyUri(proxyPath, alias, token);
}

/** Só permite `src` no mesmo origin do stream em cache (legado / fallback). */
export function isAllowedAddonHlsSrc(entryUrl: string, src: string) {
  try {
    const entry = new URL(entryUrl);
    const target = new URL(src);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return false;
    }
    return entry.origin === target.origin;
  } catch {
    return false;
  }
}
