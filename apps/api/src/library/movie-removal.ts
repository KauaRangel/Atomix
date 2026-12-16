import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { isVideoFile } from './filename-parse.js';
import { isTrickplayDirectory } from './trickplay-plan.js';

const AUX_EXTENSIONS = new Set([
  '.nfo',
  '.srt',
  '.vtt',
  '.ass',
  '.ssa',
  '.sub',
  '.idx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.txt',
  '.xml',
]);

export class MovieRemovalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MovieRemovalError';
  }
}

export function isInsideDirectory(parent: string, child: string) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export function exclusiveMovieEntries(names: string[], videoFileName: string) {
  const stem = path.parse(videoFileName).name;
  const otherStems = names
    .filter((name) => name !== videoFileName && isVideoFile(name))
    .map((name) => path.parse(name).name);
  const selected: string[] = [];
  for (const name of names) {
    if (name === videoFileName || isTrickplaySidecar(name, videoFileName, stem)) {
      selected.push(name);
      continue;
    }
    if (!ownedByStem(name, stem) || otherStems.some((other) => ownedByStem(name, other))) {
      continue;
    }
    const extension = path.extname(name).toLowerCase();
    if (extension && !AUX_EXTENSIONS.has(extension)) {
      continue;
    }
    selected.push(name);
  }
  return selected;
}

export async function describeMovieRemoval(input: {
  libraryRoot: string;
  movieFile: string;
  otherItemFiles: string[];
}) {
  const root = await realpath(input.libraryRoot);
  const movie = await realpath(input.movieFile).catch(() => null);
  if (!movie || !isInsideDirectory(root, movie) || path.resolve(movie) === path.resolve(root)) {
    throw new MovieRemovalError('O arquivo do filme não está dentro da biblioteca.');
  }
  const directory = path.dirname(movie);
  if (!isInsideDirectory(root, directory)) {
    throw new MovieRemovalError('A pasta do filme não está dentro da biblioteca.');
  }
  const link = await lstat(directory);
  if (link.isSymbolicLink()) {
    throw new MovieRemovalError('A pasta do filme é um atalho. A exclusão foi cancelada.');
  }
  const shared =
    path.resolve(directory) === path.resolve(root) ||
    input.otherItemFiles.some((file) => {
      const resolved = path.resolve(file);
      return resolved !== movie && isInsideDirectory(directory, resolved);
    }) ||
    (await containsAnotherVideo(directory, movie, root));
  if (!shared) {
    return { mode: 'folder' as const, folder: directory, movieFile: movie, names: [] as string[] };
  }
  const names = exclusiveMovieEntries(await readdir(directory).catch(() => [] as string[]), path.basename(movie));
  if (!names.includes(path.basename(movie))) {
    throw new MovieRemovalError('Não foi possível identificar o arquivo do filme.');
  }
  return { mode: 'files' as const, folder: directory, movieFile: movie, names };
}

export async function deleteDescribed(
  plan: { mode: 'folder' | 'files'; folder: string; movieFile: string; names: string[] },
  libraryRoot: string,
) {
  const root = await realpath(libraryRoot);
  if (plan.mode === 'folder') {
    await assertDeletable(root, plan.folder);
    await removePath(plan.folder);
  } else {
    for (const name of plan.names) {
      const target = path.join(plan.folder, name);
      await assertDeletable(root, target);
      if (!isInsideDirectory(plan.folder, target)) {
        throw new MovieRemovalError('Um arquivo saiu da pasta do filme. A exclusão foi cancelada.');
      }
      await removePath(target);
    }
  }
  const still = await lstat(plan.movieFile).catch(() => null);
  if (still) {
    throw new MovieRemovalError('O arquivo do filme continua na pasta.');
  }
}

export async function removeMovieFiles(input: {
  libraryRoot: string;
  movieFile: string;
  otherItemFiles: string[];
}) {
  const plan = await describeMovieRemoval(input);
  await deleteDescribed(plan, input.libraryRoot);
  return plan;
}

async function assertDeletable(libraryRoot: string, target: string) {
  const resolved = path.resolve(target);
  if (!isInsideDirectory(libraryRoot, resolved) || path.resolve(resolved) === path.resolve(libraryRoot)) {
    throw new MovieRemovalError('A exclusão sairia da pasta do filme.');
  }
  const real = await realpath(target).catch(() => null);
  if (real && (!isInsideDirectory(libraryRoot, real) || path.resolve(real) === path.resolve(libraryRoot))) {
    throw new MovieRemovalError('Um arquivo aponta para fora da biblioteca. A exclusão foi cancelada.');
  }
}

async function removePath(target: string) {
  try {
    await rm(target, { recursive: true, force: false });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw new MovieRemovalError('Não foi possível apagar os arquivos do filme.');
  }
}

function ownedByStem(name: string, stem: string) {
  const base = path.parse(name).name.toLowerCase();
  const expected = stem.toLowerCase();
  return base === expected || base.startsWith(`${expected}.`) || base.startsWith(`${expected}-`) || base.startsWith(`${expected}_`);
}

function isTrickplaySidecar(name: string, videoFileName: string, stem: string) {
  return [
    `${videoFileName}.trickplay`,
    `${videoFileName}.trickplay-staging`,
    `${videoFileName}.trickplay-previous`,
    `${stem}.trickplay`,
    `${stem}.trickplay-staging`,
    `${stem}.trickplay-previous`,
  ].includes(name);
}

async function containsAnotherVideo(directory: string, movieFile: string, libraryRoot: string) {
  const pending: Array<{ dir: string; depth: number }> = [{ dir: directory, depth: 0 }];
  while (pending.length > 0) {
    const current = pending.pop();
    if (!current || current.depth > 6) {
      continue;
    }
    const entries = await readdir(current.dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.name === '.' || entry.name === '..' || isTrickplayDirectory(entry.name)) {
        continue;
      }
      const full = path.join(current.dir, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        pending.push({ dir: full, depth: current.depth + 1 });
        continue;
      }
      if (!entry.isFile() || !isVideoFile(entry.name)) {
        continue;
      }
      const real = await realpath(full).catch(() => null);
      if (!real || !isInsideDirectory(libraryRoot, real)) {
        continue;
      }
      if (path.resolve(real) !== path.resolve(movieFile)) {
        return true;
      }
    }
  }
  return false;
}
