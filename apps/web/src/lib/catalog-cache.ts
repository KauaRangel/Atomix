import { readSession } from "./auth-session";
import { clearAllHeroOptionsCache } from "./hero-options-cache";
import { reusableCatalogPath } from "./catalog-reuse";

export const BROWSE_CACHE_MS = 3 * 60 * 1000;
export const TITLE_CACHE_MS = 30 * 60 * 1000;
export const TITLE_FRESH_MS = 2 * 60 * 1000;
export const SEASON_CACHE_MS = 10 * 60 * 1000;
export const SEASON_FRESH_MS = 2 * 60 * 1000;
export const RAM_LIMIT_PER_PROFILE = 32;
export const SESSION_LIMIT_PER_PROFILE = 24;
export const SESSION_KEY_PREFIX = "atomix.title-cache.v4:";
/** Chaves legadas; só limpeza. */
export const LEGACY_SESSION_KEY = "atomix.title-cache";
const LEGACY_SESSION_KEY_V2 = "atomix.title-cache.v2:";
const LEGACY_SESSION_KEY_V3 = "atomix.title-cache.v3:";

const EPHEMERAL_KEYS = new Set([
  "streamUrl",
  "stream_url",
  "playbackUrl",
  "directUrl",
  "playlistUrl",
  "accessToken",
  "bearerToken",
  "authorization",
  "token",
]);

type CacheEntry = { at: number; data: unknown };

const ramCache = new Map<string, CacheEntry>();
const inflight = new Map<
  string,
  {
    promise: Promise<unknown>;
    waiters: number;
    controller: AbortController;
    epoch: number;
  }
>();

let cacheEpoch = 0;

export function catalogCacheOwnerId(activeProfileId?: string | null) {
  if (activeProfileId != null && activeProfileId !== "") {
    return activeProfileId;
  }
  if (typeof window === "undefined") {
    return "anonymous";
  }
  return readSession()?.activeProfileId || "anonymous";
}

export function catalogCacheKey(path: string, ownerId = catalogCacheOwnerId()) {
  return `${ownerId}|${path}`;
}

export function isTitlePath(path: string) {
  return path.startsWith("/titles/movie/") || path.startsWith("/titles/series/");
}

export function isBrowsePath(path: string) {
  return path.startsWith("/browse/");
}

/** Paths que sobrevivem a F5 via sessionStorage (títulos + áreas do catálogo). */
export function isSessionCachePath(path: string) {
  return isTitlePath(path) || isBrowsePath(path);
}

export function isSeasonPath(path: string) {
  return isTitlePath(path) && path.includes("/season/");
}

export function cacheTtlMs(path: string) {
  if (isSeasonPath(path)) {
    return SEASON_CACHE_MS;
  }
  if (isTitlePath(path)) {
    return TITLE_CACHE_MS;
  }
  return BROWSE_CACHE_MS;
}

export function cacheFreshMs(path: string) {
  if (isSeasonPath(path)) {
    return SEASON_FRESH_MS;
  }
  if (isTitlePath(path)) {
    return TITLE_FRESH_MS;
  }
  return BROWSE_CACHE_MS;
}

export function cacheableCatalogPath(path: string | null) {
  return Boolean(path && reusableCatalogPath(path) && !path.startsWith("/browse/") && !path.startsWith("/hero/"));
}

function sessionBucketKey(ownerId: string) {
  return `${SESSION_KEY_PREFIX}${ownerId}`;
}

function isAddonItemId(itemId: string | null | undefined) {
  return typeof itemId === "string" && itemId.startsWith("addon:");
}

/**
 * Remove URLs/tokens de reprodução e itemIds de add-on do payload cacheado.
 * itemId local/IPTV permanece; o player resolve streams sempre via API no clique.
 */
export function sanitizeCatalogCacheData(data: unknown): unknown {
  return sanitizeNode(data, { inSeasonEpisode: false });
}

function sanitizeNode(
  value: unknown,
  ctx: { inSeasonEpisode: boolean },
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNode(item, ctx));
  }
  if (!value || typeof value !== "object") {
    return value;
  }

  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};

  for (const [key, child] of Object.entries(input)) {
    if (EPHEMERAL_KEYS.has(key)) {
      continue;
    }
    if (key === "episodes" && Array.isArray(child)) {
      output[key] = child.map((episode) =>
        sanitizeNode(episode, { inSeasonEpisode: true }),
      );
      continue;
    }
    if (key === "sources" && Array.isArray(child)) {
      output[key] = child
        .map((source) => sanitizePlaybackSource(source))
        .filter((source): source is Record<string, unknown> => source != null);
      continue;
    }
    output[key] = sanitizeNode(child, ctx);
  }

  if (ctx.inSeasonEpisode) {
    return sanitizeSeasonEpisode(output);
  }
  return output;
}

