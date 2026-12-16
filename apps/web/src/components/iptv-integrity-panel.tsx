"use client";

import { useCallback, useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { apiFetch } from "@/lib/http";

type IntegritySummary = {
  source: { id: string; name: string; kind: string; canCleanupFile: boolean };
  total: number;
  working: number;
  problems: number;
  unavailable?: number;
  unverifiable?: number;
  unchecked: number;
  removed: number;
  distribution: {
    ok: number;
    invalid: number;
    temporary: number;
    auth: number;
    incompatible: number;
    unchecked: number;
  };
  buckets?: {
    working: number;
    problems: number;
    unavailable: number;
    unverifiable: number;
    unverified: number;
  };
  details?: {
    movies: number;
    series: number;
    episodes: number;
    live: number;
    httpErrors: number;
    jsonErrors: number;
    invalidManifests: number;
    missingSegments: number;
    timeouts: number;
    emptyResponses: number;
  } | null;
  latestRun: IntegrityRun | null;
  labels: Record<string, string>;
};

type IntegrityRun = {
  id: string;
  status: string;
  total: number;
  processed: number;
  progress: number;
  ok: number;
  invalid: number;
  temporary: number;
  auth: number;
  incompatible: number;
  unchecked: number;
  removed: number;
  problems: number;
  message: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  error: string | null;
};

type IntegrityEntry = {
  id: string;
  name: string;
  streamUrl: string;
  status: string | null;
  statusLabel: string;
  httpCode: number | null;
  reason: string | null;
  checkedAt: string | null;
  cleanupCandidate: boolean;
  contentType: string;
  stage?: string | null;
  responseKind?: string | null;
  serverMessage?: string | null;
  elapsedMs?: number | null;
};

type CleanupPreview = {
  suggestedRemoval: number;
  canCleanupFile?: boolean;
  source: { canCleanupFile: boolean; kind: string };
  counts: {
    invalid: number;
    temporary: number;
    auth: number;
    incompatible: number;
    unchecked: number;
    ok: number;
    unverified: number;
  };
  message: string;
};

const STATUS_FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "ok", label: "Funcionando" },
  { id: "invalid", label: "Com problemas" },
  { id: "incompatible", label: "Formato incompatível" },
  { id: "temporary", label: "Indisponíveis" },
  { id: "auth", label: "Autenticação" },
  { id: "unchecked", label: "Não verificáveis" },
  { id: "unverified", label: "Ainda não verificadas" },
];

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

