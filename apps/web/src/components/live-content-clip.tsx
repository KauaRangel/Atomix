"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  playbackHlsUrl,
  playbackIptvUrl,
  playbackPlanUrl,
  playbackUrl,
  type PlaybackPlan,
} from "@/lib/catalog";
import { authHeaders } from "@/lib/auth-session";

type HlsLike = {
  loadSource: (url: string) => void;
  attachMedia: (media: HTMLMediaElement) => void;
  destroy: () => void;
  on: (event: string, handler: (...args: unknown[]) => void) => void;
};

type AudioHandle = {
  setMuted: (muted: boolean) => boolean;
  setPaused: (paused: boolean) => void;
};

/**
 * Mesma ideia do trecho local (ffmpeg): entra um pouco depois da abertura,
 * não no segundo 0. Sem duração conhecida, usa ~90s (logos/créditos).
 */
export function liveClipStartSeconds(
  durationSeconds: number | null | undefined,
  windowSeconds: number,
) {
  const span = Math.min(180, Math.max(8, Math.round(windowSeconds)));
  if (
    durationSeconds != null &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > span + 20
  ) {
    const preferred = Math.min(180, Math.max(45, Math.round(durationSeconds * 0.12)));
    return Math.min(preferred, Math.max(0, Math.floor(durationSeconds - span - 5)));
  }
  return 90;
}

/**
 * Trecho do conteúdo de verdade: usa o mesmo plano do Assistir
 * (progressive direto ou HLS via hls.js + proxy), sem encode ffmpeg.
 */
