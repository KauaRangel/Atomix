"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { apiFetch } from "@/lib/http";
import { IptvIntegrityPanel } from "@/components/iptv-integrity-panel";
import { MediaShell } from "@/components/media-context-menu";

type OwnedList = {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
  entryCount: number;
  contentCount?: number;
  availableCount?: number;
  pendingIdentify?: number;
  playbackSourceCount?: number;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastError: string | null;
  createdAt?: string;
};

type IdentifyReport = {
  totalEntries: number;
  uniqueContents: number;
  moviesIdentified: number;
  moviesPending: number;
  seriesIdentified: number;
  seriesPending: number;
  duplicatePlaybackSources: number;
  incompleteEntries: number;
  identifiedByPoster: number;
  identifiedByNameYear: number;
  identifiedByOther: number;
  needsReview: number;
};

type FeedReport = {
  playbackSourceCount: number;
  identified: number;
  pendingIdentify: number;
  identifiedByPoster: number;
  identifiedByNameYear: number;
  needsReview: number;
  byType: Record<string, number>;
};

type IptvFeed = {
  id: string;
  name: string;
  originKind: string;
  originLabel: string | null;
  enabled: boolean;
  entryCount: number;
  lastImportAt: string | null;
  lastImportStatus: string | null;
  lastError: string | null;
  report?: FeedReport;
};

type SourceSummary = OwnedList & {
  contentCount: number;
  playbackSourceCount: number;
  pendingIdentify: number;
  hiddenCount: number;
  lastImport: ImportRun | null;
  feeds?: IptvFeed[];
  report?: IdentifyReport;
  lastIntegrity: {
    id: string;
    status: string;
    ok: number;
    invalid: number;
    temporary: number;
    finishedAt: string | null;
  } | null;
  byType: Record<string, number>;
};

type ImportRun = {
  id: string;
  status: string;
  originKind: string;
  originLabel: string | null;
  feedName?: string | null;
  totalFound: number;
  approved: number;
  rejected: number;
  problems: number;
  unavailable: number;
  unverifiable: number;
  pendingIdentify: number;
  identified: number;
  byPoster?: number;
  byNameYear?: number;
  byName?: number;
  ambiguous?: number;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

type PendingItem = {
  id: string;
  name: string;
  contentType: string;
  groupTitle: string | null;
  season: number | null;
  episode: number | null;
  year: number | null;
  identifyStatus: string | null;
  identifyMethod?: string | null;
  playItemId: string;
  pending: boolean;
};

type PreviewResult = {
  totalFound: number;
  originLabel: string;
  sample: Array<{ name: string; groupTitle: string | null; contentType: string }>;
};

type RescanReport = {
  analyzedContents: number;
  withWorkingSource: number;
  withoutWorkingSource: number;
  problemSources: number;
  problemEntries: Array<{ id: string; name: string; integrityStatus: string | null }>;
  orphanContents: Array<{ key: string; name: string; contentType: string; entryIds: string[] }>;
};

async function readApiError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
  const raw = body?.message;
  if (typeof raw === "string" && raw.trim()) {
    return raw;
  }
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map(String).join(" ");
  }
  return fallback;
}

function statusLabel(status: string | null) {
  switch (status) {
    case "queued":
      return "na fila";
    case "running":
      return "em andamento…";
    case "ok":
    case "completed":
      return "ok";
    case "truncated":
      return "parcial";
    case "cancelled":
      return "cancelada";
    case "error":
      return "erro";
    default:
      return status;
  }
}

