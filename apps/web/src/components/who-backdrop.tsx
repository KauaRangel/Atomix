"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiBase, mediaSrc } from "@/lib/http";

export type WhoScene = {
  title: string;
  backdrop: string;
  logo: string | null;
};

const EMPTY: WhoScene[] = [];
const ROTATE_MS = 10_000;

let scenesRequest: Promise<WhoScene[]> | null = null;

function loadWhoScenes() {
  scenesRequest ??= fetch(`${apiBase}/libraries/wall`)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error("wall");
      }
      const body = (await response.json()) as { scenes?: WhoScene[] };
      const scenes = Array.isArray(body.scenes)
        ? body.scenes.filter(
            (scene) =>
              scene?.title &&
              typeof scene.backdrop === "string" &&
              scene.backdrop.startsWith("/media/artwork"),
          )
        : [];
      if (!scenes.length) {
        scenesRequest = null;
      }
      return scenes;
    })
    .catch(() => {
      scenesRequest = null;
      return EMPTY;
    });
  return scenesRequest;
}

function shuffle<T>(items: T[]) {
  const next = [...items];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const left = next[index]!;
    next[index] = next[swap]!;
    next[swap] = left;
  }
  return next;
}

function preload(url: string) {
  return new Promise<void>((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
  });
}

function sceneImage(scene: WhoScene, kind: "hero" | "logo") {
  if (kind === "logo") {
    if (!scene.logo) {
      return null;
    }
    return mediaSrc(scene.logo, "card") ?? scene.logo;
  }
  return mediaSrc(scene.backdrop, "hero") ?? scene.backdrop;
}

type WhoBackdropProps = {
  ready: boolean;
  onReadyChange: (ready: boolean) => void;
};

export function WhoBackdrop({ ready, onReadyChange }: WhoBackdropProps) {
  const [scenes, setScenes] = useState<WhoScene[]>(EMPTY);
  const [layers, setLayers] = useState<[WhoScene | null, WhoScene | null]>([null, null]);
  const [front, setFront] = useState<0 | 1>(0);
  const indexRef = useRef(0);
  const frontRef = useRef<0 | 1>(0);
  const scenesRef = useRef<WhoScene[]>(EMPTY);
  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;

  const showScene = useCallback((scene: WhoScene, slot: 0 | 1) => {
    setLayers((current) => {
      const next: [WhoScene | null, WhoScene | null] = [...current];
      next[slot] = scene;
      return next;
    });
    setFront(slot);
    frontRef.current = slot;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadWhoScenes().then(async (raw) => {
      if (cancelled || raw.length === 0) {
        return;
      }
      const ordered = shuffle(raw);
      const first = ordered[0]!;
      await preload(sceneImage(first, "hero")!);
      if (first.logo) {
        void preload(sceneImage(first, "logo")!);
      }
      if (cancelled) {
        return;
      }
      scenesRef.current = ordered;
      setScenes(ordered);
      indexRef.current = 0;
      showScene(first, 0);
      onReadyChangeRef.current(true);
    });
    return () => {
      cancelled = true;
    };
  }, [showScene]);

  useEffect(() => {
    if (!ready || scenes.length < 2) {
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) {
      return;
    }
    let cancelled = false;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        void (async () => {
          const list = scenesRef.current;
          if (list.length < 2 || cancelled) {
            return;
          }
          const nextIndex = (indexRef.current + 1) % list.length;
          const next = list[nextIndex]!;
          await preload(sceneImage(next, "hero")!);
          if (next.logo) {
            void preload(sceneImage(next, "logo")!);
          }
          if (cancelled) {
            return;
          }
          const hidden: 0 | 1 = frontRef.current === 0 ? 1 : 0;
          indexRef.current = nextIndex;
          showScene(next, hidden);
          schedule();
        })();
      }, ROTATE_MS);
    };
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ready, scenes.length, showScene]);

  const current = layers[front];

  return (
    <>
      <div className="who-backdrop" aria-hidden="true">
        <div className="who-backdrop-fallback" />
        {([0, 1] as const).map((slot) => {
          const scene = layers[slot];
          if (!scene) {
            return null;
          }
          const src = sceneImage(scene, "hero");
          if (!src) {
            return null;
          }
          return (
            <div
              key={slot}
              className={
                ready && front === slot
                  ? "who-backdrop-layer is-visible"
                  : "who-backdrop-layer"
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" decoding="async" />
            </div>
          );
        })}
      </div>
      <div className="who-scrim" aria-hidden="true" />
      {ready && current?.logo ? (
        <div className="who-title-lockup" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={sceneImage(current, "logo") ?? undefined} alt="" decoding="async" />
        </div>
      ) : null}
    </>
  );
}