function sanitizePlaybackSource(source: unknown): Record<string, unknown> | null {
  if (!source || typeof source !== "object") {
    return null;
  }
  const raw = source as Record<string, unknown>;
  const origin = raw.origin;
  const cleaned: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(raw)) {
    if (EPHEMERAL_KEYS.has(key)) {
      continue;
    }
    cleaned[key] = child;
  }
  if (origin === "addon" || isAddonItemId(typeof cleaned.itemId === "string" ? cleaned.itemId : null)) {
    // Mantém metadados de origem/rótulo, sem id de cache efêmero.
    delete cleaned.itemId;
  }
  return cleaned;
}

function sanitizeSeasonEpisode(episode: Record<string, unknown>) {
  const sources = Array.isArray(episode.sources)
    ? (episode.sources as Record<string, unknown>[])
    : [];
  const stable = sources.find(
    (source) =>
      source.origin !== "addon" &&
      typeof source.itemId === "string" &&
      source.itemId.length > 0 &&
      !isAddonItemId(source.itemId),
  );
  let itemId =
    typeof episode.itemId === "string" && episode.itemId.length > 0
      ? episode.itemId
      : null;
  if (isAddonItemId(itemId)) {
    itemId = null;
  }
  if (!itemId && stable && typeof stable.itemId === "string") {
    itemId = stable.itemId;
  }
  return {
    ...episode,
    itemId,
    sources,
  };
}

function pruneOwnerRam(ownerId: string) {
  const owned = [...ramCache.entries()]
    .filter(([key]) => key.startsWith(`${ownerId}|`))
    .sort((left, right) => right[1].at - left[1].at);
  for (const [key] of owned.slice(RAM_LIMIT_PER_PROFILE)) {
    ramCache.delete(key);
  }
}

function readSessionEntry(ownerId: string, path: string): CacheEntry | null {
  if (!isSessionCachePath(path) || typeof sessionStorage === "undefined") {
    return null;
  }
  try {
    const raw = JSON.parse(sessionStorage.getItem(sessionBucketKey(ownerId)) ?? "{}") as Record<
      string,
      CacheEntry
    >;
    const hit = raw[path];
    if (!hit || Date.now() - hit.at > cacheTtlMs(path)) {
      return null;
    }
    return hit;
  } catch {
    return null;
  }
}

