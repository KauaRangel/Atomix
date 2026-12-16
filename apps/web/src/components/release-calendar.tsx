"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "@/components/icons";
import { apiFetch, mediaSrc } from "@/lib/http";
import type { CatalogItem } from "@/lib/catalog";
import { titleHref } from "@/lib/catalog";

type CalendarRelease = CatalogItem & {
  kind?: "movie" | "series" | "season" | "episode" | null;
  season?: number | null;
  label?: string | null;
};

type CalendarPayload = {
  month: string;
  items: CalendarRelease[];
  unscheduled?: CalendarRelease[];
  notice: string | null;
};

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function ReleaseCalendar({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const today = new Date();
  const [mounted, setMounted] = useState(false);
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 });
  const [items, setItems] = useState<CalendarRelease[]>([]);
  const [unscheduled, setUnscheduled] = useState<CalendarRelease[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    const month = `${cursor.year}-${String(cursor.month).padStart(2, "0")}`;
    setStatus("loading");
    setSelected(null);
    void apiFetch(`/libraries/calendar?month=${month}`, { signal: controller.signal })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as CalendarPayload | null;
        if (!response.ok || !payload) {
          setStatus("error");
          setItems([]);
          setUnscheduled([]);
          return;
        }
        setItems(payload.items ?? []);
        setUnscheduled(payload.unscheduled ?? []);
        setNotice(payload.notice);
        setStatus("ok");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus("error");
          setItems([]);
          setUnscheduled([]);
        }
      });
    return () => controller.abort();
  }, [cursor]);

  const cells = buildCells(cursor.year, cursor.month);
  const byDay = groupByDay(items);
  const selectedItems = selected ? byDay.get(selected) ?? [] : [];
  const todayKey = dateKey(today.getFullYear(), today.getMonth() + 1, today.getDate());

  function shift(delta: number) {
    setCursor((current) => {
      const next = new Date(current.year, current.month - 1 + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() + 1 };
    });
  }

  if (!mounted) {
    return null;
  }

  return createPortal(
    <div className="calendar-overlay" role="presentation">
      <button type="button" className="calendar-overlay-backdrop" aria-label="Fechar calendário" onClick={onClose} />
      <div
        className="calendar-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="calendar-title"
      >
        <header className="calendar-head">
          <h2 id="calendar-title">{monthTitle(cursor.year, cursor.month)}</h2>
          <div className="calendar-nav">
            <button type="button" className="button button-secondary" onClick={() => shift(-1)}>
              <ChevronLeftIcon />
              Anterior
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setCursor({ year: today.getFullYear(), month: today.getMonth() + 1 })}
            >
              Hoje
            </button>
            <button type="button" className="button button-secondary" onClick={() => shift(1)}>
              Próximo
              <ChevronRightIcon />
            </button>
            <button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </header>
        <p className="calendar-note">
          {notice ?? "Datas registradas no catálogo da biblioteca. O Atomix não separa cinema e streaming."}
        </p>
        {status === "error" ? <p className="notice-empty">Não foi possível carregar os lançamentos deste mês.</p> : null}
        <div className="calendar-grid" aria-label="Dias do mês">
          {WEEKDAYS.map((day) => (
            <span key={day} className="calendar-weekday">
              {day}
            </span>
          ))}
          {cells.map((cell) => {
            const releases = cell.inMonth ? byDay.get(cell.key) ?? [] : [];
            return (
              <button
                key={cell.key}
                type="button"
                className={`calendar-day${cell.inMonth ? "" : " is-outside"}${cell.key === todayKey ? " is-today" : ""}${cell.key === selected ? " is-selected" : ""}`}
                disabled={!cell.inMonth}
                onClick={() => setSelected(cell.key)}
              >
                <span>{cell.day}</span>
                {releases.length > 0 ? (
                  <span
                    className="calendar-dots"
                    aria-label={
                      releases.length === 1 ? "1 lançamento" : `${releases.length} lançamentos`
                    }
                  >
                    <i />
                    {releases.length > 1 ? <small>{releases.length}</small> : null}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <section className="calendar-details" aria-live="polite">
          {status === "loading" ? <p>Carregando lançamentos…</p> : null}
          {status === "ok" && items.length === 0 && unscheduled.length === 0 ? (
            <p>Nenhum lançamento registrado neste mês.</p>
          ) : null}
          {unscheduled.length > 0 ? (
            <div>
              <p>Neste mês, sem dia confirmado</p>
              <ul>
                {unscheduled.map((item) => (
                  <li key={`open-${item.type}-${item.tmdbId}-${item.label}`}>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        router.push(titleHref(item));
                      }}
                    >
                      <span>
                        <strong>{item.title}</strong>
                        <small>
                          {item.label ?? "Lançamento"} · dia ainda não confirmado
                        </small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {selected && selectedItems.length === 0 && status !== "loading" ? (
            <p>Nenhum lançamento neste dia.</p>
          ) : null}
          {selectedItems.length > 0 ? (
            <ul>
              {selectedItems.map((item) => (
                <li key={`${item.type}-${item.tmdbId}-${item.label ?? "item"}-${item.releaseDate}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      router.push(titleHref(item));
                    }}
                  >
                    {item.posterUrl ? (
                      <img src={mediaSrc(item.posterUrl) ?? undefined} alt="" />
                    ) : (
                      <span className="notice-poster" aria-hidden="true" />
                    )}
                    <span>
                      <strong>{item.title}</strong>
                      <small>
                        {item.label ?? (item.type === "series" ? "Série" : "Filme")}
                        {item.releaseDate ? ` · ${item.releaseDate}` : " · dia ainda não confirmado"}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </div>,
    document.body,
  );
}

function buildCells(year: number, month: number) {
  const first = new Date(year, month - 1, 1);
  const lead = first.getDay();
  const count = new Date(year, month, 0).getDate();
  const previousCount = new Date(year, month - 1, 0).getDate();
  const cells: Array<{ key: string; day: number; inMonth: boolean }> = [];
  for (let index = 0; index < lead; index += 1) {
    const day = previousCount - lead + index + 1;
    const date = new Date(year, month - 2, day);
    cells.push({
      key: dateKey(date.getFullYear(), date.getMonth() + 1, date.getDate()),
      day,
      inMonth: false,
    });
  }
  for (let day = 1; day <= count; day += 1) {
    cells.push({ key: dateKey(year, month, day), day, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const nextIndex = cells.length - (lead + count) + 1;
    const date = new Date(year, month, nextIndex);
    cells.push({
      key: dateKey(date.getFullYear(), date.getMonth() + 1, date.getDate()),
      day: date.getDate(),
      inMonth: false,
    });
  }
  return cells;
}

function groupByDay(items: CalendarRelease[]) {
  const map = new Map<string, CalendarRelease[]>();
  for (const item of items) {
    const day = item.releaseDate?.slice(0, 10);
    if (!day) {
      continue;
    }
    map.set(day, [...(map.get(day) ?? []), item]);
  }
  return map;
}

function dateKey(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthTitle(year: number, month: number) {
  const label = new Date(year, month - 1, 1).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
