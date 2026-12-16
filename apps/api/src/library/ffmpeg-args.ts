import path from 'node:path';
import type { PlaybackDecision } from './media-probe.js';

export function buildHlsArgs(
  inputPath: string,
  outputDir: string,
  decision: PlaybackDecision,
  startSeconds = 0,
  options: {
    remoteHttp?: boolean;
    slidingWindow?: boolean;
    /** -ss depois do -i: mais lento, mas estável em remux Matroska. */
    accurateSeek?: boolean;
  } = {},
) {
  const playlist = path.join(outputDir, 'index.m3u8');
  const segment = path.join(outputDir, 'seg_%05d.ts');
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  const remoteHttp =
    options.remoteHttp === true ||
    options.slidingWindow === true ||
    /^https?:\/\//i.test(inputPath);
  if (remoteHttp) {
    // Entrada HTTP (MPEG-TS / IPTV): timeout e reconexão.
    args.push(
      '-rw_timeout',
      '15000000',
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '2',
      '-user_agent',
      'Atomix/1.0 (+iptv-remux)',
    );
  }
  /*
   * Padrão: -ss antes do -i (rápido).
   * accurateSeek: -ss depois do -i — necessário quando o remux Matroska
   * quebra com FFmpeg 255 em vários pontos da timeline.
   */
  const seekBeforeInput = options.accurateSeek !== true;
  if (startSeconds > 0.5 && seekBeforeInput) {
    args.push('-ss', startSeconds.toFixed(3));
  }
  args.push(
    '-fflags',
    '+genpts+discardcorrupt',
    '-i',
    inputPath,
  );
  if (startSeconds > 0.5 && !seekBeforeInput) {
    args.push('-ss', startSeconds.toFixed(3));
  }
  args.push(
    '-map',
    `0:${decision.videoIndex}`,
  );
  if (decision.audioIndex != null) {
    args.push('-map', `0:${decision.audioIndex}`);
  }
  if (decision.strategy === 'remux') {
    args.push('-c:v', 'copy', '-c:a', 'copy');
  } else if (decision.strategy === 'transcode-audio') {
    args.push(
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '192k',
      '-max_muxing_queue_size',
      '1024',
    );
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-b:a',
      '192k',
    );
  }
  if (decision.strategy !== 'transcode') {
    if (decision.videoCodec === 'h264' || decision.videoCodec === 'avc1') {
      args.push('-bsf:v', 'h264_mp4toannexb');
    } else if (decision.videoCodec === 'hevc' || decision.videoCodec === 'h265') {
      args.push('-bsf:v', 'hevc_mp4toannexb');
    }
  }
  args.push(
    '-avoid_negative_ts',
    'make_zero',
    '-muxpreload',
    '0',
    '-muxdelay',
    '0',
    '-f',
    'hls',
    '-hls_time',
    '4',
  );
  if (options.slidingWindow) {
    args.push(
      '-hls_list_size',
      '8',
      '-hls_flags',
      'delete_segments+independent_segments+temp_file',
    );
  } else {
    args.push(
      '-hls_list_size',
      '0',
      '-hls_playlist_type',
      'event',
      '-hls_flags',
      'independent_segments+temp_file',
    );
  }
  args.push('-hls_segment_filename', segment, playlist);
  return args;
}

export function buildSubtitleArgs(
  inputPath: string,
  outputFile: string,
  subtitleIndex: number,
) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-i',
    inputPath,
    '-map',
    `0:${subtitleIndex}`,
    '-c:s',
    'webvtt',
    outputFile,
  ];
}

export function rewritePlaylist(content: string, token: string) {
  if (!token) {
    return content;
  }
  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return line;
      }
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => {
          if (uri.includes('token=')) {
            return `URI="${uri}"`;
          }
          const join = uri.includes('?') ? '&' : '?';
          return `URI="${uri}${join}token=${encodeURIComponent(token)}"`;
        });
      }
      const join = trimmed.includes('?') ? '&' : '?';
      return `${trimmed}${join}token=${encodeURIComponent(token)}`;
    })
    .join('\n');
}

export function buildExternalSubtitleArgs(inputPath: string, outputFile: string) {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-nostdin',
    '-y',
    '-i',
    inputPath,
    '-c:s',
    'webvtt',
    outputFile,
  ];
}

export function hlsSessionMatchesStart(existingStart: number, requestedStart: number) {
  return Math.abs(existingStart - requestedStart) < 1;
}

export function isSafeHlsAsset(name: string) {
  return /^(index\.m3u8|init\.mp4|subs\.vtt|sub_[a-z0-9]+\.vtt|seg_\d+\.(m4s|ts))$/i.test(
    name,
  );
}
