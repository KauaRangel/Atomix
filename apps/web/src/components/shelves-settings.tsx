"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BinIcon } from "@/components/icons";
import { HeadingWithTip } from "@/components/info-tip";
import { ShelfRow } from "@/components/shelf-row";
import { newShelf, ShelfWizard } from "@/components/shelf-wizard";
import type { AppSettings, CatalogMediaType, ShelfConfig } from "@/lib/catalog";
import { type DisplayPage, useDisplayPages } from "@/lib/display-pages";
import { apiBase } from "@/lib/http";

export const NEW_SHELF_ID = "__new__";

export function ShelvesSettings({
  settings,
  onChange,
  onPersist,
  selectedId,
  onSelect,
  onDiscover,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onPersist: (next: AppSettings) => Promise<void>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDiscover?: () => void;
}) {
  const creating = selectedId === NEW_SHELF_ID;
  const selected = creating
    ? newShelf(settings.shelves.length)
    : (settings.shelves.find((shelf) => shelf.id === selectedId) ?? null);
  if (selected) {
    return (
      <ShelfWizard
        key={creating ? "new-shelf" : selected.id}
        settings={settings}
        shelf={selected}
        creating={creating}
        onPersist={async (next) => {
          await onPersist(next);
          onSelect(null);
        }}
        onCancel={() => onSelect(null)}
      />
    );
  }
  return (
    <ShelfCardList
      settings={settings}
      onChange={onChange}
      onPersist={onPersist}
      onSelect={onSelect}
      onDiscover={onDiscover}
    />
  );
}

