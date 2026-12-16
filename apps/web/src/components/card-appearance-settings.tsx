"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/card";
import { publishCardAppearance } from "@/components/card-appearance-provider";
import { HeadingWithTip } from "@/components/info-tip";
import { ToggleSwitch } from "@/components/toggle-switch";
import type { BrowsePage, CatalogItem } from "@/lib/catalog";
import { apiFetch } from "@/lib/http";
import {
  CARD_FIELD_LABELS,
  CARD_ZONE_LABELS,
  TITLE_FONT_LABELS,
  TITLE_SIZE_LABELS,
  TITLE_WEIGHT_LABELS,
  defaultCardAppearance,
  normalizeCardAppearance,
  updateCardField,
  type CardAppearanceSettings,
  type CardMetaZone,
  type CardTitleFont,
  type CardTitleSize,
  type CardTitleWeight,
} from "@/lib/card-appearance";

const SAMPLE_MOVIE: CatalogItem = {
  tmdbId: 550,
  type: "movie",
  title: "Clube da Luta",
  overview: "",
  releaseDate: "1999-10-15",
  year: "1999",
  rating: 8.4,
  voteCount: 28_450,
  posterPath: null,
  backdropPath: null,
  posterUrl: "https://image.tmdb.org/t/p/w342/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg",
  backdropUrl: null,
  landscapeUrl: null,
  logoUrl: null,
  originalLanguage: "en",
  genreIds: [18, 53],
  genres: [
    { id: 18, name: "Drama" },
    { id: 53, name: "Thriller" },
  ],
  runtimeMinutes: 139,
  certification: "18",
  qualityLabel: "1080p",
  watchProviders: [
    { id: 8, name: "Netflix", logoUrl: "https://image.tmdb.org/t/p/w92/t2yyOv40HZeVlLjYsCsPHnWLk4W.jpg" },
    { id: 119, name: "Prime Video", logoUrl: "https://image.tmdb.org/t/p/w92/emthp39XA2YScoYL1p0sdbAH2WA.jpg" },
  ],
};

const SAMPLE_SERIES: CatalogItem = {
  tmdbId: 1396,
  type: "series",
  title: "Breaking Bad",
  overview: "",
  releaseDate: "2008-01-20",
  year: "2008",
  rating: 8.9,
  voteCount: 14_200,
  posterPath: null,
  backdropPath: null,
  posterUrl: "https://image.tmdb.org/t/p/w342/ggFHVNu6YYI5L9pCfOacjizRGt.jpg",
  backdropUrl: null,
  landscapeUrl: null,
  logoUrl: null,
  originalLanguage: "en",
  genreIds: [18, 80],
  genres: [
    { id: 18, name: "Drama" },
    { id: 80, name: "Crime" },
  ],
  runtimeMinutes: 47,
  seasonCount: 5,
  episodeCount: 62,
  certification: "16",
  qualityLabel: "4K",
  watchProviders: [
    { id: 337, name: "Disney+", logoUrl: "https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9XZXYUvcLIn5bL.jpg" },
    { id: 1899, name: "Max", logoUrl: "https://image.tmdb.org/t/p/w92/6Q3ZYUNA0JqYwYgJTgMVzzY9YTW.jpg" },
  ],
};

type PreviewKind = "movie" | "series";
type PreviewFormat = "vertical" | "horizontal" | "episode";

const FORMAT_OPTIONS: Array<{ id: PreviewFormat; label: string }> = [
  { id: "vertical", label: "Retrato" },
  { id: "horizontal", label: "Paisagem" },
  { id: "episode", label: "Miniatura de episódio" },
];

