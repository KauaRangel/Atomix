"use client";

import { FormEvent, PointerEvent as ReactPointerEvent, useEffect, useMemo, useState } from "react";
import { avatarFileLabel, avatarFormat } from "../lib/avatar-label";
import { apiFetch, mediaSrc } from "../lib/http";
import { AvatarPicture } from "./avatar-picture";
import { PencilIcon } from "./icons";

type CatalogItem = {
  id: string;
  name: string;
  mime: string;
  createdAt: string;
  url: string;
};

type SortMode = "custom" | "name-asc" | "name-desc" | "newest";

const FORMATS = ["PNG", "JPG", "WEBP", "GIF"] as const;

async function request<T>(path: string, init?: RequestInit) {
  const response = await apiFetch(path, init);
  const payload = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!response.ok) {
    throw new Error(payload?.message ?? "Não foi possível concluir a ação.");
  }
  return payload as T;
}

export function AvatarCatalogSettings() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [format, setFormat] = useState<(typeof FORMATS)[number] | "all">("all");
  const [sort, setSort] = useState<SortMode>("custom");
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [editing, setEditing] = useState<CatalogItem | null>(null);

  async function reload() {
    const data = await request<{ items: CatalogItem[] }>("/profile/avatars");
    setItems(data.items);
    setEditing((current) => (current ? data.items.find((item) => item.id === current.id) ?? null : null));
  }

  useEffect(() => {
    let cancelled = false;
    void request<{ items: CatalogItem[] }>("/profile/avatars")
      .then((data) => {
        if (!cancelled) {
          setItems(data.items);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setMessage(error instanceof Error ? error.message : "Não foi possível carregar os avatares.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const gifCount = items.filter((item) => avatarFormat(item.mime, item.name) === "GIF").length;
  const canReorder = sort === "custom" && query.trim() === "" && format === "all";
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = items.filter((item) => {
      const label = avatarFileLabel(item.name).toLowerCase();
      const file = item.name.toLowerCase();
      if (term && !label.includes(term) && !file.includes(term)) {
        return false;
      }
      const kind = avatarFormat(item.mime, item.name);
      if (format === "JPG") {
        return kind === "JPG" || kind === "JPEG";
      }
      return format === "all" || kind === format;
    });
    if (sort === "custom") {
      return filtered;
    }
    const next = [...filtered];
    if (sort === "name-asc" || sort === "name-desc") {
      next.sort((left, right) => avatarFileLabel(left.name).localeCompare(avatarFileLabel(right.name), "pt-BR"));
      if (sort === "name-desc") {
        next.reverse();
      }
    }
    if (sort === "newest") {
      next.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    }
    return next;
  }, [format, items, query, sort]);

  async function upload(list: FileList | null) {
    if (!list?.length) {
      return;
    }
    setBusy(true);
    setMessage("Enviando arquivos para o armazenamento local…");
    const body = new FormData();
    for (const file of list) {
      body.append("files", file);
    }
    try {
      await request("/profile/avatars", { method: "POST", body });
      await reload();
      setMessage("Arquivos armazenados no catálogo local.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível enviar as imagens.");
    } finally {
      setBusy(false);
    }
  }

  async function addUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const url = String(new FormData(form).get("url") ?? "");
    setBusy(true);
    setMessage("Baixando e importando para o armazenamento local…");
    try {
      await request("/profile/avatar/url", { method: "POST", body: JSON.stringify({ url }) });
      form.reset();
      await reload();
      setMessage("Imagem importada e armazenada localmente. A URL externa não é mais necessária.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível baixar essa imagem.");
    } finally {
      setBusy(false);
    }
  }

  async function persistOrder(next: CatalogItem[]) {
    setItems(next);
    try {
      await request("/profile/avatars/order", {
        method: "POST",
        body: JSON.stringify({ ids: next.map((item) => item.id) }),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível guardar a ordem.");
      await reload();
    }
  }

  function beginDrag(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (!canReorder || event.button !== 0 || (event.target as HTMLElement).closest("button")) {
      return;
    }
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    const move = (ev: PointerEvent) => {
      const distanceX = ev.clientX - startX;
      const distanceY = ev.clientY - startY;
      if (!dragging && Math.hypot(distanceX, distanceY) < 8) {
        return;
      }
      if (!dragging && Math.abs(distanceY) > Math.abs(distanceX)) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        return;
      }
      dragging = true;
      setDragId(id);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-avatar-id]");
      const next = hit?.dataset.avatarId ?? null;
      setOverId(next && next !== id ? next : null);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-avatar-id]");
      const target = hit?.dataset.avatarId;
      setDragId(null);
      setOverId(null);
      if (!dragging || !target || target === id) {
        return;
      }
      const dragged = items.find((item) => item.id === id);
      if (!dragged) {
        return;
      }
      const next = items.filter((item) => item.id !== id);
      const index = next.findIndex((item) => item.id === target);
      next.splice(index < 0 ? next.length : index, 0, dragged);
      void persistOrder(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <section className="avatar-gallery-page">
      <div className="avatar-gallery-summary">
        <strong>
          {items.length} {items.length === 1 ? "avatar" : "avatares"}
        </strong>
        {gifCount > 0 ? (
          <span>
            {gifCount} {gifCount === 1 ? "GIF" : "GIFs"}
          </span>
        ) : null}
      </div>

      <div className="avatar-gallery-toolbar">
        <label className="avatar-gallery-search">
          <span className="sr-only">Pesquisar avatares</span>
          <input
            value={query}
            placeholder="Pesquisar pelo nome"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label>
          <span className="sr-only">Formato</span>
          <select value={format} onChange={(event) => setFormat(event.target.value as typeof format)}>
            <option value="all">Todos os formatos</option>
            {FORMATS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Ordenação</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)}>
            <option value="custom">Ordem personalizada</option>
            <option value="name-asc">Nome crescente</option>
            <option value="name-desc">Nome decrescente</option>
            <option value="newest">Mais recentes primeiro</option>
          </select>
        </label>
      </div>
      {canReorder ? (
        <p className="avatar-gallery-note">Arraste um avatar para mudar a ordem do catálogo.</p>
      ) : sort === "custom" ? (
        <p className="avatar-gallery-note">Limpe a pesquisa e o filtro para reorganizar a ordem salva.</p>
      ) : (
        <p className="avatar-gallery-note">
          Esta é uma ordenação automática. A ordem salva continua sendo a personalizada.
        </p>
      )}
      {message ? (
        <p className="avatar-gallery-note" role="status">
          {message}
        </p>
      ) : null}

      {visible.length === 0 ? (
        <p className="avatar-gallery-empty">Nenhum avatar encontrado.</p>
      ) : (
        <ul className={canReorder ? "avatar-gallery is-sortable" : "avatar-gallery"}>
          {visible.map((item) => {
            const label = avatarFileLabel(item.name);
            const kind = avatarFormat(item.mime, item.name);
            return (
              <li
                key={item.id}
                data-avatar-id={item.id}
                className={dragId === item.id ? "is-dragging" : overId === item.id ? "is-over" : undefined}
                onPointerDown={(event) => beginDrag(event, item.id)}
              >
                <div className="avatar-tile-photo">
                  <AvatarPicture src={mediaSrc(item.url) ?? ""} mime={item.mime} />
                  <button
                    type="button"
                    className="avatar-tile-edit"
                    aria-label={`Editar ${label}`}
                    onClick={() => setEditing(item)}
                  >
                    <PencilIcon />
                  </button>
                </div>
                <p>
                  <strong>{label}</strong>
                  <span>{kind}</span>
                </p>
              </li>
            );
          })}
        </ul>
      )}

      <section className="avatar-gallery-add">
        <h2>Adicionar avatares</h2>
        <p className="avatar-gallery-note">
          Upload e URL gravam o arquivo em <code>data/avatars/files</code>. Depois disso, a exibição usa só a
          cópia local.
        </p>
        <label className="button button-secondary">
          Enviar arquivos
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
            multiple
            hidden
            disabled={busy}
            onChange={(event) => {
              void upload(event.target.files);
              event.target.value = "";
            }}
          />
        </label>
        <form onSubmit={(event) => void addUrl(event)}>
          <label>
            <span className="sr-only">Endereço da imagem</span>
            <input
              name="url"
              type="url"
              required
              placeholder="https://… imagem ou GIF"
              disabled={busy}
            />
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>
            {busy ? "Importando…" : "Adicionar por URL"}
          </button>
        </form>
      </section>

      {editing ? (
        <AvatarEditor
          item={editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onBusy={setBusy}
          onMessage={setMessage}
          onChanged={reload}
        />
      ) : null}
    </section>
  );
}

function AvatarEditor({
  item,
  busy,
  onClose,
  onBusy,
  onMessage,
  onChanged,
}: {
  item: CatalogItem;
  busy: boolean;
  onClose: () => void;
  onBusy: (value: boolean) => void;
  onMessage: (value: string | null) => void;
  onChanged: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [nameDraft, setNameDraft] = useState(avatarFileLabel(item.name));
  const label = avatarFileLabel(item.name);
  const kind = avatarFormat(item.mime, item.name);

  useEffect(() => {
    setNameDraft(avatarFileLabel(item.name));
    setConfirming(false);
  }, [item.id, item.name]);

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onBusy(true);
    onMessage(null);
    try {
      await request(`/profile/avatars/${encodeURIComponent(item.id)}/name`, {
        method: "POST",
        body: JSON.stringify({ name: nameDraft }),
      });
      await onChanged();
      onMessage("Nome do arquivo atualizado no armazenamento local.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Não foi possível renomear o avatar.");
    } finally {
      onBusy(false);
    }
  }

  async function replace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get("url") ?? "");
    onBusy(true);
    onMessage("Baixando nova imagem para o armazenamento local…");
    try {
      await request(`/profile/avatars/${encodeURIComponent(item.id)}/url`, {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      await onChanged();
      onMessage("Imagem substituída e armazenada localmente.");
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Não foi possível substituir a imagem.");
    } finally {
      onBusy(false);
    }
  }

  async function remove() {
    onBusy(true);
    onMessage(null);
    try {
      await request(`/profile/avatars/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      await onChanged();
      onClose();
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Não foi possível remover o avatar.");
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="avatar-editor-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="avatar-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-editor-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="avatar-editor-title">{label}</h2>
        <div className="avatar-editor-preview">
          <AvatarPicture src={mediaSrc(item.url) ?? ""} mime={item.mime} />
        </div>
        <p>
          Arquivo local: <code>{item.name}</code>
        </p>
        <p>{kind}</p>
        <form onSubmit={(event) => void rename(event)}>
          <label>
            Nome do arquivo
            <input
              value={nameDraft}
              disabled={busy}
              placeholder="Ex.: Harry Potter"
              onChange={(event) => setNameDraft(event.target.value)}
            />
          </label>
          <button className="button button-primary" type="submit" disabled={busy || !nameDraft.trim()}>
            Salvar nome
          </button>
        </form>
        <form onSubmit={(event) => void replace(event)}>
          <label>
            Nova imagem por URL
            <input name="url" type="url" required placeholder="https://…" disabled={busy} />
          </label>
          <button className="button button-primary" type="submit" disabled={busy}>
            Substituir imagem
          </button>
        </form>
        {confirming ? (
          <div className="avatar-editor-confirm">
            <p>Remover este avatar do catálogo?</p>
            <button
              className="button button-secondary"
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancelar
            </button>
            <button className="button button-primary" type="button" disabled={busy} onClick={() => void remove()}>
              Remover
            </button>
          </div>
        ) : (
          <button
            className="button button-secondary"
            type="button"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Remover do catálogo
          </button>
        )}
        <button className="button button-secondary" type="button" onClick={onClose}>
          Fechar
        </button>
      </section>
    </div>
  );
}
