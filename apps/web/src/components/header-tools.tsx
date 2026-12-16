"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BellIcon, CalendarIcon, CloseIcon, DiceIcon } from "@/components/icons";
import { RandomRoulette } from "@/components/random-roulette";
import { ReleaseCalendar } from "@/components/release-calendar";
import { apiFetch, mediaSrc } from "@/lib/http";
import type { CatalogItem } from "@/lib/catalog";
import { titleHref } from "@/lib/catalog";
import Link from "next/link";

type Tool = "random" | "recent" | "calendar" | null;

type RecentPayload = { items: CatalogItem[]; notice: string | null };

export function HeaderTools({
  shortcuts,
}: {
  shortcuts: { random: boolean; recent: boolean; calendar: boolean };
}) {
  const [tool, setTool] = useState<Tool>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recent, setRecent] = useState<CatalogItem[] | null>(null);
  const [recentError, setRecentError] = useState<string | null>(null);
  const recentRef = useRef<HTMLDivElement>(null);
  const closeTool = useCallback(() => setTool(null), []);

  useEffect(() => {
    if (tool !== "recent") {
      return;
    }
    setRecent(null);
    setRecentError(null);
    void apiFetch("/libraries/recent")
      .then(async (response) => {
        const payload = (await response.json()) as RecentPayload;
        if (!response.ok) {
          setRecentError("Não foi possível carregar as novidades.");
          setRecent([]);
          return;
        }
        setRecent(payload.items ?? []);
        setNotice(payload.notice);
      })
      .catch(() => {
        setRecentError("Não foi possível carregar as novidades.");
        setRecent([]);
      });
  }, [tool]);

  useEffect(() => {
    if (tool !== "recent") {
      return;
    }
    function onPointer(event: PointerEvent) {
      const target = event.target as Element | null;
      if (recentRef.current?.contains(target) || target?.closest("[data-notice-toggle]")) {
        return;
      }
      setTool(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setTool(null);
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [tool]);

  if (!shortcuts.random && !shortcuts.recent && !shortcuts.calendar) {
    return null;
  }

  return (
    <div className="header-tools">
      {shortcuts.random ? (
        <button
          type="button"
          className="icon-button"
          aria-label="Escolher aleatório"
          aria-expanded={tool === "random"}
          onClick={() => setTool((current) => (current === "random" ? null : "random"))}
        >
          <DiceIcon />
        </button>
      ) : null}
      {shortcuts.recent ? (
        <button
          type="button"
          className="icon-button"
          aria-label="Notificações"
          data-notice-toggle=""
          aria-expanded={tool === "recent"}
          onClick={() => setTool((current) => (current === "recent" ? null : "recent"))}
        >
          <BellIcon />
        </button>
      ) : null}
      {shortcuts.calendar ? (
        <button
          type="button"
          className="icon-button"
          aria-label="Calendário de lançamentos"
          aria-expanded={tool === "calendar"}
          onClick={() => setTool((current) => (current === "calendar" ? null : "calendar"))}
        >
          <CalendarIcon />
        </button>
      ) : null}
      {tool === "random" ? <RandomRoulette onClose={closeTool} /> : null}
      {tool === "calendar" ? <ReleaseCalendar onClose={closeTool} /> : null}
      {tool === "recent" ? (
        <div className="notice-panel" ref={recentRef} role="dialog" aria-labelledby="notice-title">
          <header className="notice-head">
            <div>
              <h2 id="notice-title">Notificações</h2>
              <p>Adicionados recentemente à biblioteca.</p>
            </div>
            <button type="button" className="icon-button" aria-label="Fechar" onClick={() => setTool(null)}>
              <CloseIcon />
            </button>
          </header>
          {recent === null ? <p className="notice-empty">Carregando novidades…</p> : null}
          {recentError ? <p className="notice-empty">{recentError}</p> : null}
          {recent && recent.length === 0 && !recentError ? (
            <p className="notice-empty">{notice ?? "Nenhum título novo registrado."}</p>
          ) : null}
          {recent && recent.length > 0 ? (
            <ul className="notice-list">
              {recent.map((item) => (
                <li key={item.libraryItemId ?? `${item.type}-${item.tmdbId}`}>
                  <Link href={titleHref(item)} onClick={() => setTool(null)}>
                    {item.posterUrl ? (
                      <img src={mediaSrc(item.posterUrl) ?? undefined} alt="" />
                    ) : (
                      <span className="notice-poster" aria-hidden="true" />
                    )}
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {item.type === "series" ? "Série" : "Filme"}
                        {item.addedAt ? ` · ${formatAdded(item.addedAt)}` : ""}
                        {isFresh(item.addedAt) ? " · Novo" : ""}
                      </small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function formatAdded(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 10);
  }
  return date.toLocaleDateString("pt-BR");
}

function isFresh(value: string | null | undefined) {
  if (!value) {
    return false;
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    return false;
  }
  return Date.now() - time < 14 * 24 * 60 * 60 * 1000;
}
