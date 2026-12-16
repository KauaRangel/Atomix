"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Card } from "@/components/card";
import { HeadingWithTip } from "@/components/info-tip";
import { Top10Card } from "@/components/top10-card";
import { ToggleSwitch } from "@/components/toggle-switch";
import type { CatalogItem } from "@/lib/catalog";
import {
  configToPreview,
  defaultVisualPreview,
  importExternalVisualConfig,
  updateOption,
  type ExternalVisualConfig,
  type ExternalVisualOption,
  type ExternalVisualValue,
  type VisualPreviewSettings,
} from "@/lib/external-visual-config";
import { apiFetch } from "@/lib/http";

const REFERENCE_URL =
  "https://toptoday.llamayu.com/backdropTags=false|backdropLogos=false|backdropRanked=false|backdropLanguage=null|backdropTextlessArtwork=false|posterTags=true|posterLogos=false|posterRanked=true|posterLanguage=en|textlessArtwork=false|posterShape=landscape|digitalOnly=true|listLang=en/manifest.json";

const DEMO_ITEMS: CatalogItem[] = [
  {
    tmdbId: 1,
    type: "movie",
    title: "Exemplo A",
    overview: "",
    releaseDate: null,
    year: "2024",
    rating: 8.1,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    logoUrl: null,
    originalLanguage: "en",
    genreIds: [],
  },
  {
    tmdbId: 2,
    type: "movie",
    title: "Exemplo B",
    overview: "",
    releaseDate: null,
    year: "2023",
    rating: 7.4,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    logoUrl: null,
    originalLanguage: "en",
    genreIds: [],
  },
  {
    tmdbId: 3,
    type: "series",
    title: "Exemplo C",
    overview: "",
    releaseDate: null,
    year: "2025",
    rating: 8.6,
    posterPath: null,
    backdropPath: null,
    posterUrl: null,
    backdropUrl: null,
    landscapeUrl: null,
    logoUrl: null,
    originalLanguage: "pt",
    genreIds: [],
  },
];

function formatValue(value: ExternalVisualValue): string {
  if (value === null) {
    return "não definido";
  }
  if (typeof value === "boolean") {
    return value ? "ativado" : "desativado";
  }
  return value;
}

function supportLabel(support: ExternalVisualOption["support"]): string {
  if (support === "full") {
    return "Suporte na prévia";
  }
  if (support === "preview") {
    return "Só simulação na prévia";
  }
  return "Sem suporte atual";
}

function preparePreviewItem(
  item: CatalogItem,
  settings: VisualPreviewSettings,
): CatalogItem {
  return {
    ...item,
    logoUrl: settings.showLogos ? item.logoUrl : null,
  };
}

