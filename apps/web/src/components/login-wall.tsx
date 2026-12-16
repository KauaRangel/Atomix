"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { apiBase, mediaSrc } from "@/lib/http";

type LoginPoster = {
  title: string;
  src: string;
};

type WallLayout = {
  rows: number;
  length: number;
};

const SERVER_LAYOUT: WallLayout = { rows: 4, length: 16 };

let postersRequest: Promise<LoginPoster[]> | null = null;

function loadLoginPosters() {
  postersRequest ??= fetch(`${apiBase}/libraries/wall`)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error("wall");
      }
      const body = (await response.json()) as { posters?: LoginPoster[] };
      const posters = Array.isArray(body.posters)
        ? body.posters.filter((poster) => poster?.title && poster.src?.startsWith("/media/artwork"))
        : [];
      if (!posters.length) {
        postersRequest = null;
      }
      return posters;
    })
    .catch(() => {
      postersRequest = null;
      return [];
    });
  return postersRequest;
}

let layoutSnapshot: WallLayout = SERVER_LAYOUT;

function readLayout(): WallLayout {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const rows = width < 720 ? 2 : width < 1100 || height < 760 ? 3 : 4;
  const length = width < 720 ? 10 : Math.min(20, Math.max(12, Math.ceil(width / 130)));
  if (layoutSnapshot.rows === rows && layoutSnapshot.length === length) {
    return layoutSnapshot;
  }
  layoutSnapshot = { rows, length };
  return layoutSnapshot;
}

function subscribeLayout(onStoreChange: () => void) {
  window.addEventListener("resize", onStoreChange);
  return () => window.removeEventListener("resize", onStoreChange);
}

function fillRow(posters: LoginPoster[], count: number, offset: number) {
  const row: LoginPoster[] = [];
  for (let index = 0; index < count; index += 1) {
    const poster = posters[(offset + index) % posters.length];
    if (poster) {
      row.push(poster);
    }
  }
  return row;
}

export function LoginWall() {
  const wallRef = useRef<HTMLDivElement>(null);
  const [posters, setPosters] = useState<LoginPoster[]>(EMPTY);
  const layout = useSyncExternalStore(subscribeLayout, readLayout, () => SERVER_LAYOUT);

  useEffect(() => {
    let active = true;
    void loadLoginPosters().then((next) => {
      if (active) {
        setPosters(next);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const wall = wallRef.current;
    if (!wall || posters.length === 0) {
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fine = window.matchMedia("(pointer: fine)").matches;
    const onHide = () => {
      wall.dataset.paused = document.hidden ? "true" : "false";
    };
    document.addEventListener("visibilitychange", onHide);
    if (reduced || !fine) {
      return () => document.removeEventListener("visibilitychange", onHide);
    }

    let current: HTMLElement | null = null;
    const move = (event: PointerEvent) => {
      const poster = (event.target as Element | null)?.closest(".login-poster");
      const next = poster instanceof HTMLElement ? poster : null;
      if (current && current !== next) {
        current.style.removeProperty("--hx");
        current.style.removeProperty("--hy");
      }
      current = next;
      if (!next) {
        return;
      }
      const rect = next.getBoundingClientRect();
      next.style.setProperty("--hx", ((event.clientX - rect.left) / rect.width - 0.5).toFixed(3));
      next.style.setProperty("--hy", ((event.clientY - rect.top) / rect.height - 0.5).toFixed(3));
    };
    const leave = () => {
      current?.style.removeProperty("--hx");
      current?.style.removeProperty("--hy");
      current = null;
    };

    wall.addEventListener("pointermove", move, { passive: true });
    wall.addEventListener("pointerleave", leave);
    return () => {
      wall.removeEventListener("pointermove", move);
      wall.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [posters.length]);

  if (posters.length === 0) {
    return null;
  }

  return (
    <div className="login-wall" ref={wallRef} aria-hidden="true">
      <div className="login-wall-scene">
        {Array.from({ length: layout.rows }, (_, row) => {
          const sequence = fillRow(posters, layout.length, row * 5);
          return (
            <div className="login-wall-row" data-row={row} key={row}>
              <div className="login-wall-track">
                {[0, 1].map((copy) => (
                  <div className="login-wall-set" key={copy}>
                    {sequence.map((poster, index) => (
                      <div className="login-poster" key={`${copy}-${index}-${poster.src}`}>
                        <img
                          src={mediaSrc(poster.src, "card") ?? poster.src}
                          alt=""
                          width={172}
                          height={258}
                          decoding="async"
                          loading={row === 0 && copy === 0 && index < 4 ? "eager" : "lazy"}
                          draggable={false}
                          onError={(event) => {
                            event.currentTarget.classList.add("is-broken");
                          }}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="login-wall-shade" />
    </div>
  );
}

const EMPTY: LoginPoster[] = [];