export function CardAppearanceSettings() {
  const [draft, setDraft] = useState<CardAppearanceSettings>(defaultCardAppearance);
  const [saved, setSaved] = useState<CardAppearanceSettings>(defaultCardAppearance);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [kind, setKind] = useState<PreviewKind>("movie");
  const [previewFormat, setPreviewFormat] = useState<PreviewFormat>("vertical");
  const [titlePanelOpen, setTitlePanelOpen] = useState(false);
  const [liveSamples, setLiveSamples] = useState<{
    movie: CatalogItem | null;
    series: CatalogItem | null;
  }>({ movie: null, series: null });

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/settings")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("load");
        }
        const body = (await response.json()) as {
          cardAppearance?: Partial<CardAppearanceSettings>;
        };
        const next = normalizeCardAppearance(body.cardAppearance);
        if (!cancelled) {
          setDraft(next);
          setSaved(next);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMessage("Não foi possível carregar a aparência dos cards.");
          setStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadSamples() {
      try {
        const [homeRes, seriesRes] = await Promise.all([
          apiFetch("/browse/home"),
          apiFetch("/browse/series"),
        ]);
        if (cancelled) {
          return;
        }
        const home = homeRes.ok
          ? ((await homeRes.json()) as BrowsePage)
          : null;
        const seriesPage = seriesRes.ok
          ? ((await seriesRes.json()) as BrowsePage)
          : null;
        const movie =
          home?.shelves
            .flatMap((shelf) => shelf.items)
            .find((item) => item.type === "movie") ?? null;
        const series =
          seriesPage?.shelves
            .flatMap((shelf) => shelf.items)
            .find((item) => item.type === "series") ??
          home?.shelves
            .flatMap((shelf) => shelf.items)
            .find((item) => item.type === "series") ??
          null;
        if (!cancelled) {
          setLiveSamples({ movie, series });
        }
      } catch {
        // Mantém exemplos estáticos.
      }
    }
    void loadSamples();
    return () => {
      cancelled = true;
    };
  }, []);

  const sampleKind: PreviewKind =
    previewFormat === "episode" ? "series" : kind;

  const previewItem = useMemo(() => {
    if (sampleKind === "series") {
      return enrichSample(liveSamples.series ?? SAMPLE_SERIES, SAMPLE_SERIES);
    }
    return enrichSample(liveSamples.movie ?? SAMPLE_MOVIE, SAMPLE_MOVIE);
  }, [sampleKind, liveSamples]);

  const cardOrientation =
    previewFormat === "vertical" ? "vertical" : "horizontal";

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const orderedFields = useMemo(
    () => [...draft.fields].sort((left, right) => left.order - right.order),
    [draft.fields],
  );

  async function persist(next: CardAppearanceSettings) {
    setStatus("saving");
    setMessage(null);
    try {
      const response = await apiFetch("/settings", {
        method: "PATCH",
        body: JSON.stringify({ cardAppearance: next }),
      });
      if (!response.ok) {
        throw new Error("save");
      }
      const body = (await response.json()) as {
        cardAppearance?: Partial<CardAppearanceSettings>;
      };
      const normalized = normalizeCardAppearance(body.cardAppearance ?? next);
      setDraft(normalized);
      setSaved(normalized);
      publishCardAppearance(normalized);
      setStatus("saved");
      setMessage("Aparência dos cards salva neste servidor.");
    } catch {
      setStatus("error");
      setMessage("Não foi possível salvar a aparência dos cards.");
    }
  }

  function restoreDefault() {
    const next = defaultCardAppearance();
    setDraft(next);
    setStatus("idle");
    setMessage(null);
  }

  return (
    <div className="card-designer">
      <section
        className="settings-card card-designer-panel"
        aria-labelledby="card-designer-titulo"
      >
        <HeadingWithTip
          id="card-designer-titulo"
          tip="Define quais informações aparecem nos cards de filmes e séries em todo o Atomix. Não altera tema, biblioteca nem prateleiras."
        >
          Aparência dos cards
        </HeadingWithTip>

        <div
          className="card-designer-format"
          role="group"
          aria-labelledby="card-format-title"
        >
          <div className="card-designer-format-bar">
            <h3 id="card-format-title">Formato a editar</h3>
            <div
              className="card-designer-format-pills"
              role="radiogroup"
              aria-labelledby="card-format-title"
              aria-describedby="card-format-hint"
            >
              {FORMAT_OPTIONS.map((option) => {
                const selected = previewFormat === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={
                      selected
                        ? "card-designer-format-pill is-active"
                        : "card-designer-format-pill"
                    }
                    onClick={() => {
                      setPreviewFormat(option.id);
                      if (option.id === "episode") {
                        setKind("series");
                      }
                    }}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="card-designer-hint" id="card-format-hint">
            Escolha o formato do card que você quer personalizar. A prévia e as
            opções de apresentação acompanham essa escolha.
          </p>
        </div>

        <div className="card-designer-layout">
          <div className="card-designer-controls">
            <section
              className="card-designer-block card-designer-info"
              aria-labelledby="card-fields-title"
            >
              <h3 id="card-fields-title">Informações</h3>
              <p className="card-designer-hint">
                Ative só o que quiser ver nos cards e escolha onde cada informação
                aparece.
              </p>
              <ul className="card-designer-fields">
                {orderedFields.map((field) => {
                  const isTitle = field.id === "title";
                  const showTitlePanel = isTitle && field.visible && titlePanelOpen;
                  return (
                    <li key={field.id} className="card-designer-field">
                      <div className="card-designer-field-main">
                        <div className="card-designer-field-toggle">
                          <span>{CARD_FIELD_LABELS[field.id]}</span>
                          <ToggleSwitch
                            compact
                            checked={field.visible}
                            label={CARD_FIELD_LABELS[field.id]}
                            onChange={(visible) => {
                              setDraft((current) =>
                                updateCardField(current, field.id, { visible }),
                              );
                              if (isTitle) {
                                setTitlePanelOpen(visible);
                              }
                            }}
                          />
                        </div>
                        <label className="card-designer-zone">
                          <span className="sr-only">Posição</span>
                          <select
                            value={field.zone}
                            disabled={!field.visible}
                            onChange={(event) =>
                              setDraft((current) =>
                                updateCardField(current, field.id, {
                                  zone: event.target.value as CardMetaZone,
                                }),
                              )
                            }
                          >
                            {(Object.keys(CARD_ZONE_LABELS) as CardMetaZone[]).map(
                              (zone) => (
                                <option key={zone} value={zone}>
                                  {CARD_ZONE_LABELS[zone]}
                                </option>
                              ),
                            )}
                          </select>
                        </label>
                      </div>
                      {isTitle && field.visible ? (
                        <button
                          type="button"
                          className="card-designer-field-more"
                          aria-expanded={titlePanelOpen}
                          onClick={() => setTitlePanelOpen((open) => !open)}
                        >
                          {titlePanelOpen
                            ? "Ocultar opções do nome"
                            : "Configurar nome"}
                        </button>
                      ) : null}
                      {showTitlePanel ? (
                        <div
                          className="card-designer-title-panel"
                          role="region"
                          aria-label="Opções do nome"
                        >
                          <label>
                            Cor
                            <input
                              type="color"
                              value={draft.titleStyle.color}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  titleStyle: {
                                    ...current.titleStyle,
                                    color: event.target.value,
                                  },
                                }))
                              }
                            />
                          </label>
                          <label>
                            Fonte
                            <select
                              value={draft.titleStyle.fontFamily}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  titleStyle: {
                                    ...current.titleStyle,
                                    fontFamily: event.target
                                      .value as CardTitleFont,
                                  },
                                }))
                              }
                            >
                              {(
                                Object.keys(TITLE_FONT_LABELS) as CardTitleFont[]
                              ).map((font) => (
                                <option key={font} value={font}>
                                  {TITLE_FONT_LABELS[font]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Tamanho
                            <select
                              value={draft.titleStyle.fontSize}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  titleStyle: {
                                    ...current.titleStyle,
                                    fontSize: event.target.value as CardTitleSize,
                                  },
                                }))
                              }
                            >
                              {(
                                Object.keys(TITLE_SIZE_LABELS) as CardTitleSize[]
                              ).map((size) => (
                                <option key={size} value={size}>
                                  {TITLE_SIZE_LABELS[size]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Peso
                            <select
                              value={draft.titleStyle.fontWeight}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  titleStyle: {
                                    ...current.titleStyle,
                                    fontWeight: event.target
                                      .value as CardTitleWeight,
                                  },
                                }))
                              }
                            >
                              {(
                                Object.keys(
                                  TITLE_WEIGHT_LABELS,
                                ) as CardTitleWeight[]
                              ).map((weight) => (
                                <option key={weight} value={weight}>
                                  {TITLE_WEIGHT_LABELS[weight]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="card-designer-block" aria-labelledby="card-style-title">
              <h3 id="card-style-title">Apresentação</h3>
              <div className="card-designer-grid">
                <label>
                  Alinhamento do título
                  <select
                    value={draft.titleAlign}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        titleAlign: event.target.value as "left" | "center",
                      }))
                    }
                  >
                    <option value="left">Esquerda</option>
                    <option value="center">Centro</option>
                  </select>
                </label>
                <label>
                  Alinhamento das infos
                  <select
                    value={draft.metaAlign}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        metaAlign: event.target.value as "left" | "center",
                      }))
                    }
                  >
                    <option value="left">Esquerda</option>
                    <option value="center">Centro</option>
                  </select>
                </label>
                <label>
                  Tamanho do texto
                  <select
                    value={draft.textSize}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        textSize: event.target.value as "sm" | "md" | "lg",
                      }))
                    }
                  >
                    <option value="sm">Pequeno</option>
                    <option value="md">Médio</option>
                    <option value="lg">Grande</option>
                  </select>
                </label>
                <label>
                  Layout das infos
                  <select
                    value={draft.metaLayout}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        metaLayout: event.target.value as "stack" | "inline",
                      }))
                    }
                  >
                    <option value="inline">Em linha</option>
                    <option value="stack">Empilhado</option>
                  </select>
                </label>
                <label>
                  Espaçamento
                  <select
                    value={draft.gap}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        gap: event.target.value as "tight" | "normal" | "roomy",
                      }))
                    }
                  >
                    <option value="tight">Compacto</option>
                    <option value="normal">Normal</option>
                    <option value="roomy">Folgado</option>
                  </select>
                </label>
                <label>
                  Estilo da nota
                  <select
                    value={draft.ratingStyle}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        ratingStyle: event.target.value as "plain" | "star",
                      }))
                    }
                  >
                    <option value="star">Ícone de estrela</option>
                    <option value="plain">Texto “Nota”</option>
                  </select>
                </label>
                <label>
                  Estilo dos gêneros
                  <select
                    value={draft.genreStyle}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        genreStyle: event.target.value as "text" | "badges",
                      }))
                    }
                  >
                    <option value="text">Texto simples</option>
                    <option value="badges">Etiquetas</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="card-designer-block" aria-labelledby="card-providers-title">
              <h3 id="card-providers-title">Plataformas de streaming</h3>
              <p className="card-designer-hint">
                Usa só provedores já presentes nos metadados do título. Nada é inventado.
              </p>
              <div className="card-designer-grid">
                <label>
                  Exibição
                  <select
                    value={draft.providerStyle}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        providerStyle: event.target.value as
                          | "badges"
                          | "icons"
                          | "names",
                      }))
                    }
                  >
                    <option value="badges">Etiquetas</option>
                    <option value="icons">Ícones / logos</option>
                    <option value="names">Somente nomes</option>
                  </select>
                </label>
              </div>
              <ToggleSwitch
                checked={draft.providerShowName}
                label="Mostrar nome da plataforma"
                description="Junto do logo, quando o logo existir."
                onChange={(providerShowName) =>
                  setDraft((current) => ({ ...current, providerShowName }))
                }
              />
            </section>

            <section className="card-designer-block">
              <ToggleSwitch
                checked={draft.showLogo}
                label="Mostrar logotipo do título na arte"
                description="O logo sobreposto ao pôster, quando a arte existir."
                onChange={(showLogo) =>
                  setDraft((current) => ({ ...current, showLogo }))
                }
              />
            </section>
          </div>

          <aside className="card-designer-preview" aria-labelledby="card-preview-title">
            <header className="card-designer-preview-header">
              <div className="card-designer-preview-heading">
                <h3 id="card-preview-title">Prévia</h3>
                <p className="card-designer-preview-editing">
                  A editar:{" "}
                  {
                    FORMAT_OPTIONS.find((option) => option.id === previewFormat)
                      ?.label
                  }
                </p>
              </div>
              {previewFormat === "episode" ? (
                <p className="card-designer-preview-sample">Amostra: série</p>
              ) : (
                <div
                  className="card-designer-preview-sample"
                  role="group"
                  aria-label="Amostra de título na prévia"
                >
                  <span>Amostra:</span>
                  <button
                    type="button"
                    className={kind === "movie" ? "is-active" : undefined}
                    onClick={() => setKind("movie")}
                  >
                    Filme
                  </button>
                  <button
                    type="button"
                    className={kind === "series" ? "is-active" : undefined}
                    onClick={() => setKind("series")}
                  >
                    Série
                  </button>
                </div>
              )}
            </header>
            <div className="card-designer-preview-frame">
              <div
                className={[
                  "card-designer-preview-stage",
                  previewFormat === "horizontal" ? "is-horizontal" : "",
                  previewFormat === "episode" ? "is-episode" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <Card
                  item={previewItem}
                  orientation={cardOrientation}
                  preview
                  appearance={draft}
                />
              </div>
            </div>
          </aside>
        </div>

        <div className="settings-actions-row">
          <button
            type="button"
            className="button button-primary"
            disabled={!dirty || status === "saving"}
            onClick={() => void persist(draft)}
          >
            {status === "saving" ? "Salvando…" : "Salvar aparência"}
          </button>
          <button
            type="button"
            className="button"
            disabled={!dirty}
            onClick={() => {
              setDraft(saved);
              setStatus("idle");
              setMessage(null);
            }}
          >
            Descartar
          </button>
          <button type="button" className="button" onClick={restoreDefault}>
            Restaurar padrão
          </button>
        </div>
        {message ? (
          <p
            className={
              status === "error" ? "shelf-inline-error" : "card-designer-status"
            }
          >
            {message}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function enrichSample(live: CatalogItem, sample: CatalogItem): CatalogItem {
  return {
    ...sample,
    ...live,
    title: live.title || sample.title,
    year: live.year ?? sample.year,
    rating: live.rating ?? sample.rating,
    voteCount: live.voteCount ?? sample.voteCount,
    posterUrl: live.posterUrl ?? sample.posterUrl,
    landscapeUrl: live.landscapeUrl ?? sample.landscapeUrl,
    logoUrl: live.logoUrl ?? sample.logoUrl,
    genres: live.genres?.length ? live.genres : sample.genres,
    runtimeMinutes: live.runtimeMinutes ?? sample.runtimeMinutes,
    seasonCount: live.seasonCount ?? sample.seasonCount,
    episodeCount: live.episodeCount ?? sample.episodeCount,
    certification: live.certification ?? sample.certification,
    qualityLabel: live.qualityLabel ?? sample.qualityLabel,
    watchProviders: live.watchProviders?.length
      ? live.watchProviders
      : sample.watchProviders,
  };
}
