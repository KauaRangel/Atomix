import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  trickplayIsCurrent,
  type TrickplayIndex,
  type TrickplayOptions,
} from './trickplay-plan.js';

const OWNED_FILE = /^(index\.json|sprite-\d{4}\.jpg)$/;

export function trickplayPaths(mediaPath: string) {
  const folder = path.dirname(mediaPath);
  const base = path.basename(mediaPath);
  const root = path.join(folder, `${base}.trickplay`);
  return {
    root,
    staging: `${root}-staging`,
    previous: `${root}-previous`,
    index: path.join(root, 'index.json'),
  };
}

export function trickplayCacheDirectory(dataDir: string, itemId: string) {
  const base = path.resolve(dataDir, 'cache', 'trickplay');
  const trimmed = itemId.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return null;
  }
  const colon = trimmed.indexOf(':');
  const libraryId = (colon > 0 ? trimmed.slice(0, colon) : 'item').replace(/[^a-zA-Z0-9_-]/g, '');
  const relative = colon > 0 ? trimmed.slice(colon + 1) : trimmed;
  if (!libraryId || !relative.trim()) {
    return null;
  }
  const segments = relative.split(/[\\/]/).filter(Boolean);
  if (segments.length === 0 || segments.some((part) => part === '.' || part === '..')) {
    return null;
  }
  const root = path.resolve(base, libraryId, ...segments.map((part) => encodeURIComponent(part)));
  if (!isInside(base, root)) {
    return null;
  }
  return root;
}

export function trickplayCachePaths(dataDir: string, itemId: string) {
  const root = trickplayCacheDirectory(dataDir, itemId);
  if (!root) {
    return null;
  }
  const base = path.resolve(dataDir, 'cache', 'trickplay');
  const staging = `${root}-staging`;
  const previous = `${root}-previous`;
  if (!isInside(base, staging) || !isInside(base, previous)) {
    return null;
  }
  return {
    root,
    staging,
    previous,
    index: path.join(root, 'index.json'),
  };
}

