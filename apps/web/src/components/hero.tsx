"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { PlayIcon, SpeakerIcon, SpeakerMutedIcon } from "@/components/icons";
import Link from "next/link";
import type { CatalogArea, HeroPlaylist, HeroPlaylistItem } from "@/lib/catalog";
import { usePlayback, WatchButton } from "@/components/playback-provider";
import { titleHref, previewClipUrl } from "@/lib/catalog";
import { mediaSrc } from "@/lib/http";
import { publishHeroArt } from "@/components/page-acrylic-backdrop";
import {
  LiveContentClip,
  prefersLiveContentClip,
} from "@/components/live-content-clip";
import { useHeroAmbilight } from "@/lib/hero-ambilight";
import { loadYouTubeApi, type YoutubePlayer } from "@/lib/youtube-api";
import { bestYouTubeQuality, placeYouTubeFrame } from "@/lib/youtube-quality";
import { useCatalog } from "@/lib/use-catalog";
import { HeroSkeleton } from "@/components/catalog-skeleton";
import { CertificationBadge } from "@/components/certification-badge";

type HeroProps = {
  area?: CatalogArea;
  sectionId?: string;
  headingLevel?: 1 | 2;
  /** Playlist pronta (ex.: hero de uma coleção). Pula o fetch por área. */
  playlist?: HeroPlaylist | null;
};

