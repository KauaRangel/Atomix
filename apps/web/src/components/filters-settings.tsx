"use client";

import { useState } from "react";
import { Filter } from "@/components/filter";
import { HeadingWithTip } from "@/components/info-tip";
import { ShelfRow } from "@/components/shelf-row";
import type { AppSettings, FilterCardConfig } from "@/lib/catalog";
import { apiFetch } from "@/lib/http";
import { isCatalogArea, useDisplayPages } from "@/lib/display-pages";
import { useCatalog } from "@/lib/use-catalog";

const STEPS = [
  { id: 1, label: "Nome" },
  { id: 2, label: "Formato" },
  { id: 3, label: "Imagem" },
  { id: 4, label: "Páginas" },
  { id: 5, label: "Critérios" },
  { id: 6, label: "Revisão" },
] as const;

type NamedId = { id: number; name: string };

export function FiltersSettings({
  settings,
  onChange,
  onPersist,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onPersist: (next: AppSettings) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const creating = selectedId === "__new__";
  const selected = creating
    ? newFilter(settings.filters.length)
    : (settings.filters.find((filter) => filter.id === selectedId) ?? null);
  if (selected) {
    return (
      <FilterWizard
        key={selected.id}
        settings={settings}
        filter={selected}
        creating={creating}
        onPersist={async (next) => {
          await onPersist(next);
          setSelectedId(null);
        }}
        onCancel={() => setSelectedId(null)}
      />
    );
  }
  return (
    <FilterList
      settings={settings}
      onChange={onChange}
      onPersist={onPersist}
      onCreate={() => setSelectedId("__new__")}
      onEdit={setSelectedId}
    />
  );
}

function FilterList({
  settings,
  onChange,
  onPersist,
  onCreate,
  onEdit,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  onPersist: (next: AppSettings) => Promise<void>;
  onCreate: () => void;
  onEdit: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filters = [...settings.filters]
    .sort((left, right) => left.position - right.position)
    .filter((filter) =>
      filter.name.toLowerCase().includes(query.trim().toLowerCase()),
    );
  return (
    <section className="settings-card">
      <div className="settings-shelf-toolbar">
        <HeadingWithTip tip="O nome serve só para achar o filtro aqui. No catálogo, o cartão mostra a imagem escolhida.">
          Cartões de filtro
        </HeadingWithTip>
        <button type="button" className="button button-primary" onClick={onCreate}>
          Criar filtro
        </button>
      </div>
      <label className="form-field">
        Pesquisar
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nome do filtro"
        />
      </label>
      {filters.length === 0 ? (
        <p>Nenhum filtro encontrado.</p>
      ) : (
        <ul className="settings-shelf-grid">
          {filters.map((filter) => (
            <li key={filter.id}>
              <ShelfRow
                name={filter.name}
                meta={filterMeta(filter)}
                active={filter.enabled !== false}
                onEdit={() => onEdit(filter.id)}
                onDelete={() => {
                  if (!window.confirm(`Excluir o filtro “${filter.name}”?`)) {
                    return;
                  }
                  void onPersist({
                    ...settings,
                    filters: settings.filters.filter((item) => item.id !== filter.id),
                  });
                }}
                onToggle={(enabled) =>
                  onChange({
                    ...settings,
                    filters: settings.filters.map((item) =>
                      item.id === filter.id ? { ...item, enabled } : item,
                    ),
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FilterWizard({
  settings,
  filter,
  creating,
  onPersist,
  onCancel,
}: {
  settings: AppSettings;
  filter: FilterCardConfig;
  creating: boolean;
  onPersist: (next: AppSettings) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(filter);
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const pages = useDisplayPages();
  const providers = useCatalog<NamedId[]>("/catalog/watch-providers/movies");
  const [companyQuery, setCompanyQuery] = useState("");
  const [companyHits, setCompanyHits] = useState<NamedId[]>([]);
  const [knownCompanies, setKnownCompanies] = useState<NamedId[]>([]);

  function patch(next: Partial<FilterCardConfig>) {
    setDraft((current) => ({ ...current, ...next }));
    setError(null);
  }

  function validate(current: number) {
    if (current === 1 && !draft.name.trim()) {
      return "Informe um nome para identificar o filtro.";
    }
    if (current === 4 && (draft.pageIds ?? draft.areas).length === 0) {
      return "Escolha pelo menos uma página.";
    }
    if (current === 5) {
      const legacy = draft.action?.kind === "genre";
      const selected =
        (draft.watchProviderIds?.length ?? 0) + (draft.companyIds?.length ?? 0);
      if (!legacy && selected === 0) {
        return "Selecione pelo menos uma plataforma ou uma franquia.";
      }
    }
    return null;
  }

  async function save() {
    const message = [1, 4, 5].map(validate).find(Boolean) ?? null;
    if (message) {
      setError(message);
      return;
    }
    const pageIds = draft.pageIds ?? draft.areas;
    const areas = pageIds.filter(isCatalogArea);
    const ready: FilterCardConfig = {
      ...draft,
      name: draft.name.trim(),
      pageIds,
      areas: areas.length > 0 ? areas : ["home"],
      enabled: draft.enabled !== false,
      watchProviderIds: draft.watchProviderIds ?? [],
      companyIds: draft.companyIds ?? [],
      characterIds: draft.characterIds ?? [],
      purpose: purposeFor(draft),
      action:
        (draft.watchProviderIds?.length ?? 0) > 0 || (draft.companyIds?.length ?? 0) > 0
          ? null
          : draft.action,
    };
    const filters = creating
      ? [...settings.filters, ready]
      : settings.filters.map((item) => (item.id === ready.id ? ready : item));
    setSaving(true);
    try {
      await onPersist({ ...settings, filters });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o filtro.");
    } finally {
      setSaving(false);
    }
  }

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await apiFetch("/settings/filter-artwork", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as { imageUrl?: string; message?: string } | null;
      if (!response.ok || !payload?.imageUrl) {
        throw new Error(payload?.message ?? "Não foi possível enviar a imagem.");
      }
      patch({ imageUrl: payload.imageUrl });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível enviar a imagem.");
    } finally {
      setUploading(false);
    }
  }

  async function searchCompanies(query: string) {
    setCompanyQuery(query);
    if (query.trim().length < 2) {
      setCompanyHits([]);
      return;
    }
    try {
      const response = await apiFetch(`/catalog/companies/search?q=${encodeURIComponent(query.trim())}`);
      const payload = (await response.json().catch(() => [])) as NamedId[];
      setCompanyHits(Array.isArray(payload) ? payload : []);
    } catch {
      setCompanyHits([]);
    }
  }

  const selectedPages = draft.pageIds ?? draft.areas;

  return (
    <section className="settings-card shelf-wizard">
      <div className="shelf-wizard-toolbar">
        <button type="button" className="button button-secondary" onClick={onCancel}>
          Cancelar
        </button>
        <p>
          {creating ? "Novo filtro" : "Editar filtro"} · etapa {step} de {STEPS.length}
        </p>
      </div>
      <ol className="shelf-wizard-steps" aria-label="Etapas do filtro">
        {STEPS.map((item) => (
          <li key={item.id} className={item.id === step ? "is-current" : item.id < step ? "is-done" : ""}>
            <button type="button" onClick={() => setStep(item.id)}>
              <span>{item.id}</span>
              {item.label}
            </button>
          </li>
        ))}
      </ol>
      {step === 1 ? (
        <div className="shelf-wizard-panel">
          <h2>Nome do filtro</h2>
          <p>Esse nome aparece só nesta tela de gerenciamento.</p>
          <label className="form-field">
            Nome
            <input
              value={draft.name}
              onChange={(event) => patch({ name: event.target.value })}
              placeholder="Ex.: Marvel na Netflix"
            />
          </label>
        </div>
      ) : null}
      {step === 2 ? (
        <div className="shelf-wizard-panel">
          <h2>Formato do cartão</h2>
          <div className="filter-format-picker">
            {(["rectangle", "circle"] as const).map((format) => (
              <button
                key={format}
                type="button"
                className={draft.format === format ? "is-selected" : ""}
                onClick={() => patch({ format })}
              >
                <Filter
                  label={draft.name || "Filtro"}
                  variant={format}
                  imageUrl={draft.imageUrl}
                />
                <span>{format === "rectangle" ? "Retangular" : "Circular"}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {step === 3 ? (
        <div className="shelf-wizard-panel">
          <h2>Imagem ou GIF</h2>
          <p>A imagem preenche o cartão sem ser esticada. GIFs continuam animados.</p>
          <label className="form-field">
            Link
            <input
              value={draft.imageUrl ?? ""}
              onChange={(event) => patch({ imageUrl: event.target.value.trim() || null })}
              placeholder="https://"
            />
          </label>
          <label className="form-field">
            Arquivo do dispositivo
            <input
              type="file"
              accept="image/gif,image/png,image/jpeg,image/webp"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void upload(file);
                }
              }}
            />
          </label>
          {uploading ? <p>Enviando imagem…</p> : null}
        </div>
      ) : null}
      {step === 4 ? (
        <div className="shelf-wizard-panel">
          <h2>Página de exibição</h2>
          <p>As opções vêm da navegação atual do Atomix.</p>
          <div className="option-chip-grid">
            {pages.map((page) => {
              const selectedPage = selectedPages.includes(page.id);
              return (
                <button
                  key={page.id}
                  type="button"
                  className={selectedPage ? "option-chip is-selected" : "option-chip"}
                  onClick={() => {
                    const pageIds = selectedPage
                      ? selectedPages.filter((item) => item !== page.id)
                      : [...selectedPages, page.id];
                    patch({ pageIds, areas: pageIds.filter(isCatalogArea) });
                  }}
                >
                  {page.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {step === 5 ? (
        <div className="shelf-wizard-panel">
          <h2>Plataformas e franquias</h2>
          <p>
            Escolha plataformas, franquias ou as duas. Não é preciso preencher
            as duas ao mesmo tempo.
          </p>
          <div className="option-chip-grid">
            {(providers.data ?? []).map((provider) => {
              const selectedProvider = (draft.watchProviderIds ?? []).includes(provider.id);
              return (
                <button
                  key={provider.id}
                  type="button"
                  className={selectedProvider ? "option-chip is-selected" : "option-chip"}
                  onClick={() =>
                    patch({
                      watchProviderIds: selectedProvider
                        ? (draft.watchProviderIds ?? []).filter((id) => id !== provider.id)
                        : [...(draft.watchProviderIds ?? []), provider.id],
                    })
                  }
                >
                  {provider.name}
                </button>
              );
            })}
          </div>
          <label className="form-field">
            Pesquisar franquia
            <input
              value={companyQuery}
              onChange={(event) => void searchCompanies(event.target.value)}
              placeholder="Marvel, Disney, Pixar"
            />
          </label>
          <div className="option-chip-grid">
            {[...knownCompanies, ...companyHits.filter((item) => !knownCompanies.some((known) => known.id === item.id))].map((company) => {
              const selectedCompany = (draft.companyIds ?? []).includes(company.id);
              return (
                <button
                  key={company.id}
                  type="button"
                  className={selectedCompany ? "option-chip is-selected" : "option-chip"}
                  onClick={() => {
                    setKnownCompanies((current) =>
                      current.some((item) => item.id === company.id) ? current : [...current, company],
                    );
                    patch({
                      companyIds: selectedCompany
                        ? (draft.companyIds ?? []).filter((id) => id !== company.id)
                        : [...(draft.companyIds ?? []), company.id],
                    });
                  }}
                >
                  {company.name}
                </button>
              );
            })}
          </div>
          <p className="empty-note">
            Filtro por personagem fica reservado para quando os títulos tiverem
            essa identificação. Por enquanto nenhum personagem é associado
            automaticamente.
          </p>
        </div>
      ) : null}
      {step === 6 ? (
        <div className="shelf-wizard-panel">
          <h2>Revisão</h2>
          <Filter label={draft.name || "Filtro"} variant={draft.format} imageUrl={draft.imageUrl} />
          <dl className="shelf-review">
            <div>
              <dt>Nome interno</dt>
              <dd>{draft.name || "Sem nome"}</dd>
            </div>
            <div>
              <dt>Páginas</dt>
              <dd>
                {selectedPages
                  .map((id) => pages.find((page) => page.id === id)?.label ?? id)
                  .join(", ") || "Nenhuma"}
              </dd>
            </div>
            <div>
              <dt>Critérios</dt>
              <dd>
                {(draft.watchProviderIds?.length ?? 0) > 0
                  ? `${draft.watchProviderIds?.length} plataforma(s)`
                  : "sem plataforma"}
                {" · "}
                {(draft.companyIds?.length ?? 0) > 0
                  ? `${draft.companyIds?.length} franquia(s)`
                  : "sem franquia"}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
      {error ? (
        <p className="settings-status" data-state="error">
          {error}
        </p>
      ) : null}
      <div className="shelf-wizard-actions">
        <button
          type="button"
          className="button button-secondary"
          disabled={step === 1 || saving}
          onClick={() => setStep((value) => Math.max(1, value - 1))}
        >
          Voltar
        </button>
        {step < STEPS.length ? (
          <button
            type="button"
            className="button button-primary"
            onClick={() => {
              const message = validate(step);
              if (message) {
                setError(message);
                return;
              }
              setStep((value) => value + 1);
            }}
          >
            Continuar
          </button>
        ) : (
          <button type="button" className="button button-primary" disabled={saving} onClick={() => void save()}>
            {saving ? "Salvando…" : creating ? "Criar filtro" : "Salvar filtro"}
          </button>
        )}
      </div>
    </section>
  );
}

function newFilter(position: number): FilterCardConfig {
  return {
    id: `filter-${Date.now()}`,
    name: "",
    format: "rectangle",
    purpose: "custom",
    areas: ["home"],
    pageIds: ["home"],
    imageUrl: null,
    action: null,
    enabled: true,
    watchProviderIds: [],
    companyIds: [],
    characterIds: [],
    group: "personalizados",
    position,
  };
}

function purposeFor(filter: FilterCardConfig) {
  const providers = filter.watchProviderIds?.length ?? 0;
  const companies = filter.companyIds?.length ?? 0;
  if (providers > 0 && companies > 0) {
    return "custom";
  }
  if (providers > 0) {
    return "platform";
  }
  if (companies > 0) {
    return "studio";
  }
  return filter.purpose || "custom";
}

function filterMeta(filter: FilterCardConfig) {
  const parts = [filter.format === "circle" ? "Circular" : "Retangular"];
  if ((filter.watchProviderIds?.length ?? 0) > 0) {
    parts.push("plataforma");
  }
  if ((filter.companyIds?.length ?? 0) > 0) {
    parts.push("franquia");
  }
  if (filter.action?.kind === "genre") {
    parts.push("gênero");
  }
  return parts.join(" · ");
}