export async function readIndexFile(file: string): Promise<TrickplayIndex | null> {
  try {
    const payload = JSON.parse(await readFile(file, 'utf8')) as TrickplayIndex;
    if (payload?.version !== 1 || payload.generator !== 'atomix-trickplay' || !Array.isArray(payload.sprites)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function readTrickplayIndex(mediaPath: string): Promise<TrickplayIndex | null> {
  return readIndexFile(trickplayPaths(mediaPath).index);
}

export async function readCachedTrickplayIndex(dataDir: string, itemId: string) {
  const paths = trickplayCachePaths(dataDir, itemId);
  return paths ? readIndexFile(paths.index) : null;
}

export async function locateTrickplay(dataDir: string, itemId: string, mediaPath: string) {
  const cache = trickplayCachePaths(dataDir, itemId);
  if (cache) {
    const cached = await readIndexFile(cache.index);
    if (cached) {
      return { index: cached, root: cache.root, kind: 'cache' as const };
    }
  }
  const legacy = trickplayPaths(mediaPath);
  const saved = await readIndexFile(legacy.index);
  if (!saved) {
    return null;
  }
  return { index: saved, root: legacy.root, kind: 'legacy' as const };
}

export async function trickplayItemIsCurrent(
  dataDir: string,
  itemId: string,
  mediaPath: string,
  options: TrickplayOptions,
) {
  const info = await stat(mediaPath).catch(() => null);
  if (!info) {
    return false;
  }
  const located = await locateTrickplay(dataDir, itemId, mediaPath);
  if (!located || !trickplayIsCurrent(located.index, { size: info.size, modifiedAt: info.mtime.toISOString() }, options)) {
    return false;
  }
  const names = new Set(await readdir(located.root).catch(() => []));
  return located.index.sprites.every((sprite) => names.has(sprite.file));
}

export async function trickplayMatchesMedia(mediaPath: string, options: TrickplayOptions) {
  const info = await stat(mediaPath).catch(() => null);
  if (!info) {
    return false;
  }
  const index = await readTrickplayIndex(mediaPath);
  if (!trickplayIsCurrent(index, { size: info.size, modifiedAt: info.mtime.toISOString() }, options)) {
    return false;
  }
  const folder = trickplayPaths(mediaPath).root;
  const names = new Set(await readdir(folder).catch(() => []));
  return index?.sprites.every((sprite) => names.has(sprite.file)) === true;
}

export async function writeTrickplayIndex(directory: string, index: TrickplayIndex) {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
}

export async function publishTrickplay(staging: string, destination: string) {
  const previous = `${destination}-previous`;
  await rm(previous, { recursive: true, force: true });
  let parked = false;
  try {
    await rename(destination, previous);
    parked = true;
  } catch (error) {
    if (!isMissing(error)) {
      throw error;
    }
  }
  try {
    await rename(staging, destination);
  } catch (error) {
    if (parked) {
      await rename(previous, destination).catch(() => undefined);
    }
    throw error;
  }
  await rm(previous, { recursive: true, force: true });
}

export async function discardTrickplay(mediaPath: string) {
  const paths = trickplayPaths(mediaPath);
  await removeOwnedDirectory(paths.root, false);
  await rm(paths.staging, { recursive: true, force: true });
  await rm(paths.previous, { recursive: true, force: true });
}

export async function discardTrickplayCache(dataDir: string, itemId: string) {
  const paths = trickplayCachePaths(dataDir, itemId);
  if (!paths) {
    return;
  }
  await rm(paths.root, { recursive: true, force: true });
  await rm(paths.staging, { recursive: true, force: true });
  await rm(paths.previous, { recursive: true, force: true });
}

export async function trickplayOwnedBytes(root: string) {
  const entries = await readdir(root).catch(() => []);
  let total = 0;
  let sprites = 0;
  let generatedAt: string | null = null;
  for (const name of entries) {
    if (!OWNED_FILE.test(name)) {
      continue;
    }
    const file = path.join(root, name);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      continue;
    }
    total += info.size;
    if (/^sprite-\d{4}\.jpg$/.test(name)) {
      sprites += 1;
    }
    const stamp = info.mtime.toISOString();
    if (!generatedAt || stamp > generatedAt) {
      generatedAt = stamp;
    }
  }
  return { bytes: total, sprites, generatedAt };
}

export async function measureTrickplay(dataDir: string, itemId: string, mediaPath: string) {
  const located = await locateTrickplay(dataDir, itemId, mediaPath);
  if (!located) {
    return { bytes: 0, sprites: 0, generatedAt: null as string | null, kind: null as 'cache' | 'legacy' | null };
  }
  const measured = await trickplayOwnedBytes(located.root);
  return { ...measured, kind: located.kind };
}

export async function clearTrickplayFiles(dataDir: string, itemId: string, mediaPath: string) {
  const before = await measureTrickplay(dataDir, itemId, mediaPath);
  await discardTrickplayCache(dataDir, itemId);
  await discardTrickplay(mediaPath);
  return before;
}

function isInside(parent: string, child: string) {
  const base = path.resolve(parent);
  const target = path.resolve(child);
  return target === base || target.startsWith(`${base}${path.sep}`);
}

async function removeOwnedDirectory(directory: string, forceWhole: boolean) {
  const resolved = await ownDirectory(directory);
  if (!resolved) {
    return;
  }
  if (forceWhole) {
    await rm(resolved, { recursive: true, force: true });
    return;
  }
  const entries = await readdir(resolved).catch(() => []);
  for (const name of entries) {
    if (OWNED_FILE.test(name)) {
      await rm(path.join(resolved, name), { force: true });
    }
  }
  const left = await readdir(resolved).catch(() => ['kept']);
  if (left.length === 0) {
    await rm(resolved, { recursive: true, force: true });
  }
}

async function ownDirectory(directory: string) {
  const info = await stat(directory).catch(() => null);
  if (!info?.isDirectory()) {
    return null;
  }
  const real = await realpath(directory).catch(() => null);
  if (!real || path.resolve(real) !== path.resolve(directory)) {
    return null;
  }
  return real;
}

function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}
