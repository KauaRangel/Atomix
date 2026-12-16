export type OfficialSeason = {
  season: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
};

export type NextSeason = {
  season: number;
  name: string;
  airDate: string | null;
  confirmed: boolean;
};

export type SeriesProduction = {
  label: string;
  nextSeason: NextSeason | null;
};

export type CreditPerson = {
  id?: number;
  name?: string;
  character?: string | null;
  profilePath?: string | null;
  order?: number;
};

type RemoteSeason = {
  season_number?: number;
  name?: string;
  episode_count?: number;
  air_date?: string | null;
};

const BILLING_LIMIT = 20;

export function todayStamp(now = new Date(), timeZone = 'America/Sao_Paulo') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function seasonSummariesFrom(seasons: RemoteSeason[] | undefined): OfficialSeason[] {
  return (seasons ?? [])
    .filter((season) => typeof season.season_number === 'number' && season.season_number > 0)
    .map((season) => ({
      season: season.season_number as number,
      name: season.name?.trim() || `Temporada ${season.season_number}`,
      episodeCount:
        typeof season.episode_count === 'number' && season.episode_count > 0
          ? season.episode_count
          : 0,
      airDate: typeof season.air_date === 'string' && season.air_date ? season.air_date : null,
    }))
    .sort((left, right) => left.season - right.season);
}

export function describeSeriesProduction(input: {
  status: string | null;
  seasons: OfficialSeason[];
  today: string;
}): SeriesProduction {
  const regular = input.seasons.filter((season) => season.season > 0);
  const lastAired = regular.reduce((highest, season) => {
    if (!hasAired(season.airDate, input.today)) {
      return highest;
    }
    return Math.max(highest, season.season);
  }, 0);
  const next = regular
    .filter((season) => isUpcoming(season, lastAired, input.today))
    .sort((left, right) => left.season - right.season)[0];
  const nextSeason = next
    ? {
        season: next.season,
        name: next.name,
        airDate: next.airDate,
        confirmed: /^\d{4}-\d{2}-\d{2}$/.test(next.airDate ?? ''),
      }
    : null;

  return {
    label: productionLabel(input.status, nextSeason),
    nextSeason,
  };
}

export function principalCredits(people: CreditPerson[]) {
  const byId = new Map<number, CreditPerson>();
  for (const person of people) {
    if (typeof person.id !== 'number' || person.id <= 0 || !person.name?.trim()) {
      continue;
    }
    const current = byId.get(person.id);
    if (!current || (person.order ?? 999) < (current.order ?? 999)) {
      byId.set(person.id, {
        ...person,
        name: person.name.trim(),
        character: person.character?.trim() || null,
      });
    }
  }
  const ordered = [...byId.values()].sort(
    (left, right) => (left.order ?? 999) - (right.order ?? 999),
  );
  const billed = ordered.filter((person) => (person.order ?? 999) < BILLING_LIMIT);
  const chosen = billed.length > 0 ? billed : ordered.slice(0, 12);
  return chosen.map((person) => ({
    id: person.id as number,
    name: person.name as string,
    character: person.character?.trim() || null,
    profilePath: person.profilePath ?? null,
  }));
}

export function mainCharacter(
  roles: Array<{ character?: string; episode_count?: number }> | undefined,
) {
  const ranked = [...(roles ?? [])].sort(
    (left, right) => (right.episode_count ?? 0) - (left.episode_count ?? 0),
  );
  return ranked.find((role) => role.character?.trim())?.character?.trim() || null;
}

function productionLabel(status: string | null, next: NextSeason | null) {
  if (next) {
    return `${next.season}ª temporada anunciada`;
  }
  if (status === 'Canceled' || status === 'Cancelled') {
    return 'Cancelada';
  }
  if (status === 'Ended') {
    return 'Finalizada';
  }
  if (status === 'Returning Series' || status === 'In Production') {
    return 'Em andamento';
  }
  return 'Aguardando informações';
}

function isUpcoming(season: OfficialSeason, lastAired: number, today: string) {
  if (isFutureAirDate(season.airDate, today)) {
    return true;
  }
  return !season.airDate && season.season > lastAired;
}

function hasAired(airDate: string | null, today: string) {
  return Boolean(airDate) && !isFutureAirDate(airDate, today);
}

function isFutureAirDate(airDate: string | null, today: string) {
  if (!airDate) {
    return false;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(airDate)) {
    return airDate > today;
  }
  if (/^\d{4}-\d{2}$/.test(airDate)) {
    return airDate > today.slice(0, 7);
  }
  if (/^\d{4}$/.test(airDate)) {
    return airDate > today.slice(0, 4);
  }
  return false;
}
