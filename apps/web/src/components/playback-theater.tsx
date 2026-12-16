"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  CaptionsIcon,
  ChevronLeftIcon,
  ForwardIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PipIcon,
  PlayIcon,
  ReplayIcon,
  SettingsIcon,
  SkipForwardIcon,
  SpeakerIcon,
  SpeakerMutedIcon,
} from "@/components/icons";
import {
  playbackAudioUrl,
  playbackHlsUrl,
  playbackIptvUrl,
  playbackPlanUrl,
  playbackSourcesUrl,
  playbackSubtitleUrl,
  playbackUrl,
  type PlaybackPlan,
  type PlaybackSourceOption,
  type SourceAvailabilityStatus,
} from "@/lib/catalog";
import { sessionToken } from "@/lib/auth-session";
import { getPartyRole, subscribePartyRole } from "@/lib/party-session";
import { apiBase, apiFetch, mediaSrc } from "@/lib/http";
import { activeSkip, skipMode, skipPresentation, type SkipMode, type SkipSegment } from "@/lib/skip-segment";
import {
  canApplyDirectResume,
  choosePlaybackSeek,
  directResumeTarget,
  playbackPositionsMatch,
} from "@/lib/playback-seek";
import {
  TRICKPLAY_PREVIEW_WIDTH,
  trickplayBackground,
  trickplayLeft,
  trickplayPreviewAllowed,
  trickplaySlot,
  type TrickplaySheet,
} from "@/lib/trickplay";

function absolutePosition(currentTime: number, plan: PlaybackPlan | null) {
  if (plan?.mode === "hls") {
    return currentTime + (plan.startSeconds ?? 0);
  }
  return currentTime;
}

function seekableEdge(video: HTMLVideoElement) {
  if (video.seekable.length === 0) {
    return 0;
  }
  const end = video.seekable.end(video.seekable.length - 1);
  return Number.isFinite(end) ? end : 0;
}

function timelinePosition(absolute: number, plan: PlaybackPlan | null) {
  if (plan?.mode === "hls") {
    return Math.max(0, absolute - (plan.startSeconds ?? 0));
  }
  return Math.max(0, absolute);
}

function seekDirectResume(
  video: HTMLVideoElement,
  plan: PlaybackPlan | null,
  tries: { current: number },
  userSeekPending: boolean,
) {
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const start = plan?.startSeconds ?? 0;
  if (
    !canApplyDirectResume({
      mode: plan?.mode ?? "",
      currentTime: video.currentTime,
      startSeconds: start,
      tries: tries.current,
      duration,
      userSeekPending,
    })
  ) {
    return;
  }
  tries.current += 1;
  try {
    video.currentTime = directResumeTarget(start, duration);
  } catch {
    // Alguns streams de addon rejeitam seek cedo — segue do início sem travar o player.
  }
}
import {
  clampSeek,
  classifyResolution,
  formatClock,
  mediaTrackLabel,
  resolvePlaybackDuration,
  languageChip,
  languageLabel,
  PLAYBACK_RATES,
} from "@/lib/playback-controls";
import {
  resolutionText,
  TechnicalFacts,
  useTechnicalInfo,
} from "@/components/technical-info";
import "./playback-theater.css";

export type PlaybackTheaterHandle = {
  prepareFullscreen: () => void;
  follow: (position: number, playing: boolean, immediate?: boolean) => void;
};

type Panel = "settings" | "audio" | "subs" | "quality" | "speed" | "info" | "source" | null;

type Choice = {
  id: string;
  label: string;
  language: string | null;
  supported?: boolean;
};

type HlsHandle = {
  destroy: () => void;
  loadSource: (url: string) => void;
  attachMedia: (media: HTMLMediaElement) => void;
  on: (event: string, callback: (...args: unknown[]) => void) => void;
  audioTracks: Array<{ lang?: string; name?: string }>;
  audioTrack: number;
  levels: Array<{ height?: number; width?: number }>;
  currentLevel: number;
  startLoad: (position?: number) => void;
};

const HIDE_MS = 3200;

type SkipPolicy = {
  intro: { mode: SkipMode; seconds: number };
  credits: { mode: SkipMode; seconds: number };
  nextItemId: string | null;
};

function emptySkipPolicy(): SkipPolicy {
  return {
    intro: { mode: "manual", seconds: 5 },
    credits: { mode: "manual", seconds: 5 },
    nextItemId: null,
  };
}

function clampSkipSeconds(value: number | undefined) {
  if (!Number.isFinite(value)) {
    return 5;
  }
  return Math.min(30, Math.max(1, Math.round(value ?? 5)));
}

function SegmentCountdown({
  seconds,
  playing,
  onDone,
}: {
  seconds: number;
  playing: boolean;
  onDone: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const elapsed = useRef(0);
  const finished = useRef(false);
  const doneRef = useRef(onDone);

  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!playing || finished.current) {
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsed.current += now - last;
      last = now;
      const ratio = Math.min(1, elapsed.current / (seconds * 1000));
      setProgress(ratio);
      if (ratio >= 1) {
        if (!finished.current) {
          finished.current = true;
          doneRef.current();
        }
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, seconds]);

  return (
    <span
      className="watch-segment-fill"
      aria-hidden="true"
      style={{ ["--skip-progress" as string]: String(progress) }}
    />
  );
}

export const PlaybackTheater = forwardRef<
  PlaybackTheaterHandle,
  {
    itemId: string;
    active: boolean;
    title?: string;
    meta?: string;
    startSeconds?: number;
    onClose: () => void;
    onNextEpisode: (itemId: string) => void;
    onSwitchSource?: (itemId: string, startSeconds?: number) => void;
  }
