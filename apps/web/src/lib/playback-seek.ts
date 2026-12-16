export const HLS_SEEK_MARGIN_SECONDS = 8;

export type PlaybackSeek =
  | { kind: "media"; timelineSeconds: number }
  | { kind: "restart"; startSeconds: number };

export function choosePlaybackSeek(input: {
  mode: string;
  absoluteSeconds: number;
  startSeconds: number;
  seekableEnd: number;
}): PlaybackSeek {
  const absolute = Math.max(0, input.absoluteSeconds);
  if (input.mode !== "hls" && input.mode !== "remote-hls") {
    return { kind: "media", timelineSeconds: absolute };
  }
  const start = Math.max(0, input.startSeconds);
  // Retroceder para antes do início desta sessão HLS: o trecho atual
  // não tem esse tempo (virava seek em t=0 e a confirmação falhava).
  if (absolute + 0.5 < start) {
    return { kind: "restart", startSeconds: absolute };
  }
  const timeline = Math.max(0, absolute - start);
  const edge = Number.isFinite(input.seekableEnd) ? Math.max(0, input.seekableEnd) : 0;
  if (timeline <= edge + HLS_SEEK_MARGIN_SECONDS) {
    return { kind: "media", timelineSeconds: timeline };
  }
  return { kind: "restart", startSeconds: absolute };
}

export function canApplyDirectResume(input: {
  mode: string;
  currentTime: number;
  startSeconds: number;
  tries: number;
  duration: number;
  userSeekPending: boolean;
}) {
  // direct = arquivo local; remote-direct = stream HTTP de addon/IPTV.
  if (input.userSeekPending || (input.mode !== "direct" && input.mode !== "remote-direct")) {
    return false;
  }
  if (input.startSeconds <= 1 || input.tries >= 3 || input.currentTime > 1) {
    return false;
  }
  // Sem duração conhecida ainda: no remoto espera o metadata/canplay; no local pode tentar.
  if (
    input.mode === "remote-direct" &&
    !(Number.isFinite(input.duration) && input.duration > 1)
  ) {
    return false;
  }
  if (Number.isFinite(input.duration) && input.duration > 0 && input.startSeconds >= input.duration - 1) {
    return false;
  }
  return true;
}

export function directResumeTarget(startSeconds: number, duration: number) {
  if (Number.isFinite(duration) && duration > startSeconds) {
    return Math.max(0, Math.min(startSeconds, duration - 1));
  }
  return Math.max(0, startSeconds);
}

export function playbackPositionsMatch(actual: number, requested: number) {
  return Math.abs(actual - requested) <= 2.5;
}