function formatDuration(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms)) {
    return "—";
  }
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${rest}s`;
}

export function IptvIntegrityPanel({
  sourceId,
  sourceName,
  sourceKind,
  onClose,
}: {
  sourceId: string;
  sourceName: string;
  sourceKind: string;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState<IntegritySummary | null>(null);
  const [runs, setRuns] = useState<IntegrityRun[]>([]);
  const [entries, setEntries] = useState<IntegrityEntry[]>([]);
  const [entriesTotal, setEntriesTotal] = useState(0);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState<CleanupPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [summaryRes, runsRes, entriesRes] = await Promise.all([
      apiFetch(`/iptv/sources/${sourceId}/integrity`),
      apiFetch(`/iptv/sources/${sourceId}/integrity/runs`),
      apiFetch(`/iptv/sources/${sourceId}/integrity/entries?status=${encodeURIComponent(filter)}&limit=80`),
    ]);
    if (!summaryRes.ok) {
      throw new Error(await readApiError(summaryRes, "Não foi possível carregar o resumo."));
    }
    const summaryBody = (await summaryRes.json()) as IntegritySummary;
    setSummary(summaryBody);
    if (runsRes.ok) {
      setRuns((await runsRes.json()) as IntegrityRun[]);
    }
    if (entriesRes.ok) {
      const body = (await entriesRes.json()) as { total: number; items: IntegrityEntry[] };
      setEntries(body.items ?? []);
      setEntriesTotal(body.total ?? 0);
    }
  }, [filter, sourceId]);

  useEffect(() => {
    void reload().catch((err) => {
      setError(err instanceof Error ? err.message : "Falha ao carregar.");
    });
  }, [reload]);

  const running =
    summary?.latestRun?.status === "running" || summary?.latestRun?.status === "queued";

  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = window.setInterval(() => {
      void reload().catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  async function startCheck() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch(`/iptv/sources/${sourceId}/integrity/check`, {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível iniciar a verificação."));
      }
      setMessage("Verificação iniciada em segundo plano. Você pode sair desta tela.");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao iniciar.");
    } finally {
      setBusy(false);
    }
  }

  async function prepareCleanup() {
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/iptv/sources/${sourceId}/integrity/cleanup-preview`);
      if (!response.ok) {
        throw new Error(await readApiError(response, "Não foi possível preparar a limpeza."));
      }
      setCleanupPreview((await response.json()) as CleanupPreview);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na prévia.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCleanup() {
    if (!cleanupPreview || cleanupPreview.suggestedRemoval <= 0) {
      return;
    }
    if (
      !window.confirm(
        `Remover ${cleanupPreview.suggestedRemoval} fonte(s) comprovadamente inválida(s) da lista própria? O M3U Atomix será regenerado. Fontes temporárias, de autenticação ou incompatíveis NÃO serão removidas.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await apiFetch(`/iptv/sources/${sourceId}/integrity/cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        throw new Error(await readApiError(response, "Limpeza falhou."));
      }
      const body = (await response.json()) as {
        removedEntries: number;
        backupPath: string;
        remainingEntries: number;
      };
      setMessage(
        `Removidas ${body.removedEntries} entradas. Backup: ${body.backupPath}. Restam ${body.remainingEntries}.`,
      );
      setCleanupPreview(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha na limpeza.");
    } finally {
      setBusy(false);
    }
  }

  const distribution = summary?.distribution;
  const canCleanup = sourceKind === "file" || summary?.source.canCleanupFile;

  return (
    <div className="settings-stack iptv-integrity-panel">
      <header className="settings-block-head">
        <div className="settings-actions-row" style={{ justifyContent: "space-between" }}>
          <div>
            <HeadingWithTip tip="Verifica cada fonte de reprodução da lista própria sem baixar o filme completo. A limpeza remove fontes inválidas do banco e regenera o M3U Atomix — a origem enviada pelo usuário não é um arquivo administrável.">
              Integridade · {sourceName}
            </HeadingWithTip>
          </div>
          <button type="button" className="button button-ghost" onClick={onClose}>
            Fechar
          </button>
        </div>
      </header>

      <div className="settings-actions-row">
        <button type="button" className="button" disabled={busy || running} onClick={() => void startCheck()}>
          {running ? "Verificando…" : "Verificar lista"}
        </button>
        {canCleanup ? (
          <button
            type="button"
            className="button button-ghost"
            disabled={busy || running}
            onClick={() => void prepareCleanup()}
          >
            Revisar limpeza
          </button>
        ) : (
          <p className="muted">Lista por URL: verificação disponível; limpeza do arquivo do provedor bloqueada.</p>
        )}
      </div>

      {error ? <p className="settings-error">{error}</p> : null}
      {message ? <p className="empty-note">{message}</p> : null}

      {summary?.latestRun && (summary.latestRun.status === "running" || summary.latestRun.status === "queued") ? (
        <section className="hero-block" aria-live="polite">
          <h3>Progresso</h3>
          <p>
            Verificando {summary.latestRun.processed.toLocaleString("pt-BR")} de{" "}
            {summary.latestRun.total.toLocaleString("pt-BR")} entradas.
          </p>
          <p>
            <strong>{summary.latestRun.progress}%</strong> concluído · {summary.latestRun.ok} ok ·{" "}
            {summary.latestRun.problems} com problemas
          </p>
          <p className="muted">{summary.latestRun.message}</p>
        </section>
      ) : null}

      {summary ? (
        <section className="hero-block">
          <h3>Integridade da lista M3U</h3>
          <ul className="settings-list">
            <li className="settings-list-item">
              <span>Total de conteúdos analisados</span>
              <strong>{summary.total.toLocaleString("pt-BR")}</strong>
            </li>
            <li className="settings-list-item">
              <span>Funcionando</span>
              <strong>{(summary.buckets?.working ?? summary.working).toLocaleString("pt-BR")}</strong>
            </li>
            <li className="settings-list-item">
              <span>Com problemas</span>
              <strong>{(summary.buckets?.problems ?? summary.problems).toLocaleString("pt-BR")}</strong>
            </li>
            <li className="settings-list-item">
              <span>Indisponíveis</span>
              <strong>{(summary.buckets?.unavailable ?? summary.unavailable ?? 0).toLocaleString("pt-BR")}</strong>
            </li>
            <li className="settings-list-item">
              <span>Não foi possível verificar</span>
              <strong>
                {(
                  summary.buckets?.unverifiable ??
                  summary.unverifiable ??
                  0
                ).toLocaleString("pt-BR")}
              </strong>
            </li>
            <li className="settings-list-item">
              <span>Removidas do arquivo</span>
              <strong>{summary.removed.toLocaleString("pt-BR")}</strong>
            </li>
          </ul>
          {summary.details ? (
            <table className="iptv-integrity-table">
              <thead>
                <tr>
                  <th>Detalhe da última verificação</th>
                  <th>Quantidade</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Filmes verificados</td>
                  <td>{summary.details.movies.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Séries verificadas</td>
                  <td>{summary.details.series.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Episódios verificados</td>
                  <td>{summary.details.episodes.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Erros HTTP</td>
                  <td>{summary.details.httpErrors.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Respostas JSON com erro</td>
                  <td>{summary.details.jsonErrors.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Manifestos inválidos</td>
                  <td>{summary.details.invalidManifests.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Segmentos indisponíveis</td>
                  <td>{summary.details.missingSegments.toLocaleString("pt-BR")}</td>
                </tr>
                <tr>
                  <td>Timeouts / falhas temporárias</td>
                  <td>{summary.details.timeouts.toLocaleString("pt-BR")}</td>
                </tr>
              </tbody>
            </table>
          ) : null}
          {distribution ? (
            <table className="iptv-integrity-table">
              <thead>
                <tr>
                  <th>Situação</th>
                  <th>Quantidade</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["ok", distribution.ok],
                    ["invalid", distribution.invalid],
                    ["temporary", distribution.temporary],
                    ["auth", distribution.auth],
                    ["incompatible", distribution.incompatible],
                    ["unchecked", distribution.unchecked],
                  ] as const
                ).map(([key, value]) => (
                  <tr key={key}>
                    <td>{summary.labels[key] ?? key}</td>
                    <td>{value.toLocaleString("pt-BR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </section>
      ) : (
        <p className="empty-note">Carregando estatísticas…</p>
      )}

      {cleanupPreview ? (
        <section className="hero-block">
          <h3>Confirmar limpeza</h3>
          <p>{cleanupPreview.message}</p>
          <ul className="settings-list">
            <li className="settings-list-item">
              <span>Inválidos (candidatos à remoção)</span>
              <strong>{cleanupPreview.counts.invalid}</strong>
            </li>
            <li className="settings-list-item">
              <span>Temporários (não remover)</span>
              <strong>{cleanupPreview.counts.temporary}</strong>
            </li>
            <li className="settings-list-item">
              <span>Autenticação (não remover)</span>
              <strong>{cleanupPreview.counts.auth}</strong>
            </li>
            <li className="settings-list-item">
              <span>Incompatíveis (não remover)</span>
              <strong>{cleanupPreview.counts.incompatible}</strong>
            </li>
          </ul>
          <div className="settings-actions-row">
            <button
              type="button"
              className="button"
              disabled={busy || cleanupPreview.suggestedRemoval <= 0 || !cleanupPreview.source.canCleanupFile}
              onClick={() => void confirmCleanup()}
            >
              Remover {cleanupPreview.suggestedRemoval} inválida(s)
            </button>
            <button type="button" className="button button-ghost" onClick={() => setCleanupPreview(null)}>
              Cancelar
            </button>
          </div>
        </section>
      ) : null}

      <section className="hero-block">
        <h3>Entradas</h3>
        <div className="hero-pages" role="group" aria-label="Filtrar por status">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={filter === item.id ? "hero-pick is-selected" : "hero-pick"}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="muted">
          {entriesTotal.toLocaleString("pt-BR")} resultado(s)
          {filter !== "all" ? ` · filtro: ${STATUS_FILTERS.find((item) => item.id === filter)?.label}` : ""}
        </p>
        <ul className="settings-list">
          {entries.map((entry) => (
            <li key={entry.id} className="settings-list-item">
              <div>
                <strong>{entry.name}</strong>
                <p className="muted">
                  Status: {entry.statusLabel}
                  {entry.httpCode != null ? ` · HTTP ${entry.httpCode}` : ""}
                  {entry.responseKind ? ` · resposta ${entry.responseKind}` : ""}
                  {entry.stage ? ` · etapa ${entry.stage}` : ""}
                  {entry.cleanupCandidate ? " · candidata à limpeza" : ""}
                </p>
                <p className="muted">{entry.streamUrl}</p>
                {entry.serverMessage ? (
                  <p className="muted">Mensagem do servidor: {entry.serverMessage}</p>
                ) : null}
                {entry.reason ? <p className="muted">Diagnóstico: {entry.reason}</p> : null}
                {entry.elapsedMs != null ? (
                  <p className="muted">Tempo de resposta: {entry.elapsedMs} ms</p>
                ) : null}
                {entry.checkedAt ? (
                  <p className="muted">
                    Verificada em {new Date(entry.checkedAt).toLocaleString("pt-BR")}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {entries.length === 0 ? <p className="empty-note">Nenhuma entrada neste filtro.</p> : null}
      </section>

      <section className="hero-block">
        <h3>Histórico</h3>
        {runs.length === 0 ? <p className="empty-note">Nenhuma verificação registrada ainda.</p> : null}
        <ul className="settings-list">
          {runs.map((run) => (
            <li key={run.id} className="settings-list-item">
              <div>
                <strong>
                  {new Date(run.createdAt).toLocaleString("pt-BR")} · {run.status}
                </strong>
                <p className="muted">
                  {run.ok} ok · {run.invalid} inválidos · {run.temporary} temporários · {run.auth} auth ·{" "}
                  {run.incompatible} incompatíveis · {run.unchecked} sem evidência · removidas {run.removed}
                </p>
                <p className="muted">Duração {formatDuration(run.durationMs)}</p>
                {run.error ? <p className="settings-error">{run.error}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