>(function PlaybackTheater(
  { itemId, active, title, meta, startSeconds, onClose, onNextEpisode, onSwitchSource },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsHandle | null>(null);
  const scrubbing = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);
  const previewTicket = useRef(0);
  const previewCache = useRef(new Set<string>());
  const previewTimer = useRef<number | null>(null);
  const ignoreError = useRef(false);
  const durationLogged = useRef(false);
  const subtitleRequest = useRef(0);
  const chooseSubRef = useRef<(id: string | null) => void>(() => undefined);
  const subIdRef = useRef<string | null>(null);
  const subtitleTouched = useRef(false);
  const volumeMemory = useRef(1);
  const hideTimer = useRef(0);
  const playingRef = useRef(false);
  const panelRef = useRef<Panel>(null);
  const [plan, setPlan] = useState<PlaybackPlan | null>(null);
  const planRef = useRef<PlaybackPlan | null>(null);
  const pendingParty = useRef<{ position: number; playing: boolean } | null>(null);
  const partyBeat = useRef(0);
  const lastSaved = useRef(0);
  const resumeTries = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  const seekKind = useRef<"media" | "restart" | null>(null);
  const seekRequest = useRef(0);
  const seekAbort = useRef<AbortController | null>(null);
  const loadEpoch = useRef(0);
  const playId = useRef(crypto.randomUUID());
  const anchor = useRef(0);
  const [requestedPosition, setRequestedPosition] = useState<number | null>(null);
  const [trick, setTrick] = useState<TrickplaySheet | null>(null);
  const [previewsEnabled, setPreviewsEnabled] = useState<boolean | null>(null);
  const [previewWidth, setPreviewWidth] = useState(TRICKPLAY_PREVIEW_WIDTH);
  const [preview, setPreview] = useState<{
    time: number;
    left: number;
    image: string;
    column: number;
    row: number;
  } | null>(null);
  const skippedSkip = useRef(new Set<string>());
  const skipSegmentsRef = useRef<SkipSegment[]>([]);
  const skipPolicy = useRef(emptySkipPolicy());
  const [skipView, setSkipView] = useState(emptySkipPolicy());
  const nextEpisodeRef = useRef(onNextEpisode);
  useEffect(() => {
    nextEpisodeRef.current = onNextEpisode;
  }, [onNextEpisode]);
  const switchSourceRef = useRef(onSwitchSource);
  useEffect(() => {
    switchSourceRef.current = onSwitchSource;
  }, [onSwitchSource]);
  const [sourceOptions, setSourceOptions] = useState<PlaybackSourceOption[]>([]);
  const healthReportedFor = useRef<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [rate, setRate] = useState(1);
  const [audioChoices, setAudioChoices] = useState<Choice[]>([]);
  const [audioIndex, setAudioIndex] = useState(0);
  const [subChoices, setSubChoices] = useState<Choice[]>([]);
  const [subId, setSubId] = useState<string | null>(null);
  const [qualities, setQualities] = useState<Choice[]>([]);
  const [qualityId, setQualityId] = useState("-1");
  const [playbackSize, setPlaybackSize] = useState<{ width: number; height: number } | null>(null);
  const technical = useTechnicalInfo(active ? itemId : null);
  const [reloadKey, setReloadKey] = useState(0);
  const [skipSegments, setSkipSegments] = useState<SkipSegment[]>([]);
  const mounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const pipEnabled = useSyncExternalStore(
    () => () => undefined,
    () => document.pictureInPictureEnabled === true,
    () => false,
  );
  const generation = active ? `${itemId}:${reloadKey}` : "";
  const [generationSeen, setGenerationSeen] = useState(generation);
  if (generationSeen !== generation) {
    setGenerationSeen(generation);
    setPlan(null);
    setMessage(null);
    setLoading(active);
    setNeedsGesture(false);
    panelRef.current = null;
    setPanel(null);
    playingRef.current = false;
    setPlaying(false);
    setChromeVisible(true);
    setPlaybackSize(null);
    setCurrent(0);
    setDuration(0);
    durationLogged.current = false;
    resumeTries.current = 0;
    playId.current = crypto.randomUUID();
    pendingSeek.current = null;
    seekKind.current = null;
    seekAbort.current?.abort();
    setRequestedPosition(null);
    setTrick(null);
    setPreview(null);
    skippedSkip.current = new Set();
    skipPolicy.current = emptySkipPolicy();
    setSkipView(emptySkipPolicy());
    subtitleTouched.current = false;
    subIdRef.current = null;
  }

  const partyRole = useSyncExternalStore(subscribePartyRole, getPartyRole, () => null);

  useEffect(() => {
    if (!active) {
      return;
    }
    const controller = new AbortController();
    const loadPreferences = () => {
      void apiFetch("/playback/trickplay/preferences", { signal: controller.signal })
        .then(async (response) => (response.ok ? response.json() : null))
        .then((body: { showPreviews?: boolean; previewWidth?: number } | null) => {
          if (controller.signal.aborted) {
            return;
          }
          const allowed = body?.showPreviews !== false;
          setPreviewsEnabled(allowed);
          const width = Number(body?.previewWidth);
          if (Number.isFinite(width) && width >= 120 && width <= 480) {
            setPreviewWidth(width);
          }
          if (!allowed) {
            setTrick(null);
            setPreview(null);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setPreviewsEnabled(true);
          }
        });
    };
    loadPreferences();
    window.addEventListener("atomix-trickplay-display", loadPreferences);
    return () => {
      controller.abort();
      window.removeEventListener("atomix-trickplay-display", loadPreferences);
    };
  }, [active]);

  useEffect(() => {
    if (!active || !itemId || !trickplayPreviewAllowed(previewsEnabled)) {
      return;
    }
    const controller = new AbortController();
    const load = () => {
      void apiFetch(`/playback/trickplay/${encodeURIComponent(itemId)}`, {
        signal: controller.signal,
      })
        .then(async (response) => (response.ok ? response.json() : null))
        .then((body: TrickplaySheet | null) => {
          if (!controller.signal.aborted && body && body.count > 0 && Array.isArray(body.sprites)) {
            setTrick(body);
          }
        })
        .catch(() => undefined);
    };
    load();
    const retry = window.setTimeout(load, 20_000);
    return () => {
      controller.abort();
      window.clearTimeout(retry);
    };
  }, [active, itemId, previewsEnabled]);

  const segmentSkip = activeSkip(
    skipSegments,
    requestedPosition ?? absolutePosition(current, plan),
    skippedSkip.current,
  );
  const skipPrompt = segmentSkip
    ? {
        ...skipPresentation(
          segmentSkip.type,
          segmentSkip.type === "credits"
            ? skipView.credits.mode
            : segmentSkip.type === "intro"
              ? skipView.intro.mode
              : "manual",
          Boolean(skipView.nextItemId),
        ),
        seconds: segmentSkip.type === "credits" ? skipView.credits.seconds : skipView.intro.seconds,
      }
    : null;

  useEffect(() => {
    if (!active || !itemId) {
      return;
    }
    let cancelled = false;
    void apiFetch(`/segments?item=${encodeURIComponent(itemId)}`)
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload: {
        segments?: SkipSegment[];
        autoSkipIntro?: boolean;
        autoSkipCredits?: boolean;
        introSkip?: unknown;
        introSkipSeconds?: number;
        creditsSkip?: unknown;
        creditsSkipSeconds?: number;
        nextItemId?: string | null;
      } | null) => {
        if (cancelled || !payload) {
          return;
        }
        const segments = Array.isArray(payload.segments) ? payload.segments : [];
        const policy = {
          intro: {
            mode: skipMode(payload.introSkip, payload.autoSkipIntro === true),
            seconds: clampSkipSeconds(payload.introSkipSeconds),
          },
          credits: {
            mode: skipMode(payload.creditsSkip, payload.autoSkipCredits === true),
            seconds: clampSkipSeconds(payload.creditsSkipSeconds),
          },
          nextItemId: typeof payload.nextItemId === "string" ? payload.nextItemId : null,
        };
        skipSegmentsRef.current = segments;
        skipPolicy.current = policy;
        setSkipView(policy);
        setSkipSegments(segments);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [active, itemId]);

  useEffect(() => {
    planRef.current = plan;
  }, [plan]);

  useImperativeHandle(ref, () => ({
    prepareFullscreen() {
      const node = rootRef.current;
      if (!node) {
        return;
      }
      node.classList.remove("is-idle");
      void node.offsetWidth;
      void enterTheaterFullscreen(node);
    },
    follow(position: number, playing: boolean, immediate = true) {
      if (getPartyRole() === "host") {
        return;
      }
      pendingParty.current = { position, playing };
      const video = videoRef.current;
      if (!immediate || !video) {
        return;
      }
      applyPartyFollow(video);
    },
  }));

  const checkSourceAvailability = useCallback(
    async (
      sources: PlaybackSourceOption[],
      signal: AbortSignal,
      epoch: number,
    ) => {
      const targets = sources.filter((source) => source.origin === "addon");
      if (targets.length === 0) {
        return;
      }
      setSourceOptions((current) =>
        current.map((source) =>
          source.origin === "addon" &&
          (source.availability === "pending" || source.availability == null)
            ? { ...source, availability: "checking" }
            : source,
        ),
      );
      try {
        const response = await apiFetch("/playback/plan/sources/check", {
          method: "POST",
          body: JSON.stringify({
            items: targets.map((source) => ({
              itemId: source.itemId,
              origin: source.origin,
            })),
          }),
          signal,
        });
        if (!response.ok || signal.aborted || epoch !== loadEpoch.current) {
          return;
        }
        const body = (await response.json().catch(() => null)) as {
          results?: Array<{
            itemId: string;
            status?: SourceAvailabilityStatus;
          }>;
        } | null;
        const byId = new Map(
          (body?.results ?? []).map((item) => [item.itemId, item.status]),
        );
        setSourceOptions((current) =>
          current.map((source) => {
            if (source.origin !== "addon") {
              return source;
            }
            const status = byId.get(source.itemId);
            if (
              status === "available" ||
              status === "unavailable" ||
              status === "inconclusive"
            ) {
              return { ...source, availability: status };
            }
            return { ...source, availability: "inconclusive" };
          }),
        );
      } catch {
        if (signal.aborted || epoch !== loadEpoch.current) {
          return;
        }
        setSourceOptions((current) =>
          current.map((source) =>
            source.origin === "addon" && source.availability === "checking"
              ? { ...source, availability: "inconclusive" }
              : source,
          ),
        );
      }
    },
    [],
  );

  const reportSourceHealth = useCallback(
    (targetItemId: string, status: "available" | "unavailable") => {
      if (!targetItemId.startsWith("addon:")) {
        return;
      }
      setSourceOptions((current) =>
        current.map((source) =>
          source.itemId === targetItemId
            ? { ...source, availability: status }
            : source,
        ),
      );
      void apiFetch("/playback/plan/sources/health", {
        method: "POST",
        body: JSON.stringify({ itemId: targetItemId, status }),
      }).catch(() => undefined);
    },
    [],
  );

  const loadPlan = useCallback(
    async (signal: AbortSignal, epoch: number) => {
      try {
        let resumeAt = startSeconds && startSeconds > 1 ? startSeconds : undefined;
        if (resumeAt == null) {
          const savedResponse = await fetch(
            `${apiBase}/playback/progress/${encodeURIComponent(itemId)}`,
            { headers: tokenHeaders(), signal },
          );
          if (epoch !== loadEpoch.current || signal.aborted) {
            return;
          }
          if (savedResponse.ok) {
            const saved = (await savedResponse.json().catch(() => null)) as {
              positionSeconds?: number;
              completed?: boolean;
            } | null;
            if (saved?.completed !== true && (saved?.positionSeconds ?? 0) > 1) {
              resumeAt = saved?.positionSeconds;
            }
          }
        }
        const response = await fetch(
          playbackPlanUrl(
            itemId,
            undefined,
            resumeAt,
            { playId: playId.current, seek: 0 },
          ),
          {
          headers: tokenHeaders(),
          signal,
        });
        const payload = (await response.json().catch(() => null)) as
          | PlaybackPlan
          | { message?: string }
          | null;
        if (epoch !== loadEpoch.current) {
          return;
        }
        if (response.status === 404) {
          const detail =
            payload && "message" in payload && typeof payload.message === "string"
              ? payload.message
              : null;
          setMessage(
            detail?.includes("addon") || itemId.startsWith("addon:")
              ? detail ||
                "Esta fonte do addon expirou. Volte ao título e toque em Assistir novamente."
              : "O arquivo não foi encontrado. Ele pode ter sido movido ou a pasta da biblioteca não está acessível neste computador.",
          );
          return;
        }
        if (response.status === 401) {
          setMessage("Entre na sua conta para reproduzir este título.");
          return;
        }
        if (!response.ok || !payload || !("mode" in payload)) {
          setMessage(
            payload && "message" in payload && payload.message
              ? payload.message
              : "Não foi possível iniciar a reprodução.",
          );
          return;
        }
        setPlan(payload);
        setAudioIndex(payload.audioIndex ?? payload.audioTracks?.[0]?.index ?? 0);
        setSubChoices(subtitleChoices(payload));
        const probed = resolvePlaybackDuration(null, payload.durationSeconds);
        if (probed != null) {
          setDuration(probed);
        }
        void fetch(playbackSourcesUrl(itemId), { headers: tokenHeaders(), signal })
          .then(async (sourcesResponse) => {
            if (!sourcesResponse.ok || epoch !== loadEpoch.current || signal.aborted) {
              return;
            }
            const body = (await sourcesResponse.json().catch(() => null)) as {
              sources?: PlaybackSourceOption[];
            } | null;
            const list = Array.isArray(body?.sources) ? body.sources : [];
            const normalized = list.map((source) => {
              const origin =
                source.origin ??
                (source.itemId.startsWith("addon:")
                  ? "addon"
                  : source.itemId.startsWith("iptv:")
                    ? "iptv"
                    : "local");
              return {
                ...source,
                origin,
                label:
                  source.label ||
                  source.libraryName ||
                  (origin === "addon"
                    ? "Addon"
                    : origin === "iptv"
                      ? "Fonte externa"
                      : "Biblioteca local"),
                availability:
                  origin === "local" || origin === "iptv"
                    ? ("available" as const)
                    : ("pending" as const),
              };
            });
            setSourceOptions(normalized);
            if (normalized.some((source) => source.origin === "addon")) {
              void checkSourceAvailability(normalized, signal, epoch);
            }
          })
          .catch(() => {
            if (!signal.aborted && epoch === loadEpoch.current) {
              setSourceOptions([]);
            }
          });
      } catch (error) {
        if (signal.aborted || epoch !== loadEpoch.current) {
          return;
        }
        void error;
        setMessage("Não foi possível conectar à API do Atomix.");
      } finally {
        if (!signal.aborted && epoch === loadEpoch.current && pendingSeek.current == null) {
          setLoading(false);
        }
      }
    },
    [checkSourceAvailability, itemId, startSeconds],
  );

  const rememberProgress = useCallback(
    (position: number, duration: number, force: boolean) => {
      if (!itemId || pendingSeek.current != null || plan?.live) {
        return;
      }
      const absolute = absolutePosition(position, plan);
      const rawTotal = Math.max(duration || 0, plan?.durationSeconds ?? 0, absolute);
      const total = Number.isFinite(rawTotal) ? rawTotal : absolute;
      if (absolute < 10) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastSaved.current < 8000) {
        return;
      }
      lastSaved.current = now;
      void fetch(`${apiBase}/playback/progress`, {
        method: "PUT",
        headers: {
          ...tokenHeaders(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          itemId,
          positionSeconds: Math.floor(absolute),
          durationSeconds: Math.floor(total),
        }),
      }).then((response) => {
        if (response.ok) {
          window.dispatchEvent(new Event("atomix-progress"));
        }
      }).catch(() => undefined);
    },
    [itemId, plan],
  );

  useEffect(() => {
    if (!active) {
      return;
    }
    const video = videoRef.current;
    function persist() {
      const node = videoRef.current;
      if (!node) {
        return;
      }
      rememberProgress(node.currentTime, node.duration || 0, true);
    }
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("pagehide", persist);
      if (!video) {
        return;
      }
      rememberProgress(video.currentTime, video.duration || 0, true);
    };
  }, [active, rememberProgress]);

  useEffect(() => {
    document.body.classList.toggle("player-open", active);
    return () => document.body.classList.remove("player-open");
  }, [active]);

  useEffect(() => {
    if (!active) {
      return;
    }
    loadEpoch.current += 1;
    const epoch = loadEpoch.current;
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadPlan(controller.signal, epoch);
      }
    });
    return () => controller.abort();
  }, [active, loadPlan, reloadKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video || !plan) {
      return;
    }
    let cancelled = false;
    ignoreError.current = false;
    const start = async () => {
      const isRemoteHls = plan.mode === "remote-hls" && plan.streamUrl;
      const isLocalHls = plan.mode === "hls" && plan.sessionId;
      if (isLocalHls || isRemoteHls) {
        const url = isRemoteHls
          ? playbackIptvUrl(plan.streamUrl!)
          : playbackHlsUrl(plan.sessionId!);
        const HlsLib = (await import("hls.js")).default;
        if (cancelled) {
          return;
        }
        if (HlsLib.isSupported()) {
          const resumeAt =
            !plan.live && (plan.startSeconds ?? 0) > 1 ? plan.startSeconds ?? 0 : 0;
          /*
           * HLS local: o FFmpeg já abre com -ss no ponto pedido e zera o PTS
           * (make_zero). O playlist começa em t≈0. Usar startPosition absoluto
           * (ex.: 1200) faz o hls.js procurar um trecho que não existe — o avanço
           * fora do buffer falha e o player volta atrás.
           * HLS remoto (VOD completo): startPosition absoluto continua correto.
           */
          const startPosition = plan.live
            ? -1
            : isRemoteHls && resumeAt > 1
              ? resumeAt
              : 0;
          const instance = new HlsLib({
            lowLatencyMode: Boolean(plan.live),
            liveDurationInfinity: Boolean(plan.live),
            startPosition,
          }) as HlsHandle;
          hlsRef.current = instance;
          instance.loadSource(url);
          instance.attachMedia(video);
          instance.on(HlsLib.Events.MANIFEST_PARSED, () => {
            publishOptions(video, instance, plan);
            const wanted = subtitleTouched.current
              ? subIdRef.current
              : plan.preferredSubtitleId;
            if (wanted) {
              chooseSubRef.current(wanted);
            }
            if (isRemoteHls && resumeAt > 1 && video.currentTime < 1) {
              try {
                video.currentTime = resumeAt;
              } catch {
                /* alguns streams HLS remotos só aceitam seek após buffer */
              }
            }
            applyPartyFollow(video);
            requestPartyCatchup();
            void tryPlay(video, setNeedsGesture);
          });
          instance.on(HlsLib.Events.BUFFER_EOS, () => {
            if (plan.live) {
              return;
            }
            const trusted = resolvePlaybackDuration(video.duration, plan.durationSeconds);
            const playedTo = absolutePosition(video.currentTime, plan);
            if (trusted != null && playedTo < trusted - 8) {
              instance.startLoad(video.currentTime);
              if (video.paused) {
                void video.play().catch(() => undefined);
              }
            }
          });
          instance.on(HlsLib.Events.ERROR, (_event, data) => {
            const fatal = (data as { fatal?: boolean }).fatal;
            if (fatal) {
              setMessage(
                isRemoteHls
                  ? "Falha ao transmitir o canal ou stream remoto."
                  : "Falha ao transmitir o vídeo convertido.",
              );
            }
          });
          return;
        }
        video.src = url;
        void tryPlay(video, setNeedsGesture);
        return;
      }
      if (plan.mode === "remote-direct" && plan.streamUrl) {
        video.src = playbackIptvUrl(plan.streamUrl);
        void tryPlay(video, setNeedsGesture);
        return;
      }
      video.src = playbackUrl(itemId);
      video.addEventListener(
        "loadedmetadata",
        () => {
          const wanted = subtitleTouched.current
            ? subIdRef.current
            : plan.preferredSubtitleId;
          if (wanted) {
            chooseSubRef.current(wanted);
          }
        },
        { once: true },
      );
      void tryPlay(video, setNeedsGesture);
    };
    const onTrack = () => publishOptions(video, hlsRef.current, plan);
    video.textTracks.addEventListener("addtrack", onTrack);
    void start();
    return () => {
      video.textTracks.removeEventListener("addtrack", onTrack);
      cancelled = true;
      ignoreError.current = true;
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [active, itemId, plan]);

  useEffect(() => {
    const onFull = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFull);
    return () => document.removeEventListener("fullscreenchange", onFull);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.playbackRate = rate;
    }
  }, [rate, plan]);

  useEffect(() => {
    if (!active) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      if (target.closest("input, textarea, select, [role='slider']")) {
        return;
      }
      if (
        (event.key === " " || event.key.toLowerCase() === "k") &&
        target.closest("button")
      ) {
        return;
      }
      if (event.key === " " || event.key.toLowerCase() === "k") {
        event.preventDefault();
        togglePlayback();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        skip(-10);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        skip(10);
      } else if (event.key.toLowerCase() === "m") {
        toggleMute();
      } else if (event.key.toLowerCase() === "f") {
        void toggleFullscreen();
      } else if (event.key === "Escape" && !document.fullscreenElement) {
        void closePlayer();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function revealChrome() {
    setChromeVisible(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (playingRef.current && !panelRef.current) {
        setChromeVisible(false);
      }
    }, HIDE_MS);
  }

  function showPanel(next: Panel) {
    panelRef.current = next;
    setPanel(next);
    if (next) {
      window.clearTimeout(hideTimer.current);
      setChromeVisible(true);
      return;
    }
    revealChrome();
  }

  function publishOptions(
    video: HTMLVideoElement,
    hls: HlsHandle | null,
    currentPlan: PlaybackPlan,
  ) {
    setPlaybackSize((current) => {
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        if (current?.width === video.videoWidth && current.height === video.videoHeight) {
          return current;
        }
        return { width: video.videoWidth, height: video.videoHeight };
      }
      return null;
    });
    const probedAudio = currentPlan.audioTracks ?? [];
    if (probedAudio.length > 0) {
      setAudioChoices(
        probedAudio.map((track) => ({
          id: String(track.index),
          language: track.language,
          label: mediaTrackLabel(track.language, track.codec, track.channels),
        })),
      );
    } else if (hls && hls.audioTracks.length > 1) {
      setAudioChoices(
        hls.audioTracks.map((track, index) => ({
          id: String(index),
          language: track.lang ?? null,
          label: languageLabel(track.lang || track.name),
        })),
      );
    } else {
      const nativeAudio = readNativeAudio(video);
      if (nativeAudio.length > 0) {
        setAudioChoices(nativeAudio);
      }
    }

    const subs = subtitleChoices(currentPlan);
    if (subs.length > 0) {
      setSubChoices(subs);
    } else {
      const visible = readSubtitles(video);
      setSubChoices(visible);
      setSubId(visible.find((track) => track.id === shownSubtitle(video))?.id ?? null);
    }

    if (hls && hls.levels.length > 1) {
      setQualities([
        { id: "-1", label: "Automática", language: null },
        ...hls.levels.map((level, index) => ({
          id: String(index),
          label:
            classifyResolution(level.width, level.height) ??
            `Nível ${index + 1}`,
          language: null,
        })),
      ]);
      setQualityId(String(hls.currentLevel));
      return;
    }
    setQualities([]);
    setQualityId("-1");
  }

  function refreshOptions() {
    const video = videoRef.current;
    if (!video || !plan) {
      return;
    }
    publishOptions(video, hlsRef.current, plan);
  }

  function applyPartyFollow(video: HTMLVideoElement) {
    const pending = pendingParty.current;
    const currentPlan = planRef.current;
    if (!pending || !currentPlan || getPartyRole() === "host" || video.readyState < 1) {
      return;
    }
    const target = timelinePosition(pending.position, currentPlan);
    const drift = video.currentTime - target;
    if (video.seeking && Math.abs(drift) > 2.5) {
      return;
    }
    if (Math.abs(drift) > 2.5) {
      const choice = choosePlaybackSeek({
        mode: currentPlan.mode,
        absoluteSeconds: pending.position,
        startSeconds: currentPlan.mode === "hls" ? currentPlan.startSeconds ?? 0 : 0,
        seekableEnd: seekableEdge(video),
      });
      if (choice.kind === "restart") {
        void commitSeek(pending.position, true);
        return;
      }
      video.currentTime = choice.timelineSeconds;
      video.playbackRate = 1;
    } else if (drift > 0.8) {
      video.playbackRate = 0.96;
    } else if (drift < -0.8) {
      video.playbackRate = 1.04;
    } else {
      video.playbackRate = 1;
    }
    if (pending.playing && video.paused) {
      void video.play().catch(() => {
        video.muted = true;
        void video.play().then(
          () => setNeedsGesture(true),
          () => setNeedsGesture(true),
        );
      });
    }
    if (!pending.playing && !video.paused) {
      video.pause();
    }
  }

  function requestPartyCatchup() {
    if (getPartyRole() !== "guest") {
      return;
    }
    window.dispatchEvent(new Event("atomix-party-catchup"));
  }

  function reportTransport(type: "play" | "pause" | "seek", position: number) {
    if (getPartyRole() !== "host") {
      return;
    }
    window.dispatchEvent(
      new CustomEvent("atomix-party-transport", {
        detail: { type, position, itemId },
      }),
    );
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (getPartyRole() === "guest") {
      if (needsGesture || video.muted) {
        video.muted = false;
        void video.play().then(
          () => setNeedsGesture(false),
          () => setNeedsGesture(true),
        );
      }
      return;
    }
    revealChrome();
    if (video.paused) {
      void video.play().then(
        () => {
          setNeedsGesture(false);
          reportTransport("play", absolutePosition(video.currentTime, plan));
        },
        () => setNeedsGesture(true),
      );
      return;
    }
    video.pause();
    reportTransport("pause", absolutePosition(video.currentTime, plan));
  }

  function timelineSeconds() {
    const video = videoRef.current;
    return resolvePlaybackDuration(video?.duration, planRef.current?.durationSeconds) ?? duration;
  }

  function showPreview(ratio: number, bar: HTMLElement, exactTime?: number, linger = false) {
    const limit = timelineSeconds();
    if (!trickplayPreviewAllowed(previewsEnabled) || !trick || !(limit > 0)) {
      return;
    }
    const time = exactTime ?? clampSeek(ratio * limit, limit);
    const slot = trickplaySlot(time, trick);
    if (!slot) {
      return;
    }
    const image = mediaSrc(
      `${apiBase}/playback/trickplay/${encodeURIComponent(itemId)}/${slot.file}`,
    );
    if (!image) {
      return;
    }
    if (!linger) {
      window.clearTimeout(previewTimer.current ?? undefined);
    }
    const width = bar.getBoundingClientRect().width;
    const left = trickplayLeft(Math.min(1, Math.max(0, time / limit)), width, previewWidth);
    const ticket = ++previewTicket.current;
    const apply = () => {
      if (previewTicket.current !== ticket) {
        return;
      }
      setPreview({ time, left, image, column: slot.column, row: slot.row });
      if (linger) {
        window.clearTimeout(previewTimer.current ?? undefined);
        previewTimer.current = window.setTimeout(() => setPreview(null), 1200);
      }
    };
    if (previewCache.current.has(image)) {
      apply();
      return;
    }
    const loader = new Image();
    loader.onload = () => {
      previewCache.current.add(image);
      apply();
    };
    loader.src = image;
  }

  function runSkip(target: { id: string; type: string; seekToSeconds: number }) {
    if (skippedSkip.current.has(target.id) || getPartyRole() === "guest") {
      return;
    }
    skippedSkip.current.add(target.id);
    setSkipSegments((current) => current.slice());
    if (target.type === "credits") {
      const next = skipPolicy.current.nextItemId;
      if (next) {
        nextEpisodeRef.current(next);
      }
      return;
    }
    revealChrome();
    if (barRef.current) {
      showPreview(0, barRef.current, target.seekToSeconds, true);
    }
    void commitSeek(target.seekToSeconds);
  }

  function skip(delta: number) {
    const video = videoRef.current;
    const currentPlan = planRef.current;
    if (!video || !currentPlan || getPartyRole() === "guest") {
      return;
    }
    const limit =
      resolvePlaybackDuration(video.duration, currentPlan.durationSeconds) ?? duration;
    const base = pendingSeek.current ?? absolutePosition(video.currentTime, currentPlan);
    const next = clampSeek(base + delta, limit);
    revealChrome();
    if (barRef.current) {
      showPreview(next / limit, barRef.current, next, true);
    }
    void commitSeek(next);
  }

  function previewSeek(ratio: number) {
    const video = videoRef.current;
    const currentPlan = planRef.current;
    if (!video || !currentPlan || getPartyRole() === "guest") {
      return;
    }
    const limit =
      resolvePlaybackDuration(video.duration, currentPlan.durationSeconds) ?? duration;
    if (!Number.isFinite(limit) || limit <= 0) {
      return;
    }
    const next = clampSeek(ratio * limit, limit);
    pendingSeek.current = next;
    setRequestedPosition(next);
  }

  async function commitSeek(
    absolute: number,
    fromParty = false,
    options?: { forceRestart?: boolean },
  ) {
    const video = videoRef.current;
    const currentPlan = planRef.current;
    if (!video || !currentPlan || (!fromParty && getPartyRole() === "guest")) {
      return;
    }
    const limit =
      resolvePlaybackDuration(video.duration, currentPlan.durationSeconds) ?? duration;
    const target = clampSeek(absolute, limit || absolute);
    resumeTries.current = 3;
    pendingSeek.current = target;
    setRequestedPosition(target);
    const hlsStart =
      currentPlan.mode === "hls" || currentPlan.mode === "remote-hls"
        ? currentPlan.startSeconds ?? 0
        : 0;
    const choice = options?.forceRestart
      ? ({ kind: "restart", startSeconds: target } as const)
      : choosePlaybackSeek({
          mode: currentPlan.mode,
          absoluteSeconds: target,
          startSeconds: hlsStart,
          seekableEnd: seekableEdge(video),
        });
    seekKind.current = choice.kind;
    if (!fromParty) {
      reportTransport("seek", target);
    }
    if (choice.kind === "media") {
      video.currentTime = choice.timelineSeconds;
      return;
    }
    setLoading(true);
    setMessage(null);
    const request = seekRequest.current + 1;
    seekRequest.current = request;
    loadEpoch.current += 1;
    seekAbort.current?.abort();
    const controller = new AbortController();
    seekAbort.current = controller;
    console.info("[atomix] conversão reiniciada no ponto pedido", {
      startSeconds: Math.round(choice.startSeconds),
    });
    try {
      const response = await fetch(
        playbackPlanUrl(
          itemId,
          currentPlan.audioIndex ?? undefined,
          choice.startSeconds > 0 ? choice.startSeconds : undefined,
          { playId: playId.current, seek: request },
        ),
        { headers: tokenHeaders(), signal: controller.signal },
      );
      const next = (await response.json().catch(() => null)) as PlaybackPlan | null;
      if (seekRequest.current !== request || controller.signal.aborted) {
        return;
      }
      if (!response.ok || !next || !("mode" in next)) {
        rejectSeek(video, "Não foi possível avançar até esse ponto.");
        return;
      }
      setCurrent(0);
      setBuffered(0);
      setPlan(next);
    } catch {
      if (seekRequest.current !== request || controller.signal.aborted) {
        return;
      }
      rejectSeek(video, "Não foi possível avançar até esse ponto.");
    }
  }

  function rejectSeek(video: HTMLVideoElement, text: string) {
    const restore = anchor.current;
    const requested = pendingSeek.current;
    pendingSeek.current = null;
    seekKind.current = null;
    setRequestedPosition(null);
    setLoading(false);
    setMessage(text);
    if (Math.abs(video.currentTime - restore) > 0.5) {
      video.currentTime = restore;
    }
    setCurrent(restore);
    console.info("[atomix] busca não confirmada", {
      requestedSeconds: requested == null ? null : Math.round(requested),
      restoredSeconds: Math.round(restore),
    });
  }

  function toggleMute() {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.muted || video.volume === 0) {
      video.muted = false;
      video.volume = volumeMemory.current || 1;
      return;
    }
    volumeMemory.current = video.volume || 1;
    video.muted = true;
  }

  async function toggleFullscreen() {
    const node = rootRef.current;
    if (!node) {
      return;
    }
    revealChrome();
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    await enterTheaterFullscreen(node);
  }

  async function togglePip() {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) {
      return;
    }
    revealChrome();
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => undefined);
      return;
    }
    await video.requestPictureInPicture().catch(() => undefined);
  }

  async function chooseAudio(index: number) {
    const video = videoRef.current;
    showPanel(null);
    if (!video || !plan || index === audioIndex) {
      return;
    }
    const native = nativeAudioList(video);
    if (plan.mode === "direct" && native && native.length > 1) {
      for (let cursor = 0; cursor < native.length; cursor += 1) {
        native[cursor].enabled = cursor === index;
      }
      setAudioIndex(index);
      return;
    }
    const position = absolutePosition(video.currentTime, plan);
    setAudioIndex(index);
    const request = seekRequest.current + 1;
    seekRequest.current = request;
    loadEpoch.current += 1;
    const playback = { playId: playId.current, seek: request };
    try {
      const endpoint = plan.sessionId
        ? playbackAudioUrl(plan.sessionId, index, position, playback)
        : playbackPlanUrl(itemId, index, position, playback);
      const response = await fetch(endpoint, { headers: tokenHeaders() });
      const next = (await response.json().catch(() => null)) as PlaybackPlan | null;
      if (seekRequest.current !== request) {
        return;
      }
      if (!response.ok || !next || !("mode" in next)) {
        setMessage("Não foi possível trocar a faixa de áudio.");
        return;
      }
      setPlan(next);
    } catch {
      setMessage("Não foi possível trocar a faixa de áudio.");
    }
  }

  async function chooseSub(id: string | null) {
    const video = videoRef.current;
    showPanel(null);
    if (!video) {
      return;
    }
    const request = subtitleRequest.current + 1;
    subtitleRequest.current = request;
    disableSubtitles(video);
    setSubId(id);
    if (!id || !plan) {
      return;
    }
    const choice = (plan.subtitles ?? []).find((track) => track.id === id);
    if (choice && !choice.supported) {
      return;
    }
    const source = plan.sessionId
      ? playbackHlsUrl(plan.sessionId, `sub_${id}.vtt`)
      : playbackSubtitleUrl(itemId, id);
    let element = video.querySelector<HTMLTrackElement>(`track[data-sub="${id}"]`);
    if (!element) {
      element = document.createElement("track");
      element.kind = "subtitles";
      element.label = choice?.title || mediaTrackLabel(choice?.language, choice?.codec);
      element.srclang = choice?.language || "und";
      element.dataset.sub = id;
      element.src = source;
      video.appendChild(element);
    }
    const show = () => {
      if (subtitleRequest.current !== request || !element?.track) {
        return;
      }
      disableSubtitles(video);
      element.track.mode = "showing";
    };
    if (element.track && element.readyState === 2) {
      show();
      return;
    }
    element.addEventListener("load", show, { once: true });
    element.addEventListener(
      "error",
      () => {
        if (subtitleRequest.current === request) {
          console.info("[atomix] legenda indisponível", {
            track: id,
            container: plan.container,
          });
        }
      },
      { once: true },
    );
  }

  chooseSubRef.current = (id) => {
    void chooseSub(id);
  };

  function chooseQuality(id: string) {
    const hls = hlsRef.current;
    if (hls && hls.levels.length > 1) {
      hls.currentLevel = Number(id);
    }
    setQualityId(id);
    showPanel(null);
  }

  function chooseSource(nextItemId: string) {
    if (!nextItemId || nextItemId === itemId || !switchSourceRef.current) {
      showPanel(null);
      return;
    }
    const selected = sourceOptions.find((source) => source.itemId === nextItemId);
    if (selected?.availability === "unavailable") {
      setMessage(
        "Esta fonte falhou na última verificação. A reprodução ainda pode ser tentada.",
      );
    }
    const video = videoRef.current;
    const absolute = absolutePosition(video?.currentTime ?? 0, planRef.current);
    const live = planRef.current?.live === true;
    const resumeAt = !live && absolute > 1 ? absolute : 0;
    showPanel(null);
    switchSourceRef.current(nextItemId, resumeAt);
  }

  const activeSource =
    sourceOptions.find((source) => source.itemId === itemId) ?? sourceOptions[0] ?? null;
  const sourceChipLabel = activeSource?.label
    ? activeSource.label.length > 22
      ? `${activeSource.label.slice(0, 20)}…`
      : activeSource.label
    : "Fonte";

  function chooseRate(next: number) {
    setRate(next);
    if (videoRef.current) {
      videoRef.current.playbackRate = next;
    }
    showPanel(null);
  }

  async function closePlayer() {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture().catch(() => undefined);
    }
    const video = videoRef.current;
    if (video && getPartyRole() === "host") {
      reportTransport("pause", absolutePosition(video.currentTime, plan));
    }
    video?.pause();
    onClose();
  }

  subIdRef.current = subId;
  const timeline = resolvePlaybackDuration(duration, plan?.durationSeconds);
  const shown = requestedPosition ?? absolutePosition(current, plan);
  const knownDuration = timeline != null;
  const played = knownDuration ? Math.min(100, (shown / timeline) * 100) : 0;
  const bufferedAbsolute = plan?.mode === "hls" ? (plan.startSeconds ?? 0) + buffered : buffered;
  const bufferedWidth = knownDuration ? Math.min(100, (bufferedAbsolute / timeline) * 100) : 0;
  const audioChoice =
    audioChoices.find((choice) => choice.id === String(audioIndex)) ?? audioChoices[0];
  const probedAudio =
    technical.view.info?.audios.find((track) => track.isDefault) ??
    technical.view.info?.audios[0];
  const audioText = languageChip(audioChoice?.language ?? probedAudio?.language);
  const fileVideo = technical.view.info?.videos[0];
  const fileWidth = plan?.videoWidth ?? fileVideo?.width ?? null;
  const fileHeight = plan?.videoHeight ?? fileVideo?.height ?? null;
  const fileClass = classifyResolution(fileWidth, fileHeight);
  const qualityText = fileClass ?? "Qualidade";
  const playbackClass = playbackSize
    ? classifyResolution(playbackSize.width, playbackSize.height)
    : null;
  const dimmed = active && playing && !chromeVisible && !panel && !needsGesture && !message;
  if (!mounted) {
    return null;
  }

  return createPortal(
    <div
      ref={rootRef}
      className={`watch-root${active ? "" : " is-idle"}${dimmed ? " is-dim" : ""}${partyRole === "guest" ? " is-party-guest" : ""}`}
      aria-hidden={!active}
      role={active ? "dialog" : undefined}
      aria-modal={active || undefined}
      aria-label={title ? `Reproduzindo ${title}` : "Reprodutor"}
      tabIndex={-1}
      onMouseMove={active ? revealChrome : undefined}
      onTouchStart={active ? revealChrome : undefined}
      onClick={active && !message ? togglePlayback : undefined}
    >
      {active ? (
        <>
          <video
            ref={videoRef}
            className="watch-video"
            playsInline
            preload={
              plan?.mode === "remote-direct" || plan?.mode === "remote-hls"
                ? "metadata"
                : "auto"
            }
            onPlay={() => {
              playingRef.current = true;
              setPlaying(true);
              setNeedsGesture(false);
              revealChrome();
            }}
            onLoadedMetadata={() => {
              refreshOptions();
              const video = videoRef.current;
              if (video) {
                seekDirectResume(video, plan, resumeTries, pendingSeek.current != null);
                applyPartyFollow(video);
                requestPartyCatchup();
              }
            }}
            onLoadedData={() => {
              const video = videoRef.current;
              if (video) {
                seekDirectResume(video, plan, resumeTries, pendingSeek.current != null);
                applyPartyFollow(video);
              }
            }}
            onPlaying={() => {
              const video = videoRef.current;
              const pending = pendingSeek.current;
              if (video && pending != null && !playbackPositionsMatch(absolutePosition(video.currentTime, planRef.current), pending)) {
                return;
              }
              if (pending != null) {
                pendingSeek.current = null;
                seekKind.current = null;
                setRequestedPosition(null);
              }
              setLoading(false);
              if (video) {
                seekDirectResume(video, plan, resumeTries, false);
                applyPartyFollow(video);
              }
              if (healthReportedFor.current !== itemId) {
                healthReportedFor.current = itemId;
                reportSourceHealth(itemId, "available");
              }
            }}
            onSeeked={() => {
              const video = videoRef.current;
              const pending = pendingSeek.current;
              if (!video || pending == null || seekKind.current === "restart") {
                return;
              }
              const actual = absolutePosition(video.currentTime, planRef.current);
              if (!playbackPositionsMatch(actual, pending)) {
                if (video.seeking) {
                  return;
                }
                rejectSeek(video, "Não foi possível avançar até esse ponto.");
                return;
              }
              pendingSeek.current = null;
              seekKind.current = null;
              setRequestedPosition(null);
              anchor.current = video.currentTime;
              setCurrent(video.currentTime);
              setLoading(false);
            }}
            onPause={() => {
              playingRef.current = false;
              setPlaying(false);
              window.clearTimeout(hideTimer.current);
              setChromeVisible(true);
              const video = videoRef.current;
              if (video) {
                rememberProgress(video.currentTime, video.duration || 0, true);
              }
            }}
            onTimeUpdate={() => {
              const video = videoRef.current;
              if (!video || scrubbing.current) {
                return;
              }
              const pending = pendingSeek.current;
              const actual = absolutePosition(video.currentTime, planRef.current);
              if (pending != null && !playbackPositionsMatch(actual, pending)) {
                return;
              }
              if (pending != null) {
                pendingSeek.current = null;
                seekKind.current = null;
                setRequestedPosition(null);
              }
              anchor.current = video.currentTime;
              setCurrent(video.currentTime);
              const position = absolutePosition(video.currentTime, plan);
              const timed = activeSkip(skipSegmentsRef.current, position, skippedSkip.current);
              const policy = skipPolicy.current;
              const immediate =
                timed != null &&
                ((timed.type === "intro" && policy.intro.mode === "immediate") ||
                  (timed.type === "credits" && policy.credits.mode === "immediate"));
              if (immediate && timed && getPartyRole() !== "guest") {
                runSkip(timed);
              }
              rememberProgress(video.currentTime, video.duration || 0, false);
              if (getPartyRole() === "host" && !video.paused) {
                const now = Date.now();
                if (partyBeat.current === 0) {
                  partyBeat.current = now;
                } else if (now - partyBeat.current > 8000) {
                  partyBeat.current = now;
                  reportTransport("play", absolutePosition(video.currentTime, plan));
                }
              }
            }}
            onProgress={() => {
              const video = videoRef.current;
              if (!video || video.buffered.length === 0) {
                return;
              }
              setBuffered(video.buffered.end(video.buffered.length - 1));
            }}
            onDurationChange={() => {
              const element = videoRef.current?.duration;
              const resolved = resolvePlaybackDuration(element, plan?.durationSeconds);
              if (resolved != null) {
                setDuration(resolved);
              }
              const probed = plan?.durationSeconds;
              if (
                !durationLogged.current &&
                probed &&
                typeof element === "number" &&
                Number.isFinite(element) &&
                element > 0 &&
                element < probed * 0.85
              ) {
                durationLogged.current = true;
                console.info("[atomix] duração do reprodutor divergente", {
                  mode: plan?.mode,
                  strategy: plan?.strategy,
                  container: plan?.container,
                  playerSeconds: element,
                  probeSeconds: probed,
                  positionSeconds: videoRef.current?.currentTime ?? null,
                });
              }
            }}
            onEnded={() => {
              const video = videoRef.current;
              const trusted = resolvePlaybackDuration(video?.duration, plan?.durationSeconds);
              if (!video || trusted == null) {
                return;
              }
              const playedTo = absolutePosition(video.currentTime, plan);
              if (playedTo >= trusted - 8) {
                return;
              }
              console.info("[atomix] fim prematuro ignorado", {
                mode: plan?.mode,
                positionSeconds: playedTo,
                probeSeconds: trusted,
              });
              hlsRef.current?.startLoad(video.currentTime);
              void video.play().catch(() => undefined);
            }}
            onWaiting={() => setLoading(true)}
            onVolumeChange={() => {
              const video = videoRef.current;
              if (!video) {
                return;
              }
              setMuted(video.muted || video.volume === 0);
              setVolume(video.volume);
            }}
            onError={() => {
              if (!ignoreError.current) {
                setMessage("Não foi possível reproduzir este vídeo.");
                reportSourceHealth(itemId, "unavailable");
              }
            }}
          >
          </video>
          {needsGesture && partyRole === "guest" && !message ? (
            <div className="watch-message">
              <p>
                {playing
                  ? "O filme está tocando sem som. Clique para ouvir."
                  : "Clique para acompanhar a reprodução da sala."}
              </p>
            </div>
          ) : null}
          {loading && !message && !needsGesture ? (
            <div className="watch-spinner" role="status" aria-label="Preparando o vídeo" />
          ) : null}
          {message ? (
            <div className="watch-message" role="alert">
              <p>{message}</p>
              <button
                type="button"
                className="watch-retry"
                onClick={(event) => {
                  event.stopPropagation();
                  setReloadKey((value) => value + 1);
                }}
              >
                Tentar de novo
              </button>
            </div>
          ) : null}
          <div className="watch-chrome">
            <header className="watch-top">
              <div className="watch-identity">
                <button
                  type="button"
                  className="watch-icon"
                  aria-label="Voltar"
                  onClick={(event) => {
                    event.stopPropagation();
                    void closePlayer();
                  }}
                >
                  <ChevronLeftIcon />
                </button>
                <div>
                  {title ? <h1>{title}</h1> : null}
                  {meta ? <p>{meta}</p> : null}
                </div>
              </div>
              <div className="watch-tools">
                <button
                  type="button"
                  className="watch-icon"
                  aria-label="Configurações de reprodução"
                  aria-expanded={panel === "settings"}
                  onClick={(event) => {
                    event.stopPropagation();
                    revealChrome();
                    showPanel(panel === "settings" ? null : "settings");
                  }}
                >
                  <SettingsIcon />
                </button>
                {pipEnabled ? (
                  <button
                    type="button"
                    className="watch-icon"
                    aria-label="Miniatura"
                    onClick={(event) => {
                      event.stopPropagation();
                      void togglePip();
                    }}
                  >
                    <PipIcon />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="watch-icon"
                  aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
                  onClick={(event) => {
                    event.stopPropagation();
                    void toggleFullscreen();
                  }}
                >
                  {isFullscreen ? <MinimizeIcon /> : <MaximizeIcon />}
                </button>
              </div>
            </header>
            {!message ? (
              <div className="watch-center">
                <button
                  type="button"
                  className="watch-skip"
                  aria-label="Retroceder 10 segundos"
                  onClick={(event) => {
                    event.stopPropagation();
                    skip(-10);
                  }}
                >
                  <ReplayIcon />
                </button>
                <button
                  type="button"
                  className="watch-play"
                  aria-label={playing ? "Pausar" : "Reproduzir"}
                  onClick={(event) => {
                    event.stopPropagation();
                    togglePlayback();
                  }}
                >
                  {playing ? <PauseIcon /> : <PlayIcon />}
                </button>
                <button
                  type="button"
                  className="watch-skip"
                  aria-label="Avançar 10 segundos"
                  onClick={(event) => {
                    event.stopPropagation();
                    skip(10);
                  }}
                >
                  <ForwardIcon />
                </button>
              </div>
            ) : null}
            <div className="watch-bottom">
              {segmentSkip && skipPrompt?.visible ? (
                <button
                  type="button"
                  className="watch-skip-intro"
                  onClick={(event) => {
                    event.stopPropagation();
                    runSkip(segmentSkip);
                  }}
                >
                  {skipPrompt.countdown ? (
                    <SegmentCountdown
                      key={segmentSkip.id}
                      seconds={skipPrompt.seconds}
                      playing={playing}
                      onDone={() => runSkip(segmentSkip)}
                    />
                  ) : null}
                  <span className="watch-skip-intro-content">
                    <SkipForwardIcon />
                    <span>{skipPrompt.label}</span>
                  </span>
                </button>
              ) : null}
              <div className="watch-timeline">
                <span>{formatClock(shown)}</span>
                <div
                  ref={barRef}
                  className="watch-progress"
                  role="slider"
                  tabIndex={0}
                  aria-label="Posição do vídeo"
                  aria-valuemin={0}
                  aria-valuemax={knownDuration ? Math.round(timeline) : 0}
                  aria-valuenow={Math.round(shown)}
                  aria-valuetext={
                    knownDuration
                      ? `${formatClock(shown)} de ${formatClock(timeline)}`
                      : formatClock(shown)
                  }
                  onPointerDown={(event) => {
                    if (!knownDuration) {
                      return;
                    }
                    scrubbing.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    const ratio = pointerRatio(event.clientX, event.currentTarget);
                    showPreview(ratio, event.currentTarget);
                    previewSeek(ratio);
                  }}
                  onPointerMove={(event) => {
                    if (!knownDuration) {
                      return;
                    }
                    const ratio = pointerRatio(event.clientX, event.currentTarget);
                    showPreview(ratio, event.currentTarget);
                    if (scrubbing.current) {
                      previewSeek(ratio);
                    }
                  }}
                  onPointerLeave={() => {
                    if (!scrubbing.current) {
                      previewTicket.current += 1;
                      setPreview(null);
                    }
                  }}
                  onPointerUp={() => {
                    const target = pendingSeek.current;
                    scrubbing.current = false;
                    if (target != null) {
                      void commitSeek(target);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowLeft") {
                      event.preventDefault();
                      skip(-10);
                    }
                    if (event.key === "ArrowRight") {
                      event.preventDefault();
                      skip(10);
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <i />
                  <b style={{ width: `${bufferedWidth}%` }} />
                  <em style={{ width: `${played}%` }} />
                  {preview && trick ? (
                    <span
                      className="watch-trickplay"
                      style={{
                        left: preview.left,
                        width: previewWidth,
                        aspectRatio: `${trick.tileWidth} / ${trick.tileHeight}`,
                        backgroundImage: `url("${preview.image}")`,
                        ...trickplayBackground(trick, preview.column, preview.row),
                      }}
                    >
                      <small>{formatClock(preview.time)}</small>
                    </span>
                  ) : null}
                </div>
                <span>{knownDuration ? formatClock(timeline) : "—"}</span>
              </div>
              <div className="watch-controls">
                <div className="watch-volume">
                  <button
                    type="button"
                    className="watch-icon"
                    aria-label={muted ? "Ativar som" : "Silenciar"}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleMute();
                    }}
                  >
                    {muted ? <SpeakerMutedIcon /> : <SpeakerIcon />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label="Volume"
                    value={muted ? 0 : volume}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      const video = videoRef.current;
                      if (!video) {
                        return;
                      }
                      const next = Number(event.target.value);
                      video.muted = next === 0;
                      video.volume = next;
                      if (next > 0) {
                        volumeMemory.current = next;
                      }
                    }}
                  />
                </div>
                <div className="watch-chips">
                  {sourceOptions.length > 0 ? (
                    <button
                      type="button"
                      className="watch-chip"
                      aria-expanded={panel === "source"}
                      aria-label="Fontes de reprodução"
                      onClick={(event) => {
                        event.stopPropagation();
                        revealChrome();
                        showPanel(panel === "source" ? null : "source");
                      }}
                    >
                      {sourceChipLabel}
                    </button>
                  ) : null}
                  {audioChoices.length > 0 ? (
                    <button
                      type="button"
                      className="watch-chip"
                      aria-expanded={panel === "audio"}
                      onClick={(event) => {
                        event.stopPropagation();
                        revealChrome();
                        showPanel(panel === "audio" ? null : "audio");
                      }}
                    >
                      {audioText}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={`watch-chip${subId ? " is-on" : ""}`}
                    aria-label="Legendas"
                    aria-expanded={panel === "subs"}
                    onClick={(event) => {
                      event.stopPropagation();
                      revealChrome();
                      showPanel(panel === "subs" ? null : "subs");
                    }}
                  >
                    <CaptionsIcon />
                    CC
                  </button>
                  <button
                    type="button"
                    className="watch-chip"
                    aria-expanded={panel === "quality"}
                    onClick={(event) => {
                      event.stopPropagation();
                      revealChrome();
                      showPanel(panel === "quality" ? null : "quality");
                    }}
                  >
                    {qualityText}
                  </button>
                </div>
              </div>
            </div>
          </div>
          {panel ? (
            <>
              <button
                type="button"
                className="watch-dismiss"
                aria-label="Fechar menu"
                onClick={(event) => {
                  event.stopPropagation();
                  showPanel(null);
                }}
              />
              <section
                className={`watch-panel ${panel === "settings" ? "is-top" : "is-bottom"}${panel === "info" ? " is-tech" : ""}`}
                role="menu"
                onClick={(event) => event.stopPropagation()}
              >
                {panel === "settings" ? (
                  <>
                    <h2>Configurações de reprodução</h2>
                    {sourceOptions.length > 0 ? (
                      <MenuRow
                        label="Fontes de reprodução"
                        value={
                          sourceOptions.length > 1
                            ? `${activeSource?.label ?? "Fonte"} · ${sourceOptions.length}`
                            : (activeSource?.label ?? "Fonte")
                        }
                        onClick={() => showPanel("source")}
                      />
                    ) : null}
                    <MenuRow label="Qualidade do vídeo" value={qualityText} onClick={() => showPanel("quality")} />
                    <MenuRow label="Informações técnicas" value="Ver" onClick={() => showPanel("info")} />
                    <MenuRow label="Velocidade de reprodução" value={rate === 1 ? "1.0x" : `${rate}x`} onClick={() => showPanel("speed")} />
                    {audioChoices.length > 0 ? (
                      <MenuRow
                        label="Áudio"
                        value={audioChoice?.label ?? "Áudio"}
                        onClick={() => showPanel("audio")}
                      />
                    ) : null}
                    <MenuRow
                      label="Legenda"
                      value={subChoices.find((item) => item.id === subId)?.label ?? "Desativadas"}
                      onClick={() => showPanel("subs")}
                    />
                  </>
                ) : null}
                {panel === "source" ? (
                  <>
                    <h2>Fontes de reprodução</h2>
                    <p className="watch-fact">
                      A posição atual é reaproveitada quando a nova fonte permite.
                    </p>
                    {sourceOptions.map((source) => (
                      <SelectRow
                        key={source.itemId}
                        label={formatSourceOptionLabel(source)}
                        selected={source.itemId === itemId}
                        availability={source.availability ?? "pending"}
                        onClick={() => chooseSource(source.itemId)}
                      />
                    ))}
                  </>
                ) : null}
                {panel === "audio" ? (
                  <>
                    <h2>Selecionar faixa de áudio</h2>
                    {audioChoices.map((choice) => (
                      <SelectRow
                        key={choice.id}
                        label={choice.label}
                        selected={choice.id === String(audioIndex)}
                        onClick={() => void chooseAudio(Number(choice.id))}
                      />
                    ))}
                  </>
                ) : null}
                {panel === "subs" ? (
                  <>
                    <h2>Selecionar legenda</h2>
                    <SelectRow
                      label="Desativadas"
                      selected={subId === null}
                      onClick={() => {
                        subtitleTouched.current = true;
                        void chooseSub(null);
                      }}
                    />
                    {subChoices.map((choice) => (
                      <SelectRow
                        key={choice.id}
                        label={choice.supported === false ? `${choice.label} · não suportada` : choice.label}
                        selected={choice.id === subId}
                        disabled={choice.supported === false}
                        onClick={() => {
                          subtitleTouched.current = true;
                          void chooseSub(choice.id);
                        }}
                      />
                    ))}
                  </>
                ) : null}
                {panel === "quality" ? (
                  <>
                    <h2>Qualidade do vídeo</h2>
                    <p className="watch-fact">
                      Arquivo: {resolutionText(fileWidth, fileHeight, fileClass) ?? "Indisponível"}
                    </p>
                    <p className="watch-fact">
                      {playbackSize && playbackClass
                        ? `Reprodução: ${resolutionText(playbackSize.width, playbackSize.height, playbackClass)}`
                        : "A resolução da reprodução ainda não foi confirmada."}
                    </p>
                    {qualities.map((choice) => (
                      <SelectRow
                        key={choice.id}
                        label={`Reprodução ${choice.label}`}
                        selected={choice.id === qualityId}
                        onClick={() => chooseQuality(choice.id)}
                      />
                    ))}
                  </>
                ) : null}
                {panel === "info" ? (
                  <>
                    <h2>Informações técnicas</h2>
                    <TechnicalFacts
                      view={technical.view}
                      onRefresh={technical.refresh}
                      compact
                    />
                  </>
                ) : null}
                {panel === "speed" ? (
                  <>
                    <h2>Velocidade de reprodução</h2>
                    {PLAYBACK_RATES.map((value) => (
                      <SelectRow
                        key={value}
                        label={value === 1 ? "1.0x" : `${value}x`}
                        selected={value === rate}
                        onClick={() => chooseRate(value)}
                      />
                    ))}
                  </>
                ) : null}
              </section>
            </>
          ) : null}
        </>
      ) : null}
    </div>,
    document.body,
  );
});

PlaybackTheater.displayName = "PlaybackTheater";

function MenuRow({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" onClick={onClick}>
      {label}
      <span>{value}</span>
    </button>
  );
}

function SelectRow({
  label,
  selected,
  disabled = false,
  availability,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  availability?: SourceAvailabilityStatus;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      disabled={disabled}
      className={selected ? "is-selected" : undefined}
      onClick={onClick}
    >
      <span className="watch-source-label">
        {availability ? (
          <i
            className={`watch-source-status is-${availability}`}
            aria-label={availabilityLabel(availability)}
            title={availabilityLabel(availability)}
          />
        ) : null}
        <span>{label}</span>
      </span>
      <i className="watch-radio" />
    </button>
  );
}

function availabilityLabel(status: SourceAvailabilityStatus) {
  if (status === "available") {
    return "Fonte disponível";
  }
  if (status === "unavailable") {
    return "Fonte indisponível";
  }
  if (status === "checking") {
    return "Verificando fonte";
  }
  if (status === "inconclusive") {
    return "Verificação inconclusiva";
  }
  return "Aguardando verificação";
}

function pointerRatio(clientX: number, node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
}

function enterTheaterFullscreen(node: HTMLElement) {
  if (!node.requestFullscreen || document.fullscreenElement === node) {
    return Promise.resolve();
  }
  return node.requestFullscreen().catch(() => undefined);
}

function tokenHeaders(): HeadersInit {
  const token = sessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function tryPlay(
  video: HTMLVideoElement,
  setNeedsGesture: (value: boolean) => void,
) {
  try {
    await video.play();
    setNeedsGesture(false);
  } catch {
    if (getPartyRole() === "guest") {
      video.muted = true;
      try {
        await video.play();
        setNeedsGesture(true);
        return;
      } catch {
        video.muted = false;
      }
    }
    setNeedsGesture(true);
  }
}

type NativeAudio = {
  length: number;
  [index: number]: { enabled: boolean; label: string; language: string };
};

function formatSourceOptionLabel(source: PlaybackSourceOption) {
  const origin =
    source.origin === "local"
      ? "Biblioteca"
      : source.origin === "addon"
        ? "Addon"
        : "Externa";
  const base = source.label?.trim() || source.libraryName?.trim() || origin;
  const quality = source.qualityLabel?.trim();
  if (quality && !base.includes(quality)) {
    return `${base} · ${quality}`;
  }
  return base;
}

function subtitleChoices(plan: PlaybackPlan): Choice[] {
  return (plan.subtitles ?? []).map((track) => ({
    id: track.id,
    language: track.language,
    supported: track.supported,
    label: mediaTrackLabel(track.language, track.codec),
  }));
}

function disableSubtitles(video: HTMLVideoElement) {
  for (let index = 0; index < video.textTracks.length; index += 1) {
    const track = video.textTracks[index];
    if (track.kind !== "metadata" && track.kind !== "chapters") {
      track.mode = "disabled";
    }
  }
}

function nativeAudioList(video: HTMLVideoElement) {
  return (video as HTMLVideoElement & { audioTracks?: NativeAudio }).audioTracks;
}

function readNativeAudio(video: HTMLVideoElement): Choice[] {
  const list = nativeAudioList(video);
  if (!list || list.length === 0) {
    return [];
  }
  return Array.from({ length: list.length }, (_, index) => {
    const track = list[index];
    return {
      id: String(index),
      language: track.language || null,
      label: track.label || languageLabel(track.language),
    };
  });
}

function readSubtitles(video: HTMLVideoElement): Choice[] {
  const choices: Choice[] = [];
  for (let index = 0; index < video.textTracks.length; index += 1) {
    const track = video.textTracks[index];
    if (track.kind === "metadata" || track.kind === "chapters") {
      continue;
    }
    choices.push({
      id: String(index),
      language: track.language || null,
      label: track.label || languageLabel(track.language),
    });
  }
  return choices;
}

function shownSubtitle(video: HTMLVideoElement) {
  for (let index = 0; index < video.textTracks.length; index += 1) {
    const track = video.textTracks[index];
    if (track.mode === "showing") {
      return String(index);
    }
  }
  return null;
}
