export type SeasonAvailability =
  | "complete"
  | "partial"
  | "absent"
  | "external"
  | "local";

export type SeasonChoice = {
  season: number;
  name: string;
  localCount: number;
  expectedCount: number | null;
  availability: SeasonAvailability;
};

type OfficialSeason = {
  season: number;
  name: string;
  episodeCount: number;
  airDate?: string | null;
};

export function localToday(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function buildSeasonChoices(input: {
  local: Array<{ season: number; episodeCount: number }>;
  official: OfficialSeason[];
  today: string;
  /** Série com IPTV/add-on: temporada sem arquivo local ainda pode ter streams. */
  hasExternalSource?: boolean;
}): SeasonChoice[] {
  const localMap = new Map<number, number>();
  for (const item of input.local) {
    if (item.season > 0 && item.episodeCount > 0) {
      localMap.set(item.season, item.episodeCount);
    }
  }
  const hasExternalSource = input.hasExternalSource === true;

  const released = input.official.filter(
    (season) =>
      season.season > 0 &&
      season.episodeCount > 0 &&
      hasAired(season.airDate ?? null, input.today),
  );
  const rows: SeasonChoice[] = released.map((season) => {
    const localCount = localMap.get(season.season) ?? 0;
    const expectedCount = season.episodeCount;
    return {
      season: season.season,
      name: season.name || `Temporada ${season.season}`,
      localCount,
      expectedCount,
      availability:
        localCount <= 0
          ? hasExternalSource
            ? "external"
            : "absent"
          : localCount < expectedCount
            ? "partial"
            : "complete",
    };
  });

  for (const [season, localCount] of localMap) {
    if (rows.some((item) => item.season === season)) {
      continue;
    }
    rows.push({
      season,
      name: `Temporada ${season}`,
      localCount,
      expectedCount: null,
      availability: "local",
    });
  }

  return rows.sort((left, right) => left.season - right.season);
}

export function seasonChoiceLabel(choice: SeasonChoice) {
  if (choice.availability === "absent") {
    return "Ausente";
  }
  if (choice.availability === "external") {
    return "Fonte externa";
  }
  if (choice.availability === "partial" && choice.expectedCount != null) {
    return `Parcial · ${choice.localCount} de ${choice.expectedCount}`;
  }
  return choice.localCount === 1 ? "1 episódio" : `${choice.localCount} episódios`;
}

/** Temporada pode ser aberta para listar episódios (TMDB e/ou fontes). */
export function seasonChoiceSelectable(choice: SeasonChoice) {
  return choice.availability !== "absent";
}

/** Contagem local por temporada — mesma regra usada na grade de episódios. */
export function localSeasonCountsFromTitle(title: {
  seasons: Array<{
    season: number;
    episodes: Array<{ episode?: number | null; itemId?: string | null }>;
  }>;
}) {
  return title.seasons
    .filter((item) => item.season > 0)
    .map((item) => ({
      season: item.season,
      episodeCount: item.episodes.filter(
        (episode) => episode.itemId && episode.episode != null,
      ).length,
    }));
}

/**
 * Temporada inicial da UI de detalhes/prefetch.
 * Espelha: selectable → senão primeira da lista → senão 1.
 */
export function defaultSeasonNumber(
  title: {
    hasExternalSource?: boolean;
    seasonSummaries?: OfficialSeason[];
    seasons: Array<{
      season: number;
      episodes: Array<{ episode?: number | null; itemId?: string | null }>;
    }>;
  },
  today = localToday(),
) {
  const seasons = buildSeasonChoices({
    local: localSeasonCountsFromTitle(title),
    official: title.seasonSummaries ?? [],
    today,
    hasExternalSource: title.hasExternalSource === true,
  });
  return (
    seasons.find((item) => seasonChoiceSelectable(item))?.season ??
    seasons[0]?.season ??
    1
  );
}

export function nextSeasonWhen(next: { airDate: string | null; confirmed: boolean }) {
  if (!next.airDate) {
    return "Data de lançamento ainda não anunciada";
  }
  if (next.confirmed && /^\d{4}-\d{2}-\d{2}$/.test(next.airDate)) {
    return `Estreia prevista: ${formatDay(next.airDate)}`;
  }
  if (/^\d{4}-\d{2}/.test(next.airDate)) {
    return `Previsão, ainda não confirmada: ${formatMonth(next.airDate)}`;
  }
  if (/^\d{4}$/.test(next.airDate)) {
    return `Previsão, ainda não confirmada: ${next.airDate}`;
  }
  return "Data de lançamento ainda não anunciada";
}

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

function formatDay(value: string) {
  const [year, month, day] = value.split("-");
  return `${Number(day)} de ${MONTHS[Number(month) - 1]} de ${year}`;
}

function formatMonth(value: string) {
  const [year, month] = value.split("-");
  return `${MONTHS[Number(month) - 1]} de ${year}`;
}

function hasAired(airDate: string | null, today: string) {
  if (!airDate) {
    return false;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(airDate)) {
    return airDate <= today;
  }
  if (/^\d{4}-\d{2}$/.test(airDate)) {
    return airDate <= today.slice(0, 7);
  }
  if (/^\d{4}$/.test(airDate)) {
    return airDate <= today.slice(0, 4);
  }
  return false;
}
