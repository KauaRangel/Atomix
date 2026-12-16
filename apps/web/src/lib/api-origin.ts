/** Vazio ou "same-origin" usa o domínio da página. Ausente continua na API local. */
export function resolveApiBase(configured: string | undefined) {
  if (configured === undefined) {
    return "http://localhost:3001";
  }
  const value = configured.trim().replace(/\/$/, "");
  if (value === "" || value === "same-origin") {
    return "";
  }
  return value;
}

/**
 * Base para downloads grandes: em localhost, vai direto na API (:3001)
 * para não atravessar o proxy do front (menos hop = mais velocidade).
 */
export function resolveDownloadBase(
  apiBase: string,
  page: { protocol: string; hostname: string } | null,
) {
  if (apiBase) {
    return apiBase;
  }
  if (!page) {
    return "";
  }
  if (page.hostname === "localhost" || page.hostname === "127.0.0.1") {
    return `${page.protocol}//${page.hostname}:3001`;
  }
  return "";
}

export function socketOrigin(
  base: string,
  page: { protocol: string; host: string } | null,
) {
  if (base) {
    return base.replace(/^http/i, "ws");
  }
  if (!page) {
    return "";
  }
  const protocol = page.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${page.host}`;
}

export function resolveMediaUrl(url: string, base: string, token: string | null) {
  const parsed = new URL(url, base || "http://local.atomix");
  if (parsed.pathname.startsWith("/media/")) {
    parsed.searchParams.delete("token");
  } else if (token && parsed.pathname.startsWith("/playback/trickplay/")) {
    parsed.searchParams.set("token", token);
  }
  const localApi =
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
    parsed.port === "3001";
  if (!base && (parsed.hostname === "local.atomix" || localApi)) {
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  }
  return parsed.toString();
}
