import {
  embeddedSubtitles,
  externalSubtitles,
  preferredSubtitleId,
  subtitleFileName,
} from './playback-tracks.js';

describe('playback-tracks', () => {
  it('lista legendas de texto e marca imagem como não suportada', () => {
    const tracks = embeddedSubtitles([
      { index: 2, codecType: 'subtitle', codecName: 'subrip', language: 'por' },
      { index: 3, codecType: 'subtitle', codecName: 'hdmv_pgs_subtitle', language: 'eng' },
      { index: 4, codecType: 'audio', codecName: 'aac', language: 'por' },
    ]);
    expect(tracks.map((track) => track.id)).toEqual(['e2', 'e3']);
    expect(tracks[0]?.supported).toBe(true);
    expect(tracks[1]?.supported).toBe(false);
  });

  it('inclui srt externo e prefere português', () => {
    const tracks = [
      ...embeddedSubtitles([
        { index: 5, codecType: 'subtitle', codecName: 'subrip', language: 'eng' },
      ]),
      ...externalSubtitles([
        { fileName: 'filme.pt-BR.srt', codec: 'SRT', language: 'pt-BR' },
      ]),
    ];
    expect(tracks[1]?.source).toBe('external');
    expect(tracks[1]?.supported).toBe(true);
    expect(preferredSubtitleId(tracks)).toBe('x0');
    expect(subtitleFileName('e5')).toBe('sub_e5.vtt');
    expect(subtitleFileName('../x')).toBeNull();
  });
});
