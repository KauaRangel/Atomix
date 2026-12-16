import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PICTORIUM_TEMPLATE,
  buildPictoriumPosterUrl,
  normalizePictoriumSettings,
  validatePictoriumTemplate,
} from './pictorium.js';

describe('pictorium', () => {
  it('normaliza configurações padrão', () => {
    expect(normalizePictoriumSettings(null)).toEqual({
      enabled: false,
      templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
    });
    expect(normalizePictoriumSettings({ enabled: true }).enabled).toBe(true);
  });

  it('valida o template oficial com placeholders', () => {
    const ok = validatePictoriumTemplate(DEFAULT_PICTORIUM_TEMPLATE);
    expect(ok.ok).toBe(true);
  });

  it('rejeita manifest.json e hosts privados', () => {
    expect(
      validatePictoriumTemplate(
        'https://pictorium.elfhosted.com/u/be3e7c71-31ce-458c-8ad6-7fe94809fcc6/manifest.json',
      ).ok,
    ).toBe(false);
    expect(
      validatePictoriumTemplate(
        'http://pictorium.elfhosted.com/api/poster/{type}/{id}?shape={shape}',
      ).ok,
    ).toBe(false);
    expect(
      validatePictoriumTemplate(
        'https://127.0.0.1/api/poster/{type}/{id}?shape={shape}',
      ).ok,
    ).toBe(false);
  });

  it('monta URL por título e formato sem reutilizar id de outro filme', () => {
    const pulp = buildPictoriumPosterUrl({
      templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
      type: 'movie',
      tmdbId: 680,
      shape: 'poster',
    });
    const other = buildPictoriumPosterUrl({
      templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
      type: 'movie',
      tmdbId: 550,
      shape: 'landscape',
    });
    const series = buildPictoriumPosterUrl({
      templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
      type: 'series',
      tmdbId: 1396,
      shape: 'poster',
    });
    expect(pulp).toContain('/movie/680');
    expect(pulp).toContain('shape=poster');
    expect(pulp).toContain('live=1');
    expect(other).toContain('/movie/550');
    expect(other).toContain('shape=landscape');
    expect(series).toContain('/series/1396');
    expect(pulp).not.toEqual(other);
  });

  it('não monta URL sem identificador', () => {
    expect(
      buildPictoriumPosterUrl({
        templateUrl: DEFAULT_PICTORIUM_TEMPLATE,
        type: 'movie',
        tmdbId: 0,
        shape: 'poster',
      }),
    ).toBeNull();
  });
});
