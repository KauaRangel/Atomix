"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DownloadableSource } from "@/lib/catalog";
import {
  formatBytes,
  languageLabel,
  saveDownload,
  type DownloadProgress,
} from "@/lib/download-save";
import { apiFetch } from "@/lib/http";

type Phase = "loading" | "ready" | "downloading" | "done" | "error";

export function DownloadSourcesModal({
  itemId,
  kind,
  episodeTitle,
  onClose,
}: {
  itemId: string;
  kind: "movie" | "episode";
  episodeTitle?: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const [phase, setPhase] = useState<Phase>("loading");
  const [sources, setSources] = useState<DownloadableSource[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setPhase("loading");
    setMessage(null);
    void apiFetch(`/playback/download/sources?item=${encodeURIComponent(itemId)}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as
          | { sources?: DownloadableSource[]; message?: string }
          | null;
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          setPhase("error");
          setMessage(body?.message || "Não foi possível listar as fontes de download.");
          setSources([]);
          return;
        }
        setSources(Array.isArray(body?.sources) ? body.sources : []);
        setPhase("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setPhase("error");
          setMessage("Não foi possível listar as fontes de download.");
          setSources([]);
        }
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [itemId]);

  async function startDownload(source: DownloadableSource) {
    if (phase === "downloading" || source.downloadable === false) {
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setActiveId(source.itemId);
    setPhase("downloading");
    setProgress(null);
    setMessage(null);

    const suggested =
      kind === "episode" && episodeTitle
        ? `${episodeTitle}.${source.format || "mp4"}`
        : undefined;

    const result = await saveDownload({
      itemId: source.itemId,
      episodeTitle: kind === "episode" ? episodeTitle : undefined,
      suggestedName: suggested,
      signal: controller.signal,
      onProgress: setProgress,
    });

    if (controller.signal.aborted) {
      setPhase("ready");
      setActiveId(null);
      setProgress(null);
      setMessage(!result.ok ? result.message : "Download cancelado.");
      return;
    }

    if (!result.ok) {
      setPhase("ready");
      setActiveId(null);
      setProgress(null);
      setMessage(result.message);
      return;
    }

    if (result.mode === "anchor") {
      setPhase("done");
      setMessage("Download iniciado no navegador.");
      window.setTimeout(() => {
        setPhase("ready");
        setActiveId(null);
        setMessage(null);
      }, 2200);
      return;
    }

    setPhase("done");
    setProgress({
      receivedBytes: progress?.receivedBytes ?? 0,
      totalBytes: progress?.totalBytes ?? null,
      percent: 100,
    });
    setMessage("Download concluído.");
    window.setTimeout(() => {
      setPhase("ready");
      setActiveId(null);
      setProgress(null);
      setMessage(null);
    }, 1800);
  }

  function cancelDownload() {
    abortRef.current?.abort();
  }

  const empty =
    phase === "ready" && sources.length === 0
      ? "Nenhuma fonte encontrada para este título."
      : null;

  const modal = (
    <div className="technical-modal download-sources-modal" role="presentation">
      <button
        type="button"
        className="technical-modal-backdrop"
        aria-label="Fechar"
        onClick={onClose}
      />
      <section
        className="technical-modal-card download-sources-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="media-dialog-head">
          <div>
            <h2 id={titleId}>Baixar</h2>
            <p>
              {kind === "movie"
                ? "Escolha a fonte do arquivo"
                : "Escolha a fonte do episódio"}
            </p>
          </div>
          <div className="download-sources-head-actions">
            {phase === "downloading" ? (
              <button type="button" className="button button-secondary" onClick={cancelDownload}>
                Cancelar
              </button>
            ) : null}
            <button type="button" className="button button-secondary" onClick={onClose}>
              Fechar
            </button>
          </div>
        </header>

        {phase === "loading" ? (
          <p className="download-sources-status">Buscando fontes baixáveis…</p>
        ) : null}

        {empty ? <p className="download-sources-empty">{empty}</p> : null}

        {sources.length > 0 ? (
          <ul className="download-sources-list">
            {sources.map((source) => {
              const canDownload = source.downloadable !== false;
              const meta = sourceMeta(source, canDownload);
              const size = sourceSizeDisplay(source, canDownload);
              const busy = phase === "downloading" && activeId === source.itemId;
              return (
                <li
                  key={source.itemId}
                  className={
                    canDownload
                      ? "download-source-row"
                      : "download-source-row is-disabled"
                  }
                >
                  <div className="download-source-copy">
                    <p className="download-source-title">{source.label}</p>
                    {meta.length > 0 ? (
                      <p className="download-source-meta">{meta.join(" · ")}</p>
                    ) : null}
                    {size ? (
                      <p
                        className={
                          size.known
                            ? "download-source-size"
                            : "download-source-size is-unknown"
                        }
                        title={
                          size.known
                            ? undefined
                            : "Não foi possível obter o tamanho"
                        }
                      >
                        {size.label}
                      </p>
                    ) : null}
                    {busy && progress ? (
                      <p className="download-source-progress" aria-live="polite">
                        {progress.percent != null
                          ? `${progress.percent}%`
                          : formatBytes(progress.receivedBytes) || "Baixando…"}
                        {progress.totalBytes != null
                          ? ` · ${formatBytes(progress.receivedBytes)} / ${formatBytes(progress.totalBytes)}`
                          : null}
                      </p>
                    ) : null}
                  </div>
                  {canDownload ? (
                    <button
                      type="button"
                      className="button button-play"
                      disabled={phase === "downloading" || phase === "loading"}
                      onClick={() => void startDownload(source)}
                    >
                      {busy ? "Baixando…" : "Baixar"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled
                      title={
                        source.unavailableReason ||
                        "Esta fonte só permite streaming e não pode ser baixada."
                      }
                    >
                      Indisponível
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}

        {message ? (
          <p className="download-sources-message" role="status">
            {message}
          </p>
        ) : null}

        {phase === "error" && message ? (
          <p className="download-sources-hint">Feche e tente novamente em instantes.</p>
        ) : null}
      </section>
    </div>
  );

  if (typeof document === "undefined") {
    return null;
  }
  return createPortal(modal, document.body);
}

function sourceMeta(source: DownloadableSource, canDownload: boolean) {
  const parts: string[] = [];
  if (source.origin === "local") {
    parts.push("Biblioteca local");
  } else if (source.libraryName) {
    parts.push(source.libraryName);
  }
  if (source.qualityLabel) {
    parts.push(source.qualityLabel);
  }
  if (source.format) {
    parts.push(source.format.toUpperCase());
  }
  const language = languageLabel(source.languageHint);
  if (language) {
    parts.push(language);
  }
  if (source.subtitleCount != null && source.subtitleCount > 0) {
    parts.push(
      source.subtitleCount === 1 ? "1 legenda" : `${source.subtitleCount} legendas`,
    );
  }
  if (!canDownload && source.unavailableReason) {
    parts.push(source.unavailableReason);
  }
  return parts;
}

function sourceSizeDisplay(source: DownloadableSource, canDownload: boolean) {
  if (!canDownload) {
    return null;
  }
  if (source.sizeBytes != null && source.sizeBytes > 0) {
    const formatted = formatBytes(source.sizeBytes);
    return formatted ? { known: true as const, label: `Tamanho: ${formatted}` } : null;
  }
  return { known: false as const, label: "Tamanho indisponível" };
}
