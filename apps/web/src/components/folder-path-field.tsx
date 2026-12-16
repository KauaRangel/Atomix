"use client";

import { useEffect, useRef, useState } from "react";
import { FolderIcon } from "@/components/icons";
import {
  authorizeLibraryRoot,
  listLibraryFolders,
  type LibraryFolderPage,
} from "@/lib/libraries";

export function FolderPathField({
  value,
  onChange,
}: {
  value: string;
  onChange: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<LibraryFolderPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    void load(value || undefined);
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
    // value is applied when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function load(dir?: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await listLibraryFolders(dir);
      setPage(next);
      if (next.path) {
        onChange(next.path);
      }
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Caminho inválido ou inacessível no servidor.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="folder-path-field" ref={rootRef}>
      <label className="form-field">
        Pasta do servidor
        <input
          value={value}
          placeholder="D:\\Midia\\Filmes"
          required
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setOpen(true)}
          onBlur={(event) => {
            const typed = event.target.value.trim();
            if (typed) {
              void load(typed);
            }
          }}
        />
      </label>
      {open ? (
        <div className="folder-path-panel">
          <p className="settings-library-path">
            {page?.locations ? "Unidades e pastas autorizadas" : page?.path || value || "…"}
          </p>
          {error ? (
            <p className="settings-status" data-state="error">
              {error}
            </p>
          ) : null}
          <div className="settings-library-actions">
            <button
              type="button"
              className="button button-secondary"
              disabled={busy || !page || page.locations}
              onClick={() => void load(page?.parent || undefined)}
            >
              Voltar
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => void load()}
            >
              Unidades
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={busy || !value.trim()}
              onClick={() => {
                void authorizeLibraryRoot(value.trim())
                  .then(() => load(value.trim()))
                  .catch((reason: unknown) =>
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : "Não foi possível autorizar esta pasta.",
                    ),
                  );
              }}
            >
              Autorizar pasta
            </button>
          </div>
          {busy && !page ? <p>Carregando pastas…</p> : null}
          <ul className="folder-browser-list">
            {(page?.directories ?? []).map((folder) => (
              <li key={folder.path}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void load(folder.path)}
                >
                  <FolderIcon />
                  <span>
                    <strong>{folder.name}</strong>
                    <small>{folder.path}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
