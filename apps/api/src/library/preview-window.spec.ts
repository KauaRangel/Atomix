import { clipStartSeconds } from './preview-window.js';

describe('trecho de destaque', () => {
  it('não começa no início quando o arquivo é longo', () => {
    const window = clipStartSeconds(7200, 25);
    expect(window.start).toBeGreaterThanOrEqual(45);
    expect(window.start + window.span).toBeLessThan(7200);
  });

  it('usa o arquivo inteiro quando ele é mais curto que a janela', () => {
    expect(clipStartSeconds(12, 25)).toEqual({ start: 0, span: 12 });
  });

  it('começa no início quando a duração ainda não foi lida (remoto/addon)', () => {
    expect(clipStartSeconds(null, 25).start).toBe(0);
  });
});
