import { chooseMediaDuration, decidePlayback, parseProbePayload } from './media-probe.js';

describe('decidePlayback', () => {
  it('reproduz MP4 H.264 + AAC diretamente', () => {
    const decision = decidePlayback(
      parseProbePayload({
        format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '69' },
        streams: [
          {
            index: 0,
            codec_type: 'video',
            codec_name: 'h264',
            pix_fmt: 'yuv420p',
            disposition: { default: 1 },
          },
          {
            index: 1,
            codec_type: 'audio',
            codec_name: 'aac',
            channels: 2,
            disposition: { default: 1 },
          },
        ],
      }),
    );
    expect(decision?.strategy).toBe('direct');
  });

  it('remultiplexa MKV com H.264 e AAC', () => {
    const decision = decidePlayback(
      parseProbePayload({
        format: { format_name: 'matroska,webm', duration: '100' },
        streams: [
          { index: 0, codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' },
          { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2 },
        ],
      }),
    );
    expect(decision?.strategy).toBe('remux');
  });

  it('transcodifica só o áudio E-AC3 e prioriza português', () => {
    const decision = decidePlayback(
      parseProbePayload({
        format: { format_name: 'matroska,webm', duration: '8157' },
        streams: [
          { index: 0, codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' },
          {
            index: 1,
            codec_type: 'audio',
            codec_name: 'eac3',
            channels: 6,
            tags: { language: 'por' },
            disposition: { default: 1 },
          },
          {
            index: 2,
            codec_type: 'audio',
            codec_name: 'eac3',
            channels: 6,
            tags: { language: 'eng' },
          },
          {
            index: 3,
            codec_type: 'subtitle',
            codec_name: 'subrip',
            tags: { language: 'por' },
            disposition: { default: 1 },
          },
        ],
      }),
    );
    expect(decision).toMatchObject({
      strategy: 'transcode-audio',
      audioIndex: 1,
      subtitleIndex: 3,
    });
  });

  it('transcodifica vídeo HEVC', () => {
    const decision = decidePlayback(
      parseProbePayload({
        format: { format_name: 'matroska,webm' },
        streams: [
          { index: 0, codec_type: 'video', codec_name: 'hevc', pix_fmt: 'yuv420p' },
          { index: 1, codec_type: 'audio', codec_name: 'aac' },
        ],
      }),
    );
    expect(decision?.strategy).toBe('transcode');
  });
});

describe('chooseMediaDuration', () => {
  it('prefere a duração da faixa quando o contêiner informa poucos segundos', () => {
    expect(
      chooseMediaDuration(8, [
        { codecType: 'video', duration: 8157 },
        { codecType: 'audio', duration: 8150 },
      ]),
    ).toBe(8157);
  });

  it('mantém a duração do contêiner quando ela concorda com as faixas', () => {
    expect(
      parseProbePayload({
        format: { format_name: 'matroska,webm', duration: '8157.6' },
        streams: [
          { codec_type: 'video', codec_name: 'h264' },
          { codec_type: 'audio', codec_name: 'eac3', duration: '8157.6' },
        ],
      }).durationSeconds,
    ).toBe(8157.6);
  });

  it('ignora duração ausente ou zero', () => {
    expect(chooseMediaDuration(null, [{ codecType: 'video', duration: Number.NaN }])).toBeNull();
    expect(chooseMediaDuration(0, [{ codecType: 'audio', duration: 0 }])).toBeNull();
  });
});
