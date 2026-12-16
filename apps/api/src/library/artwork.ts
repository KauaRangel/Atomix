import path from 'node:path';
import { normalizeTitle } from './filename-parse.js';

export const ARTWORK_KINDS = [
  'poster',
  'backdrop',
  'logo',
  'banner',
  'landscape',
] as const;

export type ArtworkKind = (typeof ARTWORK_KINDS)[number];

const NAMES: Record<ArtworkKind, string[]> = {
  poster: ['poster.jpg', 'poster.png', 'poster.webp', 'folder.jpg', 'cover.jpg', 'folder.png', 'cover.png'],
  backdrop: ['backdrop.jpg', 'backdrop.png', 'backdrop.webp', 'fanart.jpg', 'background.jpg'],
  logo: ['logo.png', 'logo.webp', 'clearlogo.png'],
  banner: ['banner.jpg', 'banner.png', 'banner.webp'],
  landscape: ['landscape.jpg', 'landscape.png', 'landscape.webp', 'thumb.jpg'],
};

const EXTRA_BACKDROP = /^backdrop-(\d+)\.(jpg|png|webp)$/i;
const SEASON_FOLDER = /^(?:season|temporada)[\s._-]*\d{1,2}$/i;

export type ArtworkHit = {
  kind: ArtworkKind;
  filePath: string;
  extraIndex: number | null;
};

export type ArtworkPlan = {
  found: Partial<Record<ArtworkKind, string>>;
  extraBackdrops: string[];
  invalid: string[];
  missing: ArtworkKind[];
};

export function sniffImage(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg' as const;
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png' as const;
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp' as const;
  }
  return null;
}

export function artworkMatchIsConfident(
  localTitle: string,
  localYear: number | null,
  remoteTitle: string,
  remoteYear: string | null,
) {
  if (
    localYear != null &&
    remoteYear &&
    String(localYear) !== remoteYear
  ) {
    return false;
  }
  const local = normalizeTitle(localTitle).replace(/[^a-z0-9]+/g, ' ').trim();
  const remote = normalizeTitle(remoteTitle).replace(/[^a-z0-9]+/g, ' ').trim();
  if (local.length < 2 || remote.length < 2) {
    return false;
  }
  return local === remote;
}

export function contentDirectory(root: string, absoluteFile: string) {
  const parent = path.resolve(path.dirname(absoluteFile));
  if (parent === path.resolve(root)) {
    return null;
  }
  return parent;
}

export function seriesDirectory(root: string, relativePath: string) {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const seasonIndex = parts.findIndex(
    (part, index) => index < parts.length - 1 && SEASON_FOLDER.test(part),
  );
  if (seasonIndex > 0) {
    return path.resolve(root, ...parts.slice(0, seasonIndex));
  }
  if (seasonIndex === 0) {
    return null;
  }
  if (parts.length >= 2) {
    return path.resolve(root, parts[0]);
  }
  return null;
}

export function seasonDirectory(root: string, relativePath: string) {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  const seasonIndex = parts.findIndex(
    (part, index) => index < parts.length - 1 && SEASON_FOLDER.test(part),
  );
  if (seasonIndex < 0) {
    return null;
  }
  return path.resolve(root, ...parts.slice(0, seasonIndex + 1));
}

export function episodeStillFileName(videoFileName: string) {
  return `${path.parse(videoFileName).name}-thumb.jpg`;
}

export function cachedEpisodeStillName(season: number, episode: number) {
  return `s${String(season).padStart(2, '0')}e${String(episode).padStart(2, '0')}.jpg`;
}

export function isEpisodeStillName(fileName: string, videoFileName: string) {
  const stem = path.parse(videoFileName).name.toLowerCase();
  const lower = fileName.toLowerCase();
  return ['.jpg', '.jpeg', '.png', '.webp'].some(
    (extension) => lower === `${stem}-thumb${extension}` || lower === `${stem}${extension}`,
  );
}

export function sameSeriesRelease(
  root: string,
  original: { relativePath: string; season: number | null },
  other: { relativePath: string; season: number | null },
) {
  if (original.season == null || other.season == null) {
    return false;
  }
  const left = seriesDirectory(root, original.relativePath);
  const right = seriesDirectory(root, other.relativePath);
  return Boolean(left && right && left === right);
}

export function classifyArtworkName(fileName: string, stem?: string) {
  const lower = fileName.toLowerCase();
  for (const kind of ARTWORK_KINDS) {
    if (NAMES[kind].includes(lower)) {
      return { kind, extraIndex: null as number | null };
    }
    if (stem && lower.startsWith(`${stem.toLowerCase()}-`) && NAMES[kind].some((name) => lower.endsWith(`-${name}`))) {
      return { kind, extraIndex: null as number | null };
    }
  }
  const extra = lower.match(EXTRA_BACKDROP);
  if (extra) {
    return { kind: 'backdrop' as const, extraIndex: Number(extra[1]) };
  }
  return null;
}

