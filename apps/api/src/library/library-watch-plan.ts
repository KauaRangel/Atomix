import path from 'node:path';
import { isVideoFile, shouldSkipMediaName } from './filename-parse.js';
import {
  hasIncompleteTempSuffix,
  isIncompleteVideoCandidate,
  stripIncompleteSuffix,
} from './incomplete-media.js';
import type { LibraryFileRecord } from './library.types.js';

const TEMP_SUFFIX =
  /\.(part|tmp|temp|crdownload|download|partial|filepart|!qb|opdownload)$/i;
const AUX_EXT = new Set([
  '.nfo',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.srt',
  '.ass',
  '.sub',
  '.idx',
  '.ssa',
  '.vtt',
  '.txt',
  '.url',
  '.lnk',
  '.db',
  '.ini',
  '.xml',
  '.json',
  '.cue',
  '.m3u',
]);

export type SizeSample = { size: number; mtimeMs: number; at: number };

export function classifyWatchName(
  fileName: string,
  options?: { allowIncomplete?: boolean },
): 'video' | 'directory' | 'ignore' {
  const base = path.basename(fileName).trim();
  if (!base || base === '.' || base === '..' || base.startsWith('.')) {
    return 'ignore';
  }
  if (TEMP_SUFFIX.test(base) || hasIncompleteTempSuffix(base)) {
    if (options?.allowIncomplete && isIncompleteVideoCandidate(base)) {
      const canonical = stripIncompleteSuffix(base);
      return shouldSkipMediaName(canonical) ? 'ignore' : 'video';
    }
    return 'ignore';
  }
  if (isVideoFile(base)) {
    return shouldSkipMediaName(base) ? 'ignore' : 'video';
  }
  if (!path.extname(base)) {
    return 'directory';
  }
  if (AUX_EXT.has(path.extname(base).toLowerCase())) {
    return 'ignore';
  }
  return 'ignore';
}

export function stabilityDecision(
  previous: SizeSample | undefined,
  next: { size: number; mtimeMs: number },
  now: number,
  quietMs: number,
): 'wait' | 'ready' | 'ignore' {
  if (!Number.isFinite(next.size) || next.size < 1024) {
    return 'ignore';
  }
  if (!previous || previous.size !== next.size || previous.mtimeMs !== next.mtimeMs) {
    return 'wait';
  }
  if (now - previous.at < quietMs || now - next.mtimeMs < quietMs) {
    return 'wait';
  }
  return 'ready';
}

export function retryDelayMs(attempt: number) {
  const step = Math.max(0, attempt);
  return Math.min(60_000, 1_000 * 2 ** Math.min(step, 6));
}

export function shouldRetry(attempt: number, maxAttempts: number) {
  return attempt < maxAttempts;
}

export function librarySignature(items: LibraryFileRecord[]) {
  return items
    .map(
      (item) =>
        `${item.id}|${item.relativePath}|${item.sourceRelativePath ?? ''}|${item.fileSize ?? ''}|${item.fileModifiedAt ?? ''}|${item.arrivalState ?? ''}|${item.device ?? ''}|${item.inode ?? ''}|${item.tmdbId ?? ''}|${item.identified ? 1 : 0}|${item.metadataRetryAt ?? ''}`,
    )
    .sort()
    .join('\n');
}

export function mergeFocusedLibrary(
  latest: LibraryFileRecord[],
  scanned: LibraryFileRecord[],
  focus: string[],
): LibraryFileRecord[] {
  const prefixes = focus.map((item) => item.replace(/\\/g, '/')).filter(Boolean);
  const affects = (relative: string) =>
    prefixes.some(
      (prefix) =>
        relative === prefix ||
        relative.startsWith(`${prefix}/`) ||
        prefix.startsWith(`${relative}/`),
    );
  const scannedByPath = new Map(
    scanned.map((item) => [item.relativePath.replace(/\\/g, '/'), item]),
  );
  const next: LibraryFileRecord[] = [];
  for (const item of latest) {
    const relative = item.relativePath.replace(/\\/g, '/');
    if (affects(relative)) {
      const updated = scannedByPath.get(relative);
      if (updated) {
        next.push(updated);
      }
      continue;
    }
    const moved = scanned.some(
      (created) => created.id === item.id && created.relativePath.replace(/\\/g, '/') !== relative,
    );
    if (!moved) {
      next.push(item);
    }
  }
  for (const item of scanned) {
    const relative = item.relativePath.replace(/\\/g, '/');
    if (!affects(relative)) {
      continue;
    }
    if (!next.some((current) => current.relativePath.replace(/\\/g, '/') === relative)) {
      next.push(item);
    }
  }
  return next;
}