export function IdentitySettings() {
  const [url, setUrl] = useState(REFERENCE_URL);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [imported, setImported] = useState<ExternalVisualConfig | null>(null);
  const [draft, setDraft] = useState<ExternalVisualConfig | null>(null);
  const [applied, setApplied] = useState<VisualPreviewSettings>(defaultVisualPreview());
  const [previous, setPrevious] = useState<VisualPreviewSettings | null>(null);
  const [samples, setSamples] = useState<CatalogItem[]>(DEMO_ITEMS);

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/libraries/recent")
      .then(async (response) => {
        if (!response.ok) {
          return;
        }
        const body = (await response.json()) as { items?: CatalogItem[] } | CatalogItem[];
        const items = Array.isArray(body) ? body : body.items;
        if (!cancelled && Array.isArray(items) && items.length > 0) {
          setSamples(items.slice(0, 4));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const groups = useMemo(() => {
    if (!draft) {
      return [];
    }
    const order = [
      { id: "backdrop" as const, title: "Imagens de fundo" },
      { id: "poster" as const, title: "Pôsteres" },
      { id: "other" as const, title: "Outras opções" },
    ];
    return order
      .map((group) => ({
        ...group,
        options: draft.options.filter((option) => option.group === group.id),
      }))
      .filter((group) => group.options.length > 0);
  }, [draft]);

  async function onImport(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const config = await importExternalVisualConfig(url);
      setImported(config);
      setDraft(config);
      setMessage(
        config.manifestName
          ? `Configurações lidas de “${config.manifestName}”. Revise e aplique na prévia.`
          : "Configurações lidas do manifesto. Revise e aplique na prévia.",
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Não foi possível importar as configurações.",
      );
    } finally {
      setBusy(false);
    }
  }

  function setOptionValue(key: string, value: ExternalVisualValue) {
    setDraft((current) => (current ? updateOption(current, key, value) : current));
  }

  function applyToPreview() {
    if (!draft) {
      return;
    }
    setPrevious(applied);
    setApplied(configToPreview(draft));
    setMessage("Prévia atualizada com as configurações atuais.");
    setError(null);
  }

  function restorePreview() {
    if (!previous) {
      setApplied(defaultVisualPreview());
      setMessage("Prévia restaurada para o padrão Atomix.");
      return;
    }
    setApplied(previous);
    setPrevious(null);
    setMessage("Prévia restaurada para a configuração anterior.");
  }

  return (
    <div className="settings-stack identity-settings">
      <section className="settings-card" aria-labelledby="identidade-import-titulo">
        <header className="settings-block-head">
          <HeadingWithTip
            id="identidade-import-titulo"
            tip="Experimento local: lê opções visuais de um manifesto estilo Top Today. Não altera prateleiras, biblioteca nem cards de outras páginas."
          >
            Configurações visuais externas
          </HeadingWithTip>
          <p>
            Cole o link do manifesto. As opções visuais ficam no caminho da URL
            (separadas por |); o JSON só confirma o manifesto.
          </p>
        </header>

        <form className="settings-form-grid" onSubmit={(event) => void onImport(event)}>
          <label className="settings-span-2">
            Endereço do manifesto
            <input
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
              placeholder="https://…/opcoes…/manifest.json"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div className="settings-actions-row settings-span-2">
            <button
              type="submit"
              className="button button-primary"
              disabled={busy || !url.trim()}
            >
              {busy ? "Importando…" : "Importar configurações"}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => setUrl(REFERENCE_URL)}
            >
              Usar link de referência
            </button>
          </div>
        </form>

        {busy ? (
          <p className="settings-status" role="status">
            Lendo manifesto e parâmetros do endereço…
          </p>
        ) : null}
        {message ? (
          <p className="settings-status" data-state="saved" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="settings-status" data-state="error" role="alert">
            {error}
          </p>
        ) : null}

        {imported ? (
          <p className="identity-source-meta">
            Fonte: {imported.manifestName ?? "manifesto"}
            {imported.manifestDescription ? ` — ${imported.manifestDescription}` : ""}
          </p>
        ) : null}
      </section>

      {draft ? (
        <section className="settings-card" aria-labelledby="identidade-opcoes-titulo">
          <header className="settings-block-head">
            <h2 id="identidade-opcoes-titulo">Opções reconhecidas</h2>
            <p>
              O link serve de modelo inicial. Você pode ajustar cada opção antes de
              aplicar à prévia.
            </p>
          </header>

          <div className="identity-option-groups">
            {groups.map((group) => (
              <div key={group.id} className="identity-option-group">
                <h3>{group.title}</h3>
                <ul className="identity-option-list">
                  {group.options.map((option) => (
                    <li key={option.key} className="identity-option-row">
                      <div className="identity-option-copy">
                        <strong>{option.label}</strong>
                        <span className={`identity-support is-${option.support}`}>
                          {supportLabel(option.support)}
                        </span>
                        <small>{option.note}</small>
                      </div>
                      {typeof option.value === "boolean" ? (
                        <ToggleSwitch
                          compact
                          checked={option.value}
                          label={option.label}
                          onChange={(next) => setOptionValue(option.key, next)}
                        />
                      ) : (
                        <label className="identity-option-field">
                          <span className="sr-only">{option.label}</span>
                          <input
                            value={option.value ?? ""}
                            placeholder={
                              option.value === null ? "não definido" : undefined
                            }
                            onChange={(event) => {
                              const raw = event.target.value.trim();
                              setOptionValue(
                                option.key,
                                raw.length === 0 ? null : raw,
                              );
                            }}
                          />
                          <em>{formatValue(option.value)}</em>
                        </label>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="settings-actions-row">
            <button type="button" className="button button-primary" onClick={applyToPreview}>
              Aplicar à prévia
            </button>
            <button type="button" className="button" onClick={restorePreview}>
              Restaurar anterior
            </button>
          </div>
        </section>
      ) : null}

      <section className="settings-card" aria-labelledby="identidade-preview-titulo">
        <header className="settings-block-head">
          <h2 id="identidade-preview-titulo">Prévia dos cards</h2>
          <p>
            Demonstração isolada. Orientação, logos, etiquetas e ranking refletem
            o que o Atomix consegue mostrar hoje; idioma e artes textless ficam
            só como informação.
          </p>
        </header>

        <ul className="identity-preview-flags" aria-label="Estado da prévia">
          <li>Formato: {applied.orientation === "horizontal" ? "paisagem" : "retrato"}</li>
          <li>Logotipos: {applied.showLogos ? "visíveis" : "ocultos"}</li>
          <li>Etiquetas: {applied.showTags ? "simuladas" : "ocultas"}</li>
          <li>Classificação: {applied.showRank ? "Top 10" : "sem ranking"}</li>
          <li>
            Idioma pôster: {applied.posterLanguage ?? "—"}{" "}
            <span className="identity-support is-none">(sem troca de arte)</span>
          </li>
          <li>
            Textless: {applied.textlessArtwork ? "pedido" : "não"}{" "}
            <span className="identity-support is-none">(sem suporte)</span>
          </li>
        </ul>

        <div
          className={`identity-preview-row${
            applied.orientation === "horizontal" ? " is-horizontal" : ""
          }`}
        >
          {samples.map((item, index) => {
            const prepared = preparePreviewItem(item, applied);
            const card = applied.showRank ? (
              <Top10Card
                key={item.tmdbId}
                rank={index + 1}
                item={prepared}
                orientation={applied.orientation}
                preview
              />
            ) : (
              <Card
                key={item.tmdbId}
                item={prepared}
                orientation={applied.orientation}
                preview
              />
            );
            return (
              <div key={item.tmdbId} className="identity-preview-slot">
                {card}
                {applied.showTags ? (
                  <span className="identity-tag-badge" aria-hidden="true">
                    HD
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
