import { Injectable } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { LibraryStoreService } from './library-store.service.js';
import type { FacetLabels } from './library-facets.js';

export type FacetTitleLabels = {
  genres?: Array<{ id: number; name: string }>;
  languages?: Array<{ id: string; name: string }>;
  companies?: Array<{ id: number; name: string; logoUrl?: string | null }>;
  companyLogos?: Array<{ id: number; logoUrl?: string | null }>;
  providers?: Array<{ id: number; name: string; logoUrl?: string | null }>;
  people?: Array<{ id: number; name: string; photoUrl?: string | null }>;
  peoplePhotos?: Array<{ id: number; photoUrl?: string | null }>;
  collection?: { id: number; name: string; posterUrl?: string | null } | null;
  collectionPosters?: Array<{ id: number; posterUrl?: string | null }>;
};

@Injectable()
export class FacetLabelStore {
  private queue: Promise<unknown> = Promise.resolve();
  private memory: FacetLabels | null = null;

  constructor(private readonly libraries: LibraryStoreService) {}

  read(): Promise<FacetLabels> {
    return this.serialize(async () => this.snapshot());
  }

  rememberTitle(key: string, input: FacetTitleLabels): Promise<void> {
    return this.serialize(async () => {
      const current = await this.snapshot();
      const next = mergeLabels(current, input);
      next.resolved[key] = true;
      await this.persist(next);
    });
  }

  rememberNames(input: FacetTitleLabels): Promise<void> {
    return this.serialize(async () => {
      const current = await this.snapshot();
      await this.persist(mergeLabels(current, input));
    });
  }

  forgetTitle(key: string): Promise<void> {
    return this.serialize(async () => {
      const current = await this.snapshot();
      if (!current.resolved[key]) {
        return;
      }
      const resolved = { ...current.resolved };
      delete resolved[key];
      await this.persist({ ...current, resolved });
    });
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async snapshot(): Promise<FacetLabels> {
    if (this.memory) {
      return this.memory;
    }
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      this.memory = normalizeLabels(JSON.parse(raw) as Partial<FacetLabels>);
    } catch {
      this.memory = emptyLabels();
    }
    return this.memory;
  }

  private async persist(labels: FacetLabels): Promise<void> {
    const next = normalizeLabels(labels);
    await mkdir(this.libraries.dataDir(), { recursive: true });
    await writeFile(this.filePath(), `${JSON.stringify(next)}\n`, 'utf8');
    this.memory = next;
  }

  private filePath() {
    return path.join(this.libraries.dataDir(), 'facet-labels.json');
  }
}

export function emptyLabels(): FacetLabels {
  return {
    genres: {},
    languages: {},
    companies: {},
    companyLogos: {},
    providers: {},
    providerLogos: {},
    people: {},
    peoplePhotos: {},
    collections: {},
    collectionPosters: {},
    resolved: {},
  };
}

function normalizeLabels(value: Partial<FacetLabels> | null | undefined): FacetLabels {
  const source = value ?? {};
  return {
    genres: stringMap(source.genres),
    languages: stringMap(source.languages),
    companies: stringMap(source.companies),
    companyLogos: logoMap(source.companyLogos),
    providers: stringMap(source.providers),
    providerLogos: logoMap(source.providerLogos),
    people: stringMap(source.people),
    peoplePhotos: logoMap(source.peoplePhotos),
    collections: stringMap(source.collections),
    collectionPosters: logoMap(source.collectionPosters),
    resolved: resolvedMap(source.resolved),
  };
}

function mergeLabels(current: FacetLabels, input: FacetTitleLabels): FacetLabels {
  const next = normalizeLabels(current);
  for (const genre of input.genres ?? []) {
    if (genre.id > 0 && genre.name.trim()) {
      next.genres[String(genre.id)] = genre.name.trim();
    }
  }
  for (const language of input.languages ?? []) {
    const id = language.id.trim().toLowerCase();
    if (id && language.name.trim()) {
      next.languages[id] = language.name.trim();
    }
  }
  for (const company of input.companies ?? []) {
    if (company.id > 0 && company.name.trim()) {
      next.companies[String(company.id)] = company.name.trim();
      if ('logoUrl' in company) {
        next.companyLogos[String(company.id)] = company.logoUrl?.trim() || '';
      }
    }
  }
  for (const logo of input.companyLogos ?? []) {
    if (logo.id > 0) {
      next.companyLogos[String(logo.id)] = logo.logoUrl?.trim() || '';
    }
  }
  for (const provider of input.providers ?? []) {
    if (provider.id > 0 && provider.name.trim()) {
      next.providers[String(provider.id)] = provider.name.trim();
      next.providerLogos[String(provider.id)] = provider.logoUrl?.trim() || '';
    }
  }
  for (const person of input.people ?? []) {
    if (person.id > 0 && person.name.trim()) {
      next.people[String(person.id)] = person.name.trim();
      if ('photoUrl' in person) {
        assignImage(next.peoplePhotos, person.id, person.photoUrl);
      }
    }
  }
  for (const photo of input.peoplePhotos ?? []) {
    if (photo.id > 0) {
      assignImage(next.peoplePhotos, photo.id, photo.photoUrl);
    }
  }
  if (input.collection && input.collection.id > 0 && input.collection.name.trim()) {
    next.collections[String(input.collection.id)] = input.collection.name.trim();
    if ('posterUrl' in input.collection) {
      assignImage(next.collectionPosters, input.collection.id, input.collection.posterUrl);
    }
  }
  for (const poster of input.collectionPosters ?? []) {
    if (poster.id > 0) {
      assignImage(next.collectionPosters, poster.id, poster.posterUrl);
    }
  }
  return next;
}

function assignImage(target: Record<string, string>, id: number, imageUrl: string | null | undefined) {
  const key = String(id);
  const value = imageUrl?.trim() || '';
  if (value || target[key] == null) {
    target[key] = value;
  }
}

function logoMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const next: Record<string, string> = {};
  for (const [key, name] of Object.entries(value)) {
    if (typeof name === 'string') {
      next[key] = name.trim();
    }
  }
  return next;
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const next: Record<string, string> = {};
  for (const [key, name] of Object.entries(value)) {
    if (typeof name === 'string' && name.trim()) {
      next[key] = name.trim();
    }
  }
  return next;
}

function resolvedMap(value: unknown): Record<string, true> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const next: Record<string, true> = {};
  for (const [key, flagged] of Object.entries(value)) {
    if (flagged === true && key.includes(':')) {
      next[key] = true;
    }
  }
  return next;
}