export function IptvSourcesSettings() {
  const [lists, setLists] = useState<OwnedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [integritySource, setIntegritySource] = useState<OwnedList | null>(null);

  const reload = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!opts?.quiet) {
      setLoading(true);
    }
    try {
      const response = await apiFetch("/iptv/sources");
      if (!response.ok) {
        throw new Error("Não foi possível carregar as listas próprias.");
      }
      const body = (await response.json()) as OwnedList[];
      setLists(Array.isArray(body) ? body : []);
      if (!opts?.quiet) {
        setError(null);
      }
    } catch (err) {
      if (!opts?.quiet) {
        setError(err instanceof Error ? err.message : "Falha ao carregar.");
      }
    } finally {
      if (!opts?.quiet) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const importing = lists.some(
      (list) => list.lastSyncStatus === "running" || list.lastSyncStatus === "queued",
    );
    if (!importing) {
      return;
    }
    const timer = window.setInterval(() => {
      void reload({ quiet: true });
    }, 2500);
    return () => window.clearInterval(timer);
  }, [lists, reload]);

  async function createList(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Informe o nome da lista própria.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const response = await apiFetch("/iptv/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível criar a lista."));
      }
      const created = (await response.json()) as OwnedList;
      setName("");
      setCreatingOpen(false);
      await reload();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao criar.");
    } finally {
      setCreating(false);
    }
  }

  async function removeList(id: string) {
    if (
      !window.confirm(
        "Remover esta lista própria e as fontes importadas nela? A biblioteca local de arquivos não é alterada.",
      )
    ) {
      return;
    }
    setBusyId(id);
    try {
      await apiFetch(`/iptv/sources/${id}`, { method: "DELETE" });
      if (selectedId === id) {
        setSelectedId(null);
      }
      await reload();
    } catch {
      setError("Não foi possível remover a lista.");
    } finally {
      setBusyId(null);
    }
  }

  if (integritySource) {
    return (
      <IptvIntegrityPanel
        sourceId={integritySource.id}
        sourceName={integritySource.name}
        sourceKind="managed"
        onClose={() => setIntegritySource(null)}
      />
    );
  }

  if (selectedId) {
    const selected = lists.find((item) => item.id === selectedId) ?? null;
    return (
      <ListDetail
        listId={selectedId}
        fallbackName={selected?.name ?? "Lista"}
        onBack={() => {
          setSelectedId(null);
          void reload({ quiet: true });
        }}
        onOpenIntegrity={() => {
          if (selected) {
            setIntegritySource(selected);
          }
        }}
        onChanged={() => void reload({ quiet: true })}
      />
    );
  }

  return (
    <div className="settings-stack iptv-owned-home">
      <header className="settings-block-head">
        <HeadingWithTip tip="Crie listas próprias no Atomix e importe conteúdos a partir de arquivos ou URLs M3U. A origem é só temporária: o Atomix guarda as URLs individuais aprovadas na sua lista.">
          TV ao Vivo
        </HeadingWithTip>
      </header>

      <div className="settings-actions-row">
        <button
          type="button"
          className="button"
          onClick={() => {
            setCreatingOpen((open) => !open);
            setError(null);
          }}
        >
          + Criar lista
        </button>
      </div>

      {creatingOpen ? (
        <form className="settings-form-grid iptv-create-form" onSubmit={(event) => void createList(event)}>
          <label className="settings-span-2">
            Nome da lista própria
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Minha coleção, Filmes e séries…"
              maxLength={200}
              autoFocus
            />
          </label>
          <div className="settings-actions-row">
            <button type="submit" className="button" disabled={creating || !name.trim()}>
              {creating ? "Criando…" : "Confirmar"}
            </button>
            <button
              type="button"
              className="button button-ghost"
              disabled={creating}
              onClick={() => {
                setCreatingOpen(false);
                setName("");
              }}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}

      {error ? <p className="settings-error">{error}</p> : null}
      {loading ? <p className="empty-note">Carregando listas…</p> : null}

      <section className="settings-stack">
        <h3>Minhas listas</h3>
        {!loading && lists.length === 0 ? (
          <p className="empty-note">
            Nenhuma lista própria ainda. Use “+ Criar lista” para começar — ela pode ficar vazia até
            você importar conteúdos.
          </p>
        ) : null}
        <ul className="settings-list">
          {lists.map((list) => {
            const contents = list.contentCount ?? 0;
            const available = list.availableCount ?? list.entryCount ?? 0;
            const pending = list.pendingIdentify ?? 0;
            return (
              <li key={list.id} className="settings-list-item">
                <div>
                  <strong>{list.name}</strong>
                  <p className="muted">
                    {contents.toLocaleString("pt-BR")} conteúdos · {available.toLocaleString("pt-BR")}{" "}
                    disponíveis
                    {pending > 0 ? ` · ${pending.toLocaleString("pt-BR")} pendentes` : ""}
                    {!list.enabled ? " · oculta da biblioteca" : ""}
                  </p>
                  {list.lastError ? <p className="settings-error">{list.lastError}</p> : null}
                </div>
                <div className="settings-actions-row">
                  <button type="button" className="button" onClick={() => setSelectedId(list.id)}>
                    Abrir
                  </button>
                  <button
                    type="button"
                    className="button button-ghost"
                    disabled={busyId === list.id}
                    onClick={() => void removeList(list.id)}
                  >
                    Remover
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function ListDetail({
  listId,
  fallbackName,
  onBack,
  onOpenIntegrity,
  onChanged,
}: {
  listId: string;
  fallbackName: string;
  onBack: () => void;
  onOpenIntegrity: () => void;
  onChanged: () => void;
}) {
  const [summary, setSummary] = useState<SourceSummary | null>(null);
  const [imports, setImports] = useState<ImportRun[]>([]);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState("");
  const [feedName, setFeedName] = useState("");
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rescanReport, setRescanReport] = useState<RescanReport | null>(null);

  const load = useCallback(async () => {
    try {
      const [summaryRes, importsRes, pendingRes] = await Promise.all([
        apiFetch(`/iptv/sources/${listId}/summary`),
        apiFetch(`/iptv/sources/${listId}/imports`),
        apiFetch(`/iptv/sources/${listId}/pending?limit=80`),
      ]);
      if (!summaryRes.ok) {
        throw new Error(await readApiError(summaryRes, "Não foi possível carregar a lista."));
      }
      setSummary((await summaryRes.json()) as SourceSummary);
      if (importsRes.ok) {
        setImports((await importsRes.json()) as ImportRun[]);
      }
      if (pendingRes.ok) {
        const body = (await pendingRes.json()) as { total: number; items: PendingItem[] };
        setPending(body.items ?? []);
        setPendingTotal(body.total ?? 0);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao carregar.");
    }
  }, [listId]);

  useEffect(() => {
    void load();
  }, [load]);

  const importing = imports.some((run) => run.status === "queued" || run.status === "running");
  useEffect(() => {
    if (!importing) {
      return;
    }
    const timer = window.setInterval(() => {
      void load();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [importing, load]);

  async function previewUrlImport(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/import/preview-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: importUrl.trim() }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível analisar a lista."));
      }
      setPreview((await response.json()) as PreviewResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na análise.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmUrlImport() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/import/url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: importUrl.trim(),
          feedName: feedName.trim() || undefined,
        }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível iniciar a importação."));
      }
      setImportUrl("");
      setFeedName("");
      setPreview(null);
      setImportOpen(false);
      await load();
      onChanged();
      window.dispatchEvent(new Event("atomix-tasks-changed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na importação.");
    } finally {
      setBusy(false);
    }
  }

  async function startFileImport(file: File | null) {
    if (!file) {
      return;
    }
    let maxBytes = 512 * 1024 * 1024;
    try {
      const limitsRes = await apiFetch("/iptv/import/limits");
      if (limitsRes.ok) {
        const limits = (await limitsRes.json()) as { uploadMaxBytes?: number };
        if (typeof limits.uploadMaxBytes === "number" && limits.uploadMaxBytes > 0) {
          maxBytes = limits.uploadMaxBytes;
        }
      }
    } catch {
      // Mantém default local se a API não responder.
    }
    if (file.size > maxBytes) {
      setError(
        `Arquivo maior que ${Math.round(maxBytes / (1024 * 1024))} MB (limite configurado). Prefira URL ou divida a lista.`,
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      if (feedName.trim()) {
        form.set("feedName", feedName.trim());
      }
      const response = await apiFetch(`/iptv/sources/${listId}/import/file`, {
        method: "POST",
        body: form,
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível importar o arquivo."));
      }
      setImportOpen(false);
      setFeedName("");
      setPreview(null);
      await load();
      onChanged();
      window.dispatchEvent(new Event("atomix-tasks-changed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na importação.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleFeed(feed: IptvFeed) {
    setBusy(true);
    try {
      const response = await apiFetch(`/iptv/feeds/${feed.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !feed.enabled }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível atualizar a fonte."));
      }
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao atualizar fonte.");
    } finally {
      setBusy(false);
    }
  }

  async function refreshFeed(feed: IptvFeed) {
    setBusy(true);
    try {
      const response = await apiFetch(`/iptv/feeds/${feed.id}/refresh`, { method: "POST" });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível atualizar a fonte."));
      }
      await load();
      onChanged();
      window.dispatchEvent(new Event("atomix-tasks-changed"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao atualizar fonte.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFeed(feed: IptvFeed) {
    if (
      !window.confirm(
        `Remover a fonte “${feed.name}”? Entradas só desta fonte serão excluídas; conteúdos ainda presentes em outras fontes permanecem.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch(`/iptv/feeds/${feed.id}`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível remover a fonte."));
      }
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover fonte.");
    } finally {
      setBusy(false);
    }
  }

  async function downloadOwnedPlaylist() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/playlist`);
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível gerar o M3U próprio."));
      }
      const text = await response.text();
      const blob = new Blob([text], { type: "application/vnd.apple.mpegurl" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(summary?.name ?? "lista-atomix").replace(/[^\w\-]+/g, "_")}.m3u8`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao baixar o M3U.");
    } finally {
      setBusy(false);
    }
  }

  async function reprocessPendingMovies() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/identify/movies/reprocess`, {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível iniciar a reidentificação."));
      }
      window.dispatchEvent(new Event("atomix-tasks-changed"));
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao reidentificar filmes.");
    } finally {
      setBusy(false);
    }
  }

  async function verifySources() {
    setBusy(true);
    setError(null);
    setRescanReport(null);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/integrity/check`, {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível iniciar a verificação."));
      }
      window.dispatchEvent(new Event("atomix-tasks-changed"));
      window.setTimeout(() => {
        void (async () => {
          const report = await apiFetch(`/iptv/sources/${listId}/rescan-report`);
          if (report.ok) {
            setRescanReport((await report.json()) as RescanReport);
          }
          await load();
        })();
      }, 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na verificação.");
    } finally {
      setBusy(false);
    }
  }

  async function applyRescan(action: "remove" | "hide" | "cancel") {
    if (action === "cancel") {
      setRescanReport(null);
      return;
    }
    if (!rescanReport) {
      return;
    }
    const removeEntryIds =
      action === "remove" ? rescanReport.problemEntries.map((item) => item.id) : [];
    const hideEntryIds =
      action === "hide" ? rescanReport.orphanContents.flatMap((item) => item.entryIds) : [];
    const label =
      action === "remove"
        ? `Remover ${removeEntryIds.length} fonte(s) com problemas? Conteúdos com outras fontes ok permanecem.`
        : `Ocultar ${hideEntryIds.length} conteúdo(s) sem fonte funcionando? Eles podem voltar após nova verificação.`;
    if (!window.confirm(label)) {
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch(`/iptv/sources/${listId}/rescan-actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          removeEntryIds,
          hideEntryIds,
          hideReason: "unavailable",
        }),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível aplicar as ações."));
      }
      setRescanReport(null);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao aplicar.");
    } finally {
      setBusy(false);
    }
  }

  async function removePending(id: string) {
    if (!window.confirm("Remover esta entrada pendente?")) {
      return;
    }
    setBusy(true);
    try {
      const response = await apiFetch(`/iptv/entries/${id}/pending`, { method: "DELETE" });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível remover."));
      }
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao remover.");
    } finally {
      setBusy(false);
    }
  }

  const title = summary?.name ?? fallbackName;
  const contents = summary?.contentCount ?? 0;
  const sources = summary?.playbackSourceCount ?? 0;
  const available = Math.max(0, sources - (summary?.hiddenCount ?? 0));

  return (
    <div className="settings-stack iptv-owned-detail">
      <div className="settings-actions-row">
        <button type="button" className="button button-ghost" onClick={onBack}>
          ← Minhas listas
        </button>
      </div>

      <header className="settings-block-head">
        <h2>{title}</h2>
        <p>
          {contents.toLocaleString("pt-BR")} conteúdos · {available.toLocaleString("pt-BR")}{" "}
          disponíveis · {pendingTotal.toLocaleString("pt-BR")} pendentes de identificação
          {summary?.hiddenCount ? ` · ${summary.hiddenCount} ocultos` : ""}
        </p>
      </header>

      <div className="settings-actions-row">
        <button
          type="button"
          className="button"
          onClick={() => {
            setImportOpen((open) => !open);
            setPreview(null);
            setError(null);
          }}
        >
          + Adicionar lista M3U
        </button>
        <button type="button" className="button button-ghost" disabled={busy} onClick={() => void verifySources()}>
          Verificar fontes
        </button>
        <button
          type="button"
          className="button button-ghost"
          disabled={busy}
          onClick={() => void reprocessPendingMovies()}
        >
          Reidentificar filmes pendentes
        </button>
        <button type="button" className="button button-ghost" onClick={onOpenIntegrity}>
          Diagnóstico
        </button>
        <button
          type="button"
          className="button button-ghost"
          disabled={busy}
          onClick={() => void downloadOwnedPlaylist()}
        >
          Baixar M3U Atomix
        </button>
      </div>

      {importOpen ? (
        <section className="settings-stack iptv-import-block">
          <HeadingWithTip
            as="h3"
            tip={`A nova lista vira uma fonte dentro de “${title}”, sem substituir as existentes. Arquivos grandes são lidos em streaming (até o limite configurado na API, padrão ~512 MB); a identificação TMDB roda depois, em fila separada.`}
          >
            Adicionar fonte M3U
          </HeadingWithTip>
          <form className="settings-form-grid" onSubmit={(event) => void previewUrlImport(event)}>
            <label>
              Nome da fonte
              <input
                value={feedName}
                onChange={(event) => setFeedName(event.target.value)}
                placeholder="Ex.: Provedor A"
                maxLength={200}
              />
            </label>
            <label className="settings-span-2">
              URL da lista M3U
              <input
                value={importUrl}
                onChange={(event) => {
                  setImportUrl(event.target.value);
                  setPreview(null);
                }}
                placeholder="https://exemplo.com/lista.m3u8"
                type="url"
              />
            </label>
            <div className="settings-actions-row">
              <button type="submit" className="button" disabled={busy || !importUrl.trim()}>
                {busy ? "Analisando…" : "Analisar URL"}
              </button>
              <label className="button button-ghost">
                Enviar arquivo
                <input
                  type="file"
                  accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
                  hidden
                  onChange={(event) => {
                    void startFileImport(event.target.files?.[0] ?? null);
                    event.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                className="button button-ghost"
                onClick={() => {
                  setImportOpen(false);
                  setImportUrl("");
                  setFeedName("");
                  setPreview(null);
                }}
              >
                Fechar
              </button>
            </div>
          </form>
          {preview ? (
            <div className="settings-stack">
              <p>
                {preview.totalFound.toLocaleString("pt-BR")} entradas encontradas
                {preview.originLabel ? ` · ${preview.originLabel}` : ""}
              </p>
              {preview.sample.length > 0 ? (
                <ul className="settings-list">
                  {preview.sample.map((item, index) => (
                    <li key={`${item.name}-${index}`} className="muted">
                      {item.name}
                      {item.groupTitle ? ` · ${item.groupTitle}` : ""} · {item.contentType}
                    </li>
                  ))}
                </ul>
              ) : null}
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => void confirmUrlImport()}
              >
                {busy ? "Enfileirando…" : "Confirmar adição"}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {importing ? (
        <p className="empty-note">Importação em segundo plano… Acompanhe também em Atividades.</p>
      ) : null}

      {error ? <p className="settings-error">{error}</p> : null}

      {summary?.report ? (
        <section className="settings-stack">
          <h3>Relatório consolidado</h3>
          <p>
            {summary.report.totalEntries.toLocaleString("pt-BR")} entradas ·{" "}
            {summary.report.uniqueContents.toLocaleString("pt-BR")} conteúdos únicos ·{" "}
            {summary.report.moviesIdentified.toLocaleString("pt-BR")} filmes identificados ·{" "}
            {summary.report.moviesPending.toLocaleString("pt-BR")} filmes pendentes ·{" "}
            {summary.report.seriesIdentified.toLocaleString("pt-BR")} séries identificadas ·{" "}
            {summary.report.seriesPending.toLocaleString("pt-BR")} séries pendentes
          </p>
          <p className="muted">
            {summary.report.duplicatePlaybackSources.toLocaleString("pt-BR")} fontes de reprodução
            duplicadas (mesmo conteúdo) ·{" "}
            {summary.report.incompleteEntries.toLocaleString("pt-BR")} incompletas ·{" "}
            {summary.report.identifiedByPoster.toLocaleString("pt-BR")} por imagem TMDB ·{" "}
            {summary.report.identifiedByNameYear.toLocaleString("pt-BR")} por nome+ano ·{" "}
            {summary.report.identifiedByOther.toLocaleString("pt-BR")} por outros metadados ·{" "}
            {summary.report.needsReview.toLocaleString("pt-BR")} precisam revisão
          </p>
        </section>
      ) : null}

      <section className="settings-stack">
        <h3>Fontes M3U ({summary?.feeds?.length ?? 0})</h3>
        {!summary?.feeds?.length ? (
          <p className="empty-note">Nenhuma fonte ainda. Use “+ Adicionar lista M3U”.</p>
        ) : (
          <ul className="settings-list">
            {summary.feeds.map((feed) => (
              <li key={feed.id} className="settings-list-item">
                <div>
                  <strong>
                    {feed.name}
                    {!feed.enabled ? " · desativada" : ""}
                  </strong>
                  <p className="muted">
                    {feed.originKind === "url" ? "URL" : "arquivo"}
                    {feed.originLabel ? ` · ${feed.originLabel}` : ""} ·{" "}
                    {(feed.report?.playbackSourceCount ?? feed.entryCount).toLocaleString("pt-BR")}{" "}
                    entradas
                    {feed.lastImportAt
                      ? ` · última leitura ${new Date(feed.lastImportAt).toLocaleString("pt-BR")}`
                      : ""}
                    {feed.lastImportStatus ? ` · ${statusLabel(feed.lastImportStatus)}` : ""}
                  </p>
                  {feed.report ? (
                    <p className="muted">
                      {feed.report.identified} identificados · {feed.report.pendingIdentify}{" "}
                      pendentes · {feed.report.identifiedByPoster} por imagem ·{" "}
                      {feed.report.needsReview} revisão
                    </p>
                  ) : null}
                  {feed.lastError ? <p className="settings-error">{feed.lastError}</p> : null}
                </div>
                <div className="settings-actions-row">
                  {feed.originKind === "url" ? (
                    <button
                      type="button"
                      className="button button-ghost"
                      disabled={busy}
                      onClick={() => void refreshFeed(feed)}
                    >
                      Atualizar
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button-ghost"
                    disabled={busy}
                    onClick={() => void toggleFeed(feed)}
                  >
                    {feed.enabled ? "Desativar" : "Ativar"}
                  </button>
                  <button
                    type="button"
                    className="button button-ghost"
                    disabled={busy}
                    onClick={() => void removeFeed(feed)}
                  >
                    Remover
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {rescanReport ? (
        <section className="settings-stack iptv-rescan-report">
          <h3>Resultado da verificação</h3>
          <p>
            {rescanReport.analyzedContents} conteúdos · {rescanReport.withWorkingSource} com fonte ok ·{" "}
            {rescanReport.withoutWorkingSource} sem fonte · {rescanReport.problemSources} fontes com
            problemas
          </p>
          <div className="settings-actions-row">
            <button type="button" className="button" disabled={busy} onClick={() => void applyRescan("remove")}>
              Remover fontes com problemas
            </button>
            <button
              type="button"
              className="button button-ghost"
              disabled={busy}
              onClick={() => void applyRescan("hide")}
            >
              Ocultar sem fonte ok
            </button>
            <button type="button" className="button button-ghost" onClick={() => void applyRescan("cancel")}>
              Cancelar
            </button>
          </div>
        </section>
      ) : null}

      <section className="settings-stack">
        <h3>Pendentes de identificação ({pendingTotal})</h3>
        {pending.length === 0 ? (
          <p className="empty-note">Nenhuma pendência nesta lista.</p>
        ) : (
          <ul className="iptv-pending-grid">
            {pending.map((item) => (
              <li key={item.id} className="iptv-pending-card">
                <MediaShell
                  target={{
                    itemId: item.playItemId,
                    scope: item.contentType === "series" ? "series" : "movie",
                    title: item.name,
                    iptvOnly: true,
                  }}
                >
                  <div className="iptv-pending-face">
                    <span className="iptv-pending-badge">Pendente</span>
                    <strong>{item.name}</strong>
                    <span className="muted">
                      {item.contentType === "series" ? "Série" : "Filme"}
                      {item.year ? ` · ${item.year}` : ""}
                      {item.season != null && item.episode != null
                        ? ` · S${item.season}E${item.episode}`
                        : ""}
                    </span>
                  </div>
                </MediaShell>
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={busy}
                  onClick={() => void removePending(item.id)}
                >
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="muted">Botão direito no card → Identificar mídia.</p>
      </section>

      <section className="settings-stack">
        <h3>Histórico de importações</h3>
        {imports.length === 0 ? (
          <p className="empty-note">Nenhuma importação ainda. Use “+ Adicionar lista M3U”.</p>
        ) : (
          <ul className="settings-list">
            {imports.map((run) => (
              <li key={run.id} className="settings-list-item">
                <div>
                  <strong>
                    {run.feedName ?? "Fonte M3U"} ({run.originKind === "url" ? "URL" : "arquivo"}) ·{" "}
                    {statusLabel(run.status)}
                  </strong>
                  <p className="muted">
                    {run.originLabel ?? "—"} · {new Date(run.createdAt).toLocaleString("pt-BR")}
                  </p>
                  <p className="muted">
                    {run.totalFound.toLocaleString("pt-BR")} lidas ·{" "}
                    {run.approved.toLocaleString("pt-BR")} importadas · {run.problems} problemas no
                    probe · {run.unavailable} indisponíveis · {run.unverifiable} não verificáveis ·{" "}
                    {run.pendingIdentify.toLocaleString("pt-BR")} pendentes de identificação ·{" "}
                    {run.identified.toLocaleString("pt-BR")} já identificadas nesta execução
                  </p>
                  {run.error ? <p className="settings-error">{run.error}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
