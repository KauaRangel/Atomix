"use client";

import { useEffect, useState } from "react";
import { FolderIcon } from "@/components/icons";
import {
  authorizeLibraryRoot,
  listLibraryFolders,
  listLibraryRoots,
  revokeLibraryRoot,
  type LibraryFolderPage,
  type LibraryRootsPage,
} from "@/lib/libraries";

export function FolderBrowser({
  onClose,
  onSelect,
}: {
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const [page, setPage] = useState<LibraryFolderPage | null>(null);
  const [roots, setRoots] = useState<LibraryRootsPage>({
    directories: [],
    notice: null,
  });
  const [history, setHistory] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [authorizePath, setAuthorizePath] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setBusy(true);
      Promise.all([listLibraryRoots(), listLibraryFolders()])
        .then(([nextRoots, nextPage]) => {
          setRoots(nextRoots);
          setPage(nextPage);
        })
        .catch((reason: unknown) => {
          setError(
            reason instanceof Error
              ? reason.message
              : "Não foi possível ler as pastas autorizadas.",
          );
        })
        .finally(() => setBusy(false));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function load(dir?: string, recordHistory = false) {
    setBusy(true);
    setError(null);
    try {
      if (recordHistory && page && !page.locations) {
        setHistory((items) => [...items, page.path]);
      }
      const next = await listLibraryFolders(dir);
      setPage(next);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Não foi possível listar esta pasta.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function authorize() {
    if (!authorizePath.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await authorizeLibraryRoot(authorizePath.trim());
      setRoots(next);
      setAuthorizePath("");
      await load();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível autorizar esta pasta.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="folder-browser-overlay">
      <div
        className="folder-browser"
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-browser-title"
      >
        <div className="folder-browser-toolbar">
          <h3 id="folder-browser-title">Navegar pastas do servidor</h3>
          <button type="button" className="button button-secondary" onClick={onClose}>
            Fechar
          </button>
        </div>
        <p>
          Estas pastas existem na máquina da API, não no navegador. Autorize um
          diretório absoluto e depois entre nas subpastas.
        </p>
        <div className="folder-browser-authorize">
          <label>
            Autorizar pasta no servidor
            <input
              value={authorizePath}
              onChange={(event) => setAuthorizePath(event.target.value)}
              placeholder="D:\\Midia"
            />
          </label>
          <button
            type="button"
            className="button button-secondary"
            disabled={busy || !authorizePath.trim()}
            onClick={() => void authorize()}
          >
            Autorizar
          </button>
        </div>
        {roots.notice ? <p>{roots.notice}</p> : null}
        {error ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}
        <p className="settings-library-path">
          {page?.locations ? "Locais autorizados" : page?.path || "…"}
        </p>
        <div className="settings-library-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={busy || history.length === 0}
            onClick={() => {
              const previous = history[history.length - 1];
              setHistory((items) => items.slice(0, -1));
              void load(previous || undefined);
            }}
          >
            Voltar
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={busy || !page || page.locations}
            onClick={() => void load(page?.parent || undefined, true)}
          >
            Pasta acima
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={busy}
            onClick={() => {
              setHistory([]);
              void load();
            }}
          >
            Locais autorizados
          </button>
        </div>
        {busy && !page ? <p>Carregando pastas…</p> : null}
        {page && page.directories.length === 0 && !page.locations ? (
          <p>Não há subpastas visíveis aqui.</p>
        ) : null}
        <ul className="folder-browser-list">
          {(page?.directories ?? []).map((folder) => (
            <li key={folder.path}>
              <button
                type="button"
                onClick={() => void load(folder.path, true)}
                disabled={busy}
              >
                <FolderIcon />
                <span>
                  <strong>{folder.name}</strong>
                  <small>{folder.path}</small>
                </span>
              </button>
              {folder.source === "saved" ? (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    void revokeLibraryRoot(folder.path)
                      .then((next) => {
                        setRoots(next);
                        return load();
                      })
                      .catch((reason: unknown) =>
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "Não foi possível remover a autorização.",
                        ),
                      );
                  }}
                >
                  Remover autorização
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="folder-browser-footer">
          <button
            type="button"
            className="button button-primary"
            disabled={busy || !page || page.locations || !page.path}
            onClick={() => {
              if (page?.path) {
                onSelect(page.path);
                onClose();
              }
            }}
          >
            Selecionar esta pasta
          </button>
          <button type="button" className="button button-secondary" onClick={onClose}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
