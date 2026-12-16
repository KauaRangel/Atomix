const RESERVED = new Set([
  'inicio',
  'filmes',
  'series',
  'animes',
  'pesquisa',
  'conta',
  'configuracoes',
  'assistir',
  'biblioteca',
  'media',
  'api',
  'settings',
  'home',
  'movies',
  'browse',
  'perfil',
  'account',
  'l',
  'b',
]);

export function slugifyLibraryName(name: string) {
  const normalized = name
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized || 'biblioteca';
}

export function uniqueLibrarySlug(
  name: string,
  used: Iterable<string>,
  current?: string | null,
) {
  const taken = new Set(
    [...used]
      .map((item) => item.toLowerCase())
      .filter((item) => item && item !== current?.toLowerCase()),
  );
  const base = slugifyLibraryName(name);
  let candidate = RESERVED.has(base) ? `${base}-biblioteca` : base;
  let index = 2;
  while (taken.has(candidate) || RESERVED.has(candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}