function heroPercent(value: number) {
  if (!Number.isFinite(value)) {
    return 35;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

function heroUnitVolume(value: number) {
  return heroPercent(value) / 100;
}

type AudioHandle = {
  setMuted: (muted: boolean) => boolean;
  setPaused: (paused: boolean) => void;
};

export function Hero({
  area = "home",
  sectionId,
  headingLevel = 1,
  playlist: playlistProp = null,
}: HeroProps) {
  const path = sectionId
    ? `/hero/playlist?section=${encodeURIComponent(sectionId)}`
    : `/hero/playlist?area=${area}`;
  const remote = useCatalog<HeroPlaylist>(playlistProp ? null : path);
  const status = playlistProp ? "ok" : remote.status;
  const data = playlistProp ?? remote.data;
  const items = data?.items ?? [];

  if (status === "loading") {
    return <HeroSkeleton />;
  }

  if (status === "error" || data?.enabled === false) {
    return null;
  }

  if (items.length === 0) {
    if (playlistProp) {
      return null;
    }
    return (
      <section className="hero-banner hero-banner-empty" aria-label="Destaque">
        <p>
          {data?.playbackMode === "clip"
            ? "Nenhum trecho disponível na sua biblioteca agora."
            : "Nenhum trailer disponível na sua biblioteca agora."}
        </p>
      </section>
    );
  }

  return (
    <HeroPlayer
      key={data?.audioEnabled === false ? "silent" : "sound"}
      items={items}
      playSeconds={data?.playSeconds ?? 25}
      clipSeconds={data?.clipSeconds ?? 15}
      gapSeconds={data?.gapSeconds ?? 4}
      volume={data?.volume ?? 35}
      startWithSound={data?.audioEnabled !== false}
      playbackMode={data?.playbackMode === "clip" ? "clip" : "trailer"}
      headingLevel={headingLevel}
    />
  );
}

function HeroPlayer({
  items,
  playSeconds,
  clipSeconds,
  gapSeconds,
  volume,
  startWithSound,
  playbackMode,
  headingLevel,
}: {
  items: HeroPlaylist["items"];
  playSeconds: number;
  clipSeconds: number;
  gapSeconds: number;
  volume: number;
  startWithSound: boolean;
  playbackMode: "clip" | "trailer";
  headingLevel: 1 | 2;
}) {
  const [index, setIndex] = useState(0);
  const [betweenTrailers, setBetweenTrailers] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [muted, setMuted] = useState(!startWithSound);
  const preferSoundRef = useRef(startWithSound);
  const offScreenRef = useRef(false);
  const [offScreen, setOffScreen] = useState(false);
  const audioRef = useRef<AudioHandle | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const item = items[index];
  const itemId = item ? `${item.type}-${item.tmdbId}` : null;
  const playing = Boolean(itemId) && playingId === itemId && !betweenTrailers && !offScreen;
  const [reduceMotion, setReduceMotion] = useState(false);
  const [failedId, setFailedId] = useState<string | null>(null);
  const clipFailed = failedId === itemId;
  const artSrc = item?.backdropUrl
    ? (mediaSrc(item.backdropUrl, "hero") ?? item.backdropUrl)
    : null;

  useHeroAmbilight({
    enabled: !reduceMotion && !offScreen,
    stageRef,
    videoRef,
    imageUrl: artSrc,
  });

  // Só a arte estática da Hero (antes do trailer). Não seguir o vídeo.
  useEffect(() => {
    publishHeroArt(artSrc);
    return () => publishHeroArt(null);
  }, [artSrc]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduceMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  // Fora da tela: pausa (+ mute) e congela a playlist. Voltar: retoma.
  // Histerese: sai com < 25%, volta com >= 40% — evita flicker no limiar.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || reduceMotion) {
      return;
    }

    const applyVisibility = (visible: boolean) => {
      if (!visible) {
        if (offScreenRef.current) {
          return;
        }
        offScreenRef.current = true;
        setOffScreen(true);
        return;
      }
      if (!offScreenRef.current) {
        return;
      }
      offScreenRef.current = false;
      setOffScreen(false);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        const ratio = entry?.intersectionRatio ?? 0;
        if (offScreenRef.current) {
          applyVisibility(ratio >= 0.4);
        } else {
          applyVisibility(ratio >= 0.25);
        }
      },
      { threshold: [0, 0.25, 0.4, 0.6, 1] },
    );

    observer.observe(stage);
    return () => observer.disconnect();
  }, [reduceMotion, itemId]);

  // Pause/play reativo ao sair/voltar. Retries: o player pode bindar o audioRef depois.
  const wasOffScreenRef = useRef(false);
  useEffect(() => {
    const pauseNow = () => {
      audioRef.current?.setPaused(true);
      audioRef.current?.setMuted(true);
    };
    const resumeNow = () => {
      const handle = audioRef.current;
      handle?.setPaused(false);
      if (preferSoundRef.current) {
        const actual = handle?.setMuted(false) ?? true;
        setMuted(actual);
      } else {
        handle?.setMuted(true);
        setMuted(true);
      }
    };

    if (offScreen) {
      wasOffScreenRef.current = true;
      pauseNow();
      setMuted(true);
      const t0 = window.setTimeout(pauseNow, 0);
      const t1 = window.setTimeout(pauseNow, 120);
      return () => {
        window.clearTimeout(t0);
        window.clearTimeout(t1);
      };
    }

    // Só retoma depois de ter saído — evita re-play a cada troca de playingId.
    if (!wasOffScreenRef.current) {
      return;
    }
    wasOffScreenRef.current = false;
    resumeNow();
    const t0 = window.setTimeout(resumeNow, 0);
    const t1 = window.setTimeout(resumeNow, 120);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
    };
  }, [offScreen, playingId, itemId]);

  useEffect(() => {
    if (!item || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    // Fora da tela: não avança para o próximo destaque nem reinicia o clipe.
    if (offScreen) {
      return;
    }

    const holdSeconds = playbackMode === "clip" ? clipSeconds : playSeconds;
    const playMs = holdSeconds * 1000;
    const gapMs = gapSeconds * 1000;
    const playTimer = window.setTimeout(() => {
      setBetweenTrailers(true);
    }, playMs);
    const nextTimer = window.setTimeout(() => {
      setBetweenTrailers(false);
      setIndex((current) => (current + 1) % items.length);
    }, playMs + gapMs);

    return () => {
      window.clearTimeout(playTimer);
      window.clearTimeout(nextTimer);
    };
  }, [item, items.length, playSeconds, clipSeconds, playbackMode, gapSeconds, offScreen]);

  function toggleSound() {
    setMuted((current) => {
      const nextMuted = !current;
      preferSoundRef.current = !nextMuted;
      // Fora da tela: só guarda a preferência (som real volta ao reaparecer a Hero).
      if (offScreenRef.current) {
        return nextMuted;
      }
      const actual = audioRef.current?.setMuted(nextMuted) ?? nextMuted;
      preferSoundRef.current = !actual;
      return actual;
    });
  }

  if (!item || !itemId) {
    return null;
  }

  const metaParts = heroMeta(item);

  return (
    <div className="hero-stage" ref={stageRef}>
      <div className="hero-ambilight" aria-hidden="true" />
      <section
        className={`hero-banner${playing ? " is-playing" : ""}`}
        aria-label={`Destaque: ${item.title}`}
      >
        {artSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="hero-image"
            src={artSrc}
            alt=""
            onLoad={() => publishHeroArt(artSrc)}
          />
        ) : null}
        {!reduceMotion && !betweenTrailers ? (
          <HeroMedia
            item={item}
            itemId={itemId}
            volume={volume}
            playbackMode={playbackMode}
            playSeconds={playbackMode === "clip" ? clipSeconds : playSeconds}
            preferSoundRef={preferSoundRef}
            audioRef={audioRef}
            videoRef={videoRef}
            setMuted={setMuted}
            setPlayingId={setPlayingId}
            onClipError={() => setFailedId(itemId)}
          />
        ) : null}
        <div className="hero-shield" aria-hidden="true" />
        {!reduceMotion &&
        !clipFailed &&
        (playbackMode === "clip"
          ? item.playItemId
          : item.youtubeKey || item.cachedVideoUrl) ? (
          <button
            type="button"
            className="hero-sound"
            aria-label={muted ? "Ativar som" : "Desativar som"}
            aria-pressed={!muted}
            onClick={toggleSound}
          >
            {muted ? <SpeakerMutedIcon /> : <SpeakerIcon />}
          </button>
        ) : null}
        <div className="hero-content">
          {item.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="hero-logo" src={mediaSrc(item.logoUrl, "detail") ?? item.logoUrl} alt="" />
          ) : headingLevel === 1 ? (
            <h1 className="hero-title">{item.title}</h1>
          ) : (
            <h2 className="hero-title">{item.title}</h2>
          )}
          {item.logoUrl && headingLevel === 1 ? <h1 className="sr-only">{item.title}</h1> : null}
          <p className="hero-meta">
            {metaParts.map((part, index) => (
              <span key={`${part}-${index}`}>
                {index > 0 ? (
                  <span className="hero-meta-dot" aria-hidden="true">
                    •
                  </span>
                ) : null}
                {part}
              </span>
            ))}
            {item.certification ? (
              <>
                {metaParts.length > 0 ? (
                  <span className="hero-meta-dot" aria-hidden="true">
                    •
                  </span>
                ) : null}
                <CertificationBadge value={item.certification} />
              </>
            ) : null}
          </p>
          <p className="hero-actions">
            {item.playable && item.playItemId ? (
              <WatchButton
                className="button button-play"
                itemId={item.playItemId}
                title={item.title}
                meta={metaParts.join(" • ")}
              >
                <PlayIcon />
                Assistir
              </WatchButton>
            ) : null}
            <Link className="button button-info" href={titleHref(item)}>
              Mais informações
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

