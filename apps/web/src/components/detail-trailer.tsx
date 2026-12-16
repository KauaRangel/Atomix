"use client";

import { useEffect, useRef, useState } from "react";
import { PlayIcon, SpeakerIcon, SpeakerMutedIcon } from "@/components/icons";
import { usePlayback } from "@/components/playback-provider";
import { loadYouTubeApi, type YoutubePlayer } from "@/lib/youtube-api";
import { bestYouTubeQuality, placeYouTubeFrame } from "@/lib/youtube-quality";

type SoundState = "trying" | "on" | "blocked" | "user-off";

export function DetailTrailer({
  videoId,
  title,
  image,
  startWithSound = true,
}: {
  videoId: string;
  title: string;
  image?: string | null;
  startWithSound?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YoutubePlayer | null>(null);
  const soundRef = useRef<SoundState>(startWithSound ? "trying" : "user-off");
  const frameWatchRef = useRef<number | null>(null);
  const { active: featureOn } = usePlayback();
  const [muted, setMuted] = useState(!startWithSound);
  const [blocked, setBlocked] = useState(false);
  const [ended, setEnded] = useState(false);
  /** Still some só quando há frame real do YouTube (não no load/onReady). */
  const [frameReady, setFrameReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    let cancelled = false;
    let player: YoutubePlayer | null = null;
    let releaseFrame: () => void = () => undefined;
    soundRef.current = startWithSound ? "trying" : "user-off";
    setMuted(!startWithSound);
    setEnded(false);
    setFrameReady(false);

    function clearFrameWatch() {
      if (frameWatchRef.current !== null) {
        window.clearTimeout(frameWatchRef.current);
        frameWatchRef.current = null;
      }
    }

    /** PLAYING sozinho não basta — espera currentTime avançar (frame exibível). */
    function watchFirstFrame(target: YoutubePlayer) {
      clearFrameWatch();
      let attempts = 0;
      const tick = () => {
        if (cancelled) {
          return;
        }
        const states = window.YT?.PlayerState;
        const state = target.getPlayerState?.();
        if (states && state === states.ENDED) {
          return;
        }
        const time = target.getCurrentTime?.() ?? 0;
        if (time > 0.05) {
          setFrameReady(true);
          return;
        }
        attempts += 1;
        if (attempts > 80) {
          // Fallback: player reportou PLAYING por tempo demais sem time — cobre a still.
          if (states && state === states.PLAYING) {
            setFrameReady(true);
          }
          return;
        }
        frameWatchRef.current = window.setTimeout(tick, 50);
      };
      tick();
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
          playsinline: 1,
          fs: 0,
          disablekb: 1,
          iv_load_policy: 3,
          origin: window.location.origin,
        },
        events: {
          onReady: (event: { target: YoutubePlayer }) => {
            playerRef.current = event.target;
            const frame = event.target.getIframe();
            frame.title = title;
            const box = frame.closest(".detail-trailer");
            if (box instanceof HTMLElement) {
              releaseFrame = placeYouTubeFrame(frame, box);
            }
            event.target.playVideo();
          },
          onError: () => {
            if (cancelled) {
              return;
            }
            clearFrameWatch();
            setFrameReady(false);
            setEnded(true);
          },
          onStateChange: (event: { data: number; target: YoutubePlayer }) => {
            const states = window.YT?.PlayerState;
            if (states && event.data === states.ENDED) {
              clearFrameWatch();
              setFrameReady(false);
              setEnded(true);
              return;
            }
            if (states?.PLAYING !== event.data) {
              return;
            }
            setEnded(false);
            watchFirstFrame(event.target);
            preferTrailerQuality(event.target, videoId);
            if (soundRef.current === "on") {
              setMuted(Boolean(event.target.isMuted()));
              return;
            }
            if (soundRef.current !== "trying") {
              event.target.mute();
              setMuted(true);
              return;
            }
            if (!startWithSound) {
              event.target.mute();
              soundRef.current = "user-off";
              setMuted(true);
              return;
            }
            event.target.unMute();
            event.target.setVolume(100);
            window.setTimeout(() => {
              if (soundRef.current !== "trying") {
                return;
              }
              const stillPlaying =
                event.target.getPlayerState?.() === window.YT?.PlayerState.PLAYING;
              if (stillPlaying && !event.target.isMuted()) {
                soundRef.current = "on";
                setMuted(false);
                setBlocked(false);
                return;
              }
              soundRef.current = "blocked";
              event.target.mute();
              event.target.playVideo();
              setMuted(true);
              setBlocked(true);
            }, 450);
          },
        },
      });
    });

    return () => {
      cancelled = true;
      clearFrameWatch();
      releaseFrame();
      playerRef.current = null;
      player?.destroy();
    };
  }, [startWithSound, title, videoId]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) {
      return;
    }
    if (featureOn) {
      player.pauseVideo();
      return;
    }
    player.playVideo();
  }, [featureOn]);

  function toggleSound() {
    const player = playerRef.current;
    if (!player) {
      return;
    }
    if (muted) {
      soundRef.current = "on";
      player.unMute();
      player.setVolume(100);
      player.playVideo();
      setMuted(false);
      setBlocked(false);
      window.setTimeout(() => {
        if (soundRef.current !== "on") {
          return;
        }
        if (player.isMuted()) {
          soundRef.current = "blocked";
          setMuted(true);
          setBlocked(true);
        }
      }, 350);
      return;
    }
    soundRef.current = "user-off";
    player.mute();
    setMuted(true);
  }

  function replay() {
    const player = playerRef.current;
    if (!player) {
      return;
    }
    setFrameReady(false);
    setEnded(false);
    player.seekTo(0, true);
    player.playVideo();
  }

  const stillCovered = frameReady && !ended;

  return (
    <div className="detail-trailer">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={`detail-trailer-still${stillCovered ? " is-covered" : ""}`}
          src={image}
          alt=""
        />
      ) : null}
      <div className={`detail-trailer-player${ended ? " is-finished" : ""}`}>
        <div ref={hostRef} className="detail-trailer-slot" />
      </div>
      <div className="detail-trailer-controls">
        {ended ? (
          <button
            type="button"
            className="detail-trailer-sound"
            aria-label="Reproduzir trailer novamente"
            onClick={replay}
          >
            <PlayIcon />
          </button>
        ) : null}
        <button
          type="button"
          className="detail-trailer-sound"
          aria-pressed={!muted}
          aria-label={muted ? "Ativar som do trailer" : "Silenciar trailer"}
          onClick={toggleSound}
        >
          {muted ? <SpeakerMutedIcon /> : <SpeakerIcon />}
          {blocked && muted ? "Ativar som" : null}
        </button>
      </div>
    </div>
  );
}

function preferTrailerQuality(player: YoutubePlayer, videoId: string) {
  try {
    player.setPlaybackQualityRange?.("hd720", "highres");
    const levels = player.getAvailableQualityLevels?.() ?? [];
    const best = bestYouTubeQuality(levels);
    if (best) {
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
