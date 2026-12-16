"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  PlaybackTheater,
  type PlaybackTheaterHandle,
} from "@/components/playback-theater";

export type WatchRequest = {
  itemId: string;
  title?: string;
  meta?: string;
  startSeconds?: number;
  afterClose?: () => void;
};

type PlaybackApi = {
  active: boolean;
  itemId: string | null;
  watch: (request: WatchRequest, options?: { fullscreen?: boolean }) => void;
  follow: (position: number, playing: boolean, immediate?: boolean) => void;
  clear: () => void;
};

const PlaybackContext = createContext<PlaybackApi | null>(null);

export function PlaybackRoot({ children }: { children: ReactNode }) {
  const theaterRef = useRef<PlaybackTheaterHandle>(null);
  const afterCloseRef = useRef<(() => void) | undefined>(undefined);
  const [session, setSession] = useState<WatchRequest | null>(null);

  const watch = useCallback((request: WatchRequest, options?: { fullscreen?: boolean }) => {
    afterCloseRef.current = request.afterClose;
    if (options?.fullscreen !== false) {
      theaterRef.current?.prepareFullscreen();
    }
    setSession(request);
    window.dispatchEvent(new CustomEvent("atomix-watch", { detail: request }));
  }, []);

  const follow = useCallback((position: number, playing: boolean, immediate?: boolean) => {
    theaterRef.current?.follow(position, playing, immediate);
  }, []);

  const clear = useCallback(() => {
    afterCloseRef.current = undefined;
    setSession(null);
  }, []);

  const replaceWatchItem = useCallback(
    (itemId: string, options?: { startSeconds?: number; clearMeta?: boolean }) => {
      setSession((current) =>
        current && current.itemId !== itemId
          ? {
              ...current,
              itemId,
              startSeconds: options?.startSeconds ?? 0,
              title: options?.clearMeta ? undefined : current.title,
              meta: options?.clearMeta ? undefined : current.meta,
            }
          : current,
      );
      if (window.location.pathname.startsWith("/assistir")) {
        const encoded = itemId
          .split("/")
          .map((part) => encodeURIComponent(part))
          .join("/");
        window.history.replaceState(null, "", `/assistir/${encoded}`);
      }
    },
    [],
  );

  const advance = useCallback(
    (itemId: string) => {
      replaceWatchItem(itemId, { startSeconds: 0, clearMeta: true });
    },
    [replaceWatchItem],
  );

  const switchSource = useCallback(
    (itemId: string, startSeconds = 0) => {
      replaceWatchItem(itemId, { startSeconds });
    },
    [replaceWatchItem],
  );

  const dismiss = useCallback(() => {
    const after = afterCloseRef.current;
    afterCloseRef.current = undefined;
    setSession(null);
    after?.();
  }, []);

  const api = useMemo<PlaybackApi>(
    () => ({
      active: session !== null,
      itemId: session?.itemId ?? null,
      watch,
      follow,
      clear,
    }),
    [session, watch, follow, clear],
  );

  return (
    <PlaybackContext.Provider value={api}>
      {children}
      <PlaybackTheater
        ref={theaterRef}
        itemId={session?.itemId ?? ""}
        active={session !== null}
        title={session?.title}
        meta={session?.meta}
        startSeconds={session?.startSeconds}
        onClose={dismiss}
        onNextEpisode={advance}
        onSwitchSource={switchSource}
      />
    </PlaybackContext.Provider>
  );
}

export function usePlayback() {
  const api = useContext(PlaybackContext);
  if (!api) {
    throw new Error("O reprodutor precisa estar dentro de PlaybackRoot.");
  }
  return api;
}

export function WatchButton({
  itemId,
  title,
  meta,
  startSeconds,
  className,
  children,
}: {
  itemId: string;
  title?: string;
  meta?: string;
  startSeconds?: number;
  className?: string;
  children: ReactNode;
}) {
  const { watch } = usePlayback();
  return (
    <button
      type="button"
      className={className}
      onClick={() => watch({ itemId, title, meta, startSeconds })}
    >
      {children}
    </button>
  );
}
