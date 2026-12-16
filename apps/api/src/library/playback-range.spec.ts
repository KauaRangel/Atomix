import { parseByteRange } from './playback-range.js';

describe('parseByteRange', () => {
  it('interpreta intervalo inicial', () => {
    expect(parseByteRange('bytes=0-10', 100)).toEqual({ start: 0, end: 10 });
  });

  it('completa o fim quando omitido', () => {
    expect(parseByteRange('bytes=50-', 80)).toEqual({ start: 50, end: 79 });
  });

  it('rejeita intervalo além do arquivo', () => {
    expect(parseByteRange('bytes=80-90', 80)).toBeNull();
  });
});