function HeroMedia({
  item,
  itemId,
  volume,
  playbackMode,
  playSeconds,
  preferSoundRef,
  audioRef,
  videoRef,
  setMuted,
  setPlayingId,
  onClipError,
}: {
  item: HeroPlaylistItem;
  itemId: string;
  volume: number;
  playbackMode: "clip" | "trailer";
  playSeconds: number;
  preferSoundRef: RefObject<boolean>;
  audioRef: RefObject<AudioHandle | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  setMuted: (muted: boolean) => void;
  setPlayingId: (id: string | null) => void;
  onClipError: () => void;
}) {
  const clipIds =
    item.playItemIds && item.playItemIds.length > 0
      ? item.playItemIds.filter(Boolean)
      : item.playItemId
        ? [item.playItemId]
        : [];

  if (playbackMode === "clip") {
    if (clipIds.length === 0) {
      return null;
    }
    return (
      <HeroClipPlayer
        clipIds={clipIds}
        itemId={itemId}
        playSeconds={playSeconds}
        volume={volume}
        preferSoundRef={preferSoundRef}
        audioRef={audioRef}
        videoRef={videoRef}
        setMuted={setMuted}
        setPlayingId={setPlayingId}
        onClipError={onClipError}
      />
    );
  }

  if (item.cachedVideoUrl) {
    return (
      <HtmlVideoTrailer
        src={mediaSrc(item.cachedVideoUrl) ?? item.cachedVideoUrl}
        itemId={itemId}
        volume={volume}
        preferSoundRef={preferSoundRef}
        audioRef={audioRef}
        videoRef={videoRef}
        setMuted={setMuted}
        setPlayingId={setPlayingId}
      />
    );
  }

  /* YouTube iframe não permite leitura de frames — Ambilight usa backdrop (honesto). */
  if (!item.youtubeKey) {
    return null;
  }

  return (
    <YouTubeTrailer
      videoId={item.youtubeKey}
      itemId={itemId}
      title={item.trailerName}
      volume={volume}
      preferSoundRef={preferSoundRef}
      audioRef={audioRef}
      setMuted={setMuted}
      setPlayingId={setPlayingId}
    />
  );
}

