"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BinIcon } from "@/components/icons";
import type { MediaTarget } from "@/components/media-dialog";
import { apiFetch } from "@/lib/http";

type RemovalPlan = {
  title: string;
  libraryName: string;
  folder: string;
  mode: "folder" | "files";
  files: string[];
};

export function MovieRemovalDialog({
  target,
  onClose,
}: {
  target: MediaTarget;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [busy, onClose]);

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/removal`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { message?: string } | RemovalPlan | null;
        if (!response.ok) {
          throw new Error(body && "message" in body && body.message ? body.message : "Não foi possível preparar a exclusão.");
        }
        setPlan(body as RemovalPlan);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Não foi possível preparar a exclusão.");
        }
      });
    return () => controller.abort();
  }, [target.itemId]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/libraries/items/${encodeURIComponent(target.itemId)}/removal`, {
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(body?.message ?? "Não foi possível excluir o filme.");
      }
      window.dispatchEvent(new Event("atomix-catalog-changed"));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível excluir o filme.");
      setBusy(false);
    }
  }

  const files = plan?.files.slice(0, 8) ?? [];
  const remaining = (plan?.files.length ?? 0) - files.length;

  return createPortal(
    <div className="shelf-confirm" role="presentation">
      <button
        type="button"
        className="shelf-confirm-backdrop"
        aria-label="Cancelar exclusão"
        disabled={busy}
        onClick={onClose}
      />
      <div className="shelf-confirm-card movie-removal-card" role="dialog" aria-modal="true" aria-labelledby="movie-removal-title">
        <span className="shelf-confirm-mark" aria-hidden="true">
          <BinIcon />
        </span>
        <h2 id="movie-removal-title">Remover {plan?.title ?? target.title}?</h2>
        {plan ? (
          <>
            <p className="movie-removal-folder">Pasta: {plan.folder}</p>
            <p>
              {plan.mode === "folder"
                ? "Os arquivos serão removidos permanentemente. A pasta inteira deste filme será excluída, incluindo o vídeo, o pôster, as miniaturas, os logotipos, as imagens de fundo, os arquivos NFO, as legendas e os demais arquivos que estão dentro dela."
                : "Os arquivos serão removidos permanentemente. Essa pasta também contém outros títulos, então ela não será excluída. Só os arquivos deste filme serão apagados."}
            </p>
            {plan.mode === "files" ? (
              <ul className="movie-removal-files">
                {files.map((file) => (
                  <li key={file}>{file}</li>
                ))}
                {remaining > 0 ? <li>e mais {remaining} arquivo(s)</li> : null}
              </ul>
            ) : null}
          </>
        ) : (
          <p>{error ?? "Conferindo a pasta do filme…"}</p>
        )}
        {error && plan ? <p className="shelf-confirm-error">{error}</p> : null}
        <div className="shelf-confirm-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="button shelf-confirm-delete"
            disabled={busy || !plan}
            onClick={() => void confirm()}
          >
            {busy ? "Excluindo…" : "Excluir permanentemente"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
