export type SegmentType = 'intro' | 'credits' | 'recap';

export type SegmentOrigin = 'automatic' | 'manual';

export type TaskStatus =
  | 'waiting'
  | 'queued'
  | 'running'
  | 'completed'
  | 'completed_with_warnings'
  | 'failed'
  | 'cancel_requested'
  | 'cancelled';

export type MediaSegment = {
  id: string;
  itemId: string;
  libraryId: string;
  fileName: string;
  seriesKey: string | null;
  season: number | null;
  episode: number | null;
  type: SegmentType;
  startMs: number;
  endMs: number;
  durationMs: number | null;
  method: string;
  confidence: number | null;
  origin: SegmentOrigin;
  locked: boolean;
  rejected: boolean;
  fileSize: number | null;
  fileModifiedAt: string | null;
  detectedAt: string;
  updatedAt: string;
};

export type TimeSpan = { start: number; end: number };

export const STATUS_LABEL: Record<TaskStatus, string> = {
  waiting: 'Aguardando',
  queued: 'Na fila',
  running: 'Em execução',
  completed: 'Concluída',
  completed_with_warnings: 'Concluída com avisos',
  failed: 'Falhou',
  cancel_requested: 'Cancelamento solicitado',
  cancelled: 'Cancelada',
};

export const SEGMENT_LABEL: Record<SegmentType, string> = {
  intro: 'Pular introdução',
  recap: 'Pular resumo',
  credits: 'Pular créditos',
};

export function seriesKey(item: { tmdbId?: number | null; title: string }) {
  if (item.tmdbId && item.tmdbId > 0) {
    return `tmdb:${item.tmdbId}`;
  }
  return `title:${item.title.trim().toLocaleLowerCase()}`;
}

export type SkipBehavior = 'manual' | 'immediate' | 'countdown';

export function skipBehavior(value: unknown, legacyAuto: boolean): SkipBehavior {
  if (value === 'manual' || value === 'immediate' || value === 'countdown') {
    return value;
  }
  return legacyAuto ? 'immediate' : 'manual';
}

export function skipSeconds(value: unknown, fallback = 5) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) {
    return fallback;
  }
  return Math.min(30, Math.max(1, Math.round(seconds)));
}

export function nextEpisodeId(
  items: Array<{
    id: string;
    title: string;
    tmdbId?: number | null;
    season: number | null;
    episode: number | null;
  }>,
  itemId: string,
) {
  const current = items.find((item) => item.id === itemId);
  if (!current || current.season == null || current.episode == null) {
    return null;
  }
  const key = seriesKey(current);
  const peers = items
    .filter((item) => item.season != null && item.episode != null && seriesKey(item) === key)
    .sort(
      (left, right) =>
        (left.season ?? 0) - (right.season ?? 0) ||
        (left.episode ?? 0) - (right.episode ?? 0) ||
        left.id.localeCompare(right.id),
    );
  const index = peers.findIndex((item) => item.id === itemId);
  return index < 0 ? null : peers[index + 1]?.id ?? null;
}

export type ActivityTitleSource = {
  title: string;
  season: number | null;
  episode: number | null;
};

export function activitySubjectLabel(item: ActivityTitleSource, peers: ActivityTitleSource[]) {
  const own = item.title.trim();
  if (!own) {
    return null;
  }
  if (item.season == null || item.episode == null) {
    return own;
  }
  const series = dominantTitle(peers) || own;
  const code = `T${item.season}:E${item.episode}`;
  return own !== series ? `${series} — ${code} · ${own}` : `${series} — ${code}`;
}

export function activitySeriesTitle(peers: ActivityTitleSource[]) {
  return dominantTitle(peers);
}

function dominantTitle(peers: ActivityTitleSource[]) {
  const counts = new Map<string, number>();
  for (const peer of peers) {
    const title = peer.title.trim();
    if (!title) {
      continue;
    }
    counts.set(title, (counts.get(title) ?? 0) + 1);
  }
  let best: string | null = null;
  let count = 0;
  for (const [title, total] of counts) {
    if (total > count) {
      best = title;
      count = total;
    }
  }
  return best;
}

export function editionKey(fileName: string) {
  const match = fileName.toLowerCase().match(/2160p|\b4k\b|1080p|720p|480p/);
  if (!match) {
    return 'default';
  }
  return match[0] === '4k' ? '2160p' : match[0];
}

export function validSpan(startMs: number, endMs: number, durationMs: number | null) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return false;
  }
  if (startMs < 0 || endMs <= startMs) {
    return false;
  }
  if (durationMs != null && Number.isFinite(durationMs) && endMs > durationMs + 1500) {
    return false;
  }
  return true;
}

export function parseBlackDetect(stderr: string, offsetSeconds = 0): TimeSpan[] {
  const spans: TimeSpan[] = [];
  const pattern = /black_start:\s*([0-9.]+)\s+black_end:\s*([0-9.]+)/g;
  for (const match of stderr.matchAll(pattern)) {
    const start = offsetSeconds + Number(match[1]);
    const end = offsetSeconds + Number(match[2]);
    if (end > start) {
      spans.push({ start, end });
    }
  }
  return spans;
}

export function parseSilenceDetect(stderr: string, offsetSeconds = 0): TimeSpan[] {
  const spans: TimeSpan[] = [];
  const starts = [...stderr.matchAll(/silence_start:\s*([0-9.]+)/g)].map((match) => Number(match[1]));
  const ends = [...stderr.matchAll(/silence_end:\s*([0-9.]+)/g)].map((match) => Number(match[1]));
  starts.forEach((start, index) => {
    const end = ends[index];
    if (end != null && end > start) {
      spans.push({ start: offsetSeconds + start, end: offsetSeconds + end });
    }
  });
  return spans;
}

export type DetectionStatus =
  | 'detected'
  | 'inconclusive'
  | 'not_found'
  | 'failed'
  | 'not_analyzed'
  | 'manual';

export type FileDetection = {
  type: SegmentType;
  status: DetectionStatus;
  startMs: number | null;
  endMs: number | null;
  method: string | null;
  confidence: number | null;
  reason: string | null;
  segmentId: string | null;
};

export type FileReport = {
  itemId: string;
  fileName: string;
  season: number | null;
  episode: number | null;
  durationMs: number | null;
  detections: FileDetection[];
};

export type TaskSummary = {
  eligible: number;
  analyzed: number;
  introDetected: number;
  creditsDetected: number;
  inconclusive: number;
  notFound: number;
  failed: number;
  manualPreserved: number;
  durationSeconds: number | null;
  /** Campos opcionais usados por importação/identificação M3U. */
  totalFound?: number;
  imported?: number;
  movies?: number;
  series?: number;
  live?: number;
  rejected?: number;
  malformed?: number;
  pendingIdentify?: number;
  identified?: number;
  identifyFailed?: number;
  byPoster?: number;
  byNameYear?: number;
  byName?: number;
};

/**
 * Confiança da introdução, entre 0 e 1: 65% de quanto a semelhança passou do
 * limite de aceitação e 35% da fração de episódios que concordaram.
 * Na comparação espectral, a semelhança é o cosseno médio das faixas de
 * frequência. No Chromaprint, é a fração média de bits iguais da impressão.
 * Não é a probabilidade de o trecho ser a abertura.
 * Confiança dos créditos: 0,50 + 0,45 vezes a fração do trecho que está em
 * silêncio, ou o quanto o áudio ficou mais estável do que o minuto anterior.
 */
export function detectionConfidence(strength: number, agreement: number) {
  const safeStrength = Math.min(1, Math.max(0, strength));
  const safeAgreement = Math.min(1, Math.max(0, agreement));
  return Math.round((0.65 * safeStrength + 0.35 * safeAgreement) * 1000) / 1000;
}

export type CreditsDecision = {
  status: 'detected' | 'inconclusive' | 'not_found';
  start: number | null;
  end: number | null;
  confidence: number | null;
  method: string | null;
  reason: string;
};