export function planArtwork(
  files: Array<{ name: string; valid: boolean }>,
  options?: { stem?: string; allowFolderArt?: boolean; episodeStill?: boolean },
): ArtworkPlan {
  const allowFolder = options?.allowFolderArt !== false;
  const found: Partial<Record<ArtworkKind, string>> = {};
  const extraBackdrops: string[] = [];
  const invalid: string[] = [];
  const ranked = new Map<ArtworkKind, Array<{ name: string; valid: boolean; rank: number }>>();

  for (const file of files) {
    const classified =
      classifyArtworkName(file.name, options?.stem) ??
      (options?.episodeStill && options.stem && isEpisodeStillName(file.name, options.stem)
        ? { kind: 'landscape' as const, extraIndex: null }
        : null);
    if (!classified) {
      continue;
    }
    const folderName = NAMES[classified.kind].includes(file.name.toLowerCase()) || EXTRA_BACKDROP.test(file.name);
    if (!allowFolder && folderName && classified.extraIndex == null) {
      continue;
    }
    if (!file.valid) {
      invalid.push(file.name);
      continue;
    }
    if (classified.kind === 'backdrop' && classified.extraIndex != null) {
      extraBackdrops.push(file.name);
      continue;
    }
    const episodeStill =
      options?.episodeStill && options.stem
        ? isEpisodeStillName(file.name, options.stem)
        : false;
    const rank = episodeStill ? -1 : NAMES[classified.kind].indexOf(file.name.toLowerCase());
    const list = ranked.get(classified.kind) ?? [];
    list.push({ name: file.name, valid: file.valid, rank: rank < 0 ? 50 : rank });
    ranked.set(classified.kind, list);
  }

  for (const [kind, list] of ranked) {
    list.sort((left, right) => left.rank - right.rank);
    found[kind] = list[0]?.name;
  }

  const missing = ARTWORK_KINDS.filter((kind) => !found[kind]);
  return { found, extraBackdrops, invalid, missing };
}

export function downloadName(kind: ArtworkKind, format: 'jpeg' | 'png' | 'webp') {
  if (kind === 'logo') {
    if (format === 'jpeg') {
      return null;
    }
    return format === 'webp' ? 'logo.webp' : 'logo.png';
  }
  const extension = format === 'png' ? 'png' : format === 'webp' ? 'webp' : 'jpg';
  return `${kind}.${extension}`;
}

export type RemoteImage = {
  file_path?: string | null;
  iso_639_1?: string | null;
  width?: number | null;
  height?: number | null;
  vote_average?: number | null;
};

export function chooseRemoteArtwork(images: {
  posters?: RemoteImage[];
  backdrops?: RemoteImage[];
  logos?: RemoteImage[];
}) {
  const rows = (images.backdrops ?? []).filter(hasPath);
  const titled = rows.filter((item) => item.iso_639_1).sort(byLandscape);
  const clean = rows.filter((item) => !item.iso_639_1).sort(byWidth);
  const landscape = titled[0]?.file_path ?? null;
  const backdrop = clean[0]?.file_path ?? titled[0]?.file_path ?? null;
  const used = new Set([landscape, backdrop].filter((item): item is string => Boolean(item)));
  return {
    poster: choosePoster(images.posters ?? []),
    backdrop,
    landscape,
    logo: chooseLogo(images.logos ?? []),
    backdrops: clean
      .map((item) => item.file_path as string)
      .filter((file) => !used.has(file))
      .slice(0, 2),
  };
}

function choosePoster(images: RemoteImage[]) {
  return [...images].filter(hasPath).sort(byLanguageThenVotes)[0]?.file_path ?? null;
}

function byLandscape(left: RemoteImage, right: RemoteImage) {
  const language = languageRank(right.iso_639_1) - languageRank(left.iso_639_1);
  if (language !== 0) {
    return language;
  }
  const votes = (right.vote_average ?? 0) - (left.vote_average ?? 0);
  if (votes !== 0) {
    return votes;
  }
  return (right.width ?? 0) - (left.width ?? 0);
}

function byWidth(left: RemoteImage, right: RemoteImage) {
  return (right.width ?? 0) - (left.width ?? 0);
}

function chooseLogo(images: RemoteImage[]) {
  const transparent = images.filter(
    (item) => hasPath(item) && /\.(png|webp)$/i.test(item.file_path ?? ''),
  );
  return [...transparent].sort(byLanguageThenVotes)[0]?.file_path ?? null;
}

function hasPath(image: RemoteImage) {
  return Boolean(image.file_path);
}

function byLanguageThenVotes(left: RemoteImage, right: RemoteImage) {
  const language = languageRank(right.iso_639_1) - languageRank(left.iso_639_1);
  if (language !== 0) {
    return language;
  }
  return (right.vote_average ?? 0) - (left.vote_average ?? 0);
}

function languageRank(language?: string | null) {
  if (language === 'pt' || language === 'pt-BR') {
    return 3;
  }
  if (!language) {
    return 2;
  }
  if (language === 'en') {
    return 1;
  }
  return 0;
}
