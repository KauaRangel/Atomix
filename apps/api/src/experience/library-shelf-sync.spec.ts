import { areasForLibrary, pruneSectionPages, syncLibraryShelves } from './library-shelf-sync.js';
import type { LibraryPublic } from '../library/library.types.js';

function library(partial: Partial<LibraryPublic>): LibraryPublic {
  return {
    id: 'lib-1',
    name: 'Comédia',
    kind: 'movie',
    rootPath: '/media/library-1',
    displayTarget: 'own',
    displayTargets: ['own'],
    slug: 'comedia',
    enabled: true,
    status: 'ready',
    errorMessage: null,
    foundCount: 0,
    matchedCount: 0,
    pendingCount: 0,
    lastScanAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    itemCount: 0,
    ...partial,
  };
}

describe('página própria da biblioteca', () => {
  it('não coloca a biblioteca nas páginas gerais quando só a página própria está ativa', () => {
    expect(areasForLibrary(['own'], 'movie')).toEqual([]);
    const [shelf] = syncLibraryShelves([], [library({})]);
    expect(shelf.ownPage).toBe(true);
    expect(shelf.areas).toEqual([]);
    expect(shelf.name).toBe('Comédia');
  });

  it('mantém Filmes e acrescenta a página própria quando os dois destinos estão ativos', () => {
    expect(areasForLibrary(['movies', 'own'], 'movie')).toEqual(['movies']);
    const [shelf] = syncLibraryShelves(
      [],
      [library({ displayTarget: 'movies', displayTargets: ['movies', 'own'] })],
    );
    expect(shelf.ownPage).toBe(true);
    expect(shelf.areas).toEqual(['movies']);
  });

  it('publica a biblioteca na seção criada em Navegação', () => {
    const [shelf] = syncLibraryShelves(
      [],
      [library({ displayTarget: 'home', displayTargets: ['home', 'section:section-terror'] })],
    );
    expect(shelf.areas).toEqual(['home']);
    expect(shelf.pageIds).toEqual(['section:section-terror']);
  });

  it('remove a seção da biblioteca sem apagar outras páginas da prateleira', () => {
    const [shelf] = syncLibraryShelves(
      [
        {
          id: 'library:lib-1',
          libraryId: 'lib-1',
          pageIds: ['section:section-terror', 'kids'],
        } as never,
      ],
      [library({ displayTarget: 'movies', displayTargets: ['movies'] })],
    );
    expect(shelf.pageIds).toEqual(['kids']);
  });

  it('remove a página própria sem apagar a biblioteca da sincronização', () => {
    const [shelf] = syncLibraryShelves(
      [],
      [library({ displayTarget: 'movies', displayTargets: ['movies'] })],
    );
    expect(shelf.ownPage).toBe(false);
    expect(shelf.libraryId).toBe('lib-1');
  });

  it('tira a página excluída da prateleira sem apagar a prateleira', () => {
    const shelf = {
      id: 'shelf-acao',
      name: 'Ação',
      libraryId: null,
      pageIds: ['home', 'section:section-anime', 'library:lib-1'],
      areas: ['home'],
    } as never;
    const [kept] = syncLibraryShelves([shelf], []);
    expect(kept.id).toBe('shelf-acao');
    expect(kept.pageIds).toEqual(['home', 'section:section-anime']);
    const [renamed] = pruneSectionPages([kept], ['section-desenhos']);
    expect(renamed.id).toBe('shelf-acao');
    expect(renamed.pageIds).toEqual(['home']);
    const [same] = pruneSectionPages([renamed], ['section-desenhos']);
    expect(same).toBe(renamed);
  });
});