/** Tenta fontes de trecho em sequência (preview local → stream ao vivo). */
function HeroClipPlayer({
  clipIds,
  itemId,
  playSeconds,
  volume,
  preferSoundRef,
  audioRef,
  videoRef,
  setMuted,
  setPlayingId,
  onClipError,
}: {
  clipIds: string[];
  itemId: string;
  playSeconds: number;
  volume: number;
  preferSoundRef: RefObject<boolean>;
  audioRef: RefObject<AudioHandle | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  setMuted: (muted: boolean) => void;
  setPlayingId: (id: string | null) => void;
  onClipError: () => void;
}) {
  const [index, setIndex] = useState(0);
  const failed = useRef(new Set<string>());
  const activeId = clipIds[Math.min(index, clipIds.length - 1)] ?? null;
  const [phase, setPhase] = useState<"preview" | "live">(() =>
    activeId && prefersLiveContentClip(activeId) ? "live" : "preview",
  );
  const { active: featureOn } = usePlayback();

  useEffect(() => {
    setIndex(0);
    failed.current = new Set();
  }, [itemId, clipIds.join("|")]);

  useEffect(() => {
    if (!activeId) {
      return;
    }
    setPhase(prefersLiveContentClip(activeId) ? "live" : "preview");
  }, [activeId]);

  if (!activeId) {
    return null;
  }

  const goNext = () => {
    failed.current.add(activeId);
    const next = clipIds.findIndex(
      (id, position) => position > index && !failed.current.has(id),
    );
    if (next >= 0) {
      setIndex(next);
      return;
    }
    onClipError();
  };

  if (phase === "live") {
    return (
      <div className="hero-media">
        <LiveContentClip
          key={`${itemId}:live:${activeId}`}
          itemId={activeId}
          seconds={playSeconds}
          volume={volume}
          startWithSound={preferSoundRef.current}
          className="hero-fill"
          videoRef={videoRef}
          audioRef={audioRef}
          preferSoundRef={preferSoundRef}
          paused={featureOn}
          onMutedChange={setMuted}
          onPlayingChange={(playing) => setPlayingId(playing ? itemId : null)}
          onError={goNext}
        />
      </div>
    );
  }

  return (
    <HtmlVideoTrailer
      key={`${itemId}:preview:${activeId}`}
      src={previewClipUrl(activeId, playSeconds)}
      itemId={itemId}
      volume={volume}
      preferSoundRef={preferSoundRef}
      audioRef={audioRef}
      videoRef={videoRef}
      setMuted={setMuted}
      setPlayingId={setPlayingId}
      loop
      onError={() => {
        // Preview falhou: tenta o stream ao vivo da mesma fonte.
        setPhase("live");
      }}
    />
  );
}

