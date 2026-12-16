import { describe, expect, it } from 'vitest';
import {
  derivativeCacheKey,
  negotiateImageFormat,
  normalizeImageWidth,
  shouldSkipImageOptimize,
} from './image-optimize.js';

describe('otimização de imagens', () => {
  it('encaixa a largura pedida no bucket mais próximo para cima', () => {
    expect(normalizeImageWidth(120)).toBe(185);
    expect(normalizeImageWidth(300)).toBe(342);
    expect(normalizeImageWidth(342)).toBe(342);
    expect(normalizeImageWidth(900)).toBe(1280);
    expect(normalizeImageWidth(0)).toBeNull();
    expect(normalizeImageWidth('abc')).toBeNull();
  });

  it('prioriza AVIF e WebP no Accept e respeita fm forçado', () => {
    expect(negotiateImageFormat('image/avif,image/webp,*/*', null)).toBe('avif');
    expect(negotiateImageFormat('image/webp,*/*', null)).toBe('webp');
    expect(negotiateImageFormat('*/*', null)).toBeNull();
    expect(negotiateImageFormat('image/avif', 'webp')).toBe('webp');
    expect(negotiateImageFormat(null, 'jpg')).toBe('jpeg');
  });

  it('não tenta otimizar GIF, SVG ou vídeo', () => {
    expect(shouldSkipImageOptimize('poster.gif')).toBe(true);
    expect(shouldSkipImageOptimize('logo.svg')).toBe(true);
    expect(shouldSkipImageOptimize('hero.mp4')).toBe(true);
    expect(shouldSkipImageOptimize('poster.jpg')).toBe(false);
  });

  it('muda a chave do derivado quando o original ou o pedido mudam', () => {
    const base = derivativeCacheKey('/a.jpg', 1000, 20, 342, 'webp');
    expect(derivativeCacheKey('/a.jpg', 1000, 20, 342, 'webp')).toBe(base);
    expect(derivativeCacheKey('/a.jpg', 1001, 20, 342, 'webp')).not.toBe(base);
    expect(derivativeCacheKey('/a.jpg', 1000, 20, 780, 'webp')).not.toBe(base);
    expect(derivativeCacheKey('/a.jpg', 1000, 20, 342, 'avif')).not.toBe(base);
  });
});
