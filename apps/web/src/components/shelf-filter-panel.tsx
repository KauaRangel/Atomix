"use client";

import { useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from "react";
import "@/components/shelf-wizard.css";
import { GenreMark } from "@/components/genre-mark";
import { LanguageFlag } from "@/components/language-flag";
import { AwardMark, awardLabel } from "@/components/award-marks";
import { ChevronDownIcon } from "@/components/icons";
import { HeadingWithTip, InfoTip } from "@/components/info-tip";
import { ToggleSwitch } from "@/components/toggle-switch";
import type { ShelfCriteria, ShelfOptionalFilters } from "@/lib/catalog";
import { formatCertificationLabel } from "@/lib/certification";
import { mediaSrc } from "@/lib/http";

const CERTIFICATIONS = [
  { id: "L", label: "Livre", tone: "#16a34a" },
  { id: "10", label: "10 anos", tone: "#0ea5e9" },
  { id: "12", label: "12 anos", tone: "#eab308" },
  { id: "14", label: "14 anos", tone: "#f97316" },
  { id: "16", label: "16 anos", tone: "#dc2626" },
  { id: "18", label: "18 anos", tone: "#111827" },
];

function CertMark({ id, tone }: { id: string; tone: string }) {
  return (
    <span
      className="cert-mark"
      style={{ "--cert-color": tone } as CSSProperties}
      aria-hidden="true"
    >
      {formatCertificationLabel(id)}
    </span>
  );
}

type NamedId = {
  id: number;
  name: string;
  logoUrl?: string | null;
};

type LibraryFacets = {
  genres: NamedId[];
  languages: Array<{ id: string; name: string }>;
  certifications: string[];
  companies: NamedId[];
  providers: NamedId[];
  people: NamedId[];
  collections: NamedId[];
  awards: Array<{ id: string; name: string; group: string; media: "movie" | "series" }>;
  awardsPending: boolean;
  ranges: {
    yearMin: number | null;
    yearMax: number | null;
    ratingMin: number | null;
    ratingMax: number | null;
    voteMin: number | null;
    voteMax: number | null;
  };
  pending: boolean;
};

type FilterChoiceState = "off" | "include" | "exclude";

function choiceState(included: boolean, excluded: boolean): FilterChoiceState {
  if (included) {
    return "include";
  }
  if (excluded) {
    return "exclude";
  }
  return "off";
}

function toggleChoiceList<T extends string | number>(
  value: T,
  included: T[],
  excluded: T[],
  mode: "include" | "exclude",
) {
  const inIncluded = included.includes(value);
  const inExcluded = excluded.includes(value);
  if (mode === "include") {
    return {
      included: inIncluded ? included.filter((item) => item !== value) : [...included, value],
      excluded: excluded.filter((item) => item !== value),
    };
  }
  return {
    included: included.filter((item) => item !== value),
    excluded: inExcluded ? excluded.filter((item) => item !== value) : [...excluded, value],
  };
}

function matchesQuery(name: string, query: string) {
  const term = query.trim().toLocaleLowerCase("pt-BR");
  return !term || name.toLocaleLowerCase("pt-BR").includes(term);
}

function OptionalFilter({
  enabled,
  onEnabled,
  title,
  description,
  children,
}: {
  enabled: boolean;
  onEnabled: (next: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);

  function toggleExpanded() {
    setExpanded((open) => {
      const next = !open;
      // Abrir só exibe opções; liga o filtro se ainda estiver off.
      // Fechar NÃO desliga — seleções (ex.: Gênero Ação) permanecem.
      if (next && !enabled) {
        onEnabled(true);
      }
      return next;
    });
  }

  return (
    <section
      className={`settings-optional-filter${expanded ? " is-open" : ""}${enabled ? " is-active" : ""}`}
    >
      <button
        type="button"
        className="shelf-optional-filter-trigger"
        aria-expanded={expanded}
        onClick={toggleExpanded}
      >
        <span className="shelf-optional-filter-title">
          <span className="shelf-optional-filter-label">{title}</span>
          {description ? (
            <InfoTip text={description} label={`Sobre: ${title}`} />
          ) : null}
        </span>
        <span className="shelf-optional-filter-chevron" aria-hidden="true">
          <ChevronDownIcon className={expanded ? undefined : "is-collapsed"} />
        </span>
      </button>
      {expanded ? <div className="settings-optional-body">{children}</div> : null}
    </section>
  );
}

function FilterOptionRow({
  mark,
  label,
  state,
  onInclude,
  onExclude,
  allowExclude = true,
}: {
  mark?: ReactNode;
  label: string;
  state: FilterChoiceState;
  onInclude: () => void;
  onExclude?: () => void;
  allowExclude?: boolean;
}) {
  return (
    <div
      className={`filter-option-row${state === "include" ? " is-include" : ""}${
        state === "exclude" ? " is-exclude" : ""
      }`}
    >
      <div className="filter-option-main">
        {mark ? <span className="filter-option-mark">{mark}</span> : null}
        <strong title={label}>{label}</strong>
      </div>
      <div className="filter-option-actions">
        <button
          type="button"
          className={`filter-option-action${state === "include" ? " is-active" : ""}`}
          aria-pressed={state === "include"}
          onClick={onInclude}
        >
          Ativar
        </button>
        {allowExclude ? (
          <button
            type="button"
            className={`filter-option-action${state === "exclude" ? " is-active" : ""}`}
            aria-pressed={state === "exclude"}
            onClick={onExclude}
          >
            Excluir
          </button>
        ) : null}
      </div>
    </div>
  );
}

function FacetMark({
  name,
  imageUrl,
  broken,
  onBroken,
  tone = "photo",
}: {
  name: string;
  imageUrl?: string | null;
  broken: boolean;
  onBroken: () => void;
  tone?: "photo" | "logo";
}) {
  if (imageUrl && !broken) {
    return (
      <span className={`facet-mark facet-mark--${tone}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={mediaSrc(imageUrl) ?? undefined} alt="" onError={onBroken} />
      </span>
    );
  }
  return (
    <span className={`facet-mark facet-mark--${tone} is-fallback`} aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  );
}

function MissingChip({
  label,
  onRemove,
  mark,
}: {
  label: string;
  onRemove: () => void;
  mark?: ReactNode;
}) {
  return (
    <button type="button" className="option-chip is-selected" onClick={onRemove}>
      {mark}
      {label} ×
    </button>
  );
}

export function ShelfFilterPanel({
  editingCard,
  cardFace,
  filters,
  activeCriteria,
  matchAll,
  facets,
  facetStatus,
  genres,
  genreQuery,
  setGenreQuery,
  providerQuery,
  setProviderQuery,
  languageQuery,
  setLanguageQuery,
  personQuery,
  setPersonQuery,
  studioQuery,
  setStudioQuery,
  collectionQuery,
  setCollectionQuery,
  visibleProviders,
  visiblePeople,
  visibleCompanies,
  visibleCollections,
  brokenLogos,
  setBrokenLogos,
  brokenPortraits,
  setBrokenPortraits,
  patchCriteria,
  patchFilter,
  patchMatchAll,
  catalogScope = "local",
}: {
  editingCard: { imageUrl: string | null; format: "rectangle" | "circle" } | null;
  cardFace: ReactNode;
  filters: ShelfOptionalFilters;
  activeCriteria: ShelfCriteria;
  matchAll: boolean;
  facets: LibraryFacets;
  facetStatus: "loading" | "ok" | "error" | string;
  /** local = só biblioteca; catalog = fontes do catálogo selecionado (TMDB, biblioteca, IPTV, add-ons). */
  catalogScope?: "local" | "catalog";
  genres: NamedId[];
  genreQuery: string;
  setGenreQuery: (value: string) => void;
  providerQuery: string;
  setProviderQuery: (value: string) => void;
  languageQuery: string;
  setLanguageQuery: (value: string) => void;
  personQuery: string;
  setPersonQuery: (value: string) => void;
  studioQuery: string;
  setStudioQuery: (value: string) => void;
  collectionQuery: string;
  setCollectionQuery: (value: string) => void;
  visibleProviders: NamedId[];
  visiblePeople: NamedId[];
  visibleCompanies: NamedId[];
  visibleCollections: NamedId[];
  brokenLogos: Record<number, true | boolean>;
  setBrokenLogos: Dispatch<SetStateAction<Record<number, true>>>;
  brokenPortraits: Record<string, true | boolean>;
  setBrokenPortraits: Dispatch<SetStateAction<Record<string, true>>>;
  patchCriteria: (partial: Partial<ShelfCriteria>) => void;
  patchFilter: (key: keyof ShelfOptionalFilters, enabled: boolean) => void;
  patchMatchAll: (matchAll: boolean) => void;
}) {
  const selectedCerts = activeCriteria.certifications ?? [];
  const excludedCerts = activeCriteria.excludeCertifications ?? [];

  const leftColumn = (
    <>
      <OptionalFilter
        enabled={filters.genres}
        onEnabled={(enabled) => patchFilter("genres", enabled)}
        title="Gênero"
        description={
          catalogScope === "catalog"
            ? "Gêneros disponíveis no catálogo selecionado (TMDB e títulos locais). A busca só reduz a lista."
            : "Somente gêneros encontrados nos títulos da biblioteca local. A busca só reduz a lista."
        }
      >
        <ToggleSwitch
          checked={matchAll}
          label="Modo simultâneo"
          description="Ligado: o título precisa ter todos os gêneros selecionados. Desligado: basta ter qualquer um deles."
          onChange={(next) => patchMatchAll(next)}
        />
        <label className="form-field">
          Pesquisar gênero
          <input
            value={genreQuery}
            onChange={(event) => setGenreQuery(event.target.value)}
            placeholder="Filtrar a lista"
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Gêneros">
          {genres
            .filter((genre) => matchesQuery(genre.name, genreQuery))
            .map((genre) => {
              const included = activeCriteria.genreIds.includes(genre.id);
              const excluded = (activeCriteria.excludeGenreIds ?? []).includes(genre.id);
              return (
                <FilterOptionRow
                  key={genre.id}
                  mark={<GenreMark genreId={genre.id} genreName={genre.name} />}
                  label={genre.name}
                  state={choiceState(included, excluded)}
                  onInclude={() => {
                    const next = toggleChoiceList(
                      genre.id,
                      activeCriteria.genreIds,
                      activeCriteria.excludeGenreIds ?? [],
                      "include",
                    );
                    patchCriteria({
                      genreIds: next.included,
                      excludeGenreIds: next.excluded,
                    });
                  }}
                  onExclude={() => {
                    const next = toggleChoiceList(
                      genre.id,
                      activeCriteria.genreIds,
                      activeCriteria.excludeGenreIds ?? [],
                      "exclude",
                    );
                    patchCriteria({
                      genreIds: next.included,
                      excludeGenreIds: next.excluded,
                    });
                  }}
                />
              );
            })}
        </div>
        {activeCriteria.genreIds
          .filter((id) => !genres.some((genre) => genre.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-genre-${id}`}
              label={`Gênero ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  genreIds: activeCriteria.genreIds.filter((item) => item !== id),
                })
              }
            />
          ))}
        {(activeCriteria.excludeGenreIds ?? [])
          .filter((id) => !genres.some((genre) => genre.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-exclude-genre-${id}`}
              label={`Excluir gênero ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  excludeGenreIds: (activeCriteria.excludeGenreIds ?? []).filter(
                    (item) => item !== id,
                  ),
                })
              }
            />
          ))}
        {facetStatus === "error" ? (
          <p className="empty-note">Não foi possível ler os gêneros da biblioteca.</p>
        ) : genres.length === 0 ? (
          <p className="empty-note">
            {facetStatus === "loading"
              ? "Lendo os gêneros da biblioteca…"
              : "Nenhum gênero encontrado na biblioteca."}
          </p>
        ) : null}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.platforms}
        onEnabled={(enabled) => patchFilter("platforms", enabled)}
        title="Plataforma de streaming"
        description={
          catalogScope === "catalog"
            ? "Plataformas dos metadados do catálogo selecionado (TMDB e títulos locais). Qualquer plataforma marcada inclui o título. Não é o estúdio de produção."
            : "Somente serviços encontrados nos metadados dos títulos locais. Qualquer plataforma marcada inclui o título. Não é o estúdio de produção."
        }
      >
        <label className="form-field">
          Pesquisar plataforma
          <input
            value={providerQuery}
            onChange={(event) => setProviderQuery(event.target.value)}
            placeholder="Nome de uma plataforma da biblioteca"
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Plataformas">
          {visibleProviders.map((provider) => {
            const included = activeCriteria.watchProviderIds.includes(provider.id);
            const excluded = (activeCriteria.excludeWatchProviderIds ?? []).includes(
              provider.id,
            );
            return (
              <FilterOptionRow
                key={provider.id}
                mark={
                  <FacetMark
                    name={provider.name}
                    imageUrl={provider.logoUrl}
                    broken={Boolean(brokenLogos[provider.id])}
                    onBroken={() =>
                      setBrokenLogos((current) => ({ ...current, [provider.id]: true }))
                    }
                    tone="logo"
                  />
                }
                label={provider.name}
                state={choiceState(included, excluded)}
                onInclude={() => {
                  const next = toggleChoiceList(
                    provider.id,
                    activeCriteria.watchProviderIds,
                    activeCriteria.excludeWatchProviderIds ?? [],
                    "include",
                  );
                  patchCriteria({
                    watchProviderIds: next.included,
                    excludeWatchProviderIds: next.excluded,
                  });
                }}
                onExclude={() => {
                  const next = toggleChoiceList(
                    provider.id,
                    activeCriteria.watchProviderIds,
                    activeCriteria.excludeWatchProviderIds ?? [],
                    "exclude",
                  );
                  patchCriteria({
                    watchProviderIds: next.included,
                    excludeWatchProviderIds: next.excluded,
                  });
                }}
              />
            );
          })}
        </div>
        {visibleProviders.length === 0 ? (
          <p className="empty-note">
            {facets.pending
              ? "Buscando plataformas nos títulos locais…"
              : "Nenhuma plataforma encontrada nos metadados da biblioteca."}
          </p>
        ) : !providerQuery.trim() && (facets.providers?.length ?? 0) > visibleProviders.length ? (
          <p className="empty-note">
            Mostrando {visibleProviders.length} de {facets.providers?.length ?? 0}. Pesquise para ver
            as outras.
          </p>
        ) : null}
        {activeCriteria.watchProviderIds
          .filter((id) => !(facets.providers ?? []).some((provider) => provider.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-provider-${id}`}
              label={`Plataforma ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  watchProviderIds: activeCriteria.watchProviderIds.filter(
                    (item) => item !== id,
                  ),
                })
              }
            />
          ))}
        {(activeCriteria.excludeWatchProviderIds ?? [])
          .filter((id) => !(facets.providers ?? []).some((provider) => provider.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-exclude-provider-${id}`}
              label={`Excluir plataforma ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  excludeWatchProviderIds: (activeCriteria.excludeWatchProviderIds ?? []).filter(
                    (item) => item !== id,
                  ),
                })
              }
            />
          ))}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.language}
        onEnabled={(enabled) => patchFilter("language", enabled)}
        title="Idioma original"
        description={
          catalogScope === "catalog"
            ? "Idiomas originais disponíveis no catálogo selecionado (TMDB e títulos locais). Não é o áudio nem a legenda do arquivo."
            : "Somente idiomas originais dos títulos locais. Não é o áudio nem a legenda do arquivo."
        }
      >
        <label className="form-field">
          Pesquisar idioma
          <input
            value={languageQuery}
            onChange={(event) => setLanguageQuery(event.target.value)}
            placeholder="Filtrar a lista"
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Idiomas originais">
          {facets.languages
            .filter(
              (language) =>
                matchesQuery(language.name, languageQuery) ||
                matchesQuery(language.id, languageQuery),
            )
            .map((language) => {
              const included = (activeCriteria.originalLanguages ?? []).includes(language.id);
              const excluded = (activeCriteria.excludeLanguages ?? []).includes(language.id);
              return (
                <FilterOptionRow
                  key={language.id}
                  mark={<LanguageFlag languageId={language.id} />}
                  label={language.name}
                  state={choiceState(included, excluded)}
                  onInclude={() => {
                    const next = toggleChoiceList(
                      language.id,
                      activeCriteria.originalLanguages ?? [],
                      activeCriteria.excludeLanguages ?? [],
                      "include",
                    );
                    patchCriteria({
                      originalLanguages: next.included,
                      originalLanguage: next.included[0] ?? null,
                      excludeLanguages: next.excluded,
                    });
                  }}
                  onExclude={() => {
                    const next = toggleChoiceList(
                      language.id,
                      activeCriteria.originalLanguages ?? [],
                      activeCriteria.excludeLanguages ?? [],
                      "exclude",
                    );
                    patchCriteria({
                      originalLanguages: next.included,
                      originalLanguage: next.included[0] ?? null,
                      excludeLanguages: next.excluded,
                    });
                  }}
                />
              );
            })}
        </div>
        {(activeCriteria.originalLanguages ?? [])
          .filter((id) => !facets.languages.some((language) => language.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-language-${id}`}
              mark={<LanguageFlag languageId={id} />}
              label={`${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  originalLanguages: (activeCriteria.originalLanguages ?? []).filter(
                    (item) => item !== id,
                  ),
                })
              }
            />
          ))}
        {facets.languages.length === 0 ? (
          <p className="empty-note">
            {facetStatus === "loading"
              ? "Lendo os idiomas da biblioteca…"
              : "Nenhum idioma original encontrado na biblioteca."}
          </p>
        ) : null}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.people}
        onEnabled={(enabled) => patchFilter("people", enabled)}
        title="Elenco"
        description={
          catalogScope === "catalog"
            ? "Pesquise no TMDB (mínimo 2 letras) ou escolha alguém já ligado aos títulos locais. Direção e equipe técnica também entram na busca."
            : "Pessoas já associadas aos títulos locais. A pesquisa consulta essa lista. Direção e equipe técnica não ficam separadas, porque a biblioteca só guarda o elenco."
        }
      >
        <label className="form-field">
          Pesquisar pessoa
          <input
            value={personQuery}
            onChange={(event) => setPersonQuery(event.target.value)}
            placeholder={
              catalogScope === "catalog"
                ? "Ex.: Will Smith, Brad Pitt"
                : "Nome de alguém da biblioteca"
            }
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Elenco">
          {visiblePeople.map((person) => {
            const included = activeCriteria.personIds.includes(person.id);
            const excluded = (activeCriteria.excludePersonIds ?? []).includes(person.id);
            const portraitKey = `person:${person.id}`;
            return (
              <FilterOptionRow
                key={person.id}
                mark={
                  <FacetMark
                    name={person.name}
                    imageUrl={person.logoUrl}
                    broken={Boolean(brokenPortraits[portraitKey])}
                    onBroken={() =>
                      setBrokenPortraits((current) => ({ ...current, [portraitKey]: true }))
                    }
                    tone="photo"
                  />
                }
                label={person.name}
                state={choiceState(included, excluded)}
                onInclude={() => {
                  const next = toggleChoiceList(
                    person.id,
                    activeCriteria.personIds,
                    activeCriteria.excludePersonIds ?? [],
                    "include",
                  );
                  patchCriteria({
                    personIds: next.included,
                    excludePersonIds: next.excluded,
                    personDepartment: null,
                  });
                }}
                onExclude={() => {
                  const next = toggleChoiceList(
                    person.id,
                    activeCriteria.personIds,
                    activeCriteria.excludePersonIds ?? [],
                    "exclude",
                  );
                  patchCriteria({
                    personIds: next.included,
                    excludePersonIds: next.excluded,
                  });
                }}
              />
            );
          })}
        </div>
        {visiblePeople.length === 0 ? (
          <p className="empty-note">
            {facets.pending
              ? "Buscando pessoas nos títulos locais…"
              : catalogScope === "catalog"
                ? personQuery.trim().length < 2
                  ? "Digite pelo menos 2 letras para buscar no TMDB."
                  : "Nenhuma pessoa encontrada para essa busca."
                : "Nenhuma pessoa encontrada na biblioteca."}
          </p>
        ) : !personQuery.trim() && facets.people.length > visiblePeople.length ? (
          <p className="empty-note">
            Mostrando {visiblePeople.length} de {facets.people.length}. Pesquise para ver as outras.
          </p>
        ) : null}
        {activeCriteria.personIds
          .filter((id) => !facets.people.some((person) => person.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-person-${id}`}
              label={`Pessoa ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  personIds: activeCriteria.personIds.filter((item) => item !== id),
                })
              }
            />
          ))}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.studios ?? false}
        onEnabled={(enabled) => patchFilter("studios", enabled)}
        title="Estúdio"
        description={
          catalogScope === "catalog"
            ? "Pesquise no TMDB (mínimo 2 letras) ou escolha um estúdio já ligado aos títulos locais. Não representa serviço de streaming."
            : "Somente empresas de produção associadas aos títulos locais. A pesquisa consulta essa lista. Não representa serviço de streaming."
        }
      >
        <label className="form-field">
          Pesquisar estúdio
          <input
            value={studioQuery}
            onChange={(event) => setStudioQuery(event.target.value)}
            placeholder={
              catalogScope === "catalog" ? "Ex.: Pixar, Warner Bros" : "Nome de um estúdio da biblioteca"
            }
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Estúdios">
          {visibleCompanies.map((studio) => {
            const included = activeCriteria.companyIds.includes(studio.id);
            const excluded = (activeCriteria.excludeCompanyIds ?? []).includes(studio.id);
            return (
              <FilterOptionRow
                key={studio.id}
                mark={
                  <FacetMark
                    name={studio.name}
                    imageUrl={studio.logoUrl}
                    broken={Boolean(brokenLogos[studio.id])}
                    onBroken={() =>
                      setBrokenLogos((current) => ({ ...current, [studio.id]: true }))
                    }
                    tone="logo"
                  />
                }
                label={studio.name}
                state={choiceState(included, excluded)}
                onInclude={() => {
                  const next = toggleChoiceList(
                    studio.id,
                    activeCriteria.companyIds,
                    activeCriteria.excludeCompanyIds ?? [],
                    "include",
                  );
                  patchCriteria({
                    companyIds: next.included,
                    excludeCompanyIds: next.excluded,
                  });
                }}
                onExclude={() => {
                  const next = toggleChoiceList(
                    studio.id,
                    activeCriteria.companyIds,
                    activeCriteria.excludeCompanyIds ?? [],
                    "exclude",
                  );
                  patchCriteria({
                    companyIds: next.included,
                    excludeCompanyIds: next.excluded,
                  });
                }}
              />
            );
          })}
        </div>
        {visibleCompanies.length === 0 ? (
          <p className="empty-note">
            {facets.pending
              ? "Buscando estúdios nos títulos locais…"
              : catalogScope === "catalog"
                ? studioQuery.trim().length < 2
                  ? "Digite pelo menos 2 letras para buscar no TMDB."
                  : "Nenhum estúdio encontrado para essa busca."
                : "Nenhum estúdio encontrado na biblioteca."}
          </p>
        ) : !studioQuery.trim() && facets.companies.length > visibleCompanies.length ? (
          <p className="empty-note">
            Mostrando {visibleCompanies.length} de {facets.companies.length}. Pesquise para ver os
            outros.
          </p>
        ) : null}
        {activeCriteria.companyIds
          .filter((id) => !facets.companies.some((studio) => studio.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-studio-${id}`}
              label={`Estúdio ${id} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  companyIds: activeCriteria.companyIds.filter((item) => item !== id),
                })
              }
            />
          ))}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.awards ?? false}
        onEnabled={(enabled) => patchFilter("awards", enabled)}
        title="Premiações"
        description={
          catalogScope === "catalog"
            ? "Lista completa de premiações. O filtro usa o índice local: só entram títulos da biblioteca com indicação ou vitória confirmada."
            : "Somente títulos da sua biblioteca com indicação ou vitória confirmada. Premiações sem nenhum título local ficam ocultas."
        }
      >
        <div className="award-mode" role="group" aria-label="Condição da premiação">
          {(
            [
              ["any", "Todos"],
              ["nominated", "Apenas indicados"],
              ["won", "Apenas vencedores"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`option-chip${(activeCriteria.awardMatch ?? "any") === id ? " is-selected" : ""}`}
              aria-pressed={(activeCriteria.awardMatch ?? "any") === id}
              onClick={() => patchCriteria({ awardMatch: id })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="empty-note">
          Todos inclui indicados e vencedores. Apenas indicados deixa de fora quem venceu. Apenas
          vencedores mostra só as vitórias.
        </p>
        {(["Cinema", "Televisão"] as const).map((group) => {
          const options = (facets.awards ?? []).filter((item) => item.group === group);
          if (options.length === 0) {
            return null;
          }
          return (
            <div key={group} className="award-group">
              <p className="empty-note">{group}</p>
              <div className="filter-option-list" role="group" aria-label={group}>
                {options.map((award) => {
                  const selected = (activeCriteria.awardIds ?? []).includes(award.id);
                  return (
                    <FilterOptionRow
                      key={award.id}
                      mark={<AwardMark id={award.id} />}
                      label={award.name}
                      state={choiceState(selected, false)}
                      allowExclude={false}
                      onInclude={() => {
                        const current = activeCriteria.awardIds ?? [];
                        patchCriteria({
                          awardIds: selected
                            ? current.filter((id) => id !== award.id)
                            : [...current, award.id],
                        });
                      }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
        {(activeCriteria.awardIds ?? [])
          .filter((id) => !(facets.awards ?? []).some((award) => award.id === id))
          .map((id) => (
            <MissingChip
              key={`missing-award-${id}`}
              label={`${awardLabel(id)} · sem correspondência atual`}
              onRemove={() =>
                patchCriteria({
                  awardIds: (activeCriteria.awardIds ?? []).filter((item) => item !== id),
                })
              }
            />
          ))}
        {(facets.awards ?? []).length === 0 ? (
          <p className="empty-note">
            {facets.awardsPending
              ? "Lendo as premiações da biblioteca…"
              : "Nenhuma premiação encontrada na biblioteca."}
          </p>
        ) : null}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.collection}
        onEnabled={(enabled) => patchFilter("collection", enabled)}
        title="Coleção ou franquia"
        description={
          catalogScope === "catalog"
            ? "Pesquise franquias no TMDB (mínimo 2 letras) ou escolha uma coleção já ligada aos títulos locais."
            : "Somente coleções de metadados ligadas a títulos locais. Isso não cria outra prateleira."
        }
      >
        <label className="form-field">
          Pesquisar coleção
          <input
            value={collectionQuery}
            onChange={(event) => setCollectionQuery(event.target.value)}
            placeholder={
              catalogScope === "catalog"
                ? "Ex.: Vingadores, Star Wars"
                : "Nome de uma coleção da biblioteca"
            }
          />
        </label>
        <div className="filter-option-list" role="group" aria-label="Coleções">
          {visibleCollections.map((collection) => {
            const portraitKey = `collection:${collection.id}`;
            const selected = activeCriteria.collectionId === collection.id;
            return (
              <FilterOptionRow
                key={collection.id}
                mark={
                  <FacetMark
                    name={collection.name}
                    imageUrl={collection.logoUrl}
                    broken={Boolean(brokenPortraits[portraitKey])}
                    onBroken={() =>
                      setBrokenPortraits((current) => ({ ...current, [portraitKey]: true }))
                    }
                    tone="photo"
                  />
                }
                label={collection.name}
                state={choiceState(selected, false)}
                allowExclude={false}
                onInclude={() =>
                  patchCriteria({
                    collectionId: selected ? null : collection.id,
                  })
                }
              />
            );
          })}
        </div>
        {visibleCollections.length === 0 ? (
          <p className="empty-note">
            {facets.pending
              ? "Buscando coleções nos títulos locais…"
              : catalogScope === "catalog"
                ? collectionQuery.trim().length < 2
                  ? "Digite pelo menos 2 letras para buscar no TMDB."
                  : "Nenhuma coleção encontrada para essa busca."
                : "Nenhuma coleção encontrada na biblioteca."}
          </p>
        ) : null}
        {activeCriteria.collectionId != null &&
        !facets.collections.some((item) => item.id === activeCriteria.collectionId) ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={() => patchCriteria({ collectionId: null })}
          >
            Coleção {activeCriteria.collectionId} · sem correspondência atual
          </button>
        ) : null}
      </OptionalFilter>
    </>
  );

  const rightColumn = (
    <>
      <OptionalFilter
        enabled={filters.year}
        onEnabled={(enabled) => patchFilter("year", enabled)}
        title="Ano de lançamento"
      >
        <div className="form-inline-fields">
          <label className="form-field">
            Ano inicial
            <input
              type="number"
              min={1900}
              max={2100}
              value={activeCriteria.yearFrom ?? ""}
              onChange={(event) =>
                patchCriteria({
                  yearFrom: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </label>
          <label className="form-field">
            Ano final
            <input
              type="number"
              min={1900}
              max={2100}
              value={activeCriteria.yearTo ?? ""}
              onChange={(event) =>
                patchCriteria({
                  yearTo: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </label>
        </div>
        {facets.ranges.yearMin != null && facets.ranges.yearMax != null ? (
          <p className="empty-note">
            Na biblioteca: {facets.ranges.yearMin}–{facets.ranges.yearMax}.
          </p>
        ) : null}
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.rating}
        onEnabled={(enabled) => patchFilter("rating", enabled)}
        title="Nota"
        description="Usa a nota principal já armazenada pelo Atomix, vinda do TMDB. Não há campos separados por site de avaliação."
      >
        <div className="form-inline-fields">
          <label className="form-field">
            Mínima
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={activeCriteria.minRating ?? ""}
              onChange={(event) =>
                patchCriteria({
                  minRating: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </label>
          <label className="form-field">
            Máxima
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={activeCriteria.maxRating ?? ""}
              onChange={(event) =>
                patchCriteria({
                  maxRating: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </label>
        </div>
        <ToggleSwitch
          checked={Boolean(activeCriteria.includeUnrated)}
          label="Incluir títulos sem nota"
          description="Desligado: um título sem nota fica de fora quando há mínimo ou máximo."
          onChange={(includeUnrated) => patchCriteria({ includeUnrated })}
        />
        {facets.ranges.ratingMin != null && facets.ranges.ratingMax != null ? (
          <p className="empty-note">
            Na biblioteca: {facets.ranges.ratingMin}–{facets.ranges.ratingMax}.
          </p>
        ) : null}
      </OptionalFilter>

      {editingCard ? null : (
        <OptionalFilter
          enabled={filters.votes}
          onEnabled={(enabled) => patchFilter("votes", enabled)}
          title="Número de votos"
        >
          <div className="form-inline-fields">
            <label className="form-field">
              Mínimo
              <input
                type="number"
                min={0}
                value={activeCriteria.minVotes ?? ""}
                onChange={(event) =>
                  patchCriteria({
                    minVotes: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </label>
            <label className="form-field">
              Máximo
              <input
                type="number"
                min={0}
                value={activeCriteria.maxVotes ?? ""}
                onChange={(event) =>
                  patchCriteria({
                    maxVotes: event.target.value ? Number(event.target.value) : null,
                  })
                }
              />
            </label>
          </div>
          {facets.ranges.voteMin != null && facets.ranges.voteMax != null ? (
            <p className="empty-note">
              Na biblioteca: {facets.ranges.voteMin}–{facets.ranges.voteMax} votos.
            </p>
          ) : null}
        </OptionalFilter>
      )}

      <OptionalFilter
        enabled={filters.libraryDate ?? false}
        onEnabled={(enabled) => patchFilter("libraryDate", enabled)}
        title="Data na biblioteca"
        description="É a data em que o arquivo entrou na biblioteca, não a data de lançamento do título."
      >
        <div className="form-inline-fields">
          <label className="form-field">
            A partir de
            <input
              type="date"
              value={activeCriteria.addedFrom ?? ""}
              onChange={(event) => patchCriteria({ addedFrom: event.target.value || null })}
            />
          </label>
          <label className="form-field">
            Até
            <input
              type="date"
              value={activeCriteria.addedTo ?? ""}
              onChange={(event) => patchCriteria({ addedTo: event.target.value || null })}
            />
          </label>
        </div>
      </OptionalFilter>

      <OptionalFilter
        enabled={filters.certification}
        onEnabled={(enabled) => patchFilter("certification", enabled)}
        title="Classificação indicativa"
        description={
          catalogScope === "catalog"
            ? "Classificações do catálogo selecionado. Várias faixas: qualquer uma delas."
            : "Somente as classificações gravadas nos títulos locais. Várias faixas: qualquer uma delas."
        }
      >
        <div className="filter-option-list" role="group" aria-label="Classificação indicativa">
          {facets.certifications.map((id) => {
            const known = CERTIFICATIONS.find(
              (item) => item.id.toLowerCase() === id.toLowerCase(),
            );
            const item = known ?? { id, label: id, tone: "#64748b" };
            const included = selectedCerts.includes(item.id);
            const excluded = excludedCerts.includes(item.id);
            return (
              <FilterOptionRow
                key={item.id}
                mark={<CertMark id={item.id} tone={item.tone} />}
                label={item.label}
                state={choiceState(included, excluded)}
                onInclude={() => {
                  const next = toggleChoiceList(
                    item.id,
                    selectedCerts,
                    excludedCerts,
                    "include",
                  );
                  patchCriteria({
                    certifications: next.included,
                    certification: next.included[0] ?? null,
                    excludeCertifications: next.excluded,
                  });
                }}
                onExclude={() => {
                  const next = toggleChoiceList(
                    item.id,
                    selectedCerts,
                    excludedCerts,
                    "exclude",
                  );
                  patchCriteria({
                    certifications: next.included,
                    certification: next.included[0] ?? null,
                    excludeCertifications: next.excluded,
                  });
                }}
              />
            );
          })}
        </div>
        {selectedCerts
          .filter(
            (id) =>
              !facets.certifications.some((item) => item.toLowerCase() === id.toLowerCase()),
          )
          .map((id) => (
            <MissingChip
              key={`missing-cert-${id}`}
              label={`${id} · sem correspondência atual`}
              onRemove={() => {
                const certifications = selectedCerts.filter((item) => item !== id);
                patchCriteria({
                  certifications,
                  certification: certifications[0] ?? null,
                });
              }}
            />
          ))}
        {facets.certifications.length === 0 ? (
          <p className="empty-note">Nenhuma classificação indicativa encontrada na biblioteca.</p>
        ) : null}
      </OptionalFilter>
    </>
  );

  return (
    <div className="shelf-wizard-panel shelf-wizard-panel--filters">
      {editingCard ? (
        <div className="card-filter-head">
          {cardFace}
          <div>
            <HeadingWithTip tip={
              catalogScope === "catalog"
                ? "Estes critérios pertencem só a este card. Nenhum filtro é obrigatório. Dentro de uma lista, basta um dos valores marcados para incluir. Com a fonte do catálogo ativa, entram títulos reproduzíveis (biblioteca, IPTV e add-ons)."
                : "Estes critérios pertencem só a este card. Nenhum filtro é obrigatório. Dentro de uma lista, basta um dos valores marcados para incluir. O card mostra só títulos da biblioteca local."
            }>
              Filtros deste card
            </HeadingWithTip>
          </div>
        </div>
      ) : (
        <HeadingWithTip
          tip={
            catalogScope === "catalog"
              ? "Nenhum filtro é obrigatório. Cada categoria ligada entra junto com as outras. Dentro de uma lista, basta um dos valores marcados para incluir. Excluir tira o título do resultado. As listas consideram o catálogo selecionado (TMDB, biblioteca, IPTV e add-ons quando aplicável). Alguns critérios avançados ainda não entram aqui porque a biblioteca não guarda esses dados de forma filtrável."
              : "Nenhum filtro é obrigatório. Cada categoria ligada entra junto com as outras. Dentro de uma lista, basta um dos valores marcados para incluir. Excluir tira o título do resultado. A prateleira mostra o que está na biblioteca local. Alguns critérios avançados ainda não entram aqui porque a biblioteca não guarda esses dados de forma filtrável."
          }
        >
          Filtros opcionais
        </HeadingWithTip>
      )}
      {facets.pending ? (
        <p className="empty-note">
          Os nomes de elenco, estúdios e coleções estão sendo lidos dos títulos locais.
        </p>
      ) : null}
      <div className="shelf-wizard-filters-grid">
        <div className="shelf-wizard-filters-column">{leftColumn}</div>
        <div className="shelf-wizard-filters-column">{rightColumn}</div>
      </div>
    </div>
  );
}
