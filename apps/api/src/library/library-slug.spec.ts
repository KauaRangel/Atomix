import { slugifyLibraryName, uniqueLibrarySlug } from './library-slug.js';

describe('library-slug', () => {
  it('gera um endereço simples a partir do nome', () => {
    expect(slugifyLibraryName('Comédia')).toBe('comedia');
  });

  it('evita conflito com rotas reservadas e nomes repetidos', () => {
    expect(uniqueLibrarySlug('Filmes', [])).toBe('filmes-biblioteca');
    expect(uniqueLibrarySlug('Comédia', ['comedia'])).toBe('comedia-2');
    expect(uniqueLibrarySlug('Comédia', [], 'comedia')).toBe('comedia');
  });
});
