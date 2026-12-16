export type PictoriumSettings = {
  enabled: boolean;
  templateUrl: string;
};

export const DEFAULT_PICTORIUM_TEMPLATE =
  "https://pictorium.elfhosted.com/api/poster/{type}/{tmdb_id|imdb_id|id}?u=be3e7c71-31ce-458c-8ad6-7fe94809fcc6&live=1&shape={shape}";

export function defaultPictoriumSettings(): PictoriumSettings {
  return {
    enabled: false,
    templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
  };
}

export function normalizePictoriumSettings(
  incoming?: Partial<PictoriumSettings> | null,
): PictoriumSettings {
  const base = defaultPictoriumSettings();
  if (!incoming || typeof incoming !== "object") {
    return base;
  }
  const templateUrl =
    typeof incoming.templateUrl === "string" && incoming.templateUrl.trim()
      ? incoming.templateUrl.trim()
      : base.templateUrl;
  return {
    enabled: incoming.enabled === true,
    templateUrl,
  };
}
