type LocalTitle = {
  tmdbId: number;
  localOnly?: boolean;
  genreIds?: number[];
  collectionId?: number | null;
};

export function localSimilarIds(input: {
  currentId: number;
  currentGenreIds: number[];
  currentCollectionId?: number | null;
  local: LocalTitle[];
  limit?: number;
}) {
  const currentGenres = new Set(
    input.currentGenreIds.filter((id) => Number.isInteger(id) && id > 0),
  );
  if (currentGenres.size === 0) {
    return [];
  }

  const collectionId =
    input.currentCollectionId != null && input.currentCollectionId > 0
      ? input.currentCollectionId
      : null;
  const limit = input.limit ?? 18;

  const scored = input.local
    .filter((item) => {
      if (!(item.tmdbId > 0) || item.localOnly === true) {
        return false;
      }
      if (item.tmdbId === input.currentId) {
        return false;
      }
      if (collectionId != null && item.collectionId === collectionId) {
        return false;
      }
      return true;
    })
    .map((item) => {
      let shared = 0;
      for (const genreId of item.genreIds ?? []) {
        if (currentGenres.has(genreId)) {
          shared += 1;
        }
      }
      return { id: item.tmdbId, shared };
    })
    .filter((item) => item.shared > 0)
    .sort((left, right) => right.shared - left.shared || left.id - right.id);

  return scored.slice(0, limit).map((item) => item.id);
}
