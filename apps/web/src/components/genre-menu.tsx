"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons";
import type { CatalogGenre } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";

type GenreMenuProps = {
  area: "movies" | "series";
  selectedId: number | null;
  onSelect: (id: number | null) => void;
};

export function GenreMenu({ area, selectedId, onSelect }: GenreMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const path = area === "movies" ? "/catalog/genres/movies" : "/catalog/genres/series";
  const { data: genres, status, message } = useCatalog<CatalogGenre[]>(path);
  const selected = genres?.find((genre) => genre.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="genre-menu" ref={rootRef}>
      <button
        type="button"
        className="genre-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        {selected ? selected.name : "Gêneros"}
        <ChevronDownIcon className="genre-menu-caret" />
      </button>
      {open ? (
        <div id={menuId} className="genre-menu-panel" role="menu">
          <button
            type="button"
            className={!selectedId ? "genre-menu-option is-active" : "genre-menu-option"}
            role="menuitemradio"
            aria-checked={!selectedId}
            onClick={() => {
              onSelect(null);
              setOpen(false);
            }}
          >
            Todos os gêneros
          </button>
          {status === "error" ? (
            <p className="genre-menu-status" role="status">
              {message ?? "Não foi possível carregar os gêneros."}
            </p>
          ) : null}
          {(genres ?? []).map((genre) => (
            <button
              key={genre.id}
              type="button"
              className={
                selectedId === genre.id
                  ? "genre-menu-option is-active"
                  : "genre-menu-option"
              }
              role="menuitemradio"
              aria-checked={selectedId === genre.id}
              onClick={() => {
                onSelect(selectedId === genre.id ? null : genre.id);
                setOpen(false);
              }}
            >
              {genre.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
