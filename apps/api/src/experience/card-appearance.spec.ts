import { describe, expect, it } from 'vitest';
import {
  defaultCardAppearance,
  normalizeCardAppearance,
} from './card-appearance.js';

describe('normalizeCardAppearance', () => {
  it('restaura o padrão quando a entrada é inválida', () => {
    expect(normalizeCardAppearance(null)).toEqual(defaultCardAppearance());
    expect(normalizeCardAppearance(undefined)).toEqual(defaultCardAppearance());
  });

  it('mantém campos conhecidos e descarta ids inválidos', () => {
    const next = normalizeCardAppearance({
      fields: [
        { id: 'title', visible: true, zone: 'below', order: 2 },
        { id: 'year', visible: true, zone: 'bottom', order: 0 },
        // @ts-expect-error id inventado
        { id: 'fake', visible: true, zone: 'top', order: 1 },
      ],
      ratingStyle: 'plain',
      genreStyle: 'badges',
      showLogo: false,
    });

    expect(next.fields.find((field) => field.id === 'title')).toMatchObject({
      visible: true,
      zone: 'below',
    });
    expect(next.fields.find((field) => field.id === 'year')).toMatchObject({
      visible: true,
      zone: 'bottom',
    });
    expect(next.fields.some((field) => (field.id as string) === 'fake')).toBe(
      false,
    );
    expect(next.ratingStyle).toBe('plain');
    expect(next.genreStyle).toBe('badges');
    expect(next.showLogo).toBe(false);
    expect(next.fields).toHaveLength(defaultCardAppearance().fields.length);
  });
});