function ShelfCardList({
  settings,
  onChange,
  onPersist,
  onSelect,
  onDiscover,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onPersist: (next: AppSettings) => Promise<void>;
  onSelect: (id: string) => void;
  onDiscover?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | CatalogMediaType | "both">(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<"all" | "on" | "off">("all");
  const [pendingDelete, setPendingDelete] = useState<ShelfConfig | null>(null);
  const [closingDelete, setClosingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [covers, setCovers] = useState<string[]>([]);
  const displayPages = useDisplayPages();

  useEffect(() => {
    let active = true;
    void fetch(`${apiBase}/libraries/wall`)
      .then(async (response) => {
        if (!response.ok) {
          return [] as string[];
        }
        const body = (await response.json()) as {
          scenes?: Array<{ backdrop?: string }>;
          posters?: Array<{ src?: string }>;
        };
        const fromScenes = Array.isArray(body.scenes)
          ? body.scenes
              .map((scene) => scene.backdrop)
              .filter((src): src is string => Boolean(src?.startsWith("/media/")))
          : [];
        if (fromScenes.length > 0) {
          return fromScenes;
        }
        return Array.isArray(body.posters)
          ? body.posters
              .map((poster) => poster.src)
              .filter((src): src is string => Boolean(src?.startsWith("/media/")))
          : [];
      })
      .catch(() => [] as string[])
      .then((next) => {
        if (active) {
          setCovers(next);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const closeDelete = useCallback(() => {
    if (deleting || closingDelete) {
      return;
    }
    setClosingDelete(true);
    window.setTimeout(() => {
      setPendingDelete(null);
      setClosingDelete(false);
      setDeleteError(null);
    }, 140);
  }, [closingDelete, deleting]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete || deleting) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await persistDelete(settings, pendingDelete.id, onPersist);
      setPendingDelete(null);
      setClosingDelete(false);
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Não foi possível excluir a prateleira.",
      );
    } finally {
      setDeleting(false);
    }
  }, [deleting, onPersist, pendingDelete, settings]);

  const toggleShelf = useCallback(
    async (id: string, enabled: boolean) => {
      if (busyId) {
        return;
      }
      const previous = settings;
      setBusyId(id);
      setToggleError(null);
      try {
        await onPersist(setShelfEnabled(settings, id, enabled));
      } catch (error) {
        onChange(previous);
        setToggleError(
          error instanceof Error
            ? error.message
            : "Não foi possível atualizar a prateleira.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, onChange, onPersist, settings],
  );

  const filtered = [...settings.shelves]
    .sort((left, right) => left.position - right.position)
    .filter((shelf) => {
      const hay = shelf.name.toLowerCase();
      if (query.trim() && !hay.includes(query.trim().toLowerCase())) {
        return false;
      }
      if (typeFilter === "both" && shelf.mediaTypes.length < 2) {
        return false;
      }
      if (typeFilter === "movie" || typeFilter === "series") {
        if (!shelf.mediaTypes.includes(typeFilter)) {
          return false;
        }
      }
      const active = !shelf.hidden;
      if (statusFilter === "on" && !active) {
        return false;
      }
      if (statusFilter === "off" && active) {
        return false;
      }
      return true;
    });

  return (
    <section className="settings-card">
      <div className="settings-shelf-toolbar">
        <HeadingWithTip tip="Crie em etapas ou edite uma prateleira já salva.">
          Prateleiras
        </HeadingWithTip>
        <div className="settings-shelf-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => onDiscover?.()}
          >
            Descobrir listas
          </button>
          <button
            type="button"
            className="button button-bloom"
            onClick={() => onSelect(NEW_SHELF_ID)}
          >
            <span className="button-bloom-label">Criar prateleira</span>
          </button>
        </div>
      </div>
      <div className="settings-shelf-filters">
        <label>
          Pesquisar
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nome da prateleira"
          />
        </label>
        <label>
          Tipo
          <select
            value={typeFilter}
            onChange={(event) =>
              setTypeFilter(event.target.value as typeof typeFilter)
            }
          >
            <option value="all">Todos</option>
            <option value="movie">Filmes</option>
            <option value="series">Séries</option>
            <option value="both">Filmes e séries</option>
          </select>
        </label>
        <label>
          Estado
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as typeof statusFilter)
            }
          >
            <option value="all">Todos</option>
            <option value="on">Ativas</option>
            <option value="off">Desativadas</option>
          </select>
        </label>
      </div>
      {toggleError ? <p className="shelf-inline-error">{toggleError}</p> : null}
      {filtered.length === 0 ? (
        <p>Nenhuma prateleira encontrada.</p>
      ) : (
        <ul className="settings-shelf-grid">
          {filtered.map((shelf) => (
            <li key={shelf.id}>
              <ShelfRow
                variant="tile"
                coverUrl={pickShelfCover(shelf.id, covers)}
                name={shelf.name}
                meta={shelfMeta(shelf)}
                placement={shelfPlacementLabel(shelf, displayPages)}
                active={!shelf.hidden}
                toggleDisabled={busyId === shelf.id}
                onEdit={() => onSelect(shelf.id)}
                onDelete={
                  shelf.libraryId
                    ? undefined
                    : () => {
                        setDeleteError(null);
                        setClosingDelete(false);
                        setPendingDelete(shelf);
                      }
                }
                onToggle={(enabled) => void toggleShelf(shelf.id, enabled)}
              />
            </li>
          ))}
        </ul>
      )}
      {pendingDelete ? (
        <DeleteShelfDialog
          name={pendingDelete.name}
          closing={closingDelete}
          deleting={deleting}
          error={deleteError}
          onCancel={closeDelete}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </section>
  );
}

function shelfMeta(shelf: ShelfConfig) {
  if (shelf.mode === "recent") {
    return "Adicionados recentemente";
  }
  if (shelf.mode === "continue") {
    return "Continuar assistindo";
  }
  if (shelf.mode === "favorites") {
    return "Favoritos";
  }
  if (shelf.mode === "collection") {
    return "Coleções personalizadas";
  }
  const types = shelf.mediaTypes
    .map((item) => (item === "movie" ? "Filmes" : "Séries"))
    .join(" e ");
  return types || undefined;
}

function shelfPlacementLabel(shelf: ShelfConfig, pages: DisplayPage[]) {
  const disabled = new Set(shelf.disabledAreas ?? []);
  const combined = [...new Set([...(shelf.pageIds ?? []), ...shelf.areas])].filter(
    (pageId) => !disabled.has(pageId),
  );
  if (combined.length === 0) {
    return shelf.ownPage ? "Página própria" : "Sem página";
  }

  const labelsById = new Map(pages.map((page) => [page.id, page.label]));
  const fallback: Record<string, string> = {
    home: "Início",
    movies: "Filmes",
    series: "Séries",
    animes: "Animes",
  };
  const labels = combined
    .map((pageId) => labelsById.get(pageId) ?? fallback[pageId] ?? null)
    .filter((label): label is string => Boolean(label));

  if (labels.length === 0) {
    return shelf.ownPage ? "Página própria" : "Sem página";
  }

  const catalogPages = pages.filter(
    (page) =>
      page.area === "home" ||
      page.area === "movies" ||
      page.area === "series" ||
      page.area === "animes",
  );
  if (
    catalogPages.length > 0 &&
    catalogPages.every((page) => combined.includes(page.id))
  ) {
    return "Todas";
  }
  if (labels.length === 1) {
    return labels[0]!;
  }
  if (labels.length === 2) {
    return `${labels[0]} e ${labels[1]}`;
  }
  return labels.join(", ");
}

async function persistDelete(
  settings: AppSettings,
  id: string,
  onPersist: (next: AppSettings) => Promise<void>,
) {
  const next = {
    ...settings,
    shelves: settings.shelves.filter((shelf) => shelf.id !== id),
  };
  await onPersist(next);
}

function setShelfEnabled(settings: AppSettings, id: string, enable: boolean): AppSettings {
  return {
    ...settings,
    shelves: settings.shelves.map((shelf) =>
      shelf.id === id ? { ...shelf, hidden: !enable } : shelf,
    ),
  };
}

/** Capa estável por prateleira a partir das artes da biblioteca. */
function pickShelfCover(shelfId: string, covers: string[]) {
  if (covers.length === 0) {
    return null;
  }
  let hash = 0;
  for (let index = 0; index < shelfId.length; index += 1) {
    hash = (hash * 31 + shelfId.charCodeAt(index)) >>> 0;
  }
  return covers[hash % covers.length] ?? null;
}

function DeleteShelfDialog({
  name,
  closing,
  deleting,
  error,
  onCancel,
  onConfirm,
}: {
  name: string;
  closing: boolean;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onCancel]);

  return createPortal(
    <div className={closing ? "shelf-confirm is-closing" : "shelf-confirm"} role="presentation">
      <button
        type="button"
        className="shelf-confirm-backdrop"
        aria-label="Fechar confirmação"
        disabled={deleting}
        onClick={onCancel}
      />
      <div
        className="shelf-confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span className="shelf-confirm-mark" aria-hidden="true">
          <BinIcon />
        </span>
        <h2 id={titleId}>Excluir prateleira?</h2>
        <p>
          Tem certeza de que deseja excluir a prateleira “{name}”? Essa ação não poderá ser desfeita.
        </p>
        {error ? <p className="shelf-confirm-error">{error}</p> : null}
        <div className="shelf-confirm-actions">
          <button
            ref={cancelRef}
            type="button"
            className="button button-secondary"
            disabled={deleting}
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button shelf-confirm-delete"
            disabled={deleting}
            onClick={onConfirm}
          >
            {deleting ? "Excluindo…" : "Excluir prateleira"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