export function LiveContentClip({
  itemId,
  seconds,
  volume,
  startWithSound,
  className,
  videoRef,
  audioRef,
  preferSoundRef,
  onMutedChange,
  onPlayingChange,
  onFrameReady,
  onError,
  onFinished,
  loop = false,
  paused = false,
}: {
  itemId: string;
  seconds: number;
  volume: number;
  startWithSound: boolean;
  className?: string;
  videoRef?: RefObject<HTMLVideoElement | null>;
  audioRef?: RefObject<AudioHandle | null>;
  preferSoundRef?: RefObject<boolean>;
  onMutedChange?: (muted: boolean) => void;
  onPlayingChange?: (playing: boolean) => void;
  onFrameReady?: () => void;
  onError?: () => void;
  onFinished?: () => void;
  loop?: boolean;
  paused?: boolean;
}) {
  const localRef = useRef<HTMLVideoElement>(null);
  const activeRef = useRef(true);
  const hlsRef = useRef<HlsLike | null>(null);
  const errorSent = useRef(false);
  const seekAtRef = useRef(90);
  const onErrorRef = useRef(onError);
  const onFinishedRef = useRef(onFinished);
  const onFrameReadyRef = useRef(onFrameReady);
  const onMutedChangeRef = useRef(onMutedChange);
  const onPlayingChangeRef = useRef(onPlayingChange);
  onErrorRef.current = onError;
  onFinishedRef.current = onFinished;
  onFrameReadyRef.current = onFrameReady;
  onMutedChangeRef.current = onMutedChange;
  onPlayingChangeRef.current = onPlayingChange;

  useEffect(() => {
    activeRef.current = true;
    errorSent.current = false;
    seekAtRef.current = liveClipStartSeconds(null, seconds);
    const video = localRef.current;
    let onMeta: (() => void) | null = null;
    let revealFallback: number | null = null;

    const armRevealFallback = () => {
      if (revealFallback != null) {
        return;
      }
      // Se o seek falhar no HLS, revela mesmo assim após um instante.
      revealFallback = window.setTimeout(() => {
        if (activeRef.current) {
          onFrameReadyRef.current?.();
        }
      }, 4_000);
    };
    if (videoRef) {
      videoRef.current = video;
    }
    if (!video) {
      return;
    }

    if (audioRef) {
      audioRef.current = {
        setMuted: (next) => {
          video.muted = next;
          if (!next) {
            video.volume = Math.min(1, Math.max(0, volume / 100));
          }
          onMutedChangeRef.current?.(video.muted);
          return video.muted;
        },
        setPaused: (nextPaused) => {
          if (nextPaused) {
            video.pause();
            return;
          }
          void video.play().catch(() => undefined);
        },
      };
    }

    const controller = new AbortController();
    const finishTimer = window.setTimeout(() => {
      if (!activeRef.current) {
        return;
      }
      onFinishedRef.current?.();
    }, Math.max(1, seconds) * 1000);

    const fail = () => {
      if (!activeRef.current || errorSent.current) {
        return;
      }
      errorSent.current = true;
      onErrorRef.current?.();
    };

    const wantSound = () =>
      preferSoundRef ? preferSoundRef.current : startWithSound;

    const seekIntoContent = (media: HTMLVideoElement, at: number) => {
      if (at <= 1) {
        return;
      }
      try {
        media.currentTime = at;
      } catch {
        /* alguns HLS só aceitam seek após buffer */
      }
    };

    const start = async () => {
      try {
        // Primeiro plano sem seek: lê duração se o addon informar.
        const probeResponse = await fetch(playbackPlanUrl(itemId), {
          headers: authHeaders(),
          signal: controller.signal,
        });
        const plan = (await probeResponse.json().catch(() => null)) as
          | PlaybackPlan
          | { message?: string }
          | null;
        if (!activeRef.current || controller.signal.aborted) {
          return;
        }
        if (!probeResponse.ok || !plan || !("mode" in plan)) {
          fail();
          return;
        }

        const seekAt = liveClipStartSeconds(plan.durationSeconds, seconds);
        seekAtRef.current = seekAt;
        const isRemoteHls = plan.mode === "remote-hls" && plan.streamUrl;
        const isLocalHls = plan.mode === "hls" && plan.sessionId;

        if (isRemoteHls || isLocalHls) {
          const url = isRemoteHls
            ? playbackIptvUrl(plan.streamUrl!)
            : playbackHlsUrl(plan.sessionId!);
          const HlsLib = (await import("hls.js")).default;
          if (!activeRef.current || controller.signal.aborted) {
            return;
          }
          if (HlsLib.isSupported()) {
            const instance = new HlsLib({
              enableWorker: true,
              // Hero: prioriza fluidez da página (rolagem) sobre resolução máxima.
              capLevelToPlayerSize: true,
              maxMaxBufferLength: 18,
              maxBufferLength: 12,
              startLevel: -1,
              startPosition: seekAt > 1 ? seekAt : -1,
            }) as unknown as HlsLike & {
              autoLevelCapping: number;
              levels?: Array<{ height?: number }>;
            };
            hlsRef.current = instance;
            instance.loadSource(url);
            instance.attachMedia(video);
            instance.on(HlsLib.Events.MANIFEST_PARSED, () => {
              if (!activeRef.current) {
                return;
              }
              // Teto ~720p no banner — decode 1080p+ compete com a rolagem.
              const levels = instance.levels ?? [];
              let cap = -1;
              for (let i = 0; i < levels.length; i += 1) {
                if ((levels[i]?.height ?? 0) <= 720) {
                  cap = i;
                }
              }
              if (cap >= 0) {
                instance.autoLevelCapping = cap;
              }
              seekIntoContent(video, seekAt);
              void playClip(video, wantSound(), volume).then((ok) => {
                if (!ok) {
                  fail();
                  return;
                }
                // Reforça o ponto do trecho se o player ainda estiver no início.
                if (seekAt > 1 && video.currentTime < 1) {
                  seekIntoContent(video, seekAt);
                }
                armRevealFallback();
                onMutedChangeRef.current?.(video.muted);
                onPlayingChangeRef.current?.(true);
              });
            });
            instance.on(HlsLib.Events.ERROR, (_event, data) => {
              const fatal = Boolean(
                data && typeof data === "object" && "fatal" in data
                  ? (data as { fatal?: boolean }).fatal
                  : false,
              );
              if (fatal) {
                fail();
              }
            });
            return;
          }
          video.src = url;
        } else if (plan.mode === "remote-direct" && plan.streamUrl) {
          video.src = playbackIptvUrl(plan.streamUrl);
        } else {
          video.src = playbackUrl(itemId);
        }

        onMeta = () => seekIntoContent(video, seekAt);
        video.addEventListener("loadedmetadata", onMeta, { once: true });
        void playClip(video, wantSound(), volume).then((ok) => {
          if (!ok) {
            fail();
            return;
          }
          if (seekAt > 1 && video.currentTime < 1) {
            seekIntoContent(video, seekAt);
          }
          armRevealFallback();
          onMutedChangeRef.current?.(video.muted);
          onPlayingChangeRef.current?.(true);
        });
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        void error;
        fail();
      }
    };

    void start();

    return () => {
      activeRef.current = false;
      controller.abort();
      window.clearTimeout(finishTimer);
      if (revealFallback != null) {
        window.clearTimeout(revealFallback);
      }
      if (onMeta) {
        video.removeEventListener("loadedmetadata", onMeta);
      }
      hlsRef.current?.destroy();
      hlsRef.current = null;
      if (audioRef && audioRef.current) {
        audioRef.current = null;
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (videoRef && videoRef.current === video) {
        videoRef.current = null;
      }
    };
  }, [itemId, seconds, startWithSound, volume, videoRef, audioRef, preferSoundRef]);

  // Mantém handlers de frame estáveis sem reiniciar o stream.
  useEffect(() => {
    onFrameReadyRef.current = onFrameReady;
  }, [onFrameReady]);

  useEffect(() => {
    const video = localRef.current;
    if (!video) {
      return;
    }
    if (paused) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  }, [paused]);

  return (
    <video
      ref={localRef}
      className={className}
      autoPlay
      muted
      loop={loop}
      playsInline
      controls={false}
      onPlaying={(event) => {
        // Só revela o vídeo depois do seek (evita flash da abertura).
        const min = Math.max(1, seekAtRef.current - 2);
        if (event.currentTarget.currentTime >= min) {
          onFrameReadyRef.current?.();
        }
      }}
      onTimeUpdate={(event) => {
        const min = Math.max(1, seekAtRef.current - 2);
        if (event.currentTarget.currentTime >= min) {
          onFrameReadyRef.current?.();
        }
      }}
      onError={() => {
        if (!activeRef.current || errorSent.current) {
          return;
        }
        errorSent.current = true;
        onError?.();
      }}
    />
  );
}

/** Addon / IPTV: trecho ao vivo. Local: preview MP4 costuma ser melhor. */
export function prefersLiveContentClip(itemId: string) {
  return itemId.startsWith("addon:") || itemId.startsWith("iptv:");
}

async function playClip(
  video: HTMLVideoElement,
  startWithSound: boolean,
  volume: number,
) {
  video.muted = true;
  try {
    await video.play();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return true;
    }
    return false;
  }
  if (startWithSound) {
    video.muted = false;
    video.volume = Math.min(1, Math.max(0, volume / 100));
  }
  return true;
}