export function creditsDecision(
  duration: number,
  blacks: TimeSpan[],
  energy: number[],
  energyOffset: number,
): CreditsDecision {
  if (!Number.isFinite(duration) || duration < 30) {
    return {
      status: 'inconclusive',
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: 'O arquivo é curto demais para separar créditos de uma cena.',
    };
  }
  const windowStart = Math.max(0, duration - 8 * 60);
  const dark = blacks
    .map((span) => ({ start: Math.max(span.start, windowStart), end: Math.min(span.end, duration) }))
    .filter((span) => span.end - span.start >= 12 && span.start >= windowStart);
  const hasAudio = energy.length > 0;
  if (!hasAudio) {
    return {
      status: dark.length > 0 ? 'inconclusive' : 'not_found',
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: dark.length > 0
        ? 'Há um trecho escuro no final, mas o arquivo não tem áudio para confirmar que são créditos.'
        : 'Não há trecho escuro nem áudio no final analisado.',
    };
  }
  if (dark.length === 0) {
    const quietToEnd = quietFraction(energy, energyOffset, duration - 20, duration) >= 0.7;
    return {
      status: quietToEnd ? 'inconclusive' : 'not_found',
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: quietToEnd
        ? 'O final fica em silêncio, mas não há imagem escura que confirme os créditos.'
        : 'O final não escurece. Créditos sobre imagem clara não são marcados, para não cortar a última cena.',
    };
  }
  const chosen = dark.sort((left, right) => right.start - left.start)[0];
  const quiet = quietFraction(energy, energyOffset, chosen.start, chosen.end);
  const steadiness = steadyScore(energy, energyOffset, chosen.start, chosen.end);
  const kind = quiet >= 0.5 ? 'quiet' : steadiness != null && steadiness >= 0.55 ? 'steady' : null;
  if (!kind) {
    return {
      status: 'inconclusive',
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: 'O trecho escuro tem áudio de cena. Isso não confirma créditos.',
    };
  }
  const score = kind === 'quiet' ? quiet : steadiness ?? 0;
  const confidence = Math.round((0.5 + 0.45 * score) * 1000) / 1000;
  const tail = duration - chosen.end;
  if (tail <= 3) {
    return {
      status: 'detected',
      start: chosen.start,
      end: duration,
      confidence,
      method: kind === 'quiet' ? 'ending-dark-and-quiet' : 'ending-dark-and-steady-audio',
      reason: kind === 'quiet'
        ? 'O final escuro acompanha silêncio até o fim do arquivo.'
        : 'O final escuro segue até o fim com áudio estável, compatível com música de créditos.',
    };
  }
  const strong = kind === 'quiet' ? quiet >= 0.7 : score >= 0.7;
  const darkLength = chosen.end - chosen.start;
  if (strong && darkLength >= 15 && tail <= 150) {
    return {
      status: 'detected',
      start: chosen.start,
      end: chosen.end,
      confidence,
      method: kind === 'quiet' ? 'ending-dark-quiet-before-later-scene' : 'ending-dark-steady-before-later-scene',
      reason: 'O trecho escuro e corroborado termina antes de uma cena posterior. O pulo não atravessa essa cena.',
    };
  }
  return {
    status: 'inconclusive',
    start: null,
    end: null,
    confidence: null,
    method: null,
    reason: tail > 150
      ? 'Há conteúdo longo depois do trecho escuro. Não dá para afirmar que esse trecho são créditos.'
      : 'Há conteúdo depois do trecho escuro e a evidência não separa créditos de uma cena.',
  };
}

function energySlice(energy: number[], offset: number, start: number, end: number) {
  const from = Math.max(0, Math.floor(start - offset));
  const to = Math.min(energy.length, Math.ceil(end - offset));
  return energy.slice(from, Math.max(from, to));
}

function quietFraction(energy: number[], offset: number, start: number, end: number) {
  const slice = energySlice(energy, offset, start, end);
  if (slice.length === 0) {
    return 0;
  }
  const quiet = slice.filter((value) => value < 0.02).length;
  return quiet / slice.length;
}

function steadyScore(energy: number[], offset: number, start: number, end: number) {
  const during = energySlice(energy, offset, start, end);
  const before = energySlice(energy, offset, start - 30, start);
  if (during.length < 8 || before.length < 8) {
    return null;
  }
  const duringMean = during.reduce((sum, value) => sum + value, 0) / during.length;
  if (duringMean < 0.02) {
    return null;
  }
  const duringVar = variance(during);
  const beforeVar = variance(before);
  if (beforeVar <= 0.000001) {
    return null;
  }
  const ratio = duringVar / beforeVar;
  if (ratio >= 0.45) {
    return null;
  }
  return Math.min(1, (0.45 - ratio) / 0.45);
}

