"use client";

import { useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { apiFetch } from "@/lib/http";

type SeriesTarget = { key: string; title: string; episodes: number };
type LibraryTarget = { id: string; name: string; kind: string; series: SeriesTarget[] };

type SkipMode = "manual" | "immediate" | "countdown";

type Settings = {
  autoAnalyze: boolean;
  concurrency: number;
  analyzeIntro: boolean;
  analyzeCredits: boolean;
  introSkip: SkipMode;
  introSkipSeconds: number;
  creditsSkip: SkipMode;
  creditsSkipSeconds: number;
  autoSkipIntro: boolean;
  autoSkipCredits: boolean;
};

const SKIP_MODES: Array<{ id: SkipMode; label: string }> = [
  { id: "manual", label: "Manual" },
  { id: "immediate", label: "Automático imediato" },
  { id: "countdown", label: "Com contagem" },
];

export function IntroSkipSettings() {
  const [targets, setTargets] = useState<LibraryTarget[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [libraryId, setLibraryId] = useState("");
  const [seriesKey, setSeriesKey] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const [libraries, config] = await Promise.all([
          apiFetch("/activities/targets"),
          apiFetch("/activities/settings"),
        ]);
        if (cancelled) {
          return;
        }
        if (libraries.status === 403 || config.status === 403) {
          setForbidden(true);
          return;
        }
        if (libraries.ok) setTargets((await libraries.json()) as LibraryTarget[]);
        if (config.ok) {
          const loaded = (await config.json()) as Partial<Settings>;
          setSettings({
            autoAnalyze: loaded.autoAnalyze !== false,
            concurrency: loaded.concurrency === 2 ? 2 : 1,
            analyzeIntro: loaded.analyzeIntro !== false,
            analyzeCredits: loaded.analyzeCredits !== false,
            introSkip: loaded.introSkip ?? (loaded.autoSkipIntro ? "immediate" : "manual"),
            introSkipSeconds: loaded.introSkipSeconds ?? 5,
            creditsSkip: loaded.creditsSkip ?? (loaded.autoSkipCredits ? "immediate" : "manual"),
            creditsSkipSeconds: loaded.creditsSkipSeconds ?? 5,
            autoSkipIntro: loaded.autoSkipIntro === true,
            autoSkipCredits: loaded.autoSkipCredits === true,
          });
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const libraries = targets.filter((library) => library.kind !== "movie" && library.series.length > 0);
  const series = libraries.find((library) => library.id === libraryId)?.series ?? [];

  async function saveSettings(patch: Partial<Settings>) {
    setSettings((current) => (current ? { ...current, ...patch } : current));
    const response = await apiFetch("/activities/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      setSettings((await response.json()) as Settings);
    }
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
    setMessage(payload?.name ? `${payload.name} entrou na fila de atividades.` : "Tarefa atualizada.");
    window.dispatchEvent(new Event("atomix-tasks-changed"));
  }

  if (forbidden) {
    return <p className="empty-note">Só um administrador altera o pulo de introdução.</p>;
  }

  return (
    <div className="activity-board">
      <section className="activity-settings">
        <HeadingWithTip tip="A detecção continua usando os mesmos critérios já salvos. Introduções comparam o áudio entre os episódios. Créditos só são marcados quando o final fica escuro e o som permanece estável.">
          Configurações gerais
        </HeadingWithTip>
        {settings ? (
          <div className="activity-toggles">
            <label>
              <input
                type="checkbox"
                checked={settings.autoAnalyze}
                onChange={(event) => void saveSettings({ autoAnalyze: event.target.checked })}
              />
              Analisar arquivos novos automaticamente
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings.analyzeIntro}
                onChange={(event) => void saveSettings({ analyzeIntro: event.target.checked })}
              />
              Ativar detecção de introdução
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings.analyzeCredits}
                onChange={(event) => void saveSettings({ analyzeCredits: event.target.checked })}
              />
              Ativar detecção de créditos
            </label>
            <SkipChoice
              title="Introdução"
              hint="O botão continua sendo Pular intro."
              mode={settings.introSkip}
              seconds={settings.introSkipSeconds}
              onMode={(introSkip) => void saveSettings({ introSkip })}
              onSeconds={(introSkipSeconds) => void saveSettings({ introSkipSeconds })}
            />
            <SkipChoice
              title="Créditos"
              hint="O botão diz Próximo episódio e avança para o episódio seguinte."
              mode={settings.creditsSkip}
              seconds={settings.creditsSkipSeconds}
              onMode={(creditsSkip) => void saveSettings({ creditsSkip })}
              onSeconds={(creditsSkipSeconds) => void saveSettings({ creditsSkipSeconds })}
            />
            <label>
              Análises ao mesmo tempo
              <select
                value={settings.concurrency}
                onChange={(event) => void saveSettings({ concurrency: Number(event.target.value) })}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
              </select>
            </label>
          </div>
        ) : null}
      </section>

      <section className="activity-actions intro-tools">
        <h2>Série</h2>
        <label>
          Biblioteca
          <select
            value={libraryId}
            onChange={(event) => {
              setLibraryId(event.target.value);
              setSeriesKey("");
            }}
          >
            <option value="">Escolher</option>
            {libraries.map((library) => (
              <option key={library.id} value={library.id}>{library.name}</option>
            ))}
          </select>
        </label>
        <label>
          Série
          <select value={seriesKey} onChange={(event) => setSeriesKey(event.target.value)} disabled={!libraryId}>
            <option value="">Escolher</option>
            {series.map((item) => (
              <option key={item.key} value={item.key}>{item.title} ({item.episodes})</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button-info"
          disabled={!libraryId || !seriesKey}
          onClick={() => void run("/activities/series", { libraryId, seriesKey })}
        >
          Analisar série
        </button>
        <button type="button" className="button-info" onClick={() => void run("/activities/verify")}>
          Verificar segmentos
        </button>
        <button type="button" className="button-info" onClick={() => void run("/activities/retry")}>
          Processar falhas
        </button>
      </section>
      {libraries.length === 0 ? <p className="empty-note">Nenhuma biblioteca de séries disponível.</p> : null}
      {message ? <p className="empty-note">{message}</p> : null}
    </div>
  );
}

function SkipChoice({
  title,
  hint,
  mode,
  seconds,
  onMode,
  onSeconds,
}: {
  title: string;
  hint: string;
  mode: SkipMode;
  seconds: number;
  onMode: (mode: SkipMode) => void;
  onSeconds: (seconds: number) => void;
}) {
  return (
    <fieldset className="skip-choice">
      <legend>{title}</legend>
      <p>{hint}</p>
      <div className="skip-modes" role="radiogroup" aria-label={title}>
        {SKIP_MODES.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={mode === option.id}
            className={mode === option.id ? "is-selected" : undefined}
            onClick={() => onMode(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {mode === "countdown" ? (
        <label>
          Segundos da contagem
          <input
            type="number"
            min={1}
            max={30}
            value={seconds}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (Number.isFinite(next)) {
                onSeconds(Math.min(30, Math.max(1, Math.round(next))));
              }
            }}
          />
        </label>
      ) : null}
    </fieldset>
  );
}
