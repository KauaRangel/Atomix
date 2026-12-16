import { playbackItemId } from './playback-id.js';

describe('playbackItemId', () => {
  it('recupera identificadores com pastas a partir do caminho', () => {
    expect(
      playbackItemId('/playback/lib-1:Acao/O Filme.mp4'),
    ).toBe('lib-1:Acao/O Filme.mp4');
  });

  it('usa o query item quando o caminho veio codificado', () => {
    expect(
      playbackItemId(
        '/playback/lib-1%3AAcao%2FO%20Filme.mp4',
        'lib-1:Acao',
        'lib-1:Acao/O Filme.mp4',
      ),
    ).toBe('lib-1:Acao/O Filme.mp4');
  });
});