function variance(values: number[]) {
  if (values.length === 0) {
    return 0;
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

export type SpectralFrame = number[];

export type IntroMethod = 'spectral-correlation' | 'chromaprint' | 'chromaprint-sequence';

export type IntroHit = {
  itemId: string;
  start: number;
  end: number;
  confidence: number;
  method: IntroMethod;
};

export type IntroSearch = {
  status: 'detected' | 'inconclusive' | 'not_found';
  reason: string;
  method: IntroMethod | null;
  hits: IntroHit[];
};

type IntroEpisode = { id: string; frames: SpectralFrame[] };

type IntroCandidate = {
  mean: number;
  duration: number;
  matches: Array<{ id: string; start: number; score: number }>;
};

const INTRO_DURATIONS = [12, 20, 30, 45, 70];
const INTRO_LIMIT = 240;

export function findSharedIntros(episodes: IntroEpisode[]): IntroSearch {
  const usable = episodes.filter((episode) => episode.frames.length >= 20);
  if (usable.length < 2) {
    return {
      status: 'inconclusive',
      reason: 'É preciso ao menos dois episódios com áudio na mesma temporada e edição.',
      method: null,
      hits: [],
    };
  }
  const threshold = usable.length === 2 ? 0.96 : 0.9;
  const marginNeeded = usable.length === 2 ? 0.1 : 0.06;
  const minimum = usable.length === 2 ? 2 : Math.max(2, Math.ceil(usable.length * 0.6));
  const references = uniqueIndexes([0, Math.floor(usable.length / 2), usable.length - 1]);
  let selected: IntroCandidate | null = null;
  let rival = 0;
  for (const index of references) {
    const found = searchReference(usable, index, threshold, minimum, []);
    if (!found.best) {
      rival = Math.max(rival, found.rival);
      continue;
    }
    if (!selected || found.best.mean > selected.mean) {
      selected = found.best;
      rival = found.rival;
    }
  }
  if (!selected) {
    return rival >= 0.8
      ? {
          status: 'inconclusive',
          reason: 'Há semelhança entre episódios, mas ela não passa do limite de uma abertura compartilhada.',
          method: 'spectral-correlation',
          hits: [],
        }
      : {
          status: 'not_found',
          reason: 'A comparação espectral não encontrou uma abertura compartilhada.',
          method: 'spectral-correlation',
          hits: [],
        };
  }
  if (selected.mean - rival < marginNeeded) {
    return {
      status: 'inconclusive',
      reason: 'Dois trechos diferentes se parecem na mesma medida. A abertura fica inconclusiva.',
      method: 'spectral-correlation',
      hits: [],
    };
  }
  const hits = refineIntroHits(usable, selected, hitsFrom(selected, usable.length, threshold));
  if (hits.length < minimum || hits.some((hit) => hit.end - hit.start < 12)) {
    return {
      status: 'inconclusive',
      reason: 'O trecho parecido não forma um intervalo estável nos episódios comparados.',
      method: 'spectral-correlation',
      hits: [],
    };
  }
  return {
    status: 'detected',
    reason: 'Um padrão espectral se repete nos episódios comparados e se destaca de outros trechos.',
    method: 'spectral-correlation',
    hits,
  };
}

function refineIntroHits(episodes: IntroEpisode[], candidate: IntroCandidate, hits: IntroHit[]) {
  const referenceMatch = candidate.matches[0];
  const reference = episodes.find((episode) => episode.id === referenceMatch?.id);
  if (!reference || !referenceMatch) {
    return hits;
  }
  const refined = candidate.matches
    .filter((match) => match.id !== reference.id)
    .map((match) => {
      const episode = episodes.find((item) => item.id === match.id);
      const length = episode
        ? agreementLength(reference.frames, referenceMatch.start, episode.frames, match.start, candidate.duration)
        : candidate.duration;
      const confidence = hits.find((hit) => hit.itemId === match.id)?.confidence ?? hits[0]?.confidence ?? 0;
      return {
        itemId: match.id,
        start: match.start,
        end: match.start + length,
        confidence,
        method: 'spectral-correlation' as const,
      };
    });
  const lengths = refined.map((hit) => hit.end - hit.start).sort((left, right) => left - right);
  const shared = lengths[Math.floor(lengths.length / 2)] ?? candidate.duration;
  const referenceHit = hits.find((hit) => hit.itemId === reference.id);
  return [
    {
      itemId: reference.id,
      start: referenceMatch.start,
      end: referenceMatch.start + shared,
      confidence: referenceHit?.confidence ?? hits[0]?.confidence ?? 0,
      method: 'spectral-correlation' as const,
    },
    ...refined,
  ];
}

function agreementLength(
  reference: SpectralFrame[],
  referenceStart: number,
  other: SpectralFrame[],
  otherStart: number,
  initial: number,
) {
  let length = initial;
  while (length > 12) {
    const score = correlateFrame(reference[referenceStart + length - 1], other[otherStart + length - 1]);
    if ((score ?? 0) >= 0.8) {
      break;
    }
    length -= 1;
  }
  while (length < 150) {
    const nextReference = reference[referenceStart + length];
    const nextOther = other[otherStart + length];
    if (!nextReference || !nextOther || (correlateFrame(nextReference, nextOther) ?? 0) < 0.8) {
      break;
    }
    length += 1;
  }
  return length;
}

function uniqueIndexes(values: number[]) {
  return [...new Set(values)];
}

function searchReference(
  episodes: IntroEpisode[],
  referenceIndex: number,
  threshold: number,
  minimum: number,
  blocked: Array<{ start: number; end: number }>,
) {
  const reference = episodes[referenceIndex];
  let best: IntroCandidate | null = null;
  const consider = (start: number, duration: number) => {
    if (blocked.some((span) => start < span.end && start + duration > span.start)) {
      return null;
    }
    if (isFlat(reference.frames, start, duration)) {
      return null;
    }
    const matches = [{ id: reference.id, start, score: 1 }];
    let score = 0;
    for (let index = 0; index < episodes.length; index += 1) {
      if (index === referenceIndex) {
        continue;
      }
      const other = episodes[index];
      let localBest = 0;
      let localStart = 0;
      const limit = Math.min(other.frames.length, INTRO_LIMIT) - duration;
      for (let offset = 0; offset <= limit; offset += 1) {
        const similarity = correlateWindow(reference.frames, other.frames, start, offset, duration);
        if (similarity > localBest) {
          localBest = similarity;
          localStart = offset;
        }
      }
      if (localBest >= threshold) {
        matches.push({ id: other.id, start: localStart, score: localBest });
        score += localBest;
      }
    }
    if (matches.length < minimum) {
      return null;
    }
    return { mean: score / (matches.length - 1), duration, matches };
  };
  for (const duration of INTRO_DURATIONS) {
    const last = Math.min(reference.frames.length, INTRO_LIMIT) - duration;
    for (let start = 0; start <= last; start += 1) {
      const candidate = consider(start, duration);
      const longerTie = candidate != null && best != null
        && candidate.mean >= best.mean - 0.01
        && candidate.duration > best.duration;
      if (candidate && (!best || candidate.mean > best.mean + 0.01 || longerTie)) {
        best = candidate;
      }
    }
  }
  let rival = 0;
  if (best) {
    for (const duration of INTRO_DURATIONS) {
      const last = Math.min(reference.frames.length, INTRO_LIMIT) - duration;
      for (let start = 0; start <= last; start += 4) {
        if (!separated(start, duration, best.matches[0].start, best.duration, 15)) {
          continue;
        }
        const candidate = consider(start, duration);
        if (candidate) {
          rival = Math.max(rival, candidate.mean);
        }
      }
    }
  }
  return { best, rival };
}

function separated(start: number, duration: number, otherStart: number, otherDuration: number, gapNeeded: number) {
  const end = start + duration;
  const otherEnd = otherStart + otherDuration;
  if (start < otherEnd && end > otherStart) {
    return false;
  }
  const gap = start >= otherEnd ? start - otherEnd : otherStart - end;
  return gap >= gapNeeded;
}

function hitsFrom(candidate: IntroCandidate, episodeCount: number, threshold: number): IntroHit[] {
  const strength = (candidate.mean - threshold) / (1 - threshold);
  const confidence = detectionConfidence(strength, candidate.matches.length / episodeCount);
  return candidate.matches.map((match) => ({
    itemId: match.id,
    start: match.start,
    end: match.start + candidate.duration,
    confidence,
    method: 'spectral-correlation' as const,
  }));
}

function isFlat(frames: SpectralFrame[], start: number, length: number) {
  const band = frames.slice(start, start + length).map((frame) => frame[0] ?? 0);
  return variance(band) < 0.0008;
}

function correlateWindow(
  left: SpectralFrame[],
  right: SpectralFrame[],
  leftStart: number,
  rightStart: number,
  length: number,
) {
  let sum = 0;
  let used = 0;
  for (let index = 0; index < length; index += 2) {
    const similarity = correlateFrame(left[leftStart + index], right[rightStart + index]);
    if (similarity == null) {
      continue;
    }
    sum += similarity;
    used += 1;
  }
  return used === 0 ? 0 : sum / used;
}

function correlateFrame(left: SpectralFrame | undefined, right: SpectralFrame | undefined) {
  if (!left || !right || left.length === 0 || right.length === 0) {
    return null;
  }
  const size = Math.min(left.length, right.length);
  let leftMean = 0;
  let rightMean = 0;
  for (let index = 0; index < size; index += 1) {
    leftMean += left[index] ?? 0;
    rightMean += right[index] ?? 0;
  }
  leftMean /= size;
  rightMean /= size;
  let dot = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  for (let index = 0; index < size; index += 1) {
    const a = (left[index] ?? 0) - leftMean;
    const b = (right[index] ?? 0) - rightMean;
    dot += a * b;
    leftEnergy += a * a;
    rightEnergy += b * b;
  }
  if (leftEnergy <= 0.0000001 || rightEnergy <= 0.0000001) {
    return 0;
  }
  return dot / Math.sqrt(leftEnergy * rightEnergy);
}

export type FingerprintEpisode = {
  id: string;
  hashes: number[];
  secondsPerHash: number;
};

export function parseFpcalc(text: string, limitSeconds?: number) {
  const duration = Number(text.match(/DURATION=([0-9.]+)/)?.[1]);
  const raw = text.match(/FINGERPRINT=([0-9,-]+)/)?.[1];
  if (!raw || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  const hashes = raw.split(',').map((part) => Number(part)).filter((value) => Number.isFinite(value));
  if (hashes.length < 20) {
    return null;
  }
  const covered = limitSeconds != null && limitSeconds > 0 ? Math.min(duration, limitSeconds) : duration;
  return { hashes, secondsPerHash: covered / hashes.length };
}

/**
 * Janela de impressão da abertura: pelo menos os 4 primeiros minutos e no
 * máximo 10, sem passar de 25% da duração. Uma cena inicial pode empurrar a
 * abertura para depois dos primeiros minutos.
 */
export function introWindowSeconds(duration: number) {
  if (!Number.isFinite(duration) || duration <= 0) {
    return 1;
  }
  const quarter = duration * 0.25;
  return Math.min(duration, Math.max(1, Math.min(600, Math.max(240, quarter))));
}

const CHROMAPRINT_METHOD = 'chromaprint-sequence' as const;
const SIMILAR_AGREEMENT = 1 - 6 / 32;
const REGION_AGREEMENT = 0.8;

type PrintRole = 'intro' | 'ending';

type PrintSpan = {
  refStart: number;
  refEnd: number;
  otherId: string;
  otherStart: number;
  otherEnd: number;
  agreement: number;
};

export function findSharedChromaprints(episodes: FingerprintEpisode[]): IntroSearch {
  return findPairwiseIntros(episodes);
}

const INTRO_MIN_SECONDS = 12;
const INTRO_MAX_SECONDS = 120;
const INTRO_GAP_SECONDS = 3.5;
const INTRO_BRIDGE_SECONDS = 8;
const INTRO_PATTERN_OVERLAP = 0.8;

type IntroEdge = {
  leftId: string;
  rightId: string;
  leftStart: number;
  leftEnd: number;
  rightStart: number;
  rightEnd: number;
  agreement: number;
};

/**
 * Compara cada par de episódios e fica com a sequência parecida mais longa
 * de cada alinhamento. Uma pausa curta não parte a abertura. O par basta
 * como evidência: a temporada não precisa concordar por inteiro. Quando o
 * mesmo episódio combina com durações diferentes, vale o padrão que aparece
 * em mais episódios. Dois padrões longos e separados continuam sem marcação.
 */
function findPairwiseIntros(episodes: FingerprintEpisode[]): IntroSearch {
  const usable = episodes.filter((episode) => episode.hashes.length >= 40 && episode.secondsPerHash > 0);
  if (usable.length < 2) {
    return {
      status: 'inconclusive',
      reason: 'É preciso ao menos dois episódios com impressão de áudio na mesma temporada e edição.',
      method: null,
      hits: [],
    };
  }
  const rate = usable[0].secondsPerHash;
  if (usable.some((episode) => Math.abs(episode.secondsPerHash - rate) / rate > 0.15)) {
    return {
      status: 'inconclusive',
      reason: 'As impressões digitais não usam o mesmo intervalo de tempo.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }

  const edges: IntroEdge[] = [];
  let longestFragment = 0;
  let ignoredSting = false;
  for (let left = 0; left < usable.length; left += 1) {
    for (let right = left + 1; right < usable.length; right += 1) {
      const runs = pairIntroRuns(usable[left], usable[right], rate);
      for (const run of runs) {
        const duration = Math.min(run.leftEnd - run.leftStart, run.rightEnd - run.rightStart);
        if (duration < INTRO_MIN_SECONDS) {
          longestFragment = Math.max(longestFragment, duration);
          continue;
        }
        if (isHeadSting(run.leftStart, run.leftEnd) || isHeadSting(run.rightStart, run.rightEnd)) {
          ignoredSting = true;
          continue;
        }
        edges.push(run);
      }
    }
  }

  const patterns = introPatterns(edges);
  const rival = rivalIntroPatterns(patterns);
  if (rival) {
    return {
      status: 'inconclusive',
      reason: 'Há dois trechos recorrentes de duração parecida. Nenhum foi marcado, para não pular a cena errada.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const chosen = chooseIntroSpans(patterns);
  if (chosen.length < 2) {
    if (ignoredSting && edges.length === 0) {
      return {
        status: 'inconclusive',
        reason: 'O único trecho recorrente é curto e fica no começo do arquivo. Isso se parece com uma vinheta, não com a abertura.',
        method: CHROMAPRINT_METHOD,
        hits: [],
      };
    }
    return {
      status: 'not_found',
      reason: longestFragment > 0
        ? `O candidato foi dividido por pausas e o maior pedaço ficou em ${Math.round(longestFragment)}s, abaixo de ${INTRO_MIN_SECONDS}s. ${AUDIO_TRACK_NOTE}`
        : `Nenhum padrão recorrente foi encontrado. ${AUDIO_TRACK_NOTE}`,
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }

  const agreement = chosen.reduce((total, span) => total + span.agreement, 0) / chosen.length;
  const strength = Math.min(1, Math.max(0, (agreement - REGION_AGREEMENT) / (1 - REGION_AGREEMENT)));
  const confidence = detectionConfidence(strength, chosen.length / usable.length);
  const hits = chosen.map((span) => {
    const start = span.start <= 5 ? 0 : span.start;
    return {
      itemId: span.id,
      start: roundTenth(start),
      end: roundTenth(span.end),
      confidence,
      method: CHROMAPRINT_METHOD,
    };
  }).filter((hit) => hit.end - hit.start >= INTRO_MIN_SECONDS && hit.end - hit.start <= INTRO_MAX_SECONDS);
  if (hits.length < 2) {
    return {
      status: 'not_found',
      reason: `Nenhum padrão recorrente foi encontrado. ${AUDIO_TRACK_NOTE}`,
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const placed = 'A impressão digital encontra a mesma sequência sonora nos episódios, mesmo quando ela não começa no mesmo instante.';
  return {
    status: 'detected',
    reason: ignoredSting
      ? `${placed} Um trecho recorrente mais curto, por volta de 0s, foi deixado de lado.`
      : placed,
    method: CHROMAPRINT_METHOD,
    hits,
  };
}

function isHeadSting(start: number, end: number) {
  return end - start < 20 && start <= 5;
}

function pairIntroRuns(left: FingerprintEpisode, right: FingerprintEpisode, rate: number) {
  const runs: IntroEdge[] = [];
  for (const shift of proposePrintShifts(left.hashes, right.hashes, rate)) {
    const region = longestIntroRun(left.hashes, right.hashes, shift, rate);
    if (!region) {
      continue;
    }
    if (!variedHashes(left.hashes, region.leftIndex, region.leftEndIndex - region.leftIndex, Math.max(1, Math.round(rate)))) {
      continue;
    }
    runs.push({
      leftId: left.id,
      rightId: right.id,
      leftStart: region.leftIndex * rate,
      leftEnd: region.leftEndIndex * rate,
      rightStart: region.rightIndex * rate,
      rightEnd: region.rightEndIndex * rate,
      agreement: region.agreement,
    });
  }
  return runs;
}

function longestIntroRun(left: number[], right: number[], shift: number, rate: number) {
  const maxGap = Math.max(1, Math.round(INTRO_GAP_SECONDS / rate));
  const leftOffset = shift < 0 ? -shift : 0;
  const rightOffset = shift > 0 ? shift : 0;
  const length = Math.min(left.length - leftOffset, right.length - rightOffset);
  const pieces: Array<{ start: number; end: number; matches: number; agreementSum: number }> = [];
  let runStart = -1;
  let gap = 0;
  let matches = 0;
  let agreementSum = 0;
  const close = (end: number) => {
    if (runStart >= 0 && end > runStart) {
      pieces.push({ start: runStart, end, matches, agreementSum });
    }
    runStart = -1;
    gap = 0;
    matches = 0;
    agreementSum = 0;
  };
  for (let index = 0; index < length; index += 1) {
    const agreement = bitAgreement(left[leftOffset + index] ?? 0, right[rightOffset + index] ?? 0);
    if (agreement >= SIMILAR_AGREEMENT) {
      if (runStart < 0) {
        runStart = leftOffset + index;
      }
      gap = 0;
      matches += 1;
      agreementSum += agreement;
      continue;
    }
    if (runStart < 0) {
      continue;
    }
    gap += 1;
    if (gap > maxGap) {
      close(leftOffset + index - gap + 1);
    }
  }
  close(leftOffset + length);

  let changed = true;
  while (changed) {
    changed = false;
    for (let index = 0; index + 1 < pieces.length; index += 1) {
      const current = pieces[index];
      const next = pieces[index + 1];
      const currentSeconds = (current.end - current.start) * rate;
      const nextSeconds = (next.end - next.start) * rate;
      const shorter = Math.min(currentSeconds, nextSeconds);
      const gapSeconds = (next.start - current.end) * rate;
      const joinedSeconds = (next.end - current.start) * rate;
      if (shorter < INTRO_BRIDGE_SECONDS || gapSeconds > shorter * 0.5 || joinedSeconds > INTRO_MAX_SECONDS) {
        continue;
      }
      pieces[index] = {
        start: current.start,
        end: next.end,
        matches: current.matches + next.matches,
        agreementSum: current.agreementSum + next.agreementSum,
      };
      pieces.splice(index + 1, 1);
      changed = true;
      break;
    }
  }

  let best: { leftIndex: number; leftEndIndex: number; rightIndex: number; rightEndIndex: number; agreement: number } | null = null;
  for (const piece of pieces) {
    const seconds = (piece.end - piece.start) * rate;
    const covered = piece.end - piece.start;
    if (piece.matches < covered * 0.6 || seconds > INTRO_MAX_SECONDS) {
      continue;
    }
    const agreement = piece.matches === 0 ? 0 : piece.agreementSum / piece.matches;
    if (agreement < REGION_AGREEMENT) {
      continue;
    }
    if (!best || piece.end - piece.start > best.leftEndIndex - best.leftIndex) {
      best = {
        leftIndex: piece.start,
        leftEndIndex: piece.end,
        rightIndex: piece.start + shift,
        rightEndIndex: piece.end + shift,
        agreement,
      };
    }
  }
  return best;
}

function introPatterns(edges: IntroEdge[]) {
  const parent = edges.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const unite = (left: number, right: number) => {
    parent[find(left)] = find(right);
  };
  for (let left = 0; left < edges.length; left += 1) {
    for (let right = left + 1; right < edges.length; right += 1) {
      if (edgesSharePattern(edges[left], edges[right])) {
        unite(left, right);
      }
    }
  }
  const groups = new Map<number, IntroEdge[]>();
  edges.forEach((edge, index) => {
    const key = find(index);
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  });
  return [...groups.values()];
}

function edgeSpan(edge: IntroEdge, id: string) {
  if (edge.leftId === id) {
    return { start: edge.leftStart, end: edge.leftEnd };
  }
  if (edge.rightId === id) {
    return { start: edge.rightStart, end: edge.rightEnd };
  }
  return null;
}

function rangeOverlapRatio(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number) {
  const overlap = Math.max(0, Math.min(leftEnd, rightEnd) - Math.max(leftStart, rightStart));
  const longer = Math.max(leftEnd - leftStart, rightEnd - rightStart);
  return longer > 0 ? overlap / longer : 0;
}

function edgesSharePattern(left: IntroEdge, right: IntroEdge) {
  for (const id of [left.leftId, left.rightId]) {
    const leftSpan = edgeSpan(left, id);
    const rightSpan = edgeSpan(right, id);
    if (!leftSpan || !rightSpan) {
      continue;
    }
    if (rangeOverlapRatio(leftSpan.start, leftSpan.end, rightSpan.start, rightSpan.end) >= INTRO_PATTERN_OVERLAP) {
      return true;
    }
  }
  return false;
}

function patternEpisodes(edges: IntroEdge[]) {
  return [...new Set(edges.flatMap((edge) => [edge.leftId, edge.rightId]))];
}

function patternDuration(edges: IntroEdge[]) {
  const lengths = edges.flatMap((edge) => [edge.leftEnd - edge.leftStart, edge.rightEnd - edge.rightStart]);
  return medianNumber(lengths);
}

function rivalIntroPatterns(patterns: IntroEdge[][]) {
  const ranked = [...patterns].sort((left, right) => patternEpisodes(right).length - patternEpisodes(left).length);
  const best = ranked[0];
  const other = ranked[1];
  if (!best || !other) {
    return false;
  }
  const bestEpisodes = patternEpisodes(best);
  const otherEpisodes = patternEpisodes(other);
  if (otherEpisodes.length < bestEpisodes.length * 0.75) {
    return false;
  }
  const bestDuration = patternDuration(best);
  const otherDuration = patternDuration(other);
  if (bestDuration < 20 || otherDuration < 20) {
    return false;
  }
  const longerDuration = Math.max(bestDuration, otherDuration);
  if (Math.min(bestDuration, otherDuration) < longerDuration * 0.75) {
    return false;
  }
  const shared = bestEpisodes.filter((id) => otherEpisodes.includes(id));
  if (shared.length === 0) {
    return false;
  }
  return shared.every((id) => {
    const left = best.map((edge) => edgeSpan(edge, id)).find((span) => span != null);
    const right = other.map((edge) => edgeSpan(edge, id)).find((span) => span != null);
    if (!left || !right) {
      return false;
    }
    const overlap = Math.max(0, Math.min(left.end, right.end) - Math.max(left.start, right.start));
    const shorter = Math.min(left.end - left.start, right.end - right.start);
    return shorter <= 0 || overlap / shorter < 0.25;
  });
}

function chooseIntroSpans(patterns: IntroEdge[][]) {
  const membership = new Map<string, IntroEdge[][]>();
  for (const pattern of patterns) {
    if (patternEpisodes(pattern).length < 2) {
      continue;
    }
    for (const id of patternEpisodes(pattern)) {
      membership.set(id, [...(membership.get(id) ?? []), pattern]);
    }
  }
  const spans: Array<{ id: string; start: number; end: number; agreement: number }> = [];
  for (const [id, options] of membership) {
    const pattern = [...options].sort((left, right) =>
      patternEpisodes(right).length - patternEpisodes(left).length
      || patternDuration(right) - patternDuration(left))[0];
    const own = pattern.flatMap((edge) => {
      const span = edgeSpan(edge, id);
      return span ? [{ ...span, agreement: edge.agreement }] : [];
    });
    const typical = medianNumber(own.map((span) => span.end - span.start));
    const closest = [...own].sort((left, right) =>
      Math.abs((left.end - left.start) - typical) - Math.abs((right.end - right.start) - typical)
      || right.agreement - left.agreement)[0];
    if (closest) {
      spans.push({ id, start: closest.start, end: closest.end, agreement: closest.agreement });
    }
  }
  return spans;
}

export function findSharedEndingPrints(episodes: FingerprintEpisode[]): IntroSearch {
  return findRepeatedPrints(episodes, 'ending');
}

function findRepeatedPrints(episodes: FingerprintEpisode[], role: PrintRole): IntroSearch {
  const usable = episodes.filter((episode) => episode.hashes.length >= 40 && episode.secondsPerHash > 0);
  if (usable.length < 2) {
    return {
      status: 'inconclusive',
      reason: 'É preciso ao menos dois episódios com impressão de áudio na mesma temporada e edição.',
      method: null,
      hits: [],
    };
  }
  const rate = usable[0].secondsPerHash;
  if (usable.some((episode) => Math.abs(episode.secondsPerHash - rate) / rate > 0.15)) {
    return {
      status: 'inconclusive',
      reason: 'As impressões digitais não usam o mesmo intervalo de tempo.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const minimum = usable.length === 2 ? 2 : Math.max(2, Math.ceil(usable.length * 0.6));
  const references = uniqueIndexes([0, Math.floor(usable.length / 2), usable.length - 1]);
  let selected: IntroSearch | null = null;
  for (const index of references) {
    selected = preferPrintSearch(selected, matchPrintReference(usable, index, rate, minimum, role), role);
  }
  return selected ?? {
    status: 'not_found',
    reason: 'A impressão digital não encontrou um trecho compartilhado.',
    method: CHROMAPRINT_METHOD,
    hits: [],
  };
}

function preferPrintSearch(current: IntroSearch | null, next: IntroSearch, role: PrintRole) {
  if (!current) {
    return next;
  }
  const rank = (search: IntroSearch) => (search.status === 'detected' ? 2 : search.status === 'inconclusive' ? 1 : 0);
  if (rank(next) !== rank(current)) {
    return rank(next) > rank(current) ? next : current;
  }
  if (next.status !== 'detected' || current.status !== 'detected') {
    return diagnosticRank(next.reason) > diagnosticRank(current.reason) ? next : current;
  }
  if (role === 'intro') {
    return introSearchScore(next) > introSearchScore(current) ? next : current;
  }
  const nextLength = printDuration(next);
  const currentLength = printDuration(current);
  return nextLength > currentLength ? next : current;
}

function diagnosticRank(reason: string) {
  if (reason.includes('abaixo do mínimo') || reason.includes('similaridade mínima') || reason.includes('duração permitida')) {
    return 3;
  }
  if (reason.includes('pausas') || reason.includes('vinheta') || reason.includes('duração não ficou estável')) {
    return 2;
  }
  return 0;
}

function introSearchScore(search: IntroSearch) {
  const lengths = search.hits.map((hit) => hit.end - hit.start);
  const typical = medianNumber(lengths);
  const stable = lengths.filter((length) => nearDuration(length, typical)).length;
  return stable * 100 + (search.hits[0]?.confidence ?? 0);
}

function medianNumber(values: number[]) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function nearDuration(duration: number, typical: number) {
  if (typical <= 0) {
    return false;
  }
  return Math.abs(duration - typical) <= Math.max(4, typical * 0.22);
}

function introClusterScore(cluster: { agreement: number; matches: Array<{ start: number; end: number }> }) {
  const lengths = cluster.matches.map((match) => match.end - match.start);
  const typical = medianNumber(lengths);
  const stable = lengths.filter((length) => nearDuration(length, typical)).length;
  const stability = lengths.length === 0 ? 0 : stable / lengths.length;
  return stable * 100 + cluster.agreement * 20 + stability * 10;
}

const AUDIO_TRACK_NOTE = 'A primeira faixa de áudio do arquivo foi a comparada.';

function explainIntroRejection(
  clusters: Array<{ support: number; duration: number; agreement: number; varied: boolean }>,
  fragments: number[],
  minimum: number,
) {
  const ranked = [...clusters].sort((left, right) => right.support - left.support || right.duration - left.duration);
  const best = ranked[0];
  if (!best) {
    const longestPiece = fragments.length === 0 ? 0 : Math.max(...fragments);
    if (longestPiece > 0) {
      return `O candidato foi dividido por pausas e o maior pedaço ficou em ${Math.round(longestPiece)}s, abaixo de 12s. Mínimo de ${minimum} episódios. ${AUDIO_TRACK_NOTE}`;
    }
    return `Nenhum padrão recorrente foi encontrado. Mínimo de ${minimum} episódios. ${AUDIO_TRACK_NOTE}`;
  }
  const similarity = `${Math.round(best.agreement * 100)}%`;
  const duration = Math.round(best.duration);
  if (best.support < minimum) {
    return `Padrão recorrente em ${best.support} episódios, abaixo do mínimo de ${minimum}. Duração de ${duration}s. Semelhança média de ${similarity}. ${AUDIO_TRACK_NOTE}`;
  }
  if (best.duration < 12 || best.duration > 120) {
    return `Candidato de ${duration}s fora da duração permitida, de 12s a 120s. Episódios compatíveis: ${best.support}. Mínimo: ${minimum}. Semelhança média de ${similarity}. ${AUDIO_TRACK_NOTE}`;
  }
  if (best.agreement < REGION_AGREEMENT) {
    return `Candidato abaixo da similaridade mínima de 80%. Semelhança média de ${similarity}. Episódios compatíveis: ${best.support}. Mínimo: ${minimum}. Duração de ${duration}s. ${AUDIO_TRACK_NOTE}`;
  }
  if (!best.varied) {
    return `O trecho recorrente não varia o suficiente para ser uma abertura. Episódios compatíveis: ${best.support}. Mínimo: ${minimum}. Duração de ${duration}s. Semelhança média de ${similarity}. ${AUDIO_TRACK_NOTE}`;
  }
  return `Nenhum padrão recorrente passou dos filtros da abertura. Episódios compatíveis: ${best.support}. Mínimo: ${minimum}. Duração de ${duration}s. Semelhança média de ${similarity}. ${AUDIO_TRACK_NOTE}`;
}

function settleIntroMatches(
  cluster: { agreement: number; matches: Array<{ id: string; start: number; end: number }> },
  episodes: FingerprintEpisode[],
  reference: FingerprintEpisode,
  rate: number,
  minimum: number,
) {
  const typical = medianNumber(cluster.matches.map((match) => match.end - match.start));
  const kept: Array<{ id: string; start: number; end: number }> = [];
  const pending = new Set(episodes.map((episode) => episode.id));
  for (const match of cluster.matches) {
    const duration = match.end - match.start;
    if (duration > typical && !nearDuration(duration, typical)) {
      kept.push({ id: match.id, start: match.start, end: match.start + typical });
      pending.delete(match.id);
      continue;
    }
    if (!nearDuration(duration, typical)) {
      continue;
    }
    kept.push(match);
    pending.delete(match.id);
  }
  const anchor = kept.find((match) => match.id === reference.id) ?? cluster.matches.find((match) => match.id === reference.id);
  if (anchor) {
    for (const episode of episodes) {
      if (!pending.has(episode.id) || episode.id === reference.id) {
        continue;
      }
      const recovered = recoverIntroSpan(reference, episode, anchor, typical, rate);
      if (!recovered) {
        continue;
      }
      kept.push({ id: episode.id, start: recovered.start, end: recovered.end });
      pending.delete(episode.id);
    }
  }
  const stable = kept.filter((match) => nearDuration(match.end - match.start, typical));
  return {
    matches: stable,
    reason: `A duração não ficou estável entre os episódios. Duração típica de ${Math.round(typical)}s. Episódios compatíveis depois do ajuste: ${stable.length}. Mínimo: ${minimum}. Semelhança média de ${Math.round(cluster.agreement * 100)}%. ${AUDIO_TRACK_NOTE}`,
  };
}

function recoverIntroSpan(
  reference: FingerprintEpisode,
  episode: FingerprintEpisode,
  anchor: { start: number; end: number },
  typical: number,
  rate: number,
) {
  const startIndex = Math.max(0, Math.round(anchor.start / rate));
  const endIndex = Math.min(reference.hashes.length, Math.round((anchor.start + typical) / rate));
  if (endIndex - startIndex < Math.max(8, Math.round(12 / rate))) {
    return null;
  }
  const slice: FingerprintEpisode = {
    id: `${reference.id}:intro`,
    hashes: reference.hashes.slice(startIndex, endIndex),
    secondsPerHash: rate,
  };
  const spans = alignPrints(slice, episode, rate, 3.5);
  const fitted = spans
    .map((span) => ({
      start: span.otherStart,
      end: span.otherEnd,
      agreement: span.agreement,
    }))
    .filter((span) => span.agreement >= REGION_AGREEMENT)
    .sort((left, right) => Math.abs((left.end - left.start) - typical) - Math.abs((right.end - right.start) - typical));
  const best = fitted[0];
  if (!best) {
    return null;
  }
  const duration = best.end - best.start;
  if (nearDuration(duration, typical)) {
    return best;
  }
  if (duration > typical && best.agreement >= REGION_AGREEMENT) {
    return { start: best.start, end: best.start + typical, agreement: best.agreement };
  }
  return null;
}

function printDuration(search: IntroSearch) {
  const hit = search.hits[0];
  return hit ? hit.end - hit.start : 0;
}

function matchPrintReference(
  episodes: FingerprintEpisode[],
  referenceIndex: number,
  rate: number,
  minimum: number,
  role: PrintRole,
): IntroSearch {
  const reference = episodes[referenceIndex];
  const fragments: number[] = [];
  const spans: PrintSpan[] = [];
  for (let index = 0; index < episodes.length; index += 1) {
    if (index === referenceIndex) {
      continue;
    }
    spans.push(...alignPrints(reference, episodes[index], rate, 1, fragments));
  }
  const described = clusterPrintSpans(spans).map((group) => describePrintCluster(reference, group, rate, role === 'intro'));
  const maxDuration = role === 'intro' ? 120 : 180;
  const clusters = described.filter((cluster) => cluster.support >= minimum && cluster.duration >= 12 && cluster.duration <= maxDuration && cluster.agreement >= REGION_AGREEMENT && cluster.varied);
  const headSting = (cluster: { duration: number; start: number }) =>
    role === 'intro' && cluster.duration < 20 && cluster.start <= 5;
  const candidates = clusters.filter((cluster) => !headSting(cluster));
  if (role === 'intro') {
    candidates.sort((left, right) => introClusterScore(right) - introClusterScore(left) || right.agreement - left.agreement);
  } else {
    candidates.sort((left, right) => right.duration - left.duration || right.agreement - left.agreement);
  }
  const best = candidates[0];
  if (!best) {
    if (clusters.some(headSting)) {
      return {
        status: 'inconclusive',
        reason: 'O único trecho recorrente é curto e fica no começo do arquivo. Isso se parece com uma vinheta, não com a abertura.',
        method: CHROMAPRINT_METHOD,
        hits: [],
      };
    }
    return {
      status: 'not_found',
      reason: role === 'intro'
        ? explainIntroRejection(described, fragments, minimum)
        : 'A impressão digital não encontrou créditos compartilhados.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const rival = candidates.find((cluster) => cluster !== best && !printClustersOverlap(best, cluster));
  if (rival && best.duration >= 20 && rival.duration >= 20 && rival.duration >= best.duration * 0.75) {
    return {
      status: 'inconclusive',
      reason: 'Há dois trechos recorrentes de duração parecida. Nenhum foi marcado, para não pular a cena errada.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const settled = role === 'intro' ? settleIntroMatches(best, episodes, reference, rate, minimum) : null;
  if (settled && settled.matches.length < minimum) {
    return {
      status: 'not_found',
      reason: settled.reason,
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const chosenMatches = settled ? settled.matches : best.matches;
  const strength = Math.min(1, Math.max(0, (best.agreement - REGION_AGREEMENT) / (1 - REGION_AGREEMENT)));
  const confidence = detectionConfidence(strength, chosenMatches.length / episodes.length);
  const hits = chosenMatches.map((match) => ({
    itemId: match.id,
    start: roundTenth(match.start),
    end: roundTenth(match.end),
    confidence,
    method: CHROMAPRINT_METHOD,
  }));
  if (hits.some((hit) => hit.end - hit.start < 12)) {
    return {
      status: 'inconclusive',
      reason: 'O trecho parecido não fica estável em todos os episódios comparados.',
      method: CHROMAPRINT_METHOD,
      hits: [],
    };
  }
  const shorter = clusters.find((cluster) => cluster.duration <= best.duration - 5 && !printClustersOverlap(best, cluster));
  const placed = role === 'intro'
    ? 'A impressão digital encontra a mesma sequência sonora nos episódios, mesmo quando ela não começa no mesmo instante.'
    : 'A impressão digital encontra a mesma sequência sonora no final dos episódios.';
  return {
    status: 'detected',
    reason: shorter
      ? `${placed} Um trecho recorrente mais curto, por volta de ${Math.round(shorter.start)}s, foi deixado de lado.`
      : placed,
    method: CHROMAPRINT_METHOD,
    hits,
  };
}

function alignPrints(
  reference: FingerprintEpisode,
  other: FingerprintEpisode,
  rate: number,
  maxGapSeconds = 1,
  fragments?: number[],
) {
  const spans: PrintSpan[] = [];
  for (const shift of proposePrintShifts(reference.hashes, other.hashes, rate)) {
    for (const region of regionsAtShift(reference.hashes, other.hashes, shift, rate, maxGapSeconds, fragments)) {
      if (!variedHashes(reference.hashes, region.refStart, region.refEnd - region.refStart, Math.max(1, Math.round(rate)))) {
        continue;
      }
      spans.push({
        refStart: region.refStart * rate,
        refEnd: region.refEnd * rate,
        otherId: other.id,
        otherStart: region.otherStart * rate,
        otherEnd: region.otherEnd * rate,
        agreement: region.agreement,
      });
    }
  }
  return spans;
}

function proposePrintShifts(left: number[], right: number[], rate: number) {
  const counts = new Map<number, number>();
  for (const hash of right) {
    counts.set(hash, (counts.get(hash) ?? 0) + 1);
  }
  const index = new Map<number, number[]>();
  right.forEach((hash, position) => {
    if ((counts.get(hash) ?? 0) > 12) {
      return;
    }
    const positions = index.get(hash) ?? [];
    if (positions.length < 12) {
      positions.push(position);
      index.set(hash, positions);
    }
  });
  const tally = new Map<number, number>();
  for (let position = 0; position < left.length; position += 1) {
    const hits = index.get(left[position] ?? 0);
    if (!hits || (counts.get(left[position] ?? 0) ?? 0) > 12) {
      continue;
    }
    for (const otherPosition of hits) {
      const shift = otherPosition - position;
      tally.set(shift, (tally.get(shift) ?? 0) + 1);
    }
  }
  const exact = [...tally.entries()]
    .filter(([, count]) => count >= 6)
    .sort((leftShift, rightShift) => rightShift[1] - leftShift[1])
    .slice(0, 8)
    .map(([shift]) => shift);
  const coarse = Math.max(1, Math.round(2 / rate));
  const coarseTally = new Map<number, number>();
  for (let leftPosition = 0; leftPosition < left.length; leftPosition += coarse) {
    if ((counts.get(left[leftPosition] ?? 0) ?? 0) > 12) {
      continue;
    }
    for (let rightPosition = 0; rightPosition < right.length; rightPosition += coarse) {
      if ((counts.get(right[rightPosition] ?? 0) ?? 0) > 12) {
        continue;
      }
      if (bitAgreement(left[leftPosition] ?? 0, right[rightPosition] ?? 0) < SIMILAR_AGREEMENT) {
        continue;
      }
      const shift = rightPosition - leftPosition;
      coarseTally.set(shift, (coarseTally.get(shift) ?? 0) + 1);
    }
  }
  const approximate = [...coarseTally.entries()]
    .filter(([, count]) => count >= 4)
    .sort((leftShift, rightShift) => rightShift[1] - leftShift[1])
    .slice(0, 8)
    .map(([shift]) => shift);
  const seen = new Set<number>();
  const merged: number[] = [];
  for (const shift of [...exact, ...approximate]) {
    if (seen.has(shift)) {
      continue;
    }
    seen.add(shift);
    merged.push(shift);
    if (merged.length >= 12) {
      break;
    }
  }
  return merged;
}

function regionsAtShift(
  left: number[],
  right: number[],
  shift: number,
  rate: number,
  maxGapSeconds = 1,
  fragments?: number[],
) {
  const maxGap = Math.max(1, Math.round(maxGapSeconds / rate));
  const minHashes = Math.max(8, Math.round(12 / rate));
  const fragmentHashes = Math.max(4, Math.round(6 / rate));
  const leftOffset = shift < 0 ? -shift : 0;
  const rightOffset = shift > 0 ? shift : 0;
  const length = Math.min(left.length - leftOffset, right.length - rightOffset);
  const regions: Array<{ refStart: number; refEnd: number; otherStart: number; otherEnd: number; agreement: number }> = [];
  let runStart = -1;
  let gap = 0;
  let matches = 0;
  let agreementSum = 0;
  const close = (end: number) => {
    const length = runStart >= 0 ? end - runStart : 0;
    if (runStart >= 0 && length >= minHashes && matches >= minHashes * 0.6) {
      regions.push({
        refStart: runStart,
        refEnd: end,
        otherStart: runStart + shift,
        otherEnd: end + shift,
        agreement: matches === 0 ? 0 : agreementSum / matches,
      });
    } else if (fragments && runStart >= 0 && length >= fragmentHashes && matches >= length * 0.6) {
      fragments.push(length * rate);
    }
    runStart = -1;
    gap = 0;
    matches = 0;
    agreementSum = 0;
  };
  for (let index = 0; index < length; index += 1) {
    const agreement = bitAgreement(left[leftOffset + index] ?? 0, right[rightOffset + index] ?? 0);
    if (agreement >= SIMILAR_AGREEMENT) {
      if (runStart < 0) {
        runStart = leftOffset + index;
      }
      gap = 0;
      matches += 1;
      agreementSum += agreement;
      continue;
    }
    if (runStart < 0) {
      continue;
    }
    gap += 1;
    if (gap > maxGap) {
      close(leftOffset + index - gap + 1);
    }
  }
  close(leftOffset + length);
  return regions;
}

function clusterPrintSpans(spans: PrintSpan[]) {
  const parent = spans.map((_, index) => index);
  const find = (index: number): number => (parent[index] === index ? index : (parent[index] = find(parent[index])));
  const unite = (left: number, right: number) => {
    parent[find(left)] = find(right);
  };
  for (let left = 0; left < spans.length; left += 1) {
    for (let right = left + 1; right < spans.length; right += 1) {
      if (printOverlap(spans[left], spans[right]) >= 0.5) {
        unite(left, right);
      }
    }
  }
  const groups = new Map<number, PrintSpan[]>();
  spans.forEach((span, index) => {
    const key = find(index);
    groups.set(key, [...(groups.get(key) ?? []), span]);
  });
  return [...groups.values()];
}

function describePrintCluster(reference: FingerprintEpisode, spans: PrintSpan[], rate: number, preferTypical = false) {
  const typical = medianNumber(spans.map((span) => span.otherEnd - span.otherStart));
  const byEpisode = new Map<string, PrintSpan>();
  for (const span of spans) {
    const current = byEpisode.get(span.otherId);
    if (!current || betterSpan(span, current, preferTypical, typical)) {
      byEpisode.set(span.otherId, span);
    }
  }
  const chosen = [...byEpisode.values()];
  const referenceSpan = chosen.reduce((best, span) => (betterSpan(span, best, preferTypical, typical) ? span : best), chosen[0]);
  if (!referenceSpan) {
    return {
      start: 0,
      end: 0,
      duration: 0,
      agreement: 0,
      support: 0,
      varied: false,
      matches: [],
    };
  }
  const step = Math.max(1, Math.round(1 / rate));
  const varied = variedHashes(
    reference.hashes,
    Math.max(0, Math.round(referenceSpan.refStart / rate)),
    Math.max(1, Math.round((referenceSpan.refEnd - referenceSpan.refStart) / rate)),
    step,
  );
  return {
    start: referenceSpan.refStart,
    end: referenceSpan.refEnd,
    duration: Math.max(0, referenceSpan.refEnd - referenceSpan.refStart),
    agreement: spans.reduce((sum, span) => sum + span.agreement, 0) / spans.length,
    support: byEpisode.size + 1,
    varied,
    matches: [
      { id: reference.id, start: referenceSpan.refStart, end: referenceSpan.refEnd },
      ...[...byEpisode.values()].map((span) => ({ id: span.otherId, start: span.otherStart, end: span.otherEnd })),
    ],
  };
}

function betterSpan(candidate: PrintSpan, current: PrintSpan, preferTypical: boolean, typical: number) {
  if (!preferTypical) {
    return tighterSpan(candidate, current);
  }
  const candidateGap = Math.abs(candidate.otherEnd - candidate.otherStart - typical);
  const currentGap = Math.abs(current.otherEnd - current.otherStart - typical);
  if (candidate.agreement > current.agreement + 0.02 && candidateGap <= currentGap + 2) {
    return true;
  }
  if (current.agreement > candidate.agreement + 0.02 && currentGap <= candidateGap + 2) {
    return false;
  }
  return candidateGap < currentGap;
}

function tighterSpan(candidate: PrintSpan, current: PrintSpan) {
  const candidateLength = candidate.otherEnd - candidate.otherStart;
  const currentLength = current.otherEnd - current.otherStart;
  if (candidate.agreement > current.agreement + 0.02) {
    return true;
  }
  if (current.agreement > candidate.agreement + 0.02) {
    return false;
  }
  return candidateLength < currentLength;
}

function printOverlap(left: PrintSpan, right: PrintSpan) {
  const start = Math.max(left.refStart, right.refStart);
  const end = Math.min(left.refEnd, right.refEnd);
  const shorter = Math.min(left.refEnd - left.refStart, right.refEnd - right.refStart);
  return shorter <= 0 ? 0 : Math.max(0, end - start) / shorter;
}

function printClustersOverlap(
  left: { start: number; end: number },
  right: { start: number; end: number },
) {
  return left.start < right.end && left.end > right.start;
}

function roundTenth(value: number) {
  return Math.round(value * 10) / 10;
}

export type EndingAudioReport = {
  availability?: 'failed' | 'not_compared' | 'compared';
  status?: 'detected' | 'inconclusive' | 'not_found';
  start?: number | null;
  end?: number | null;
  confidence?: number | null;
  reason: string;
};

export function combineCredits(
  visual: CreditsDecision,
  audio: EndingAudioReport | null,
  duration: number,
): CreditsDecision {
  const availability = audio?.availability ?? (audio ? 'compared' : null);
  if (availability === 'compared' && audio?.status === 'detected' && audio.start != null && audio.end != null) {
    const length = audio.end - audio.start;
    const tail = duration - audio.end;
    const nearEnd = tail <= 20 && audio.start >= duration - 8 * 60;
    if (length >= 12 && nearEnd) {
      if (visual.status === 'detected' && visual.start != null && Math.abs(visual.start - audio.start) > 45) {
        return {
          status: 'inconclusive',
          start: null,
          end: null,
          confidence: null,
          method: null,
          reason: 'O áudio repetido no final e o trecho escuro apontam momentos diferentes. Os créditos ficam inconclusivos.',
        };
      }
      return {
        status: 'detected',
        start: audio.start,
        end: Math.min(duration, audio.end),
        confidence: audio.confidence ?? null,
        method: 'chromaprint-ending',
        reason: 'A mesma sequência sonora se repete no final dos episódios comparados.',
      };
    }
  }
  if (visual.status === 'detected') {
    return visual;
  }
  const note = endingAudioNote(audio, duration);
  if (audio?.status === 'inconclusive' && availability === 'compared') {
    return {
      status: 'inconclusive',
      start: null,
      end: null,
      confidence: null,
      method: null,
      reason: note ? `${audio.reason} ${note}` : audio.reason,
    };
  }
  if (!note) {
    return visual;
  }
  return { ...visual, reason: `${visual.reason} ${note}` };
}

function endingAudioNote(audio: EndingAudioReport | null, duration: number) {
  if (!audio) {
    return null;
  }
  const availability = audio.availability ?? 'compared';
  if (availability === 'failed') {
    return `A impressão do final não pôde ser lida. ${audio.reason}`;
  }
  if (availability === 'not_compared') {
    return audio.reason;
  }
  if (audio.status === 'not_found') {
    return 'A impressão do final não encontrou uma sequência compartilhada.';
  }
  if (audio.status === 'inconclusive') {
    return null;
  }
  if (audio.status === 'detected' && audio.start != null && audio.end != null) {
    const length = audio.end - audio.start;
    const tail = duration - audio.end;
    const nearEnd = tail <= 20 && audio.start >= duration - 8 * 60;
    if (length < 12) {
      return 'A impressão do final encontrou um trecho curto demais para ser crédito.';
    }
    if (!nearEnd) {
      return 'A impressão do final encontrou um trecho, mas ele não chega ao fim do arquivo.';
    }
  }
  return null;
}

export function retainedAutomatic(
  existing: MediaSegment[],
  type: SegmentType,
  fileSize: number | null,
  fileModifiedAt: string | null,
) {
  return existing.find((segment) =>
    segment.type === type &&
    segment.origin === 'automatic' &&
    !segment.locked &&
    !segment.rejected &&
    segment.fileSize === fileSize &&
    segment.fileModifiedAt === fileModifiedAt,
  ) ?? null;
}

function bitAgreement(left: number, right: number) {
  let diff = (left ^ right) >>> 0;
  let bits = 0;
  while (diff) {
    bits += diff & 1;
    diff >>>= 1;
  }
  return 1 - bits / 32;
}

function variedHashes(hashes: number[], start: number, length: number, step: number) {
  const seen = new Set<number>();
  for (let index = start; index < start + length && index < hashes.length; index += step) {
    seen.add(hashes[index] ?? 0);
    if (seen.size >= 6) {
      return true;
    }
  }
  return false;
}

export function summarizeReports(files: FileReport[]): Omit<TaskSummary, 'eligible' | 'analyzed' | 'durationSeconds'> {
  const summary = {
    introDetected: 0,
    creditsDetected: 0,
    inconclusive: 0,
    notFound: 0,
    failed: 0,
    manualPreserved: 0,
  };
  for (const file of files) {
    if (file.detections.some((detection) => detection.status === 'failed')) {
      summary.failed += 1;
      continue;
    }
    for (const detection of file.detections) {
      if (detection.status === 'manual') {
        summary.manualPreserved += 1;
      } else if (detection.status === 'detected' && detection.type === 'intro') {
        summary.introDetected += 1;
      } else if (detection.status === 'detected' && detection.type === 'credits') {
        summary.creditsDetected += 1;
      } else if (detection.status === 'inconclusive') {
        summary.inconclusive += 1;
      } else if (detection.status === 'not_found') {
        summary.notFound += 1;
      }
    }
  }
  return summary;
}

export function describeSummary(summary: TaskSummary) {
  return [
    `${summary.analyzed} de ${summary.eligible} arquivo(s) analisados.`,
    `Introduções detectadas: ${summary.introDetected}.`,
    `Créditos detectados: ${summary.creditsDetected}.`,
    `Resultados inconclusivos: ${summary.inconclusive}.`,
    `Sem segmento encontrado: ${summary.notFound}.`,
    `Falhas técnicas: ${summary.failed}.`,
    `Correções manuais preservadas: ${summary.manualPreserved}.`,
  ].join(' ');
}

export function mergeDetectedSegments(
  existing: MediaSegment[],
  incoming: MediaSegment[],
) {
  const blocked = new Set(
    existing
      .filter((segment) => segment.locked || segment.rejected || segment.origin === 'manual')
      .map((segment) => `${segment.itemId}:${segment.type}`),
  );
  const kept = existing.filter(
    (segment) => segment.locked || segment.rejected || segment.origin === 'manual',
  );
  const added = incoming.filter((segment) => !blocked.has(`${segment.itemId}:${segment.type}`));
  return [...kept, ...added];
}

export function analysisIsCurrent(
  segment: MediaSegment | undefined,
  fileSize: number | null,
  fileModifiedAt: string | null,
) {
  if (!segment || segment.rejected) {
    return false;
  }
  if (segment.locked || segment.origin === 'manual') {
    return true;
  }
  return segment.fileSize === fileSize && segment.fileModifiedAt === fileModifiedAt;
}

export function duplicateTask(
  tasks: Array<{ type: string; status: TaskStatus; itemId?: string | null; seriesKey?: string | null }>,
  next: { type: string; itemId?: string | null; seriesKey?: string | null },
) {
  const open = new Set<TaskStatus>(['waiting', 'queued', 'running', 'cancel_requested']);
  return tasks.some(
    (task) =>
      open.has(task.status) &&
      task.type === next.type &&
      (task.itemId ?? null) === (next.itemId ?? null) &&
      (task.seriesKey ?? null) === (next.seriesKey ?? null),
  );
}

export function recoverTask(status: TaskStatus, attempts: number): TaskStatus {
  if (status === 'running' || status === 'cancel_requested' || status === 'waiting') {
    return attempts >= 3 ? 'failed' : 'queued';
  }
  return status;
}

export function taskProgress(processed: number, total: number) {
  if (total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((processed / total) * 100)));
}

export function skipTarget(
  segments: Array<Pick<MediaSegment, 'id' | 'type' | 'startMs' | 'endMs' | 'rejected'>>,
  positionSeconds: number,
  skippedIds: ReadonlySet<string>,
  enabled: Partial<Record<SegmentType, boolean>>,
) {
  const positionMs = positionSeconds * 1000;
  const active = segments.find((segment) => {
    if (segment.rejected || skippedIds.has(segment.id) || enabled[segment.type] === false) {
      return false;
    }
    return positionMs >= segment.startMs && positionMs < segment.endMs - 400;
  });
  if (!active) {
    return null;
  }
  return {
    id: active.id,
    type: active.type,
    label: SEGMENT_LABEL[active.type],
    seekToSeconds: active.endMs / 1000,
  };
}
