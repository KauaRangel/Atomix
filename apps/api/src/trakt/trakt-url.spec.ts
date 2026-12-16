import { describe, expect, it } from 'vitest';
import { parseTraktListUrl, traktCacheKey } from './trakt-url.js';

describe('parseTraktListUrl', () => {
  it('aceita lista de usuário pública', () => {
    const parsed = parseTraktListUrl(
      'https://trakt.tv/users/justin/lists/star-wars-timeline',
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref).toMatchObject({
        kind: 'user',
        username: 'justin',
        listId: 'star-wars-timeline',
      });
    }
  });

  it('aceita lista oficial', () => {
    const parsed = parseTraktListUrl('https://trakt.tv/lists/official/imdb-top-250');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref.kind).toBe('official');
      expect(parsed.ref.listId).toBe('imdb-top-250');
    }
  });

  it('aceita lista pública por id/slug em /lists/{id}', () => {
    const parsed = parseTraktListUrl('https://trakt.tv/lists/8213844');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref).toMatchObject({
        kind: 'official',
        listId: '8213844',
        username: null,
      });
    }
  });

  it('aceita smart list oficial da API (/smart-lists/{id})', () => {
    const parsed = parseTraktListUrl('https://trakt.tv/smart-lists/trending');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref.kind).toBe('smart-official');
      expect(parsed.ref.listId).toBe('trending');
    }
  });

  it('aceita smart list do site (/lists/smart/view/{slug}) como smart-official', () => {
    const parsed = parseTraktListUrl(
      'https://trakt.tv/lists/smart/view/joias-escondidas-1a34516a428e8e04',
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref).toMatchObject({
        kind: 'smart-official',
        username: null,
        listId: 'joias-escondidas-1a34516a428e8e04',
      });
    }
  });

  it('aceita www e URL sem protocolo no formato smart/view', () => {
    const parsed = parseTraktListUrl(
      'www.trakt.tv/lists/smart/view/joias-escondidas-1a34516a428e8e04',
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.ref.kind).toBe('smart-official');
      expect(parsed.ref.listId).toBe('joias-escondidas-1a34516a428e8e04');
    }
  });

  it('recusa smart list de usuário (OAuth)', () => {
    const parsed = parseTraktListUrl(
      'https://trakt.tv/users/justin/smartlists/my-smart',
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.code).toBe('smart_list_user_auth');
    }
  });

  it('recusa watchlist, host arbitrário e criador de smart list', () => {
    expect(parseTraktListUrl('https://trakt.tv/users/justin/watchlist').ok).toBe(
      false,
    );
    expect(parseTraktListUrl('https://evil.example/lists/1').ok).toBe(false);
    const smartCreate = parseTraktListUrl(
      'https://trakt.tv/lists/smart/create?ratings=78-100&name=Joias',
    );
    expect(smartCreate.ok).toBe(false);
    if (!smartCreate.ok) {
      expect(smartCreate.code).toBe('unsupported_path');
      expect(smartCreate.message).toMatch(/criador de smart list/i);
    }
  });

  it('não confunde /lists/smart/view com /lists/{id}', () => {
    const view = parseTraktListUrl(
      'https://trakt.tv/lists/smart/view/minha-lista',
    );
    const plain = parseTraktListUrl('https://trakt.tv/lists/minha-lista');
    expect(view.ok).toBe(true);
    expect(plain.ok).toBe(true);
    if (view.ok && plain.ok) {
      expect(view.ref.kind).toBe('smart-official');
      expect(plain.ref.kind).toBe('official');
      expect(view.ref.listId).toBe('minha-lista');
      expect(plain.ref.listId).toBe('minha-lista');
    }
  });

  it('gera chave de cache estável', () => {
    expect(
      traktCacheKey({
        kind: 'user',
        username: 'Justin',
        listId: 'Star-Wars',
      }),
    ).toBe('user:justin:star-wars');
    expect(
      traktCacheKey({
        kind: 'smart-official',
        username: null,
        listId: 'Joias-Escondidas-1a34516a428e8e04',
      }),
    ).toBe('smart-official:-:joias-escondidas-1a34516a428e8e04');
  });
});
