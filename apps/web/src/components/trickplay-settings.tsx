"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeftIcon,
  CloseIcon,
  FilmIcon,
  SearchIcon,
  TrashIcon,
} from "@/components/icons";
import { HeadingWithTip, InfoTip } from "@/components/info-tip";
import { apiBase, apiFetch, mediaSrc } from "@/lib/http";

type TrickplaySettings = {
  enabled: boolean;
  autoGenerate: boolean;
  showPreviews: boolean;
  previewWidth: number;
  intervalSeconds: number;
  width: number;
  columns: number;
  rows: number;
  quality: number;
};

type EpisodeSummary = {
  itemId: string;
  episode: number | null;
  label: string;
  state: "ready" | "outdated" | "missing" | "failed";
  bytes: number;
  sprites: number;
  generatedAt: string | null;
};

type SeasonSummary = {
  season: number;
  episodes: number;
  ready: number;
  pending: number;
  outdated: number;
  failed: number;
  bytes?: number;
  sprites?: number;
  generatedAt?: string | null;
  items?: EpisodeSummary[];
};

type CatalogTitle = {
  key: string;
  kind: "movie" | "series";
  title: string;
  year: number | null;
  posterItemId: string;
  state?: "ready" | "outdated" | "missing" | "failed" | "partial";
  bytes?: number;
  sprites?: number;
  generatedAt?: string | null;
  seasons?: SeasonSummary[];
};

type LibraryReport = {
  moviesReady: number;
  moviesMissing: number;
  moviesOutdated: number;
  episodesReady: number;
  episodesMissing: number;
  episodesOutdated: number;
  seriesMissing: number;
  failed: number;
  storageBytes: number;
  queued: number;
  running: number;
  titles: CatalogTitle[];
};

type ClearBody = {
  scope: "item" | "season" | "series";
  itemId?: string;
  seriesKey?: string;
  season?: number;
};

const GENERATION_KEYS = ["intervalSeconds", "width", "columns", "rows", "quality"] as const;

