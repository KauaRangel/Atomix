export type MediaPatch = {
  itemId: string;
  title?: string;
  year?: string | null;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  landscapeUrl?: string | null;
  logoUrl?: string | null;
  stillUrl?: string | null;
};

const ID_KEYS = ["libraryItemId", "playItemId", "itemId"];
const URL_KEYS = ["posterUrl", "backdropUrl", "landscapeUrl", "logoUrl", "stillUrl"] as const;

export function applyMediaPatch<T>(value: T, patch: MediaPatch): T {
  if (!patch.itemId) {
    return value;
  }
  return walk(value, patch) as T;
}

function walk(value: unknown, patch: MediaPatch): unknown {
  if (Array.isArray(value)) {
    const next = value.map((item) => walk(item, patch));
    return next.some((item, index) => item !== value[index]) ? next : value;
  }
  if (!value || typeof value !== "object") {
    return value;
  }

  const record = value as Record<string, unknown>;
  const output: Record<string, unknown> = { ...record };
  let changed = false;
  if (matches(record, patch.itemId)) {
    changed = true;
    if (patch.title) {
      output.title = patch.title;
    }
    if (patch.year != null) {
      output.year = patch.year;
    }
    for (const key of URL_KEYS) {
      if (patch[key]) {
        output[key] = patch[key];
      }
    }
  }

  for (const key of Object.keys(record)) {
    const child = record[key];
    if (!child || typeof child !== "object") {
      continue;
    }
    const patched = walk(child, patch);
    if (patched !== child) {
      output[key] = patched;
      changed = true;
    }
  }
  return changed ? output : value;
}

function matches(record: Record<string, unknown>, itemId: string) {
  if (ID_KEYS.some((key) => record[key] === itemId)) {
    return true;
  }
  // Arte de catálogo: `tmdb:movie:123` casa com type + tmdbId do card.
  const catalog = /^tmdb:(movie|series):(\d+)$/.exec(itemId);
  if (
    catalog &&
    record.type === catalog[1] &&
    Number(record.tmdbId) === Number(catalog[2])
  ) {
    return true;
  }
  return (
    Array.isArray(record.versions) &&
    record.versions.some(
      (version) =>
        Boolean(version) &&
        typeof version === "object" &&
        (version as { itemId?: string }).itemId === itemId,
    )
  );
}
