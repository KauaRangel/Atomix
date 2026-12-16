"use client";

import { useEffect, useState } from "react";
import { AvatarPicture } from "@/components/avatar-picture";
import { avatarFileLabel } from "@/lib/avatar-label";
import { apiFetch, mediaSrc } from "@/lib/http";

type CatalogItem = { id: string; name: string; mime: string; url: string };

export function AvatarPickerModal({
  onClose,
  onSelected,
}: {
  onClose: () => void;
  onSelected: (url: string | null) => void;
}) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch("/profile/avatars");
        const payload = (await response.json()) as {
          items?: CatalogItem[];
          selectedId?: string | null;
        };
        if (cancelled) {
          return;
        }
        setItems(payload.items ?? []);
        setCurrentId(payload.selectedId ?? null);
        setPickedId(payload.selectedId ?? null);
      } catch {
        if (!cancelled) {
          setError("Não foi possível carregar o catálogo.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function confirm() {
    if (!pickedId || pickedId === currentId) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/profile/avatars/${encodeURIComponent(pickedId)}/select`, {
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as {
        message?: string;
        avatarUrl?: string | null;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Não foi possível selecionar o avatar.");
      }
      onSelected(mediaSrc(payload?.avatarUrl));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível selecionar o avatar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="account-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="account-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-picker-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="avatar-picker-title">Escolher avatar</h2>
          <button type="button" onClick={onClose} aria-label="Fechar">
            Fechar
          </button>
        </header>
        {error ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}
        {items.length === 0 ? (
          <p className="party-note">Nenhum avatar disponível no momento.</p>
        ) : (
          <ul className="account-catalog" aria-label="Avatares disponíveis">
            {items.map((item) => (
              <li key={item.id} className={item.id === pickedId ? "is-selected" : ""}>
                <button
                  type="button"
                  aria-pressed={item.id === pickedId}
                  onClick={() => setPickedId(item.id)}
                  aria-label={avatarFileLabel(item.name)}
                >
                  <AvatarPicture src={mediaSrc(item.url) ?? ""} mime={item.mime} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="party-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={busy || !pickedId}
            onClick={() => void confirm()}
          >
            {busy ? "Salvando…" : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}
