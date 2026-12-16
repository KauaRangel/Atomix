"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { apiFetch } from "@/lib/http";

type AddonCapabilities = {
  resources: string[];
  types: string[];
  hasCatalog: boolean;
  hasMeta: boolean;
  hasStream: boolean;
  hasSubtitles: boolean;
};

type AddonRow = {
  id: string;
  name: string;
  description: string;
  version: string | null;
  logo: string | null;
  transportUrl: string;
  manifestUrl: string;
  enabled: boolean;
  lastError: string | null;
  lastCheckedAt: string | null;
  capabilities: AddonCapabilities;
  resources: string[];
  types: string[];
};

type Preview = {
  name: string;
  description: string;
  version: string | null;
  transportUrl: string;
  capabilities: AddonCapabilities;
};

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  return body?.message?.trim() || fallback;
}

export function AddonsSettings() {
  const [rows, setRows] = useState<AddonRow[]>([]);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [listError, setListError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) {
      setStatus("loading");
    }
    try {
      const response = await apiFetch("/addons");
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível listar os addons."));
      }
      const payload = (await response.json()) as AddonRow[] | { message?: string };
      if (!Array.isArray(payload)) {
        throw new Error(
          payload && "message" in payload && payload.message
            ? payload.message
            : "Resposta inválida ao listar addons.",
        );
      }
      setRows(payload);
      setListError(null);
      setStatus("ok");
    } catch (reason) {
      setStatus("error");
      setListError(
        reason instanceof Error ? reason.message : "Não foi possível listar os addons.",
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function validate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    setPreview(null);
    try {
      const response = await apiFetch("/addons/preview", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível validar este endereço."));
      }
      const body = (await response.json()) as Preview;
      setPreview(body);
      setMessage("Manifesto válido. Confirme para instalar.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha na validação.");
    } finally {
      setBusy(false);
    }
  }

  async function install() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/addons", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      if (!response.ok) {
        throw new Error(await readError(response, "Não foi possível instalar o addon."));
      }
      const installed = (await response.json()) as AddonRow;
      if (!installed?.id) {
        throw new Error("O servidor não confirmou a instalação do addon.");
      }
      setRows((current) => {
        const without = current.filter(
          (row) => row.id !== installed.id && row.transportUrl !== installed.transportUrl,
        );
        return [...without, installed].sort((left, right) =>
          left.name.localeCompare(right.name, "pt-BR"),
        );
      });
      setUrl("");
      setPreview(null);
      setMessage(`Addon “${installed.name}” instalado e salvo no servidor.`);
      setStatus("ok");
      window.dispatchEvent(new Event("atomix-catalog-changed"));
      await load(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Falha na instalação.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(id: string, enabled: boolean) {
    setError(null);
    const response = await apiFetch(`/addons/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    });
    if (!response.ok) {
      setError(await readError(response, "Não foi possível atualizar o addon."));
      return;
    }
    const updated = (await response.json()) as AddonRow;
    setRows((current) => current.map((row) => (row.id === id ? updated : row)));
    window.dispatchEvent(new Event("atomix-catalog-changed"));
  }

  async function refresh(id: string) {
    setBusy(true);
    setError(null);
    const response = await apiFetch(`/addons/${id}/refresh`, { method: "POST" });
    if (!response.ok) {
      setError(await readError(response, "Não foi possível atualizar o manifesto."));
      setBusy(false);
      return;
    }
    const updated = (await response.json()) as AddonRow;
    setRows((current) => current.map((row) => (row.id === id ? updated : row)));
    setBusy(false);
  }

  async function remove(id: string) {
    if (!window.confirm("Remover este addon do Atomix?")) {
      return;
    }
    setBusy(true);
    setError(null);
    const response = await apiFetch(`/addons/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setError(await readError(response, "Não foi possível remover o addon."));
      setBusy(false);
      return;
    }
    setRows((current) => current.filter((row) => row.id !== id));
    window.dispatchEvent(new Event("atomix-catalog-changed"));
    setBusy(false);
  }

  return (
    <div className="settings-stack">
      <header className="settings-block-head">
        <HeadingWithTip
          tip="Instale addons compatíveis com o protocolo Stremio pela URL do manifesto. O Atomix consulta fontes HTTP/HTTPS automaticamente ao assistir — torrents não são suportados."
        >
          Addons
        </HeadingWithTip>
      </header>

      <form className="settings-form-grid" onSubmit={(event) => void validate(event)}>
        <label className="settings-span-2">
          URL do addon
          <input
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setPreview(null);
            }}
            placeholder="https://exemplo.com/addon/manifest.json"
            autoComplete="off"
          />
        </label>
        <div className="settings-actions-row">
          <button type="submit" className="button" disabled={busy || !url.trim()}>
            {busy ? "Validando…" : "Validar"}
          </button>
          {preview ? (
            <button type="button" className="button" disabled={busy} onClick={() => void install()}>
              Instalar
            </button>
          ) : null}
        </div>
      </form>

      {preview ? (
        <div className="settings-list-item">
          <strong>{preview.name}</strong>
          <p className="muted">{preview.description || "Sem descrição."}</p>
          <p className="muted">
            {preview.version ? `v${preview.version} · ` : ""}
            {resourceSummary(preview.capabilities)}
          </p>
          <p className="muted">Pré-visualização — ainda não está instalado.</p>
        </div>
      ) : null}

      {error ? <p className="settings-error">{error}</p> : null}
      {message ? <p className="empty-note">{message}</p> : null}
      {status === "loading" ? <p className="empty-note">Carregando addons…</p> : null}
      {status === "error" ? (
        <p className="settings-error">{listError ?? "Não foi possível listar os addons."}</p>
      ) : null}

      <section className="settings-stack">
        <h3>Instalados</h3>
        {status === "ok" && rows.length === 0 ? (
          <p className="empty-note">Nenhum addon instalado ainda.</p>
        ) : null}
        <ul className="settings-list">
          {rows.map((row) => (
            <li key={row.id} className="settings-list-item">
              <div>
                <strong>{row.name}</strong>
                <p className="muted">{row.description || "Sem descrição."}</p>
                <p className="muted">
                  {row.version ? `v${row.version} · ` : ""}
                  {resourceSummary(row.capabilities)}
                  {!row.enabled ? " · desativado" : " · ativo"}
                  {row.lastError ? " · indisponível agora" : ""}
                </p>
                {row.lastError ? <p className="settings-error">{row.lastError}</p> : null}
                <p className="muted" style={{ wordBreak: "break-all" }}>
                  {row.manifestUrl || row.transportUrl}
                </p>
              </div>
              <div className="settings-actions-row">
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void toggle(row.id, !row.enabled)}
                >
                  {row.enabled ? "Desativar" : "Ativar"}
                </button>
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void refresh(row.id)}
                >
                  Atualizar
                </button>
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void remove(row.id)}
                >
                  Remover
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function resourceSummary(caps: AddonCapabilities) {
  const parts: string[] = [];
  if (caps.hasCatalog) {
    parts.push("catálogo");
  }
  if (caps.hasMeta) {
    parts.push("metadados");
  }
  if (caps.hasStream) {
    parts.push("streams");
  }
  if (caps.hasSubtitles) {
    parts.push("legendas");
  }
  if (caps.types.length > 0) {
    parts.push(caps.types.join(", "));
  }
  return parts.length > 0 ? parts.join(" · ") : "sem recursos reconhecidos";
}
