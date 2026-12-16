import { describe, expect, it } from 'vitest';
import { addonPlayItemId, parseAddonPlayItem, parseAddonPlayItemId } from './addon-ids.js';

describe('addonPlayItemId', () => {
  it('embute o título/episódio e ainda devolve o UUID do cache', () => {
    const id = addonPlayItemId({
      id: 'abc-123',
      type: 'series',
      tmdbId: 18347,
      season: 1,
      episode: 5,
    });
    expect(id).toBe('addon:series:18347:1:5:abc-123');
    expect(parseAddonPlayItemId(id)).toBe('abc-123');
    expect(parseAddonPlayItem(id)).toEqual({
      type: 'series',
      tmdbId: 18347,
      season: 1,
      episode: 5,
      cacheId: 'abc-123',
    });
  });

  it('aceita o formato legado só com UUID', () => {
    expect(parseAddonPlayItemId('addon:legacy-uuid')).toBe('legacy-uuid');
    expect(parseAddonPlayItem('addon:legacy-uuid')?.cacheId).toBe('legacy-uuid');
  });
});
