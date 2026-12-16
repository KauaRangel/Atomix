export type SeasonStamp = {
  season: number;
  name: string;
  airDate: string | null;
};

export type PlacedSeason = {
  season: number;
  name: string;
  releaseDate: string;
};

/** Coloca a temporada no dia só quando a fonte informa AAAA-MM-DD. AAAA-MM fica sem dia. */
export function placeSeasonReleases(month: string, seasons: SeasonStamp[]) {
  const scheduled: PlacedSeason[] = [];
  const unscheduled: Array<{ season: number; name: string }> = [];

  for (const season of seasons) {
    if (!Number.isInteger(season.season) || season.season < 1 || !season.airDate) {
      continue;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(season.airDate)) {
      if (season.airDate.startsWith(`${month}-`)) {
        scheduled.push({
          season: season.season,
          name: season.name,
          releaseDate: season.airDate,
        });
      }
      continue;
    }
    if (season.airDate === month) {
      unscheduled.push({ season: season.season, name: season.name });
    }
  }

  return { scheduled, unscheduled };
}
