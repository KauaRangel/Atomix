import { describe, expect, it } from 'vitest';
import { clipSourceIds } from '../library/playback-sources.js';

describe('hero clip source order', () => {
  it('prioriza biblioteca local sobre addons', () => {
    const ids = clipSourceIds([
      { itemId: 'addon:a', origin: 'addon', streamKind: 'progressive' },
      { itemId: 'local-1', origin: 'local', streamKind: 'progressive' },
      { itemId: 'addon:b', origin: 'addon', streamKind: 'hls' },
    ]);
    expect(ids[0]).toBe('local-1');
    expect(ids).toContain('addon:a');
    expect(ids).toContain('addon:b');
  });

  it('coloca progressive antes de HLS e limita a 4', () => {
    const ids = clipSourceIds([
      { itemId: 'addon:1', origin: 'addon', streamKind: 'hls' },
      { itemId: 'addon:2', origin: 'addon', streamKind: 'progressive' },
      { itemId: 'addon:3', origin: 'addon', streamKind: 'progressive' },
      { itemId: 'addon:4', origin: 'addon', streamKind: 'progressive' },
      { itemId: 'addon:5', origin: 'addon', streamKind: 'progressive' },
      { itemId: 'addon:6', origin: 'addon', streamKind: 'hls' },
    ]);
    expect(ids).toEqual(['addon:2', 'addon:3', 'addon:4', 'addon:5']);
  });

  it('aceita título só com addon', () => {
    const ids = clipSourceIds([
      { itemId: 'addon:only', origin: 'addon', streamKind: 'progressive' },
    ]);
    expect(ids).toEqual(['addon:only']);
  });
});
