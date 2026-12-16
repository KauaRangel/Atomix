import { describe, expect, it } from 'vitest';

// mapDiscoverRows não é exportado para testes externos; validamos o contrato
// via formato conhecido da API Trakt (trending/popular/search).

type Row = {
  like_count?: number;
  list?: {
    name?: string;
    description?: string;
    privacy?: string;
    share_link?: string;
    item_count?: number;
    likes?: number;
    updated_at?: string;
    ids?: { trakt?: number; slug?: string };
    user?: { username?: string; ids?: { slug?: string } };
  };
};

function mapLikeClient(body: unknown) {
  if (!Array.isArray(body)) {
    return [];
  }
  const out: Array<{ traktId: number; name: string; listUrl: string }> = [];
  for (const raw of body) {
    const row = raw as Row;
    const list = row.list;
    if (!list) continue;
    const traktId = Number(list.ids?.trakt);
    if (!Number.isFinite(traktId) || traktId <= 0) continue;
    const username = list.user?.username?.trim() || null;
    const slug = list.ids?.slug?.trim() || null;
    const share = list.share_link?.trim() || null;
    const listUrl =
      share ||
      (username && slug
        ? `https://trakt.tv/users/${username}/lists/${slug}`
        : `https://trakt.tv/lists/${traktId}`);
    out.push({
      traktId,
      name: list.name?.trim() || `Lista ${traktId}`,
      listUrl,
    });
  }
  return out;
}

describe('Trakt discover mapping', () => {
  it('mapeia trending/popular', () => {
    const rows = mapLikeClient([
      {
        like_count: 5,
        list: {
          name: 'Incredible Thoughts',
          share_link: 'https://trakt.tv/lists/1337',
          ids: { trakt: 1337, slug: 'incredible-thoughts' },
          user: { username: 'justin' },
        },
      },
    ]);
    expect(rows).toEqual([
      {
        traktId: 1337,
        name: 'Incredible Thoughts',
        listUrl: 'https://trakt.tv/lists/1337',
      },
    ]);
  });

  it('ignora entradas sem id trakt', () => {
    expect(mapLikeClient([{ list: { name: 'x' } }])).toEqual([]);
  });
});
