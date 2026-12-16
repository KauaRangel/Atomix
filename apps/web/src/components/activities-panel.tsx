"use client";

import { useCallback, useEffect, useState } from "react";
import { BinIcon } from "@/components/icons";
import { apiFetch } from "@/lib/http";

type TaskStatus =
  | "waiting"
  | "queued"
  | "running"
  | "completed"
  | "completed_with_warnings"
  | "failed"
  | "cancel_requested"
  | "cancelled";

type DetectionStatus =
  | "detected"
  | "inconclusive"
  | "not_found"
  | "failed"
  | "not_analyzed"
  | "manual";

type FileDetection = {
  type: "intro" | "credits" | "recap";
  status: DetectionStatus;
  startMs: number | null;
  endMs: number | null;
  method: string | null;
  confidence: number | null;
  reason: string | null;
  segmentId: string | null;
};

type FileReport = {
  itemId: string;
  fileName: string;
  label?: string | null;
  season: number | null;
  episode: number | null;
  durationMs: number | null;
  detections: FileDetection[];
};

type TaskSummary = {
  eligible?: number;
  analyzed?: number;
  introDetected?: number;
  creditsDetected?: number;
  inconclusive?: number;
  notFound?: number;
  failed?: number;
  manualPreserved?: number;
  durationSeconds?: number | null;
  totalFound?: number;
  imported?: number;
  movies?: number;
  series?: number;
  live?: number;
  rejected?: number;
  malformed?: number;
  pendingIdentify?: number;
  identified?: number;
  identifyFailed?: number;
  byPoster?: number;
  byNameYear?: number;
  byName?: number;
};

type ActivityTask = {
  id: string;
  type: string;
  name: string;
  displayName?: string;
  currentLabel?: string | null;
  status: TaskStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress: number;
  processed: number;
  total: number;
  currentFile: string | null;
  result: string | null;
  error: string | null;
  logs: Array<{ at: string; level: string; message: string }>;
  files?: FileReport[];
  summary?: TaskSummary | null;
};

type Settings = {
  historyDays: number;
};

const REMOVABLE = new Set<TaskStatus>(["completed", "completed_with_warnings", "failed"]);

const GROUPS: Array<{ id: string; title: string; statuses: TaskStatus[] }> = [
  { id: "running", title: "Em execução", statuses: ["running", "cancel_requested"] },
  { id: "queued", title: "Na fila", statuses: ["queued", "waiting"] },
  { id: "done", title: "Concluídas", statuses: ["completed", "completed_with_warnings", "cancelled"] },
  { id: "failed", title: "Com erro", statuses: ["failed"] },
];

const STATUS_LABEL: Record<TaskStatus, string> = {
  waiting: "Aguardando",
  queued: "Na fila",
  running: "Em execução",
  completed: "Concluída",
  completed_with_warnings: "Concluída com avisos",
  failed: "Falhou",
  cancel_requested: "Cancelamento solicitado",
  cancelled: "Cancelada",
};

const TYPE_LABEL: Record<string, string> = {
  "analyze-series": "Introduções da série",
  "analyze-episode": "Episódio",
  "analyze-movie-credits": "Créditos do filme",
  "retry-failed": "Reprocessar falhas",
  reprocess: "Reprocessamento",
  "sync-segments": "Sincronizar player",
  "verify-segments": "Verificar segmentos",
  trickplay: "Miniaturas de prévia",
  "iptv-integrity": "Integridade M3U",
  "iptv-import": "Importação M3U",
  "iptv-identify-movies": "Identificação filmes M3U",
};

