"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import {
  CloseIcon,
  GridViewIcon,
  ListPlusIcon,
  RowsViewIcon,
} from "@/components/icons";
import {
  fetchDiscoveryListDetail,
  type DiscoverListCard,
  type DiscoverListItem,
} from "@/lib/list-discovery";

type ViewMode = "grid" | "list";

type DiscoverListModalProps = {
  list: DiscoverListCard;
  busyImport: boolean;
  onClose: () => void;
  onImport: (item: DiscoverListCard) => void;
};

function itemKey(item: DiscoverListItem, index: number) {
  if (item.tmdbId != null) {
    return `${item.mediaType}-${item.tmdbId}`;
  }
  return `${item.title ?? "item"}-${item.year ?? "x"}-${index}`;
}

function countText(card: DiscoverListCard, loaded: number) {
  const total = card.itemCount ?? loaded;
  if (!total) {
    return null;
  }
  return `${total.toLocaleString("pt-BR")} ${total === 1 ? "item" : "itens"}`;
}

export function DiscoverListModal({
  list,
  busyImport,
  onClose,
  onImport,
}: DiscoverListModalProps) {
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState<ViewMode>("grid");
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [card, setCard] = useState(list);
  const [items, setItems] = useState<DiscoverListItem[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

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
    setStatus("loading");
    setError(null);
    setItems([]);
    setSelectedKey(null);
    setCard(list);
    void fetchDiscoveryListDetail({
      provider: list.provider,
      externalId: list.externalId,
      signal: controller.signal,
    })
      .then((detail) => {
        setCard(detail.card);
        setItems(detail.items);
        setStatus("ok");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setStatus("error");
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível carregar os títulos.",
        );
      });
    return () => controller.abort();
  }, [list]);

  if (!mounted) {
    return null;
  }

  const subtitle = countText(card, items.length);

  return createPortal(
    <div className="discover-list-overlay" role="presentation">
      <button
        type="button"
        className="discover-list-overlay-backdrop"
        aria-label="Fechar lista"
        onClick={onClose}
      />
      <div
        className="discover-list-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="discover-list-dialog-head">
          <div className="discover-list-dialog-title-block">
            <h2 id={titleId} className="discover-list-dialog-title">
              <RowsViewIcon />
              <span>{card.name}</span>
            </h2>
            {subtitle ? (
              <p className="discover-list-dialog-count">{subtitle}</p>
            ) : null}
          </div>

          <div className="discover-list-dialog-actions">
            <div
              className="discover-list-view-toggle"
              role="group"
              aria-label="Modo de visualização"
            >
              <button
                type="button"
                className={`discover-list-view-btn${
                  view === "grid" ? " is-active" : ""
                }`}
                aria-pressed={view === "grid"}
                onClick={() => setView("grid")}
              >
                <GridViewIcon />
                Grade
              </button>
              <button
                type="button"
                className={`discover-list-view-btn${
                  view === "list" ? " is-active" : ""
                }`}
                aria-pressed={view === "list"}
                onClick={() => setView("list")}
              >
                <RowsViewIcon />
                Lista
              </button>
            </div>
            <button
              type="button"
              className="icon-button discover-list-dialog-close"
              aria-label="Fechar"
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className="discover-list-dialog-body">
          {status === "loading" ? (
            <p className="discover-list-dialog-status">Carregando títulos…</p>
          ) : null}
          {status === "error" ? (
            <p className="discover-list-dialog-status is-error">
              {error || "Falha ao carregar a lista."}
            </p>
          ) : null}
          {status === "ok" && items.length === 0 ? (
            <p className="discover-list-dialog-status">
              Esta lista não tem títulos públicos para exibir.
            </p>
          ) : null}

          {status === "ok" && items.length > 0 && view === "grid" ? (
            <div className="discover-list-poster-grid" role="list">
              {items.map((item, index) => {
                const key = itemKey(item, index);
                const selected = selectedKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="listitem"
                    className={`discover-list-poster${
                      selected ? " is-selected" : ""
                    }`}
                    title={item.title ?? undefined}
                    aria-label={item.title ?? `Título ${index + 1}`}
                    aria-pressed={selected}
                    onClick={() =>
                      setSelectedKey((current) =>
                        current === key ? null : key,
                      )
                    }
                  >
                    {item.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.posterUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span className="discover-list-poster-fallback">
                        {item.title || "Sem pôster"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}

          {status === "ok" && items.length > 0 && view === "list" ? (
            <ul className="discover-list-rows">
              {items.map((item, index) => {
                const key = itemKey(item, index);
                const selected = selectedKey === key;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      className={`discover-list-row${
                        selected ? " is-selected" : ""
                      }`}
                      onClick={() =>
                        setSelectedKey((current) =>
                          current === key ? null : key,
                        )
                      }
                    >
                      <span className="discover-list-row-thumb" aria-hidden="true">
                        {item.posterUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.posterUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <span />
                        )}
                      </span>
                      <span className="discover-list-row-meta">
                        <strong>{item.title || "Sem título"}</strong>
                        <span>
                          {item.year ?? "—"}
                          {" · "}
                          {item.mediaType === "series" ? "Série" : "Filme"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        <footer className="discover-list-dialog-foot">
          <button
            type="button"
            className="button discover-list-add"
            disabled={busyImport || !card.listUrl}
            onClick={() => onImport(card)}
          >
            <ListPlusIcon />
            {busyImport ? "Importando…" : "Adicionar ao Atomix"}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
