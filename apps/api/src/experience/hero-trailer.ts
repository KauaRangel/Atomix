export type TmdbVideo = {
  iso_639_1?: string;
  iso_3166_1?: string;
  name?: string;
  key?: string;
  site?: string;
  type?: string;
  official?: boolean;
  size?: number;
};

export function isBrazilianDubbedTrailer(video: TmdbVideo): boolean {
  if (video.site !== 'YouTube' || !video.key?.trim()) {
    return false;
  }

  if (video.type !== 'Trailer') {
    return false;
  }

  const name = (video.name ?? '').toLowerCase();

  if (
    name.includes('legendado') ||
    name.includes('legendada') ||
    name.includes('subtitled') ||
    name.includes('subbed')
  ) {
    return false;
  }

  // O TMDB não informa a faixa de áudio separada. Só o par idioma/país do vídeo
  // confirma pt-BR. O título não entra nessa decisão: "dublado" no nome não basta,
  // e um trailer pt-BR sem essa palavra continua elegível.
  return video.iso_639_1 === 'pt' && video.iso_3166_1 === 'BR';
}

export function pickOfficialTrailer(videos: TmdbVideo[]): TmdbVideo | null {
  const matches = videos.filter(
    (video) =>
      video.site === 'YouTube' &&
      Boolean(video.key?.trim()) &&
      (video.type === 'Trailer' || video.type === 'Teaser'),
  );
  if (matches.length === 0) {
    return null;
  }
  return [...matches].sort((left, right) => {
    const score = trailerPreference(right) - trailerPreference(left);
    if (score !== 0) {
      return score;
    }
    return trailerQuality(right) - trailerQuality(left);
  })[0];
}

function trailerPreference(video: TmdbVideo) {
  let score = 0;
  if (video.type === 'Trailer') {
    score += 80;
  }
  if (video.official) {
    score += 40;
  }
  if (video.iso_639_1 === 'pt' && video.iso_3166_1 === 'BR') {
    score += 30;
  } else if (video.iso_639_1 === 'pt') {
    score += 16;
  }
  return score;
}

export function pickBrazilianDubbedTrailer(
  videos: TmdbVideo[],
): TmdbVideo | null {
  const matches = videos.filter(isBrazilianDubbedTrailer);
  if (matches.length === 0) {
    return null;
  }

  return [...matches].sort((left, right) => {
    const quality = trailerQuality(right) - trailerQuality(left);
    if (quality !== 0) {
      return quality;
    }
    return Number(Boolean(right.official)) - Number(Boolean(left.official));
  })[0];
}

function trailerQuality(video: TmdbVideo) {
  const declared = typeof video.size === 'number' && video.size > 0 ? video.size : 0;
  const name = (video.name ?? '').toLowerCase();
  let hinted = 0;
  if (/(?:^|[^a-z0-9])(?:2160p?|4k|uhd)(?:[^a-z0-9]|$)/.test(name)) {
    hinted = 2160;
  } else if (/(?:^|[^a-z0-9])(?:1440p?|2k)(?:[^a-z0-9]|$)/.test(name)) {
    hinted = 1440;
  } else if (/(?:^|[^a-z0-9])(?:1080p?|fhd|full\s*hd)(?:[^a-z0-9]|$)/.test(name)) {
    hinted = 1080;
  } else if (/(?:^|[^a-z0-9])(?:720p?)(?:[^a-z0-9]|$)/.test(name)) {
    hinted = 720;
  }
  return Math.max(declared, hinted);
}