export function TrickplaySettings() {
  const [settings, setSettings] = useState<TrickplaySettings | null>(null);
  const [saved, setSaved] = useState<TrickplaySettings | null>(null);
  const [report, setReport] = useState<LibraryReport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [seriesKey, setSeriesKey] = useState<string | null>(null);
  const [seasonNumber, setSeasonNumber] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [settingsResponse, libraryResponse] = await Promise.all([
      apiFetch("/trickplay/settings"),
      apiFetch("/trickplay/library"),
    ]);
    if (settingsResponse.status === 403 || libraryResponse.status === 403) {
      throw new Error("Só um administrador altera o Trickplay.");
    }
    if (!settingsResponse.ok || !libraryResponse.ok) {
      throw new Error("Não foi possível carregar o Trickplay.");
    }
    const next = (await settingsResponse.json()) as TrickplaySettings;
    const library = (await libraryResponse.json()) as LibraryReport;
    return { next, library };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void load()
      .then((result) => {
        if (cancelled) {
          return;
        }
        setSettings(result.next);
        setSaved(result.next);
        setReport(result.library);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Não foi possível carregar o Trickplay.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const titles = report?.titles ?? [];
  const visibleTitles = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    if (!needle) {
      return titles;
    }
    return titles.filter((title) => {
      const name = title.title.toLocaleLowerCase("pt-BR");
      return name.includes(needle) || String(title.year ?? "").includes(needle);
    });
  }, [query, titles]);
  const selectedSeries = titles.find((title) => title.key === seriesKey && title.kind === "series") ?? null;
  const selectedSeason =
    selectedSeries?.seasons?.find((season) => season.season === seasonNumber) ?? null;

  async function persist(next: TrickplaySettings) {
    setBusy(true);
    setError(null);
    const generationChanged =
      saved != null && GENERATION_KEYS.some((key) => saved[key] !== next[key]);
    const displayChanged =
      saved != null && (saved.previewWidth !== next.previewWidth || saved.showPreviews !== next.showPreviews);
    try {
      const response = await apiFetch("/trickplay/settings", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      if (!response.ok) {
        throw new Error("Não foi possível salvar as configurações.");
      }
      const stored = (await response.json()) as TrickplaySettings;
      setSettings(stored);
      setSaved(stored);
      const refreshed = await load();
      setReport(refreshed.library);
      window.dispatchEvent(new Event("atomix-trickplay-display"));
      setMessage(
        generationChanged
          ? "Configurações salvas. As miniaturas já geradas foram mantidas."
          : displayChanged
            ? "Exibição salva. O tamanho na barra mudou sem gerar as miniaturas de novo."
            : "Configurações salvas.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar as configurações.");
    } finally {
      setBusy(false);
    }
  }

  async function generate(body: {
    scope: "library" | "item" | "failed" | "season";
    itemId?: string;
    seriesKey?: string;
    season?: number;
  }) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/trickplay/generate", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as {
        status?: string;
        queued?: number;
        current?: number;
        episodes?: number;
        message?: string;
        disabled?: boolean;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Não foi possível colocar a geração na fila.");
      }
      if (payload?.disabled || payload?.status === "disabled") {
        setMessage("A geração está desativada. Ative o Trickplay para colocar tarefas na fila.");
      } else if (payload?.status === "current") {
        setMessage("Essa mídia já tem miniaturas correspondentes ao arquivo e às configurações atuais.");
      } else if (payload?.status === "queued") {
        setMessage("A mídia entrou na fila de atividades.");
      } else if (typeof payload?.episodes === "number") {
        const queued = payload.queued ?? 0;
        const kept = payload.current ?? 0;
        setMessage(
          queued === 0
            ? `Nenhum episódio desta temporada precisou entrar na fila. ${kept} já estavam em dia.`
            : `${queued} episódio(s) da temporada entraram na fila. ${kept} já estavam em dia.`,
        );
      } else if (typeof payload?.queued === "number") {
        const kept = payload.current ?? 0;
        setMessage(
          payload.queued === 0
            ? "Nenhuma mídia precisou entrar na fila."
            : `${payload.queued} mídia(s) entraram na fila. ${kept} já estavam em dia e não foram reprocessadas.`,
        );
      } else {
        setMessage("Pedido enviado para a fila de atividades.");
      }
      const refreshed = await load();
      setReport(refreshed.library);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível colocar a geração na fila.");
    } finally {
      setBusy(false);
    }
  }

  async function clearCache(body: ClearBody, confirmText: string) {
    if (!window.confirm(confirmText)) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/trickplay/clear", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as {
        status?: string;
        cleared?: number;
        bytes?: number;
        sprites?: number;
        message?: string;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "Não foi possível remover as miniaturas.");
      }
      const freed = formatBytes(payload?.bytes ?? 0);
      const count = payload?.cleared ?? 0;
      setMessage(
        count === 0
          ? "Nenhuma miniatura Trickplay foi encontrada para remover."
          : `${amount(count, "item limpo", "itens limpos")}. ${freed} liberados. Apenas arquivos Trickplay foram removidos.`,
      );
      const refreshed = await load();
      setReport(refreshed.library);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível remover as miniaturas.");
    } finally {
      setBusy(false);
    }
  }

  if (!settings) {
    return <p className="empty-note">{error ?? "Carregando Trickplay…"}</p>;
  }

  const missing = (report?.moviesMissing ?? 0) + (report?.episodesMissing ?? 0);
  const outdated = (report?.moviesOutdated ?? 0) + (report?.episodesOutdated ?? 0);
  const queued = (report?.queued ?? 0) + (report?.running ?? 0);
  const previewHeight = Math.round(settings.previewWidth * (9 / 16));

  return (
    <div className="trickplay-page">
      {message ? <p className="settings-status" data-state="saved">{message}</p> : null}
      {error ? <p className="settings-status" data-state="error">{error}</p> : null}

      <section className="trickplay-section">
        <div className="trickplay-section-head">
          <h2>Biblioteca e processamento</h2>
          <p>Abrir esta página não gera miniaturas. A fila existente limita o processamento.</p>
        </div>
        {report ? (
          <ul className="trickplay-stats">
            <li>
              <strong>{report.moviesReady}</strong>
              <span>Filmes prontos</span>
            </li>
            <li>
              <strong>{report.episodesReady}</strong>
              <span>Episódios prontos</span>
            </li>
            <li>
              <strong>{missing}</strong>
              <span>Sem miniaturas</span>
            </li>
            <li>
              <strong>{formatBytes(report.storageBytes ?? 0)}</strong>
              <span>Armazenamento utilizado</span>
            </li>
            <li>
              <strong>{report.moviesMissing}</strong>
              <span>Filmes faltantes</span>
            </li>
            <li>
              <strong>{report.seriesMissing ?? 0}</strong>
              <span>Séries faltantes</span>
            </li>
            <li>
              <strong>{outdated}</strong>
              <span>Desatualizadas</span>
            </li>
            <li>
              <strong>{report.failed}</strong>
              <span>Falhas</span>
            </li>
            <li>
              <strong>{queued}</strong>
              <span>{report.running > 0 ? "Na fila ou em execução" : "Na fila"}</span>
            </li>
          </ul>
        ) : (
          <p className="empty-note">Carregando estatísticas…</p>
        )}
      </section>

      <section className="trickplay-section">
        <div className="trickplay-section-head">
          <h2>Geração de miniaturas</h2>
          <p>
            Escolha um filme, uma temporada ou um episódio. A remoção de miniaturas também fica nesta
            seleção e apaga só arquivos Trickplay.
          </p>
        </div>
        <div className="trickplay-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              setPickerOpen((open) => !open);
              setSeriesKey(null);
              setSeasonNumber(null);
              setQuery("");
            }}
          >
            {pickerOpen ? "Fechar seleção" : "Selecionar mídia"}
          </button>
          <button
            type="button"
            className="button button-info"
            disabled={busy || !settings.enabled}
            onClick={() => void generate({ scope: "library" })}
          >
            Gerar pendentes
          </button>
          <button
            type="button"
            className="button button-info"
            disabled={busy || !settings.enabled || (report?.failed ?? 0) === 0}
            onClick={() => void generate({ scope: "failed" })}
          >
            Repetir falhas
          </button>
        </div>
        {pickerOpen ? (
          <div className="trickplay-picker">
            {selectedSeries && selectedSeason ? (
              <>
                <button
                  type="button"
                  className="trickplay-back"
                  onClick={() => setSeasonNumber(null)}
                >
                  <ChevronLeftIcon />
                  {selectedSeason.season === 0
                    ? "Especiais"
                    : `Temporada ${selectedSeason.season}`}
                </button>
                <div className="trickplay-picker-banner">
                  <div>
                    <strong>
                      {selectedSeason.season === 0
                        ? "Especiais"
                        : `Temporada ${selectedSeason.season}`}
                    </strong>
                    <small>{seasonSummary(selectedSeason)}</small>
                  </div>
                  <button
                    type="button"
                    className="button button-info"
                    disabled={busy || !settings.enabled}
                    onClick={() =>
                      void generate({
                        scope: "season",
                        seriesKey: selectedSeries.key,
                        season: selectedSeason.season,
                      })
                    }
                  >
                    Gerar temporada
                  </button>
                </div>
                <ul className="trickplay-results">
                  {(selectedSeason.items ?? []).map((episode) => {
                    const hasCache = hasTrickplay(episode);
                    return (
                      <li key={episode.itemId}>
                        <div className="trickplay-result-row">
                          <button
                            type="button"
                            className="trickplay-result"
                            disabled={busy || !settings.enabled || episode.state === "ready"}
                            onClick={() =>
                              void generate({ scope: "item", itemId: episode.itemId })
                            }
                          >
                            <span className="trickplay-poster is-empty" aria-hidden="true">
                              <FilmIcon />
                            </span>
                            <span>
                              <strong>{episode.label}</strong>
                              <small>{statusLabel(episode.state)}</small>
                            </span>
                          </button>
                          {hasCache ? (
                            <button
                              type="button"
                              className="button button-secondary trickplay-remove"
                              disabled={busy}
                              aria-label={`Remover miniaturas de ${episode.label}`}
                              onClick={() =>
                                void clearCache(
                                  { scope: "item", itemId: episode.itemId },
                                  `Remover as miniaturas Trickplay de ${episode.label}? Serão liberados cerca de ${formatBytes(episode.bytes)}. O vídeo original não será apagado.`,
                                )
                              }
                            >
                              <TrashIcon />
                              Remover
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : selectedSeries ? (
              <>
                <button
                  type="button"
                  className="trickplay-back"
                  onClick={() => {
                    setSeriesKey(null);
                    setSeasonNumber(null);
                  }}
                >
                  <ChevronLeftIcon />
                  {selectedSeries.title}
                </button>
                <div className="trickplay-picker-banner">
                  <div>
                    <strong>{selectedSeries.title}</strong>
                    <small>
                      {statusLabel(selectedSeries.state)}
                      {(selectedSeries.sprites ?? 0) > 0
                        ? ` · ${formatBytes(selectedSeries.bytes ?? 0)}`
                        : ""}
                    </small>
                  </div>
                  {(selectedSeries.sprites ?? 0) > 0 || (selectedSeries.bytes ?? 0) > 0 ? (
                    <button
                      type="button"
                      className="button button-secondary trickplay-clear"
                      disabled={busy}
                      onClick={() =>
                        void clearCache(
                          { scope: "series", seriesKey: selectedSeries.key },
                          `Remover TODAS as miniaturas Trickplay da série “${selectedSeries.title}”? Isso inclui todas as temporadas (${amount(selectedSeries.sprites ?? 0, "miniatura", "miniaturas")}, cerca de ${formatBytes(selectedSeries.bytes ?? 0)}). Vídeos, legendas e pôsteres não serão apagados.`,
                        )
                      }
                    >
                      <TrashIcon />
                      Limpar série
                    </button>
                  ) : null}
                </div>
                <ul className="trickplay-results">
                  {(selectedSeries.seasons ?? []).map((season) => (
                    <li key={season.season}>
                      <button
                        type="button"
                        className="trickplay-result"
                        onClick={() => setSeasonNumber(season.season)}
                      >
                        <span className="trickplay-poster is-empty" aria-hidden="true">
                          <FilmIcon />
                        </span>
                        <span>
                          <strong>
                            {season.season === 0 ? "Especiais" : `Temporada ${season.season}`}
                          </strong>
                          <small>
                            {seasonStatusLabel(season)}
                            {(season.sprites ?? 0) > 0
                              ? ` · ${formatBytes(season.bytes ?? 0)}`
                              : ""}
                          </small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <div className="trickplay-search">
                  <SearchIcon />
                  <input
                    value={query}
                    placeholder="Pesquisar filme ou série"
                    aria-label="Pesquisar filme ou série"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {query ? (
                    <button type="button" aria-label="Limpar pesquisa" onClick={() => setQuery("")}>
                      <CloseIcon />
                    </button>
                  ) : null}
                </div>
                {visibleTitles.length === 0 ? (
                  <p className="empty-note">Nenhum título da biblioteca corresponde a essa pesquisa.</p>
                ) : (
                  <ul className="trickplay-results">
                    {visibleTitles.map((title) => {
                      const hasCache = hasTrickplay(title);
                      if (title.kind === "series") {
                        return (
                          <li key={`${title.kind}:${title.key}`}>
                            <button
                              type="button"
                              className="trickplay-result"
                              onClick={() => {
                                setSeriesKey(title.key);
                                setSeasonNumber(null);
                              }}
                            >
                              <Poster itemId={title.posterItemId} />
                              <span>
                                <strong>
                                  {title.title}
                                  {title.year ? <em>{title.year}</em> : null}
                                </strong>
                                <small>
                                  Série · {statusLabel(title.state)}
                                  {hasCache ? ` · ${formatBytes(title.bytes ?? 0)}` : ""}
                                </small>
                              </span>
                            </button>
                          </li>
                        );
                      }
                      return (
                        <li key={`${title.kind}:${title.key}`}>
                          <div className="trickplay-result-row">
                            <button
                              type="button"
                              className="trickplay-result"
                              disabled={busy || !settings.enabled || title.state === "ready"}
                              onClick={() => void generate({ scope: "item", itemId: title.key })}
                            >
                              <Poster itemId={title.posterItemId} />
                              <span>
                                <strong>
                                  {title.title}
                                  {title.year ? <em>{title.year}</em> : null}
                                </strong>
                                <small>
                                  Filme · {statusLabel(title.state)}
                                  {hasCache ? ` · ${formatBytes(title.bytes ?? 0)}` : ""}
                                </small>
                              </span>
                            </button>
                            {hasCache ? (
                              <button
                                type="button"
                                className="button button-secondary trickplay-remove"
                                disabled={busy}
                                aria-label={`Remover miniaturas de ${title.title}`}
                                onClick={() =>
                                  void clearCache(
                                    { scope: "item", itemId: title.key },
                                    `Remover as miniaturas Trickplay de “${title.title}”? Serão liberados cerca de ${formatBytes(title.bytes ?? 0)}. O arquivo de vídeo não será apagado.`,
                                  )
                                }
                              >
                                <TrashIcon />
                                Remover
                              </button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        ) : null}
      </section>

      <section className="trickplay-section">
        <div className="trickplay-section-head">
          <HeadingWithTip tip="Esses valores definem as imagens gravadas. Mudá-los não apaga o que já existe.">
            Configurações de geração
          </HeadingWithTip>
        </div>
        <div className="activity-toggles">
          <label>
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })}
            />
            Ativar a geração de miniaturas
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.autoGenerate}
              disabled={!settings.enabled}
              onChange={(event) => setSettings({ ...settings, autoGenerate: event.target.checked })}
            />
            Gerar automaticamente para arquivos novos
          </label>
        </div>
        <div className="trickplay-fields">
          <label>
            <span className="trickplay-field-label label-with-tip">
              Intervalo
              <InfoTip text="Segundos entre capturas." />
            </span>
            <input
              type="number"
              min={5}
              max={60}
              value={settings.intervalSeconds}
              onChange={(event) =>
                setSettings({ ...settings, intervalSeconds: Number(event.target.value) })
              }
            />
          </label>
          <label>
            <span className="trickplay-field-label label-with-tip">
              Largura
              <InfoTip text="Largura em pixels da imagem gerada." />
            </span>
            <input
              type="number"
              min={160}
              max={640}
              step={2}
              value={settings.width}
              onChange={(event) => setSettings({ ...settings, width: Number(event.target.value) })}
            />
          </label>
          <label>
            <span className="trickplay-field-label label-with-tip">
              Colunas
              <InfoTip text="Miniaturas na horizontal — quantidade em cada linha da imagem." />
            </span>
            <input
              type="number"
              min={4}
              max={10}
              value={settings.columns}
              onChange={(event) => setSettings({ ...settings, columns: Number(event.target.value) })}
            />
          </label>
          <label>
            <span className="trickplay-field-label label-with-tip">
              Linhas
              <InfoTip text="Linhas na vertical — quantidade de fileiras na imagem." />
            </span>
            <input
              type="number"
              min={4}
              max={10}
              value={settings.rows}
              onChange={(event) => setSettings({ ...settings, rows: Number(event.target.value) })}
            />
          </label>
          <label>
            <span className="trickplay-field-label label-with-tip">
              Qualidade JPEG
              <InfoTip text="2 é a melhor imagem; valores maiores comprimem mais." />
            </span>
            <input
              type="number"
              min={2}
              max={8}
              value={settings.quality}
              onChange={(event) => setSettings({ ...settings, quality: Number(event.target.value) })}
            />
          </label>
        </div>
      </section>

      <section className="trickplay-section">
        <div className="trickplay-section-head">
          <HeadingWithTip tip="O controle abaixo só muda o tamanho visto na barra. A largura gravada continua a mesma.">
            Exibição no player
          </HeadingWithTip>
        </div>
        <label className="trickplay-check">
          <input
            type="checkbox"
            checked={settings.showPreviews}
            onChange={(event) => setSettings({ ...settings, showPreviews: event.target.checked })}
          />
          Mostrar miniaturas ao navegar pela barra
        </label>
        <label className="trickplay-scale">
          <span>
            Tamanho na barra
            <strong>{settings.previewWidth} px</strong>
          </span>
          <input
            type="range"
            min={120}
            max={480}
            step={20}
            value={settings.previewWidth}
            disabled={!settings.showPreviews}
            onChange={(event) => setSettings({ ...settings, previewWidth: Number(event.target.value) })}
          />
        </label>
        <div
          className={`trickplay-scale-preview${settings.showPreviews ? "" : " is-disabled"}`}
          style={{ width: `min(${settings.previewWidth}px, 100%)` }}
          aria-hidden="true"
        >
          <div
            className="trickplay-scale-frame"
            style={{ width: "100%", aspectRatio: "16 / 9", maxHeight: previewHeight }}
          >
            <span className="trickplay-scale-grid" />
            <span className="trickplay-scale-time">12:34</span>
          </div>
          <div className="trickplay-scale-bar">
            <span style={{ left: "42%" }} />
          </div>
          <small>
            {settings.previewWidth} × {previewHeight} px
          </small>
        </div>
        <button
          type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => void persist(settings)}
        >
          Salvar
        </button>
      </section>
    </div>
  );
}

function hasTrickplay(entry: {
  state?: string;
  bytes?: number;
  sprites?: number;
}) {
  return (
    (entry.sprites ?? 0) > 0 ||
    (entry.bytes ?? 0) > 0 ||
    entry.state === "ready" ||
    entry.state === "outdated" ||
    entry.state === "partial"
  );
}

function statusLabel(state?: CatalogTitle["state"] | EpisodeSummary["state"]) {
  switch (state) {
    case "ready":
      return "Miniaturas geradas";
    case "partial":
      return "Miniaturas parcialmente geradas";
    case "outdated":
      return "Miniaturas desatualizadas";
    case "failed":
      return "Falha na geração";
    case "missing":
    default:
      return "Sem miniaturas";
  }
}

function seasonStatusLabel(season: SeasonSummary) {
  if (season.ready === season.episodes && season.episodes > 0) {
    return "Miniaturas geradas";
  }
  if (season.ready > 0) {
    return "Miniaturas parcialmente geradas";
  }
  if (season.failed > 0) {
    return "Falha ou pendente";
  }
  if (season.outdated > 0) {
    return "Miniaturas desatualizadas";
  }
  return "Sem miniaturas";
}

function seasonSummary(season: SeasonSummary) {
  const parts = [
    amount(season.episodes, "episódio", "episódios"),
    amount(season.ready, "pronto", "prontos"),
  ];
  if (season.pending > 0) {
    parts.push(amount(season.pending, "pendente", "pendentes"));
  }
  if (season.outdated > 0) {
    parts.push(amount(season.outdated, "desatualizado", "desatualizados"));
  }
  if (season.failed > 0) {
    parts.push(amount(season.failed, "com falha", "com falha"));
  }
  return parts.join(" · ");
}

function amount(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function formatBytes(bytes: number) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) {
    return `${value} B`;
  }
  if (value < 1024 * 1024) {
    return `${(value / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} KB`;
  }
  if (value < 1024 * 1024 * 1024) {
    return `${(value / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MB`;
  }
  return `${(value / (1024 * 1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GB`;
}

function Poster({ itemId }: { itemId: string }) {
  const [failed, setFailed] = useState(false);
  const src = mediaSrc(`${apiBase}/media/artwork?item=${encodeURIComponent(itemId)}&kind=poster`);
  if (failed || !src) {
    return (
      <span className="trickplay-poster is-empty" aria-hidden="true">
        <FilmIcon />
      </span>
    );
  }
  return (
    <img
      className="trickplay-poster"
      src={src}
      alt=""
      onError={() => setFailed(true)}
    />
  );
}
