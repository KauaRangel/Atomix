export type AwardMedia = 'movie' | 'series';

export type AwardId =
  | 'oscar'
  | 'golden-globe-film'
  | 'bafta-film'
  | 'cannes'
  | 'venice'
  | 'berlin'
  | 'critics-choice-film'
  | 'sag-film'
  | 'spirit'
  | 'annie'
  | 'emmy'
  | 'golden-globe-tv'
  | 'bafta-tv'
  | 'critics-choice-tv'
  | 'sag-tv';

export type AwardMatch = 'any' | 'nominated' | 'won';

export type AwardFact = {
  id: AwardId;
  won: boolean;
};

export type AwardDefinition = {
  id: AwardId;
  name: string;
  group: 'Cinema' | 'Televisão';
  media: AwardMedia;
};

export const AWARD_CATALOG: AwardDefinition[] = [
  { id: 'oscar', name: 'Oscar', group: 'Cinema', media: 'movie' },
  { id: 'golden-globe-film', name: 'Globo de Ouro', group: 'Cinema', media: 'movie' },
  { id: 'bafta-film', name: 'BAFTA de cinema', group: 'Cinema', media: 'movie' },
  { id: 'cannes', name: 'Festival de Cannes', group: 'Cinema', media: 'movie' },
  { id: 'venice', name: 'Festival de Veneza', group: 'Cinema', media: 'movie' },
  { id: 'berlin', name: 'Festival de Berlim', group: 'Cinema', media: 'movie' },
  { id: 'critics-choice-film', name: 'Critics Choice', group: 'Cinema', media: 'movie' },
  { id: 'sag-film', name: 'SAG de cinema', group: 'Cinema', media: 'movie' },
  { id: 'spirit', name: 'Independent Spirit Awards', group: 'Cinema', media: 'movie' },
  { id: 'annie', name: 'Annie Awards', group: 'Cinema', media: 'movie' },
  { id: 'emmy', name: 'Emmy', group: 'Televisão', media: 'series' },
  { id: 'golden-globe-tv', name: 'Globo de Ouro de televisão', group: 'Televisão', media: 'series' },
  { id: 'bafta-tv', name: 'BAFTA de televisão', group: 'Televisão', media: 'series' },
  { id: 'critics-choice-tv', name: 'Critics Choice de televisão', group: 'Televisão', media: 'series' },
  { id: 'sag-tv', name: 'SAG de televisão', group: 'Televisão', media: 'series' },
];

const AWARD_IDS = new Set<string>(AWARD_CATALOG.map((item) => item.id));

export function isAwardId(value: string): value is AwardId {
  return AWARD_IDS.has(value);
}

export function awardIdsFrom(value: unknown): AwardId[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids = value.filter((item): item is AwardId => typeof item === 'string' && isAwardId(item));
  return [...new Set(ids)];
}

export function awardMatchFrom(value: unknown): AwardMatch {
  return value === 'nominated' || value === 'won' ? value : 'any';
}

export function classifyAward(label: string, media: AwardMedia): AwardId | null {
  const text = label.trim().toLowerCase();
  if (!text) {
    return null;
  }
  if (media === 'movie') {
    if (/academy awards?\b|\boscar\b/.test(text) && !/japan academy|academy prize/.test(text)) {
      return 'oscar';
    }
    if (/golden globe/.test(text)) {
      return 'golden-globe-film';
    }
    if (/bafta/.test(text)) {
      return 'bafta-film';
    }
    if (/cannes|palme d['’]or|golden palm/.test(text)) {
      return 'cannes';
    }
    if (/venice film festival|golden lion|leone d['’]oro|volpi cup/.test(text)) {
      return 'venice';
    }
    if (/berlinale|berlin international film festival|golden bear|goldener b[aä]r|silver bear/.test(text)) {
      return 'berlin';
    }
    if (
      /critics['’]? choice movie|broadcast film critics association/.test(text) ||
      (/critics['’]? choice/.test(text) && !/television|\btv\b/.test(text))
    ) {
      return 'critics-choice-film';
    }
    if (/independent spirit/.test(text)) {
      return 'spirit';
    }
    if (/annie awards?/.test(text)) {
      return 'annie';
    }
    if (/screen actors guild|actor awards?/.test(text) && !/television|drama series|comedy series/.test(text)) {
      return 'sag-film';
    }
    return null;
  }
  if (/emmy/.test(text)) {
    return 'emmy';
  }
  if (/golden globe/.test(text)) {
    return 'golden-globe-tv';
  }
  if (/bafta/.test(text)) {
    return 'bafta-tv';
  }
  if (/critics['’]? choice/.test(text)) {
    return 'critics-choice-tv';
  }
  if (/screen actors guild|actor awards?/.test(text)) {
    return 'sag-tv';
  }
  return null;
}

export function collapseAwardFacts(
  rows: Array<{ label: string; won: boolean }>,
  media: AwardMedia,
): AwardFact[] {
  const won = new Map<AwardId, boolean>();
  for (const row of rows) {
    const id = classifyAward(row.label, media);
    if (!id) {
      continue;
    }
    won.set(id, won.get(id) === true || row.won);
  }
  return [...won.entries()]
    .map(([id, isWon]) => ({ id, won: isWon }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function awardFactMatches(fact: { won: boolean } | undefined, mode: AwardMatch) {
  if (!fact) {
    return false;
  }
  if (mode === 'won') {
    return fact.won;
  }
  if (mode === 'nominated') {
    return !fact.won;
  }
  return true;
}
