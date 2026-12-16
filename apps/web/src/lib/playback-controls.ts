export function formatClock(value: number) {
  if (!Number.isFinite(value) || value < 0) {
    return "00:00:00";
  }
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function resolvePlaybackDuration(
  elementDuration: number | null | undefined,
  probedDuration: number | null | undefined,
): number | null {
  const element = positiveDuration(elementDuration);
  const probed = positiveDuration(probedDuration);
  if (probed && element && probed >= 30 && element < probed * 0.85) {
    return probed;
  }
  return element ?? probed;
}

function positiveDuration(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0.5 ? value : null;
}

export function clampSeek(time: number, duration: number) {
  const next = Number.isFinite(time) ? time : 0;
  if (!Number.isFinite(duration) || duration <= 0) {
    return Math.max(0, next);
  }
  return Math.min(Math.max(0, next), duration);
}

export function languageLabel(language: string | null | undefined) {
  const value = (language ?? "").trim().toLowerCase().replaceAll("_", "-");
  if (!value || value === "und" || value === "unknown") {
    return "Áudio original";
  }
  if (value === "pt-br" || value === "por-br" || value === "pob" || value === "pb") {
    return "Português (Brasil)";
  }
  if (value === "pt-pt" || value === "por-pt") {
    return "Português (Portugal)";
  }
  if (value === "pt" || value === "por" || value === "portuguese") {
    return "Português";
  }
  if (value === "en" || value === "eng" || value.startsWith("en-")) {
    return "Inglês";
  }
  if (value === "es" || value === "spa" || value.startsWith("es-")) {
    return "Espanhol";
  }
  if (value === "fr" || value === "fra" || value === "fre") {
    return "Francês";
  }
  if (value === "ja" || value === "jpn") {
    return "Japonês";
  }
  if (value === "ko" || value === "kor") {
    return "Coreano";
  }
  return language?.trim() || "Áudio original";
}

export function mediaTrackLabel(
  language: string | null | undefined,
  codec?: string | null,
  channels?: number | null,
) {
  const parts = [languageLabel(language)];
  const codecText = codecLabel(codec);
  if (codecText) {
    parts.push(codecText);
  }
  if (typeof channels === "number" && channels > 0) {
    parts.push(`${channels} canais`);
  }
  return parts.join(" · ");
}

function codecLabel(codec?: string | null) {
  const name = codec?.trim().toLowerCase();
  if (!name) {
    return null;
  }
  const labels: Record<string, string> = {
    aac: "AAC",
    mp3: "MP3",
    ac3: "AC-3",
    eac3: "E-AC-3",
    dts: "DTS",
    truehd: "TrueHD",
    opus: "Opus",
    flac: "FLAC",
    vorbis: "Vorbis",
    subrip: "SRT",
    srt: "SRT",
    ass: "ASS",
    ssa: "SSA",
    webvtt: "WebVTT",
    mov_text: "MOV",
  };
  return labels[name] ?? name.toUpperCase();
}

export function languageChip(language: string | null | undefined) {
  const label = languageLabel(language);
  if (label === "Português (Brasil)") {
    return "PT-BR";
  }
  if (label === "Português (Portugal)") {
    return "PT-PT";
  }
  if (label === "Português") {
    return "PT";
  }
  if (label === "Inglês") {
    return "EN";
  }
  if (label === "Espanhol") {
    return "ES";
  }
  if (label === "Áudio original") {
    return "Áudio";
  }
  return label.slice(0, 8);
}

export function classifyResolution(
  width: number | null | undefined,
  height: number | null | undefined,
) {
  const horizontal = positive(width);
  const vertical = positive(height);
  if (!horizontal && !vertical) {
    return null;
  }
  const longSide = Math.max(horizontal ?? 0, vertical ?? 0);
  const shortSide = horizontal && vertical ? Math.min(horizontal, vertical) : longSide;
  if (longSide >= 3800 || shortSide >= 2000) {
    return "2160p";
  }
  if (longSide >= 2500 || shortSide >= 1400) {
    return "1440p";
  }
  if (longSide >= 1900 || shortSide >= 1000) {
    return "1080p";
  }
  if (longSide >= 1270 || shortSide >= 700) {
    return "720p";
  }
  if (shortSide >= 450 || longSide >= 640) {
    return "480p";
  }
  if (shortSide >= 120) {
    return `${Math.round(shortSide)}p`;
  }
  return null;
}

export function qualityLabel(height: number | null | undefined) {
  return classifyResolution(null, height);
}

function positive(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