function HtmlVideoTrailer({
  src,
  itemId,
  volume,
  preferSoundRef,
  audioRef,
  videoRef,
  setMuted,
  setPlayingId,
  loop = false,
  onError,
}: {
  src: string;
  itemId: string;
  volume: number;
  preferSoundRef: RefObject<boolean>;
  audioRef: RefObject<AudioHandle | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  setMuted: (muted: boolean) => void;
  setPlayingId: (id: string | null) => void;
  loop?: boolean;
  onError?: () => void;
}) {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const activeRef = useRef(false);
  const { active: featureOn } = usePlayback();

  useEffect(() => {
    const video = localVideoRef.current;
    videoRef.current = video;
    return () => {
      if (videoRef.current === video) {
        videoRef.current = null;
      }
    };
  }, [videoRef]);

  useEffect(() => {
    const video = localVideoRef.current;
    if (!video || !featureOn) {
      return;
    }
    video.pause();
    return () => {
      void video.play().catch(() => undefined);
    };
  }, [featureOn]);

  useEffect(() => {
    const video = localVideoRef.current;
    if (!video) {
      return;
    }
    let cancelled = false;
    activeRef.current = true;

    audioRef.current = {
      setMuted: (next) => {
        video.muted = next;
        if (!next) {
          video.volume = heroUnitVolume(volume);
        }
        return video.muted;
      },
      setPaused: (paused) => {
        if (paused) {
          video.pause();
          return;
        }
        // Ao retomar: se play() falhar (política de autoplay), tenta mudo.
        const tryPlay = async () => {
          try {
            await video.play();
          } catch {
            video.muted = true;
            setMuted(true);
            preferSoundRef.current = false;
            await video.play().catch(() => undefined);
          }
        };
        void tryPlay();
      },
    };

    /* crossOrigin só fora da origem da página (same-origin não precisa) */
    try {
      const absolute = new URL(src, window.location.origin);
      if (absolute.origin !== window.location.origin) {
        video.crossOrigin = "anonymous";
      } else {
        video.removeAttribute("crossorigin");
      }
    } catch {
      video.removeAttribute("crossorigin");
    }
    video.src = src;

    async function start(media: HTMLVideoElement) {
      media.muted = true;
      try {
        await media.play();
      } catch {
        return;
      }
      if (cancelled || !preferSoundRef.current) {
        setMuted(media.muted);
        return;
      }
      media.muted = false;
      media.volume = heroUnitVolume(volume);
      try {
        await media.play();
      } catch {
        media.muted = true;
        await media.play().catch(() => undefined);
      }
      if (!cancelled) {
        setMuted(media.muted);
      }
    }

    void start(video);

    return () => {
      cancelled = true;
      activeRef.current = false;
      audioRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [audioRef, preferSoundRef, setMuted, src, volume]);

  return (
    <div className="hero-media">
      <video
        ref={localVideoRef}
        className="hero-fill"
        autoPlay
        loop={loop}
        playsInline
        controls={false}
        disablePictureInPicture
        controlsList="nodownload nofullscreen noremoteplayback noplaybackrate"
        onPlaying={() => setPlayingId(itemId)}
        onEnded={() => setPlayingId(null)}
        onError={() => {
          if (!activeRef.current) {
            return;
          }
          setPlayingId(null);
          onError?.();
        }}
        onVolumeChange={() => {
          const node = localVideoRef.current;
          if (node) {
            setMuted(node.muted || node.volume === 0);
          }
        }}
      />
    </div>
  );
}

function YouTubeTrailer({
  videoId,
  itemId,
  title,
  volume,
  preferSoundRef,
  audioRef,
  setMuted,
  setPlayingId,
}: {
  videoId: string;
  itemId: string;
  title: string;
  volume: number;
  preferSoundRef: RefObject<boolean>;
  audioRef: RefObject<AudioHandle | null>;
  setMuted: (muted: boolean) => void;
  setPlayingId: (id: string | null) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YoutubePlayer | null>(null);
  const { active: featureOn } = usePlayback();
  const slotId = useId().replace(/:/g, "");

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !featureOn) {
      return;
    }
    player.pauseVideo();
    return () => {
      player.playVideo();
    };
  }, [featureOn]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    let cancelled = false;
    let player: YoutubePlayer | null = null;
    let releaseFrame: () => void = () => undefined;

    function bindAudio(instance: YoutubePlayer) {
      audioRef.current = {
        setMuted: (next) => {
          if (next) {
            instance.mute();
            instance.setVolume(0);
          } else {
            instance.setVolume(heroPercent(volume));
            instance.unMute();
          }
          window.setTimeout(() => {
            const actual = Boolean(instance.isMuted());
            if (actual !== next) {
              preferSoundRef.current = !actual;
              setMuted(actual);
            }
          }, 400);
          return next;
        },
        setPaused: (paused) => {
          if (paused) {
            instance.pauseVideo();
            return;
          }
          try {
            instance.playVideo();
          } catch {
            /* YouTube pode recusar play pontual; onReady/estado cobre o resto */
          }
        },
      };
    }

    function applyPreferredSound(instance: YoutubePlayer) {
      const wantSound = preferSoundRef.current;
      if (wantSound) {
        instance.unMute();
        instance.setVolume(heroPercent(volume));
      } else {
        instance.mute();
        instance.setVolume(0);
      }
      setMuted(!wantSound);
      if (!wantSound) {
        return;
      }
      window.setTimeout(() => {
        if (!preferSoundRef.current) {
          return;
        }
        if (instance.isMuted()) {
          preferSoundRef.current = false;
          setMuted(true);
        }
      }, 400);
    }

    void loadYouTubeApi().then(() => {
      if (cancelled || !hostRef.current || !window.YT) {
        return;
      }

      player = new window.YT.Player(hostRef.current, {
        host: "https://www.youtube-nocookie.com",
        videoId,
        width: "100%",
        height: "100%",
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          cc_load_policy: 0,
          disablekb: 1,
          fs: 0,
          playsinline: 1,
          vq: "hd2160",
          origin: window.location.origin,
        },
        suggestedQuality: "highres",
        events: {
          onReady: (event: { target: YoutubePlayer }) => {
            try {
              event.target.unloadModule("captions");
              event.target.unloadModule("cc");
            } catch {
              /* o YouTube pode recusar o módulo de legendas */
            }
            const iframe = event.target.getIframe();
            const frame = iframe.closest(".hero-media");
            if (frame instanceof HTMLElement) {
              releaseFrame = placeYouTubeFrame(iframe, frame);
            }
            bindAudio(event.target);
            preferHighestQuality(event.target, videoId);
            event.target.playVideo();
          },
          onStateChange: (event: { data: number; target: YoutubePlayer }) => {
            const states = window.YT?.PlayerState;
            if (!states) {
              return;
            }
            if (event.data === states.PLAYING) {
              applyPreferredSound(event.target);
              preferHighestQuality(event.target, videoId);
              setPlayingId(itemId);
            }
            if (event.data === states.ENDED) {
              setPlayingId(null);
            }
          },
        },
      });
      playerRef.current = player;
    });

    return () => {
      cancelled = true;
      releaseFrame();
      audioRef.current = null;
      playerRef.current = null;
      player?.destroy();
    };
  }, [audioRef, itemId, preferSoundRef, setMuted, setPlayingId, videoId, volume]);

  return (
    <div className="hero-media" aria-hidden="true">
      <div ref={hostRef} id={`hero-yt-${slotId}`} className="hero-fill" title={title} />
    </div>
  );
}