function writeSessionEntry(ownerId: string, path: string, entry: CacheEntry) {
  if (!isSessionCachePath(path) || typeof sessionStorage === "undefined") {
    return;
  }
  try {
    const bucket = sessionBucketKey(ownerId);
    const raw = JSON.parse(sessionStorage.getItem(bucket) ?? "{}") as Record<string, CacheEntry>;
    raw[path] = entry;
    const entries = Object.entries(raw)
      .sort((left, right) => right[1].at - left[1].at)
      .slice(0, SESSION_LIMIT_PER_PROFILE);
    sessionStorage.setItem(bucket, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    try {
      sessionStorage.removeItem(sessionBucketKey(ownerId));
    } catch {
      /* ignore */
    }
  }
}

function deleteSessionEntry(ownerId: string, path: string) {
  if (!isSessionCachePath(path) || typeof sessionStorage === "undefined") {
    return;
  }
  try {
    const bucket = sessionBucketKey(ownerId);
    const raw = JSON.parse(sessionStorage.getItem(bucket) ?? "{}") as Record<string, CacheEntry>;
    if (!(path in raw)) {
      return;
    }
    delete raw[path];
    if (Object.keys(raw).length === 0) {
      sessionStorage.removeItem(bucket);
      return;
    }
    sessionStorage.setItem(bucket, JSON.stringify(raw));
  } catch {
    /* ignore */
  }
}

function filterSessionPaths(
  ownerId: string,
  keep: (path: string) => boolean,
) {
  if (typeof sessionStorage === "undefined") {
    return;
  }
  try {
    const bucket = sessionBucketKey(ownerId);
    const raw = JSON.parse(sessionStorage.getItem(bucket) ?? "{}") as Record<string, CacheEntry>;
    const next = Object.fromEntries(Object.entries(raw).filter(([path]) => keep(path)));
    if (Object.keys(next).length === 0) {
      sessionStorage.removeItem(bucket);
      return;
    }
    sessionStorage.setItem(bucket, JSON.stringify(next));
  } catch {
    try {
      sessionStorage.removeItem(sessionBucketKey(ownerId));
    } catch {
      /* ignore */
    }
  }
}

export function readCatalogCache<T>(
  path: string,
  ownerId = catalogCacheOwnerId(),
): { at: number; data: T } | null {
  if (!reusableCatalogPath(path)) {
    return null;
  }
  const key = catalogCacheKey(path, ownerId);
  const hit = ramCache.get(key) ?? readSessionEntry(ownerId, path);
  if (!hit || Date.now() - hit.at > cacheTtlMs(path)) {
    ramCache.delete(key);
    return null;
  }
  ramCache.set(key, hit);
  return { at: hit.at, data: hit.data as T };
}

export function rememberCatalogCache(
  path: string,
  data: unknown,
  ownerId = catalogCacheOwnerId(),
) {
  if (!reusableCatalogPath(path)) {
    return;
  }
  const safe = sanitizeCatalogCacheData(data);
  const entry = { at: Date.now(), data: safe };
  const key = catalogCacheKey(path, ownerId);
  ramCache.set(key, entry);
  pruneOwnerRam(ownerId);
  writeSessionEntry(ownerId, path, entry);
}

export function deleteCatalogCachePath(path: string, ownerId = catalogCacheOwnerId()) {
  ramCache.delete(catalogCacheKey(path, ownerId));
  deleteSessionEntry(ownerId, path);
}

/**
 * Limpa áreas do browse (RAM + session) — ex.: ligar/desligar/remover addon.
 * Sem isso o F5/navegação reaproveita prateleiras antigas por até BROWSE_CACHE_MS.
 */
export function clearBrowseCatalogCaches(ownerId = catalogCacheOwnerId()) {
  cacheEpoch += 1;
  for (const [key, entry] of [...inflight.entries()]) {
    if (key.startsWith(`${ownerId}|/browse/`)) {
      entry.controller.abort();
      inflight.delete(key);
    }
  }
  for (const key of [...ramCache.keys()]) {
    if (key.startsWith(`${ownerId}|/browse/`)) {
      ramCache.delete(key);
    }
  }
  filterSessionPaths(ownerId, (path) => !path.startsWith("/browse/"));
}

export function clearPersonalCatalogCaches(ownerId = catalogCacheOwnerId()) {
  cacheEpoch += 1;
  for (const [key, entry] of [...inflight.entries()]) {
    if (key.startsWith(`${ownerId}|`)) {
      entry.controller.abort();
      inflight.delete(key);
    }
  }
  for (const key of [...ramCache.keys()]) {
    if (
      key.startsWith(`${ownerId}|/titles/`) ||
      key.startsWith(`${ownerId}|/browse/`)
    ) {
      ramCache.delete(key);
    }
  }
  if (typeof sessionStorage === "undefined") {
    return;
  }
  try {
    sessionStorage.removeItem(LEGACY_SESSION_KEY);
    sessionStorage.removeItem(`${LEGACY_SESSION_KEY_V2}${ownerId}`);
    sessionStorage.removeItem(`${LEGACY_SESSION_KEY_V3}${ownerId}`);
    filterSessionPaths(
      ownerId,
      (path) => !path.startsWith("/titles/") && !path.startsWith("/browse/"),
    );
  } catch {
    try {
      sessionStorage.removeItem(sessionBucketKey(ownerId));
      sessionStorage.removeItem(LEGACY_SESSION_KEY);
      sessionStorage.removeItem(`${LEGACY_SESSION_KEY_V2}${ownerId}`);
      sessionStorage.removeItem(`${LEGACY_SESSION_KEY_V3}${ownerId}`);
    } catch {
      /* ignore */
    }
  }
}

/** Invalida tudo em RAM/inflight (ex.: troca de perfil). */
export function resetCatalogCacheState() {
  cacheEpoch += 1;
  for (const entry of inflight.values()) {
    entry.controller.abort();
  }
  inflight.clear();
  ramCache.clear();
  clearAllHeroOptionsCache();
}

export function getCatalogCacheEpoch() {
  return cacheEpoch;
}

export async function loadCatalogShared<T>(
  path: string,
  fetchCatalog: (path: string, signal?: AbortSignal) => Promise<T>,
  outerSignal?: AbortSignal,
  ownerId = catalogCacheOwnerId(),
): Promise<T> {
  const key = catalogCacheKey(path, ownerId);
  const epoch = cacheEpoch;
  let entry = inflight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const promise = fetchCatalog(path, controller.signal)
      .then((data) => {
        if (epoch === cacheEpoch && reusableCatalogPath(path)) {
          rememberCatalogCache(path, data, ownerId);
        }
        return data;
      })
      .finally(() => {
        const current = inflight.get(key);
        if (current?.promise === promise) {
          inflight.delete(key);
        }
      });
    entry = { promise, waiters: 0, controller, epoch };
    inflight.set(key, entry);
  }
  entry.waiters += 1;
  let released = false;

  const releaseWaiter = (abortIfIdle: boolean) => {
    if (released) {
      return;
    }
    released = true;
    const current = inflight.get(key);
    if (!current || current.promise !== entry!.promise) {
      return;
    }
    current.waiters = Math.max(0, current.waiters - 1);
    if (abortIfIdle && current.waiters <= 0) {
      current.controller.abort();
      inflight.delete(key);
    }
  };

  const onAbort = () => releaseWaiter(true);

  if (outerSignal) {
    if (outerSignal.aborted) {
      releaseWaiter(true);
      throw new DOMException("Aborted", "AbortError");
    }
    outerSignal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    return (await entry.promise) as T;
  } finally {
    if (outerSignal) {
      outerSignal.removeEventListener("abort", onAbort);
    }
    releaseWaiter(false);
  }
}

/** Helpers de teste. */
export function _catalogCacheTestUtils() {
  return {
    ramCache,
    inflight,
    pruneOwnerRam,
    reset: () => {
      cacheEpoch = 0;
      inflight.clear();
      ramCache.clear();
    },
    setEpoch: (value: number) => {
      cacheEpoch = value;
    },
  };
}