export function ActivitiesPanel() {
  const [tasks, setTasks] = useState<ActivityTask[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (type) params.set("type", type);
    const [list, config] = await Promise.all([
      apiFetch(`/activities?${params.toString()}`),
      apiFetch("/activities/settings"),
    ]);
    if (list.status === 403) {
      setForbidden(true);
      return;
    }
    setForbidden(false);
    if (list.ok) setTasks((await list.json()) as ActivityTask[]);
    if (config.ok) setSettings((await config.json()) as Settings);
  }, [status, type]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    function refresh() {
      void load();
    }
    window.addEventListener("atomix-tasks-changed", refresh);
    const poll = window.setInterval(refresh, 4000);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("atomix-tasks-changed", refresh);
      window.clearInterval(poll);
    };
  }, [load]);

  async function saveSettings(patch: Partial<Settings>) {
    const response = await apiFetch("/activities/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      setSettings((await response.json()) as Settings);
    }
  }

  async function removeHistory(task: ActivityTask) {
    setMessage(null);
    const response = await apiFetch(`/activities/${task.id}`, { method: "DELETE" });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      setMessage(payload?.message ?? "Não foi possível excluir essa atividade.");
      return;
    }
    setTasks((current) => current.filter((item) => item.id !== task.id));
    if (selected === task.id) {
      setSelected(null);
    }
    window.dispatchEvent(new Event("atomix-tasks-changed"));
  }

  async function run(path: string, body?: unknown) {
    setMessage(null);
    const response = await apiFetch(path, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = (await response.json().catch(() => null)) as { message?: string; name?: string } | null;
    if (!response.ok) {
      setMessage(payload?.message ?? "Não foi possível enfileirar a tarefa.");
      return;
    }
    setMessage(payload?.name ? `${payload.name} entrou na fila.` : "Tarefa atualizada.");
    await load();
  }

  if (forbidden) {
    return <p className="empty-note">Só um administrador acompanha as tarefas de análise.</p>;
  }

  const groups = GROUPS.map((group) => ({
    ...group,
    tasks: tasks.filter((task) => group.statuses.includes(task.status)),
  })).filter((group) => group.tasks.length > 0);

  return (
    <div className="activity-board">
      {settings ? (
        <section className="activity-settings">
          <h2>Histórico</h2>
          <label>
            Guardar atividades concluídas por
            <input
              type="number"
              min={1}
              max={365}
              value={settings.historyDays}
              onChange={(event) => {
                const days = Number(event.target.value);
                if (days >= 1 && days <= 365) {
                  void saveSettings({ historyDays: days });
                }
              }}
            />
            <span>dias</span>
          </label>
        </section>
      ) : null}

      {message ? <p className="empty-note">{message}</p> : null}

      <div className="activity-filters">
        <label>
          Estado
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Tipo
          <select value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      {tasks.length === 0 ? (
        <p className="empty-note">Nenhuma atividade nesta seleção.</p>
      ) : (
        groups.map((group) => (
          <section key={group.id} className="activity-group">
            <h2>{group.title}</h2>
            <ul className="activity-list">
              {group.tasks.map((task) => (
                <li key={task.id} className="activity-item">
                  <button type="button" className={task.id === selected ? "activity-row is-open" : "activity-row"} onClick={() => setSelected(task.id === selected ? null : task.id)}>
                    <span className={`activity-state is-${task.status}`}>{STATUS_LABEL[task.status]}</span>
                    <strong>{task.displayName || task.name}</strong>
                    <small>{TYPE_LABEL[task.type] ?? task.type}</small>
                    <span className="activity-meter" aria-hidden="true">
                      <i style={{ width: `${task.progress}%` }} />
                    </span>
                    <span>{task.progress}% · {task.processed}/{task.total}</span>
                    <span>{task.currentLabel ?? task.error ?? task.result ?? formatWhen(task.finishedAt ?? task.createdAt)}</span>
                  </button>
                  {REMOVABLE.has(task.status) ? (
                    <button
                      type="button"
                      className="activity-delete"
                      aria-label={`Excluir ${task.displayName || task.name} do histórico`}
                      onClick={() => void removeHistory(task)}
                    >
                      <BinIcon />
                    </button>
                  ) : null}
                  {task.id === selected ? (
                    <div className="activity-detail">
                      <p>Criada: {formatWhen(task.createdAt)} · Início: {formatWhen(task.startedAt)} · Fim: {formatWhen(task.finishedAt)} · Duração: {duration(task)}</p>
                      {task.summary ? (
                        <TaskSummaryGrid summary={task.summary} taskType={task.type} />
                      ) : null}
                      {task.error ? <p className="activity-error">{task.error}</p> : null}
                      {task.result ? <p>{task.result}</p> : null}
                      <FileResults task={task} onChanged={load} />
                      {task.logs.length > 0 ? (
                        <details className="activity-logs">
                          <summary>Registros técnicos</summary>
                          <ul>
                            {task.logs.map((entry, index) => (
                              <li key={`${entry.at}-${index}`}>{entry.level}: {entry.message}</li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                      {task.status === "queued" || task.status === "running" || task.status === "waiting" ? (
                        <div className="activity-detail-actions">
                          <button type="button" onClick={() => void run(`/activities/${task.id}/cancel`)}>Cancelar</button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

const SUMMARY_FIELDS: Array<[keyof TaskSummary, string]> = [
  ["eligible", "Elegíveis"],
  ["analyzed", "Analisados"],
  ["introDetected", "Introduções"],
  ["creditsDetected", "Créditos"],
  ["inconclusive", "Inconclusivos"],
  ["notFound", "Não encontrados"],
  ["failed", "Falhas"],
  ["manualPreserved", "Manuais"],
];

const IPTV_IMPORT_FIELDS: Array<[keyof TaskSummary, string]> = [
  ["totalFound", "Registros encontrados"],
  ["imported", "Importados"],
  ["movies", "Filmes"],
  ["series", "Séries"],
  ["live", "Canais"],
  ["rejected", "Rejeitados (probe)"],
  ["malformed", "Malformados / ignorados"],
  ["pendingIdentify", "Pendentes de identificação"],
];

const IPTV_IDENTIFY_FIELDS: Array<[keyof TaskSummary, string]> = [
  ["totalFound", "Candidatos"],
  ["analyzed", "Analisados"],
  ["identified", "Identificados"],
  ["pendingIdentify", "Ainda pendentes"],
  ["identifyFailed", "Falha / revisão"],
  ["byPoster", "Por imagem"],
  ["byNameYear", "Por nome+ano"],
  ["byName", "Por nome / alt."],
];

const METHOD_LABEL: Record<string, string> = {
  "spectral-correlation": "comparação espectral",
  chromaprint: "impressão digital de áudio",
  "chromaprint-sequence": "sequência de impressão digital",
  "chromaprint-ending": "impressão digital do final",
  "ending-dark-and-quiet": "final escuro e silencioso",
  "ending-dark-and-steady-audio": "final escuro com áudio estável",
  "ending-dark-quiet-before-later-scene": "trecho escuro antes de uma cena posterior",
  "ending-dark-steady-before-later-scene": "música estável antes de uma cena posterior",
  manual: "ajuste manual",
};

function TaskSummaryGrid({ summary, taskType }: { summary: TaskSummary; taskType: string }) {
  const fields =
    taskType === "iptv-import"
      ? IPTV_IMPORT_FIELDS
      : taskType === "iptv-identify-movies"
        ? IPTV_IDENTIFY_FIELDS
        : SUMMARY_FIELDS;
  return (
    <div className="activity-summary">
      {fields.map(([key, label]) => (
        <div key={key}>
          <span>{label}</span>
          <strong>{summary[key] ?? 0}</strong>
        </div>
      ))}
      {typeof summary.durationSeconds === "number" ? (
        <div>
          <span>Tempo decorrido</span>
          <strong>{summary.durationSeconds}s</strong>
        </div>
      ) : null}
    </div>
  );
}

function FileResults({ task, onChanged }: { task: ActivityTask; onChanged: () => Promise<void> }) {
  if (!task.files?.length) {
    return null;
  }
  return (
    <div className="activity-files">
      {task.files.map((file) => (
        <article key={file.itemId} className="activity-file">
          <h3>{fileTitle(file)}</h3>
          {file.detections.map((detection) => (
            <DetectionLine
              key={detection.type}
              taskId={task.id}
              file={file}
              detection={detection}
              onChanged={onChanged}
            />
          ))}
        </article>
      ))}
    </div>
  );
}

function DetectionLine({
  taskId,
  file,
  detection,
  onChanged,
}: {
  taskId: string;
  file: FileReport;
  detection: FileDetection;
  onChanged: () => Promise<void>;
}) {
  const [start, setStart] = useState(detection.startMs == null ? "" : String(Math.round(detection.startMs / 1000)));
  const [end, setEnd] = useState(detection.endMs == null ? "" : String(Math.round(detection.endMs / 1000)));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function send(path: string, method: string, body: unknown) {
    setPending(true);
    setError(null);
    const response = await apiFetch(path, { method, body: JSON.stringify(body) });
    const payload = (await response.json().catch(() => null)) as { message?: string } | null;
    setPending(false);
    if (!response.ok) {
      setError(payload?.message ?? "Não foi possível salvar o segmento.");
      return;
    }
    await onChanged();
  }

  function readSpan() {
    const startMs = Math.round(Number(start) * 1000);
    const endMs = Math.round(Number(end) * 1000);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) {
      setError("O fim precisa ser posterior ao início, em segundos.");
      return null;
    }
    if (file.durationMs != null && endMs > file.durationMs + 1500) {
      setError("O intervalo passa da duração do arquivo.");
      return null;
    }
    return { startMs, endMs };
  }

  return (
    <div className="activity-detection">
      <p>
        {detectionSentence(detection)}
        {detection.startMs != null && detection.endMs != null ? ` Intervalo: ${clock(detection.startMs)}–${clock(detection.endMs)}.` : ""}
        {detection.method ? ` Método: ${METHOD_LABEL[detection.method] ?? detection.method}.` : ""}
        {detection.confidence != null ? ` Confiança: ${detection.confidence.toLocaleString("pt-BR")}.` : ""}
      </p>
      {detection.reason ? <p className="activity-reason">{detection.reason}</p> : null}
      {file.durationMs != null ? (
        <details>
          <summary>Ajustar</summary>
          <div className="activity-edit">
            <label>
              Início (s)
              <input value={start} inputMode="numeric" onChange={(event) => setStart(event.target.value)} />
            </label>
            <label>
              Fim (s)
              <input value={end} inputMode="numeric" onChange={(event) => setEnd(event.target.value)} />
            </label>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const span = readSpan();
                if (!span) return;
                if (detection.segmentId) {
                  void send(`/segments/${detection.segmentId}`, "PATCH", { ...span, rejected: false, taskId });
                } else {
                  void send("/segments", "POST", { itemId: file.itemId, type: detection.type, ...span, taskId });
                }
              }}
            >
              {detection.segmentId ? "Salvar correção" : "Criar segmento"}
            </button>
            {detection.segmentId && detection.status !== "manual" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void send(`/segments/${detection.segmentId}`, "PATCH", { locked: true, taskId })}
              >
                Confirmar
              </button>
            ) : null}
            {detection.segmentId && detection.status !== "manual" ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void send(`/segments/${detection.segmentId}`, "PATCH", { rejected: true, taskId })}
              >
                Rejeitar
              </button>
            ) : null}
          </div>
          {error ? <p className="activity-error">{error}</p> : null}
        </details>
      ) : null}
    </div>
  );
}

function fileTitle(file: FileReport) {
  if (file.label) {
    return file.label;
  }
  const place = file.season != null && file.episode != null
    ? `T${file.season}:E${file.episode}`
    : file.season != null
      ? `Temporada ${file.season}`
      : null;
  return place ? `${place}` : file.fileName;
}

function detectionSentence(detection: FileDetection) {
  if (detection.type === "recap") {
    const state: Record<DetectionStatus, string> = {
      detected: "detectado",
      inconclusive: "inconclusivo",
      not_found: "não encontrado",
      failed: "falha na análise",
      not_analyzed: "não analisado",
      manual: "corrigido manualmente",
    };
    return `Resumo: ${state[detection.status]}.`;
  }
  const subject = detection.type === "credits" ? "Créditos" : "Introdução";
  const state: Record<DetectionStatus, string> = {
    detected: detection.type === "credits" ? "detectados" : "detectada",
    inconclusive: detection.type === "credits" ? "inconclusivos" : "inconclusiva",
    not_found: detection.type === "credits" ? "não encontrados" : "não encontrada",
    failed: "falha na análise",
    not_analyzed: detection.type === "credits" ? "não analisados" : "não analisada",
    manual: detection.type === "credits" ? "corrigidos manualmente" : "corrigida manualmente",
  };
  return `${subject}: ${state[detection.status]}.`;
}

function clock(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatWhen(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR");
}

function duration(task: ActivityTask) {
  if (!task.startedAt) return "—";
  const end = task.finishedAt ? Date.parse(task.finishedAt) : Date.now();
  const seconds = Math.max(0, Math.round((end - Date.parse(task.startedAt)) / 1000));
  return `${seconds}s`;
}
