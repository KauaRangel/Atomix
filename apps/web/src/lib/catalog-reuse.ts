export function reusableCatalogPath(path: string | null) {
  if (!path) {
    return false;
  }
  if (path.startsWith("/browse/") || path.startsWith("/hero/playlist")) {
    return true;
  }
  return (
    (path.startsWith("/titles/movie/") || path.startsWith("/titles/series/")) &&
    !path.endsWith("/similar")
  );
}
