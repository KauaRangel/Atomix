import { readSession } from "./auth-session";

export const HERO_OPTIONS_FRESH_MS = 30_000;
export const HERO_OPTIONS_TTL_MS = 5 * 60_000;
export const HERO_OPTIONS_PATH = "/hero/options";

type HeroOptionsEntry = { at: number; data: unknown };

/** Uma entrada por perfil — fora do LRU de títulos; só RAM. */
const heroOptionsByOwner = new Map<string, HeroOptionsEntry>();

function ownerIdFromSession(activeProfileId?: string | null) {
  if (activeProfileId != null && activeProfileId !== "") {
    return activeProfileId;
  }
  if (typeof window === "undefined") {
    return "anonymous";
  }
  return readSession()?.activeProfileId || "anonymous";
}

export function isHeroOptionsPath(path: string | null | undefined) {
  if (!path) {
    return false;
  }
  return path === HERO_OPTIONS_PATH || path.startsWith(`${HERO_OPTIONS_PATH}?`);
}

export function readHeroOptionsCache<T>(
  ownerId = ownerIdFromSession(),
): { at: number; data: T } | null {
  const hit = heroOptionsByOwner.get(ownerId);
  if (!hit) {
    return null;
  }
  if (Date.now() - hit.at > HERO_OPTIONS_TTL_MS) {
    heroOptionsByOwner.delete(ownerId);
    return null;
  }
  return { at: hit.at, data: hit.data as T };
}

export function writeHeroOptionsCache(
  data: unknown,
  ownerId = ownerIdFromSession(),
) {
  heroOptionsByOwner.set(ownerId, { at: Date.now(), data });
}

export function deleteHeroOptionsCache(ownerId = ownerIdFromSession()) {
  heroOptionsByOwner.delete(ownerId);
}

export function clearAllHeroOptionsCache() {
  heroOptionsByOwner.clear();
}

export function heroOptionsIsFresh(at: number, now = Date.now()) {
  return now - at < HERO_OPTIONS_FRESH_MS;
}

/** Helpers de teste. */
export function _heroOptionsCacheTestUtils() {
  return {
    map: heroOptionsByOwner,
    reset: () => {
      heroOptionsByOwner.clear();
    },
  };
}
