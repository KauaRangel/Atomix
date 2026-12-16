"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CertificationBadge } from "@/components/certification-badge";
import { CloseIcon, PlayIcon } from "@/components/icons";
import { usePlayback } from "@/components/playback-provider";
import type { CatalogItem, TitleDetails } from "@/lib/catalog";
import { apiFetch, mediaSrc } from "@/lib/http";

type RandomPayload = { item: CatalogItem | null; notice: string | null };
type Stage = "invite" | "shuffling" | "holding" | "revealed" | "empty" | "error";
type Facts = {
  genres: string[];
  runtimeMinutes: number | null;
  certification: string | null;
  overview: string;
};

type Pose = { x: number; y: number; r: number; z: number; s: number; o: number };

export function RandomRoulette({ onClose }: { onClose: () => void }) {
  const { watch } = usePlayback();
  const [stage, setStage] = useState<Stage>("invite");
  const [pass, setPass] = useState(0);
  const [compact, setCompact] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches,
  );
  const [winner, setWinner] = useState<CatalogItem | null>(null);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [posterFailed, setPosterFailed] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const ticket = useRef(0);
  const running = useRef(false);
  const busy = stage === "shuffling" || stage === "holding";
  const count = compact ? 5 : 7;
  const chosen = Math.round((count - 1) / 2);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        ticket.current += 1;
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  function close() {
    ticket.current += 1;
    onClose();
  }

  async function begin(excludeId?: string) {
    if (busy || running.current) {
      return;
    }
    running.current = true;
    const run = ticket.current + 1;
    ticket.current = run;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setCompact(window.matchMedia("(max-width: 720px)").matches);
    setWinner(null);
    setFacts(null);
    setPosterFailed(false);
    setBackdropFailed(false);
    setStage("shuffling");
    setPass(reduced ? 6 : 1);
    try {
      const params = new URLSearchParams();
      if (excludeId) {
        params.set("exclude", excludeId);
      }
      const pending = apiFetch(`/libraries/random?${params.toString()}`).then(async (response) => ({
        response,
        payload: (await response.json()) as RandomPayload,
      }));
      if (!reduced) {
        await wait(540);
      }
      const { response, payload } = await pending;
      if (ticket.current !== run) {
        return;
      }
      if (!response.ok) {
        throw new Error("draw");
      }
      const item = payload.item?.libraryItemId ? payload.item : null;
      if (!item) {
        setPass(0);
        setStage("empty");
        running.current = false;
        return;
      }
      setWinner(item);
      const details = loadFacts(item);
      const passes = reduced ? [] : [2, 3, 4, 5];
      for (const next of passes) {
        if (ticket.current !== run) {
          return;
        }
        setPass(next);
        await wait(next === 5 ? 640 : 560);
      }
      if (ticket.current !== run) {
        return;
      }
      setPass(6);
      setStage("holding");
      await wait(reduced ? 160 : 900);
      if (ticket.current !== run) {
        return;
      }
      const loaded = await Promise.race([details, wait(500).then(() => null)]);
      if (ticket.current !== run) {
        return;
      }
      if (loaded) {
        setFacts(loaded);
      } else {
        void details.then((value) => {
          if (ticket.current === run) {
            setFacts(value);
          }
        });
      }
      setStage("revealed");
      running.current = false;
    } catch {
      if (ticket.current !== run) {
        return;
      }
      setPass(0);
      setStage("error");
      running.current = false;
    } finally {
      if (ticket.current !== run) {
        running.current = false;
      }
    }
  }

  function watchWinner() {
    if (!winner?.libraryItemId) {
      return;
    }
    watch({
      itemId: winner.libraryItemId,
      title: winner.title,
      meta: winner.year ?? undefined,
    });
    close();
  }

  const revealed = stage === "revealed" && winner;
  const backdrop = revealed && !backdropFailed ? mediaSrc(winner.backdropUrl, "hero") : null;
  const showFace = stage === "holding" || stage === "revealed";

  return createPortal(
    <div
      className={`mystery${stage === "invite" ? " is-invite" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mystery-title"
    >
      <div className="mystery-backdrop" aria-hidden="true">
        {backdrop ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={backdrop}
            alt=""
            onError={() => setBackdropFailed(true)}
          />
        ) : null}
      </div>
      <button type="button" className="icon-button mystery-close" aria-label="Fechar" onClick={close}>
        <CloseIcon />
      </button>
      <div className="mystery-stage">
        {stage !== "revealed" ? (
          <div className="mystery-copy">
            <h2 id="mystery-title" className={stage === "shuffling" || stage === "holding" ? "mystery-sr" : undefined}>
              O que vamos assistir hoje?
            </h2>
            {stage === "empty" ? (
              <p className="mystery-note" role="status">
                Não há títulos na biblioteca para sortear agora.
              </p>
            ) : null}
            {stage === "error" ? (
              <p className="mystery-note" role="status">
                Não foi possível sortear agora.
              </p>
            ) : null}
          </div>
        ) : null}
        {stage === "shuffling" ? (
          <p className="mystery-note" role="status">
            Embaralhando.
          </p>
        ) : null}
        {stage !== "empty" && stage !== "error" ? (
          <div className="mystery-deck" aria-hidden="true">
            {Array.from({ length: count }, (_, index) => {
              const pose = cardPose(index, count, pass, compact);
              const selected = index === chosen && (stage === "holding" || stage === "revealed");
              return (
                <div
                  key={index}
                  className={`mystery-card${selected ? " is-chosen" : ""}${stage === "revealed" && selected ? " is-open" : ""}`}
                  style={{
                    ["--x" as string]: `${pose.x}px`,
                    ["--y" as string]: `${pose.y}px`,
                    ["--r" as string]: `${pose.r}deg`,
                    ["--z" as string]: pose.z,
                    ["--s" as string]: pose.s,
                    ["--o" as string]: pose.o,
                  }}
                >
                  <div className="mystery-card-inner">
                    <div className="mystery-card-back">
                      <CardBack />
                    </div>
                    <div className="mystery-card-face">
                      {selected && showFace && winner ? (
                        <>
                          {winner.posterUrl && !posterFailed ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={mediaSrc(winner.posterUrl, "card") ?? undefined}
                              alt=""
                              onError={() => setPosterFailed(true)}
                            />
                          ) : (
                            <strong>{winner.title}</strong>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
        {stage === "invite" || stage === "empty" || stage === "error" ? (
          <div className="mystery-actions">
            {stage !== "empty" ? (
              <button type="button" className="button button-primary" onClick={() => void begin()}>
                {stage === "error" ? "Tentar de novo" : "Começar sorteio"}
              </button>
            ) : null}
            <button type="button" className="button button-quiet" onClick={close}>
              Voltar
            </button>
          </div>
        ) : null}
        {revealed ? (
          <Result
            item={winner}
            facts={facts}
            onWatch={watchWinner}
            onAgain={() => void begin(winner.libraryItemId ?? undefined)}
            onClose={close}
          />
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

function Result({
  item,
  facts,
  onWatch,
  onAgain,
  onClose,
}: {
  item: CatalogItem;
  facts: Facts | null;
  onWatch: () => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const overview = (facts?.overview || item.overview || "").trim();
  const genres = facts?.genres ?? [];
  const certification = facts?.certification ?? null;
  const runtime = facts?.runtimeMinutes ?? null;
  return (
    <div className="mystery-result">
      <h2 id="mystery-title">{item.title}</h2>
      {item.year || runtime || certification ? (
        <div className="mystery-meta">
          {item.year ? <span>{item.year}</span> : null}
          {runtime ? <span>{formatRuntime(runtime)}</span> : null}
          {certification ? <CertificationBadge value={certification} /> : null}
        </div>
      ) : null}
      {genres.length > 0 ? (
        <div className="mystery-genres">
          {genres.map((genre) => (
            <span key={genre}>{genre}</span>
          ))}
        </div>
      ) : null}
      {overview ? <p className="mystery-overview">{overview}</p> : null}
      <div className="mystery-actions">
        <button type="button" className="button button-primary" onClick={onWatch}>
          <PlayIcon />
          Assistir agora
        </button>
        <button type="button" className="button button-secondary" onClick={onAgain}>
          Sortear novamente
        </button>
        <button type="button" className="button button-quiet" onClick={onClose}>
          Voltar
        </button>
      </div>
    </div>
  );
}

function CardBack() {
  return (
    <div className="mystery-mark">
      <svg viewBox="0 0 80 110" fill="none" aria-hidden="true">
        <rect x="14" y="16" width="52" height="78" rx="3" stroke="currentColor" strokeWidth="0.8" opacity="0.45" />
        <path d="M40 28 L58 55 L40 82 L22 55 Z" stroke="currentColor" strokeWidth="1.4" />
        <path d="M40 40 L49 55 L40 70 L31 55 Z" fill="currentColor" />
      </svg>
    </div>
  );
}

function cardPose(index: number, count: number, pass: number, compact: boolean): Pose {
  const mid = (count - 1) / 2;
  const slot = index - mid;
  const side = slot < 0 ? -1 : 1;
  const scale = compact ? 0.62 : 1;
  const pose = rawPose(index, count, pass, slot, side);
  return { ...pose, x: pose.x * scale, y: pose.y * scale };
}

function rawPose(index: number, count: number, pass: number, slot: number, side: number): Pose {
  const mid = Math.round((count - 1) / 2);
  if (pass <= 0) {
    return { x: slot * 10, y: slot * 5, r: slot * 2.2, z: index + 1, s: 1, o: 1 };
  }
  if (pass === 1) {
    return { x: side * (132 + Math.abs(slot) * 18), y: slot * 12, r: side * -13, z: side < 0 ? index : 20 + index, s: 1, o: 1 };
  }
  if (pass === 2) {
    return { x: -side * (124 + Math.abs(slot) * 14), y: -slot * 16, r: side * 11, z: side < 0 ? 28 + index : index, s: 1, o: 1 };
  }
  if (pass === 3) {
    const over = index % 2 === 0;
    return { x: slot * 26, y: over ? -86 : 78, r: over ? -8 : 9, z: over ? 36 + index : index, s: 1, o: 1 };
  }
  if (pass === 4) {
    return { x: side * (104 + Math.abs(slot) * 12), y: slot * 8, r: side * 7, z: 12 + ((index * 3) % count), s: 1, o: 1 };
  }
  if (pass === 5) {
    return { x: slot * 16, y: Math.abs(slot) * 7, r: slot * 3.5, z: index + 2, s: 0.98, o: 1 };
  }
  if (index === mid) {
    return { x: 0, y: 0, r: 0, z: 40, s: 1.06, o: 1 };
  }
  return { x: slot * 34, y: 48, r: slot * 7, z: 1, s: 0.84, o: 0 };
}

async function loadFacts(item: CatalogItem): Promise<Facts> {
  const fallback: Facts = {
    genres: [],
    runtimeMinutes: null,
    certification: itemCertification(item),
    overview: item.overview ?? "",
  };
  if (!(item.tmdbId > 0) || item.localOnly) {
    return fallback;
  }
  try {
    const response = await apiFetch(`/titles/${item.type}/${item.tmdbId}`);
    if (!response.ok) {
      return fallback;
    }
    const details = (await response.json()) as TitleDetails;
    return {
      genres: (details.genres ?? []).map((genre) => genre.name).filter(Boolean).slice(0, 3),
      runtimeMinutes: details.runtimeMinutes ?? null,
      certification: details.certification ?? null,
      overview: details.overview || fallback.overview,
    };
  } catch {
    return fallback;
  }
}

function itemCertification(item: CatalogItem) {
  const value = (item as CatalogItem & { certification?: string | null }).certification;
  return value?.trim() || null;
}

function formatRuntime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) {
    return `${rest} min`;
  }
  if (rest === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${rest}min`;
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
