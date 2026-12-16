import { buildHlsArgs, hlsSessionMatchesStart, isSafeHlsAsset, rewritePlaylist } from './ffmpeg-args.js';

describe('ffmpeg args', () => {
  it('não usa shell e copia vídeo ao transcodificar áudio', () => {
    const args = buildHlsArgs('C:\\midia\\filme.mkv', 'C:\\tmp\\s1', {
      strategy: 'transcode-audio',
      videoIndex: 0,
      audioIndex: 1,
      subtitleIndex: 3,
      subtitleLanguage: 'por',
      videoCodec: 'h264',
      audioCodec: 'eac3',
      container: 'matroska,webm',
    });
    expect(args[args.indexOf('-i') + 1]).toBe('C:\\midia\\filme.mkv');
    expect(args).toContain('copy');
    expect(args).toContain('aac');
    expect(args).toContain('make_zero');
    expect(args).toContain('h264_mp4toannexb');
    expect(args.join(' ')).not.toContain('&&');
    expect(args).not.toContain('-ss');
  });

  it('seek rápido fica antes do -i; seek preciso fica depois', () => {
    const decision = {
      strategy: 'remux' as const,
      videoIndex: 0,
      audioIndex: 1,
      subtitleIndex: null,
      subtitleLanguage: null,
      videoCodec: 'h264',
      audioCodec: 'aac',
      container: 'matroska,webm',
    };
    const fast = buildHlsArgs('C:\\midia\\ep.mkv', 'C:\\tmp\\s2', decision, 1200);
    const accurate = buildHlsArgs('C:\\midia\\ep.mkv', 'C:\\tmp\\s2', decision, 1200, {
      accurateSeek: true,
    });
    const fastInput = fast.indexOf('-i');
    const fastOffset = fast.indexOf('-ss');
    const accurateInput = accurate.indexOf('-i');
    const accurateOffset = accurate.indexOf('-ss');
    expect(fastOffset).toBeGreaterThan(-1);
    expect(fastOffset).toBeLessThan(fastInput);
    expect(accurateOffset).toBeGreaterThan(accurateInput);
    expect(accurate[accurateOffset + 1]).toBe('1200.000');
    expect(hlsSessionMatchesStart(0, 1200)).toBe(false);
    expect(hlsSessionMatchesStart(1200, 1200.4)).toBe(true);
    expect(hlsSessionMatchesStart(0, 0)).toBe(true);
  });

  it('rejeita nomes de segmento arbitrários', () => {
    expect(isSafeHlsAsset('../secret')).toBe(false);
    expect(isSafeHlsAsset('seg_00001.ts')).toBe(true);
    expect(isSafeHlsAsset('index.m3u8')).toBe(true);
  });

  it('acrescenta token às URLs da playlist', () => {
    const out = rewritePlaylist('#EXTM3U\nseg_00000.m4s\n', 'abc');
    expect(out).toContain('seg_00000.m4s?token=abc');
  });

  it('adiciona flags HTTP e janela deslizante para MPEG-TS remoto', () => {
    const decision = {
      strategy: 'remux' as const,
      videoIndex: 0,
      audioIndex: 1,
      subtitleIndex: null,
      subtitleLanguage: null,
      videoCodec: 'h264',
      audioCodec: 'aac',
      container: 'mpegts',
    };
    const args = buildHlsArgs(
      'http://servidor.exemplo.com:8080/movie/u/p/12345.ts',
      '/tmp/s3',
      decision,
      0,
      { remoteHttp: true, slidingWindow: true },
    );
    expect(args).toContain('-reconnect');
    expect(args).toContain('Atomix/1.0 (+iptv-remux)');
    expect(args).toContain('delete_segments+independent_segments+temp_file');
    expect(args).not.toContain('event');
  });
});