function preferHighestQuality(player: YoutubePlayer, videoId: string) {
  try {
    player.setPlaybackQualityRange?.("hd720", "highres");
    const levels = player.getAvailableQualityLevels?.() ?? [];
    const best = bestYouTubeQuality(levels);
    if (!best) {
      player.setPlaybackQuality?.("highres");
      return;
    }
    const current = player.getPlaybackQuality?.();
    if (current !== best) {
      player.setPlaybackQuality?.(best);
    }
    console.info("[atomix] qualidade do trailer", {
      videoId,
      available: levels,
      selected: best,
      playing: player.getPlaybackQuality?.() ?? null,
    });
  } catch {
    /* o YouTube decide a qualidade efetiva conforme a conexão */
  }
}

function heroMeta(item: HeroPlaylistItem) {
  const parts: string[] = [];
  if (item.kindLabel) {
    parts.push(item.kindLabel);
  }
  parts.push(...(item.genres ?? []).slice(0, 1));
  if (item.year) {
    parts.push(item.year);
  }
  if (item.type === "movie" && item.runtimeMinutes) {
    parts.push(formatRuntime(item.runtimeMinutes));
  }
  if (item.type === "series") {
    if (item.episodeCount && item.episodeCount > 0) {
      parts.push(
        item.episodeCount === 1 ? "1 episódio" : `${item.episodeCount} episódios`,
      );
    } else if (item.seasonCount) {
      parts.push(
        item.seasonCount === 1
          ? "1 temporada"
          : `${item.seasonCount} temporadas`,
      );
    }
  }
  return parts;
}

function formatRuntime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours > 0 && rest > 0) {
    return `${hours}h ${rest}min`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}min`;
}

