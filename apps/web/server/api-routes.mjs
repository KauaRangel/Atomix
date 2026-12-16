/** Prefixos da API. Páginas do Next, como /filmes e /assistir, ficam de fora. */
export const API_PREFIXES = [
  "/activities",
  "/addons",
  "/auth",
  "/browse",
  "/catalog",
  "/favorites",
  "/health",
  "/hero",
  "/iptv",
  "/libraries",
  "/lists",
  "/media",
  "/navigation",
  "/people",
  "/playback",
  "/profile",
  "/segments",
  "/settings",
  "/titles",
  "/trakt",
  "/trickplay",
  "/watch-party",
];

const LIVE_SOCKETS = new Set(["/watch-party/live", "/server/live"]);

export function isApiPath(pathname) {
  return API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isLiveSocket(pathname) {
  return LIVE_SOCKETS.has(pathname);
}

export function apiInternalUrl() {
  return (process.env.API_INTERNAL_URL || "http://127.0.0.1:3001").replace(
    /\/$/,
    "",
  );
}
