import type { LibraryPublic } from '../library/library.types.js';
import {
  CatalogArea,
  MediaKind,
  ShelfConfig,
  defaultShelfCriteria,
  resolveOptionalFilters,
} from './experience.types.js';

export function libraryShelfId(libraryId: string) {
  return `library:${libraryId}`;
}

export function areasForLibrary(
  target: LibraryPublic['displayTarget'] | LibraryPublic['displayTargets'],
  kind: MediaKind | 'both',
): CatalogArea[] {
  const targets = Array.isArray(target) ? target : [target];
  const areas: CatalogArea[] = [];
  if (targets.includes('home')) {
    areas.push('home');
  }
  if (targets.includes('movies') && kind !== 'series') {
    areas.push('movies');
  }
  if (targets.includes('series') && kind !== 'movie') {
    areas.push('series');
  }
  return areas;
}

export function syncLibraryShelves(
  shelves: ShelfConfig[],
  libraries: LibraryPublic[],
): ShelfConfig[] {
  const known = new Set(libraries.map((item) => item.id));
  const kept = shelves.filter(
    (shelf) => !shelf.libraryId || known.has(shelf.libraryId),
  );
  const byLibrary = new Map(
    kept
      .filter((shelf) => shelf.libraryId)
      .map((shelf) => [shelf.libraryId as string, shelf]),
  );
  const extras = kept.filter((shelf) => !shelf.libraryId);
  const synced = libraries.map((library, index) => {
    const current = byLibrary.get(library.id);
    const areas = areasForLibrary(
      library.displayTargets ?? library.displayTarget,
      library.kind,
    );
    const hidden = library.enabled === false;
    return {
      ...(current ?? newLibraryShelf(library, extras.length + index)),
      id: libraryShelfId(library.id),
      name: library.name,
      pageIds: pageIdsForLibrary(
        current,
        library.displayTargets ?? [library.displayTarget],
      ),
      areas: areas.length > 0 ? areas : current?.areas?.length ? [] : [],
      mediaTypes: (library.kind === 'both'
        ? (['movie', 'series'] as MediaKind[])
        : ([library.kind] as MediaKind[])),
      source: 'local' as const,
      libraryId: library.id,
      ownPage:
        library.displayTarget === 'own' ||
        (library.displayTargets ?? []).includes('own'),
      hidden,
      criteria: defaultShelfCriteria({
        ...current?.criteria,
        localLibraryOnly: true,
      }),
      disabledAreas: hidden
        ? areas
        : (current?.disabledAreas ?? []).filter((area) =>
            (areas as string[]).includes(area),
          ),
      optionalFilters: resolveOptionalFilters(current ?? { criteria: defaultShelfCriteria() }),
    };
  });

  return pruneLibraryPages(
    [...extras, ...synced].map((shelf, position) => ({
      ...shelf,
      position: shelf.libraryId ? shelf.position : position,
    })),
    libraries,
  );
}

export function pruneLibraryPages(shelves: ShelfConfig[], libraries: LibraryPublic[]) {
  const ownPages = new Set(
    libraries
      .filter(
        (library) =>
          library.displayTarget === 'own' || (library.displayTargets ?? []).includes('own'),
      )
      .map((library) => `library:${library.id}`),
  );
  return shelves.map((shelf) => {
    const current = shelf.pageIds ?? [];
    const pageIds = current.filter((pageId) => !pageId.startsWith('library:') || ownPages.has(pageId));
    if (pageIds.length === current.length) {
      return shelf;
    }
    return { ...shelf, pageIds };
  });
}

export function pruneSectionPages(shelves: ShelfConfig[], sectionIds: string[]) {
  const valid = new Set(sectionIds.map((id) => `section:${id}`));
  return shelves.map((shelf) => {
    const current = shelf.pageIds ?? [];
    const pageIds = current.filter((pageId) => !pageId.startsWith('section:') || valid.has(pageId));
    if (pageIds.length === current.length) {
      return shelf;
    }
    return { ...shelf, pageIds };
  });
}

function pageIdsForLibrary(
  current: ShelfConfig | undefined,
  targets: LibraryPublic['displayTargets'],
) {
  const sections = (targets ?? []).filter((item) => item.startsWith('section:'));
  const kept = (current?.pageIds ?? []).filter((item) => !item.startsWith('section:'));
  return [...kept, ...sections];
}

function newLibraryShelf(library: LibraryPublic, position: number): ShelfConfig {
  const areas = areasForLibrary(
    library.displayTargets ?? library.displayTarget,
    library.kind,
  );
  return {
    id: libraryShelfId(library.id),
    name: library.name,
    areas,
    mediaTypes: (library.kind === 'both'
      ? (['movie', 'series'] as MediaKind[])
      : ([library.kind] as MediaKind[])),
    cardLayout: 'vertical',
    sort: 'title',
    limit: 24,
    matchAll: true,
    criteria: defaultShelfCriteria({ localLibraryOnly: true }),
    source: 'local',
    imageSource: 'local-then-tmdb',
    libraryId: library.id,
    ownPage:
      library.displayTarget === 'own' ||
      (library.displayTargets ?? []).includes('own'),
    hidden: library.enabled === false,
    pageIds: pageIdsForLibrary(undefined, library.displayTargets ?? [library.displayTarget]),
    position,
    disabledAreas: library.enabled === false ? areas : [],
    areaPositions: {},
    optionalFilters: resolveOptionalFilters({
      criteria: defaultShelfCriteria({ localLibraryOnly: true }),
    }),
  };
}
