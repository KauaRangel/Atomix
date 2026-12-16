"use client";

import { useMemo, useState } from "react";
import { GripIcon } from "@/components/icons";
import { ShelfRow } from "@/components/shelf-row";
import type { AppSettings, ShelfConfig } from "@/lib/catalog";
import { isCatalogArea, useDisplayPages } from "@/lib/display-pages";

type OrganizeShelvesFormProps = {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onPersist: (next: AppSettings) => Promise<void>;
  onEdit: (shelfId: string) => void;
};

type OrganizeGroup = {
  id: string;
  label: string;
  kind: "page" | "own";
};

export function OrganizeShelvesForm({
  settings,
  onChange,
  onPersist,
  onEdit,
}: OrganizeShelvesFormProps) {
  const displayPages = useDisplayPages();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const groups: OrganizeGroup[] = useMemo(
    () =>
      displayPages.map((page) => ({
        id: page.id,
        label: page.label,
        kind: "page" as const,
      })),
    [displayPages],
  );

  const activeId =
    selectedId && groups.some((group) => group.id === selectedId)
      ? selectedId
      : (groups[0]?.id ?? null);
  const group = groups.find((item) => item.id === activeId) ?? null;

  const shelves = group
    ? shelvesForPage(settings.shelves, group.id).filter(
        (shelf) => !shelf.libraryId || isEnabled(shelf, group.id, group.kind),
      )
    : [];

  function applyChange(next: AppSettings) {
    const previous = settings;
    onChange(next);
    void onPersist(next).catch((error: unknown) => {
      onChange(previous);
      setRemoveError(
        error instanceof Error
          ? error.message
          : "Não foi possível salvar a organização da estante.",
      );
    });
  }

  return (
    <section className="settings-card">
      <h2>Organizar estante</h2>
      <p>
        Arraste para reordenar. Remover desta página tira a prateleira da
        estante sem apagar a configuração. A exclusão definitiva fica em
        Prateleiras.
      </p>
      {groups.length > 0 ? (
        <div
          className="settings-segment settings-organize-pages"
          role="tablist"
          aria-label="Página da estante"
        >
          {groups.map((item) => {
            const selected = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className={
                  selected
                    ? "settings-segment-item is-active"
                    : "settings-segment-item"
                }
                onClick={() => {
                  setSelectedId(item.id);
                  setDraggingId(null);
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {removeError ? <p className="shelf-inline-error">{removeError}</p> : null}
      {group ? (
        <div className="settings-organize-group">
          {shelves.length === 0 ? (
            <p>Nenhuma prateleira configurada para esta página.</p>
          ) : (
            <ol className="settings-organize-list">
              {shelves.map((shelf) => {
                const enabled = isEnabled(shelf, group.id, group.kind);
                return (
                  <li
                    key={`${group.id}-${shelf.id}`}
                    className={`settings-organize-item is-compact${draggingId === shelf.id ? " is-dragging" : ""}`}
                    onDragOver={(event) => {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const originId = event.dataTransfer.getData("text/plain");
                      setDraggingId(null);
                      if (!originId || originId === shelf.id) {
                        return;
                      }
                      setRemoveError(null);
                      applyChange(
                        reorderPage(settings, group.id, originId, shelf.id),
                      );
                    }}
                  >
                    <ShelfRow
                      name={shelf.name}
                      active={enabled}
                      onEdit={() => onEdit(shelf.id)}
                      onRemove={() => {
                        setRemoveError(null);
                        applyChange(
                          removeFromGroup(settings, shelf.id, group.id, group.kind),
                        );
                      }}
                      onToggle={(next) => {
                        setRemoveError(null);
                        applyChange(
                          toggleVisibility(
                            settings,
                            shelf.id,
                            group.id,
                            group.kind,
                            next,
                          ),
                        );
                      }}
                      leading={
                        <button
                          type="button"
                          className="settings-grip"
                          draggable
                          aria-label={`Arrastar ${shelf.name}`}
                          onDragStart={(event) => {
                            setDraggingId(shelf.id);
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", shelf.id);
                          }}
                          onDragEnd={() => setDraggingId(null)}
                        >
                          <GripIcon />
                        </button>
                      }
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      ) : null}
    </section>
  );
}

function shelvesForPage(shelves: ShelfConfig[], pageId: string) {
  return shelves
    .filter((shelf) => !shelf.ownPage && shelfListedOnPage(shelf, pageId))
    .sort(
      (left, right) =>
        pageOrder(left, pageId) - pageOrder(right, pageId) ||
        left.position - right.position,
    );
}

function shelfListedOnPage(shelf: ShelfConfig, pageId: string) {
  const pageIds = shelf.pageIds ?? [];
  if (pageIds.includes(pageId)) {
    return true;
  }
  if (!isCatalogArea(pageId)) {
    return false;
  }
  const explicitCatalog = pageIds.filter(isCatalogArea);
  if (explicitCatalog.length > 0) {
    return false;
  }
  return shelf.areas.includes(pageId);
}

function pageOrder(shelf: ShelfConfig, pageId: string) {
  const value = shelf.areaPositions?.[pageId];
  return Number.isFinite(value) ? Number(value) : shelf.position;
}

function isEnabled(
  shelf: ShelfConfig,
  pageId: string,
  kind: OrganizeGroup["kind"],
) {
  if (shelf.hidden) {
    return false;
  }
  if (kind === "own") {
    return true;
  }
  return !(shelf.disabledAreas ?? []).includes(pageId);
}

function reorderPage(
  settings: AppSettings,
  pageId: string,
  originId: string,
  targetId: string,
) {
  const ordered = shelvesForPage(settings.shelves, pageId).map((shelf) => shelf.id);
  const from = ordered.indexOf(originId);
  const to = ordered.indexOf(targetId);
  if (from < 0 || to < 0) {
    return settings;
  }
  const next = [...ordered];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return {
    ...settings,
    shelves: settings.shelves.map((shelf) => {
      const index = next.indexOf(shelf.id);
      if (index < 0) {
        return shelf;
      }
      return {
        ...shelf,
        areaPositions: { ...shelf.areaPositions, [pageId]: index },
      };
    }),
  };
}

function removeFromGroup(
  settings: AppSettings,
  id: string,
  pageId: string,
  kind: OrganizeGroup["kind"],
): AppSettings {
  return {
    ...settings,
    shelves: settings.shelves.map((shelf) => {
      if (shelf.id !== id) {
        return shelf;
      }
      if (kind === "own" || shelf.ownPage) {
        return { ...shelf, ownPage: false };
      }
      const pageIds = (shelf.pageIds ?? []).filter((item) => item !== pageId);
      const disabled = new Set(shelf.disabledAreas ?? []);
      disabled.add(pageId);
      const remainingAreas = isCatalogArea(pageId)
        ? shelf.areas.filter((area) => area !== pageId)
        : shelf.areas;
      if (shelf.libraryId) {
        return {
          ...shelf,
          pageIds,
          disabledAreas: [...disabled],
          hidden: false,
        };
      }
      return {
        ...shelf,
        pageIds,
        areas: remainingAreas,
        disabledAreas: [...disabled],
        hidden: false,
      };
    }),
  };
}

function toggleVisibility(
  settings: AppSettings,
  id: string,
  pageId: string,
  kind: OrganizeGroup["kind"],
  enabled: boolean,
): AppSettings {
  return {
    ...settings,
    shelves: settings.shelves.map((shelf) => {
      if (shelf.id !== id) {
        return shelf;
      }
      if (kind === "own" || shelf.ownPage) {
        return { ...shelf, hidden: !enabled };
      }
      const current = new Set(shelf.disabledAreas ?? []);
      if (enabled) {
        current.delete(pageId);
      } else {
        current.add(pageId);
      }
      return {
        ...shelf,
        disabledAreas: [...current],
        hidden: false,
      };
    }),
  };
}
