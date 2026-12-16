"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PaperclipIcon, Upload01Icon } from "@hugeicons/core-free-icons";
import "./shelf-wizard.css";
import { PopupSelect } from "@/components/popup-select";
import { Shelf } from "@/components/shelf";
import { ShelfSkeleton } from "@/components/catalog-skeleton";
import { awardLabel } from "@/components/award-marks";
import { HeadingWithTip, InfoTip } from "@/components/info-tip";
import { ShelfFilterPanel } from "@/components/shelf-filter-panel";
import { ToggleSwitch } from "@/components/toggle-switch";
import type {
  AppSettings,
  CardLayout,
  CatalogArea,
  CatalogGenre,
  CatalogItem,
  CatalogMediaType,
  CollectionCardConfig,
  ShelfConfig,
  ShelfCriteria,
  ShelfExternalSource,
  ShelfOptionalFilters,
  ShelfSort,
} from "@/lib/catalog";
import {
  appliedShelfCriteria,
  CatalogRequestError,
  emptyShelfCriteria,
  fetchCatalog,
  persistableShelfPayload,
  previewShelf,
  resolveOptionalFilters,
  resolveTraktList,
} from "@/lib/catalog";
import { isCatalogArea, useDisplayPages } from "@/lib/display-pages";
import { apiFetch, mediaSrc } from "@/lib/http";

function isShortMode(mode: ShelfConfig["mode"]) {
  return mode === "continue" || mode === "favorites" || mode === "collection";
}

function wizardSteps(mode: ShelfConfig["mode"]) {
  if (mode === "collection") {
    return [
      { id: 1, label: "Identidade" },
      { id: 2, label: "Cards" },
    ] as const;
  }
  if (isShortMode(mode)) {
    return [
      { id: 1, label: "Tipo" },
      { id: 2, label: "Card" },
      { id: 3, label: "Exibição" },
    ] as const;
  }
  return STEPS;
}

function wizardStepCount(mode: ShelfConfig["mode"]) {
  return wizardSteps(mode).length;
}

const BR_CERTIFICATIONS = ["L", "10", "12", "14", "16", "18"] as const;

function mergeNamedById<T extends { id: number | string; name: string }>(
  primary: T[],
  extra: T[],
) {
  const map = new Map<string | number, T>();
  for (const item of [...primary, ...extra]) {
    if (!map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return [...map.values()].sort((left, right) =>
    left.name.localeCompare(right.name, "pt-BR"),
  );
}

function mergeCertifications(local: string[]) {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const id of [...BR_CERTIFICATIONS, ...local]) {
    const key = id.trim();
    if (!key || seen.has(key.toLowerCase())) {
      continue;
    }
    seen.add(key.toLowerCase());
    merged.push(key);
  }
  return merged;
}

function withCollectionShape(shelf: ShelfConfig): ShelfConfig {
  if (shelf.mode !== "collection") {
    return shelf;
  }
  const fallback =
    shelf.collectionFormat === "circle" || shelf.collectionFormat === "rectangle"
      ? shelf.collectionFormat
      : shelf.cards?.some((card) => card.format === "circle")
        ? "circle"
        : "rectangle";
  return {
    ...shelf,
    collectionFormat: fallback,
    // Formato é por card; não sobrescrever escolhas individuais.
    cards: (shelf.cards ?? []).map((card) => ({
      ...card,
      format:
        card.format === "circle" || card.format === "rectangle"
          ? card.format
          : fallback,
      mediaTypes:
        card.mediaTypes?.length === 1
          ? card.mediaTypes
          : card.mediaTypes?.includes("series") && !card.mediaTypes?.includes("movie")
            ? (["series"] as CatalogMediaType[])
            : (["movie"] as CatalogMediaType[]),
      autoShelves: card.autoShelves !== false,
    })),
  };
}

const STEPS = [
  { id: 1, label: "Identidade" },
  { id: 2, label: "Aparência" },
  { id: 3, label: "Ordem e páginas" },
  { id: 4, label: "Filtros" },
  { id: 5, label: "Revisão" },
] as const;

const AREAS: { id: CatalogArea; label: string }[] = [
  { id: "home", label: "Início" },
  { id: "movies", label: "Filmes" },
  { id: "series", label: "Séries" },
];

const SORTS: { id: ShelfSort; label: string }[] = [
  { id: "popularity", label: "Popularidade: maior para menor" },
  { id: "popularity-asc", label: "Popularidade: menor para maior" },
  { id: "rating", label: "Avaliação: maior para menor" },
  { id: "rating-asc", label: "Avaliação: menor para maior" },
  { id: "release", label: "Lançamento: mais recente para mais antigo" },
  { id: "release-asc", label: "Lançamento: mais antigo para mais recente" },
  { id: "votes", label: "Número de votos: maior para menor" },
  { id: "votes-asc", label: "Número de votos: menor para maior" },
];

const TRAKT_SORT: { id: ShelfSort; label: string } = {
  id: "trakt",
  label: "Ordem original do Trakt",
};

function sortOptions(hasTrakt: boolean) {
  return hasTrakt ? [TRAKT_SORT, ...SORTS] : SORTS;
}

function sourceLabel(source: ShelfConfig["source"]) {
  if (source === "local") {
    return "Só biblioteca / IPTV (já na coleção)";
  }
  if (source === "both") {
    return "Priorizar biblioteca e completar com TMDB / add-ons";
  }
  return "Como na home — TMDB com biblioteca, IPTV e add-ons";
}

const LAYOUTS: { id: CardLayout; label: string; hint: string }[] = [
  { id: "vertical", label: "Vertical", hint: "Pôster em pé" },
  { id: "horizontal", label: "Horizontal", hint: "Imagem paisagem" },
  { id: "top10-vertical", label: "Top 10 vertical", hint: "Pôster com ranking" },
  { id: "top10-horizontal", label: "Top 10 horizontal", hint: "Paisagem com ranking" },
];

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

/** Premiações completas (TMDB não indexa isso; a biblioteca local só lista o que já tem). */
const CATALOG_AWARDS: LibraryFacets["awards"] = [
  { id: "oscar", name: "Oscar", group: "Cinema", media: "movie" },
  { id: "golden-globe-film", name: "Globo de Ouro", group: "Cinema", media: "movie" },
  { id: "bafta-film", name: "BAFTA de cinema", group: "Cinema", media: "movie" },
  { id: "cannes", name: "Festival de Cannes", group: "Cinema", media: "movie" },
  { id: "venice", name: "Festival de Veneza", group: "Cinema", media: "movie" },
  { id: "berlin", name: "Festival de Berlim", group: "Cinema", media: "movie" },
  { id: "critics-choice-film", name: "Critics Choice", group: "Cinema", media: "movie" },
  { id: "sag-film", name: "SAG de cinema", group: "Cinema", media: "movie" },
  { id: "spirit", name: "Independent Spirit Awards", group: "Cinema", media: "movie" },
  { id: "annie", name: "Annie Awards", group: "Cinema", media: "movie" },
  { id: "emmy", name: "Emmy", group: "Televisão", media: "series" },
  { id: "golden-globe-tv", name: "Globo de Ouro de televisão", group: "Televisão", media: "series" },
  { id: "bafta-tv", name: "BAFTA de televisão", group: "Televisão", media: "series" },
  { id: "critics-choice-tv", name: "Critics Choice de televisão", group: "Televisão", media: "series" },
  { id: "sag-tv", name: "SAG de televisão", group: "Televisão", media: "series" },
];

const EMPTY_FACETS: LibraryFacets = {
  genres: [],
  languages: [],
  certifications: [],
  companies: [],
  providers: [],
  people: [],
  collections: [],
  awards: [],
  awardsPending: false,
  ranges: {
    yearMin: null,
    yearMax: null,
    ratingMin: null,
    ratingMax: null,
    voteMin: null,
    voteMax: null,
  },
  pending: false,
};

const SHELF_KINDS = [
  { id: "catalog", label: "Comum" },
  { id: "recent", label: "Adicionados recentemente" },
  { id: "continue", label: "Continuar Assistindo" },
  { id: "collection", label: "Coleções personalizadas" },
  { id: "favorites", label: "Favoritos" },
] as const;

type ShelfKind = (typeof SHELF_KINDS)[number]["id"];

function criteriaFromCard(card: CollectionCardConfig): ShelfCriteria {
  if (card.criteria) {
    return emptyShelfCriteria(card.criteria);
  }
  return emptyShelfCriteria({
    genreIds: card.genreIds,
    companyIds: card.companyIds,
    watchProviderIds: card.watchProviderIds,
  });
}

function cardHasFilters(card: CollectionCardConfig) {
  const criteria = criteriaFromCard(card);
  const optional = resolveOptionalFilters({
    criteria,
    optionalFilters: card.optionalFilters,
  });
  return Object.values(optional).some(Boolean);
}

function imageUrlProblem(value: string | null) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return "Use um endereço http ou https.";
    }
    return null;
  } catch {
    return "Endereço de imagem inválido.";
  }
}

function CollectionCardFace({
  imageUrl,
  format = "rectangle",
  emptyLabel = "Falta a imagem",
}: {
  imageUrl: string | null;
  format?: "rectangle" | "circle";
  emptyLabel?: string;
}) {
  const [broken, setBroken] = useState(false);
  const problem = imageUrlProblem(imageUrl);
  const src = !problem && imageUrl ? mediaSrc(imageUrl) : null;
  useEffect(() => {
    setBroken(false);
  }, [src]);
  return (
    <span className={`collection-tile-media${format === "circle" ? " is-circle" : ""}`}>
      {src && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt=""
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="collection-tile-placeholder">
          {broken || problem ? "Não foi possível carregar esta imagem." : emptyLabel}
        </span>
      )}
    </span>
  );
}

function criteriaRangeError(criteria: ShelfCriteria, ignoreVotes = false) {
  if (criteria.yearFrom != null && criteria.yearTo != null && criteria.yearFrom > criteria.yearTo) {
    return "O ano inicial precisa ser menor ou igual ao ano final.";
  }
  if (
    criteria.minRating != null &&
    criteria.maxRating != null &&
    criteria.minRating > criteria.maxRating
  ) {
    return "A avaliação mínima não pode ser maior que a máxima.";
  }
  if (
    !ignoreVotes &&
    criteria.minVotes != null &&
    criteria.maxVotes != null &&
    criteria.minVotes > criteria.maxVotes
  ) {
    return "O número mínimo de votos não pode ser maior que o máximo.";
  }
  if (criteria.addedFrom && criteria.addedTo && criteria.addedFrom > criteria.addedTo) {
    return "A data inicial na biblioteca não pode ser posterior à data final.";
  }
  return null;
}

export function ShelfWizard({
  settings,
  shelf,
  creating,
  onPersist,
  onCancel,
}: {
  settings: AppSettings;
  shelf: ShelfConfig;
  creating: boolean;
  onPersist: (next: AppSettings) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(() => withCollectionShape(withCriteria(shelf)));
  const [initial] = useState(() => structuredClone(withCollectionShape(withCriteria(shelf))));
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CatalogItem[]>([]);
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "error">(
    "idle",
  );
  const [genreQuery, setGenreQuery] = useState("");
  const [personQuery, setPersonQuery] = useState("");
  const [studioQuery, setStudioQuery] = useState("");
  const [providerQuery, setProviderQuery] = useState("");
  const [brokenLogos, setBrokenLogos] = useState<Record<number, true>>({});
  const [brokenPortraits, setBrokenPortraits] = useState<Record<string, true>>({});
  const [collectionQuery, setCollectionQuery] = useState("");
  const [languageQuery, setLanguageQuery] = useState("");
  const [facets, setFacets] = useState<LibraryFacets>(EMPTY_FACETS);
  const [facetStatus, setFacetStatus] = useState<"loading" | "ok" | "error">("loading");
  const [facetTick, setFacetTick] = useState(0);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editorCardId, setEditorCardId] = useState<string | null>(null);
  const [showImageUrlField, setShowImageUrlField] = useState(false);
  const cardImageFileRef = useRef<HTMLInputElement>(null);
  const [uploadingCardId, setUploadingCardId] = useState<string | null>(null);
  const [cardImageError, setCardImageError] = useState<Record<string, string | null>>({});
  const [externalEnabled, setExternalEnabled] = useState(
    () => shelf.externalSource?.provider === "trakt",
  );
  const [traktUrl, setTraktUrl] = useState(() => shelf.externalSource?.listUrl ?? "");
  const [traktBusy, setTraktBusy] = useState(false);
  const [traktMessage, setTraktMessage] = useState<string | null>(null);
  const editingCard =
    (draft.cards ?? []).find((card) => card.id === editingCardId) ?? null;
  const editorCard =
    (draft.cards ?? []).find((card) => card.id === editorCardId) ?? null;
  const hasTrakt = draft.externalSource?.provider === "trakt";
  const filtersSkipped = hasTrakt && draft.mode === "catalog";

  useEffect(() => {
    if (!editorCardId || editingCardId) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setEditorCardId(null);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editorCardId, editingCardId]);
  const activeCriteria = editingCard ? criteriaFromCard(editingCard) : draft.criteria;
  const filters = editingCard
    ? resolveOptionalFilters({
        criteria: activeCriteria,
        optionalFilters: editingCard.optionalFilters,
      })
    : resolveOptionalFilters(draft);
  const includeIptvCriteria = {
    localLibraryOnly: draft.id.startsWith("library:"),
  } as const;
  const previewRequest: ShelfConfig = editingCard
    ? {
        ...draft,
        mode: "catalog",
        // Herda a fonte da prateleira (TMDB / both / local), não força só biblioteca.
        source:
          draft.source === "tmdb" || draft.source === "both" ? draft.source : "local",
        mediaTypes:
          editingCard.mediaTypes.length > 0
            ? editingCard.mediaTypes
            : ["movie", "series"],
        matchAll: editingCard.matchAll === true,
        criteria: { ...activeCriteria, ...includeIptvCriteria },
        optionalFilters: filters,
      }
    : {
        ...draft,
        criteria: { ...draft.criteria, ...includeIptvCriteria },
      };
  const previewKey = JSON.stringify(
    persistableShelfPayload({
      ...previewRequest,
      criteria: appliedShelfCriteria(previewRequest),
    }),
  );
  const facetMediaTypes: CatalogMediaType[] = editingCard
    ? editingCard.mediaTypes.length > 0
      ? editingCard.mediaTypes
      : ["movie"]
    : draft.mode === "collection"
      ? ["movie", "series"]
      : [
          ...(draft.mediaTypes.includes("movie") ? (["movie"] as const) : []),
          ...(draft.mediaTypes.includes("series") ? (["series"] as const) : []),
        ];
  const facetMedia = facetMediaTypes.join(",");
  const shelfKind: ShelfKind =
    draft.mode === "recent" || isShortMode(draft.mode) ? draft.mode : "catalog";
  const contentLocked =
    shelfKind !== "catalog" && shelfKind !== "recent" && shelfKind !== "collection";
  const displayPages = useDisplayPages();

  function placementIds(source: ShelfConfig = draft) {
    const combined = [...new Set([...(source.pageIds ?? []), ...source.areas])];
    if (displayPages.length === 0) {
      return combined;
    }
    const known = new Set(displayPages.map((page) => page.id));
    const librariesLoaded = displayPages.some((page) => page.id.startsWith("library:"));
    return combined.filter(
      (pageId) => known.has(pageId) || (!librariesLoaded && pageId.startsWith("library:")),
    );
  }

  function placeOn(pageIds: string[]) {
    return {
      pageIds,
      areas: pageIds.filter(isCatalogArea) as CatalogArea[],
    };
  }
  const contentChoice =
    draft.mediaTypes.includes("movie") && draft.mediaTypes.includes("series")
      ? "both"
      : draft.mediaTypes[0] === "series"
        ? "series"
        : "movie";
  const previewArea: CatalogArea =
    contentChoice === "both" ? "home" : contentChoice === "series" ? "series" : "movies";
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const stepCount = wizardStepCount(draft.mode);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const mode = JSON.parse(previewKey).mode as ShelfConfig["mode"];
      if (mode === "collection") {
        setPreview([]);
        setPreviewState("idle");
        return;
      }
      setPreviewState("loading");
      previewShelf(previewArea, previewRequest, controller.signal)
        .then((items) => {
          setPreview(items);
          setPreviewState("idle");
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          setPreviewState("error");
          void error;
        });
    }, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewArea, previewKey, facets.awardsPending]);

  useEffect(() => {
    const refresh = () => setFacetTick((current) => current + 1);
    window.addEventListener("atomix-libraries-changed", refresh);
    window.addEventListener("atomix-media-updated", refresh);
    return () => {
      window.removeEventListener("atomix-libraries-changed", refresh);
      window.removeEventListener("atomix-media-updated", refresh);
    };
  }, []);

  useEffect(() => {
    const max = wizardStepCount(draft.mode);
    if (step > max) {
      setStep(max);
    }
  }, [draft.mode, step]);

  useEffect(() => {
    if ((isShortMode(draft.mode) && !editingCardId) || !facetMedia) {
      return;
    }
    const controller = new AbortController();
    let timer = 0;
    let cancelled = false;
    const useCatalogSources =
      (draft.mode === "catalog" || draft.mode === "collection") &&
      (draft.source === "tmdb" || draft.source === "both");
    const load = () => {
      void (async () => {
        try {
          const data = await fetchCatalog<LibraryFacets>(
            `/libraries/facets?media=${encodeURIComponent(facetMedia)}`,
            controller.signal,
          );
          if (cancelled) {
            return;
          }
          let next: LibraryFacets = {
            ...data,
            providers: data.providers ?? [],
            companies: data.companies ?? [],
            awards: data.awards ?? [],
            awardsPending: Boolean(data.awardsPending),
          };
          if (useCatalogSources) {
            const wantsMovies = facetMediaTypes.includes("movie");
            const wantsSeries = facetMediaTypes.includes("series");
            const [languages, movieGenres, seriesGenres, movieProviders, seriesProviders, companies] =
              await Promise.all([
                fetchCatalog<Array<{ id: string; name: string }>>(
                  "/catalog/languages",
                  controller.signal,
                ).catch(() => [] as Array<{ id: string; name: string }>),
                wantsMovies
                  ? fetchCatalog<NamedId[]>("/catalog/genres/movies", controller.signal).catch(
                      () => [] as NamedId[],
                    )
                  : Promise.resolve([] as NamedId[]),
                wantsSeries
                  ? fetchCatalog<NamedId[]>("/catalog/genres/series", controller.signal).catch(
                      () => [] as NamedId[],
                    )
                  : Promise.resolve([] as NamedId[]),
                wantsMovies
                  ? fetchCatalog<NamedId[]>(
                      "/catalog/watch-providers/movies?region=BR",
                      controller.signal,
                    ).catch(() => [] as NamedId[])
                  : Promise.resolve([] as NamedId[]),
                wantsSeries
                  ? fetchCatalog<NamedId[]>(
                      "/catalog/watch-providers/series?region=BR",
                      controller.signal,
                    ).catch(() => [] as NamedId[])
                  : Promise.resolve([] as NamedId[]),
                fetchCatalog<NamedId[]>("/catalog/companies", controller.signal).catch(
                  () => [] as NamedId[],
                ),
              ]);
            if (cancelled) {
              return;
            }
            const awardsForMedia = CATALOG_AWARDS.filter(
              (award) =>
                (award.media === "movie" && wantsMovies) ||
                (award.media === "series" && wantsSeries),
            );
            next = {
              ...next,
              languages: mergeNamedById(next.languages, languages),
              genres: mergeNamedById(next.genres, [...movieGenres, ...seriesGenres]),
              providers: mergeNamedById(next.providers, [
                ...movieProviders,
                ...seriesProviders,
              ]),
              companies: mergeNamedById(next.companies, companies),
              certifications: mergeCertifications(next.certifications),
              awards: mergeNamedById(next.awards, awardsForMedia),
              awardsPending: false,
            };
          }
          setFacets(next);
          setFacetStatus("ok");
          if (data.pending || data.awardsPending) {
            timer = window.setTimeout(load, 2000);
          }
        } catch (error: unknown) {
          if (cancelled || controller.signal.aborted) {
            return;
          }
          setFacetStatus("error");
          void error;
        }
      })();
    };
    load();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    draft.mode,
    draft.source,
    draft.mediaTypes,
    editingCardId,
    editingCard?.mediaTypes,
    facetMedia,
    facetTick,
  ]);

  useEffect(() => {
    const useCatalogSources =
      (draft.mode === "catalog" || draft.mode === "collection") &&
      (draft.source === "tmdb" || draft.source === "both");
    const term = personQuery.trim();
    if (!useCatalogSources || term.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchCatalog<
        Array<{ id: number; name: string; photoUrl?: string | null }>
      >(`/catalog/people/search?q=${encodeURIComponent(term)}`, controller.signal)
        .then((hits) => {
          setFacets((current) => ({
            ...current,
            people: mergeNamedById(
              current.people,
              hits.map((item) => ({
                id: item.id,
                name: item.name,
                logoUrl: item.photoUrl ?? null,
              })),
            ),
          }));
        })
        .catch(() => undefined);
    }, 280);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [draft.mode, draft.source, personQuery]);

  useEffect(() => {
    const useCatalogSources =
      (draft.mode === "catalog" || draft.mode === "collection") &&
      (draft.source === "tmdb" || draft.source === "both");
    const term = studioQuery.trim();
    if (!useCatalogSources || term.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchCatalog<NamedId[]>(
        `/catalog/companies/search?q=${encodeURIComponent(term)}`,
        controller.signal,
      )
        .then((hits) => {
          setFacets((current) => ({
            ...current,
            companies: mergeNamedById(current.companies, hits),
          }));
        })
        .catch(() => undefined);
    }, 280);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [draft.mode, draft.source, studioQuery]);

  useEffect(() => {
    const useCatalogSources =
      (draft.mode === "catalog" || draft.mode === "collection") &&
      (draft.source === "tmdb" || draft.source === "both");
    const term = collectionQuery.trim();
    if (!useCatalogSources || term.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchCatalog<
        Array<{ id: number; name: string; photoUrl?: string | null }>
      >(`/catalog/collections/search?q=${encodeURIComponent(term)}`, controller.signal)
        .then((hits) => {
          setFacets((current) => ({
            ...current,
            collections: mergeNamedById(
              current.collections,
              hits.map((item) => ({
                id: item.id,
                name: item.name,
                logoUrl: item.photoUrl ?? null,
              })),
            ),
          }));
        })
        .catch(() => undefined);
    }, 280);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [draft.mode, draft.source, collectionQuery]);

  function patch(next: Partial<ShelfConfig>) {
    setDraft((current) => ({ ...current, ...next }));
    setStepError(null);
    setSaveError(null);
  }

  function updateCard(cardId: string, next: Partial<CollectionCardConfig>) {
    setDraft((current) => ({
      ...current,
      cards: (current.cards ?? []).map((card) =>
        card.id === cardId ? { ...card, ...next } : card,
      ),
    }));
    setStepError(null);
    setSaveError(null);
  }

  function patchCriteria(next: Partial<ShelfConfig["criteria"]>) {
    if (editingCardId) {
      setDraft((current) => ({
        ...current,
        cards: (current.cards ?? []).map((card) => {
          if (card.id !== editingCardId) {
            return card;
          }
          const criteria = emptyShelfCriteria({ ...criteriaFromCard(card), ...next });
          return {
            ...card,
            criteria,
            genreIds: criteria.genreIds,
            companyIds: criteria.companyIds,
            watchProviderIds: criteria.watchProviderIds,
          };
        }),
      }));
      setStepError(null);
      setSaveError(null);
      return;
    }
    setDraft((current) => ({
      ...current,
      criteria: { ...current.criteria, ...next },
    }));
    setStepError(null);
    setSaveError(null);
  }

  function patchFilter(key: keyof ShelfOptionalFilters, enabled: boolean) {
    if (editingCardId) {
      updateCard(editingCardId, { optionalFilters: { ...filters, [key]: enabled } });
      return;
    }
    patch({ optionalFilters: { ...filters, [key]: enabled } });
  }

  function patchMatchAll(matchAll: boolean) {
    if (editingCardId) {
      updateCard(editingCardId, { matchAll });
      return;
    }
    patch({ matchAll });
  }

  function addCard() {
    const criteria = emptyShelfCriteria();
    patch({
      cards: [
        ...(draft.cards ?? []),
        {
          id: `card-${Date.now()}`,
          name: "Coleção",
          format: "rectangle",
          imageUrl: null,
          mediaTypes: ["movie"],
          genreIds: [],
          companyIds: [],
          watchProviderIds: [],
          matchAll: false,
          autoShelves: true,
          criteria,
          optionalFilters: resolveOptionalFilters({ criteria }),
        },
      ],
    });
  }

  function removeCard(card: CollectionCardConfig) {
    if (
      !window.confirm(
        "Excluir este card? A imagem e os filtros dele serão removidos. Os outros cards permanecem.",
      )
    ) {
      return;
    }
    patch({ cards: (draft.cards ?? []).filter((item) => item.id !== card.id) });
    if (editingCardId === card.id) {
      setEditingCardId(null);
    }
    if (editorCardId === card.id) {
      setEditorCardId(null);
    }
  }

  function openCardEditor(cardId: string) {
    setEditorCardId(cardId);
    setEditingCardId(null);
    setShowImageUrlField(false);
    setStepError(null);
  }

  function openCardFilters(cardId: string) {
    setEditingCardId(cardId);
    setStepError(null);
  }

  function closeCardFilters() {
    const message = criteriaRangeError(activeCriteria, true);
    if (message) {
      setStepError(message);
      return;
    }
    setStepError(null);
    setEditingCardId(null);
  }

  async function uploadCardFile(cardId: string, file: File | undefined) {
    if (!file) {
      return;
    }
    setUploadingCardId(cardId);
    setCardImageError((current) => ({ ...current, [cardId]: null }));
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await apiFetch("/settings/filter-artwork", { method: "POST", body });
      const payload = (await response.json().catch(() => null)) as {
        imageUrl?: string;
        message?: string;
      } | null;
      if (!response.ok || !payload?.imageUrl) {
        throw new Error(payload?.message ?? "Não foi possível enviar a imagem.");
      }
      updateCard(cardId, { imageUrl: payload.imageUrl });
    } catch (reason) {
      setCardImageError((current) => ({
        ...current,
        [cardId]: reason instanceof Error ? reason.message : "Não foi possível enviar a imagem.",
      }));
    } finally {
      setUploadingCardId(null);
    }
  }

  const genres = facets.genres;
  const visiblePeople = filterNamed(facets.people, personQuery);
  const visibleCompanies = filterNamed(facets.companies, studioQuery);
  const visibleProviders = filterNamed(facets.providers ?? [], providerQuery);

  const visibleCollections = filterNamed(facets.collections, collectionQuery);

  async function importTraktList(url: string) {
    const trimmed = url.trim();
    if (!trimmed) {
      setTraktMessage("Cole a URL de uma lista pública do Trakt.");
      return;
    }
    setTraktBusy(true);
    setTraktMessage(null);
    try {
      const result = await resolveTraktList(trimmed);
      const keepName = draft.externalSource?.nameEditedByUser === true;
      const nextExternal: ShelfExternalSource = {
        ...result.externalSource,
        nameEditedByUser: keepName,
        listName: result.listName,
        itemCount: result.itemCount,
        lastSyncedAt: result.lastSyncedAt,
      };
      patch({
        externalSource: nextExternal,
        sort:
          !draft.externalSource || draft.sort === "popularity"
            ? "trakt"
            : draft.sort,
        name: keepName ? draft.name : result.listName,
      });
      setTraktUrl(nextExternal.listUrl);
      setTraktMessage(
        `Lista “${result.listName}” · ${result.itemCount} título${result.itemCount === 1 ? "" : "s"} no Trakt.`,
      );
    } catch (error) {
      const message =
        error instanceof CatalogRequestError
          ? error.message
          : "Não foi possível importar esta lista do Trakt.";
      setTraktMessage(message);
      patch({ externalSource: null });
    } finally {
      setTraktBusy(false);
    }
  }

  function validateStep(current: number) {
    if (current === 1 && !draft.name.trim()) {
      return "Informe o nome da prateleira para continuar.";
    }
    if (current === 1 && externalEnabled && draft.mode === "catalog") {
      if (!draft.externalSource || draft.externalSource.provider !== "trakt") {
        return "Importe uma lista válida do Trakt ou desative a Fonte externa.";
      }
    }
    if (current === 1 && draft.mode === "collection" && placementIds().length === 0) {
      return "Escolha pelo menos uma página para exibir a prateleira.";
    }
    if (
      current === 1 &&
      isShortMode(draft.mode) &&
      draft.mode !== "collection" &&
      !(draft.mediaTypes.includes("movie") && draft.mediaTypes.includes("series"))
    ) {
      return "Este tipo de prateleira precisa incluir filmes e séries.";
    }
    if (current === 2 && draft.mode === "collection") {
      if (!Number.isFinite(draft.limit) || draft.limit < 1 || draft.limit > 100) {
        return "A quantidade máxima precisa estar entre 1 e 100.";
      }
      for (const card of draft.cards ?? []) {
        const imageError = imageUrlProblem(card.imageUrl);
        if (imageError) {
          return imageError;
        }
        if (!card.mediaTypes?.length) {
          return "Cada card precisa ter um tipo de conteúdo (filme ou série).";
        }
      }
      return null;
    }
    if (current === 2) {
      if (!Number.isFinite(draft.limit) || draft.limit < 1 || draft.limit > 100) {
        return "A quantidade máxima precisa estar entre 1 e 100.";
      }
    }
    if (current === 3 && draft.mode !== "collection" && placementIds().length === 0) {
      return "Escolha pelo menos uma página para exibir a prateleira.";
    }
    if (current === 4) {
      if (filtersSkipped) {
        return null;
      }
      const from = activeCriteria.yearFrom;
      const to = activeCriteria.yearTo;
      if (from != null && to != null && from > to) {
        return "O ano inicial precisa ser menor ou igual ao ano final.";
      }
      const minR = activeCriteria.minRating;
      const maxR = activeCriteria.maxRating;
      if (minR != null && maxR != null && minR > maxR) {
        return "A avaliação mínima não pode ser maior que a máxima.";
      }
      const minV = activeCriteria.minVotes;
      const maxV = activeCriteria.maxVotes;
      if (minV != null && maxV != null && minV > maxV) {
        return "O número mínimo de votos não pode ser maior que o máximo.";
      }
      if (
        activeCriteria.addedFrom &&
        activeCriteria.addedTo &&
        activeCriteria.addedFrom > activeCriteria.addedTo
      ) {
        return "A data inicial na biblioteca não pode ser posterior à data final.";
      }
    }
    return null;
  }

  function goNext() {
    if (filtersSkipped && step === 3) {
      goTo(5);
      return;
    }
    goTo(step + 1);
  }

  function goTo(target: number) {
    if (editingCardId) {
      setEditingCardId(null);
    }
    let next = Math.min(wizardStepCount(draft.mode), Math.max(1, target));
    if (filtersSkipped && next === 4) {
      next = target >= step ? 5 : 3;
    }
    if (next > step) {
      for (let current = step; current < next; current += 1) {
        if (filtersSkipped && current === 4) {
          continue;
        }
        const message = validateStep(current);
        if (message) {
          setStepError(message);
          return;
        }
      }
    }
    setStepError(null);
    setEditorCardId(null);
    setStep(next);
  }

  async function save() {
    const message =
      validateStep(step) ??
      validateStep(1) ??
      validateStep(2) ??
      validateStep(3);
    if (message) {
      setStepError(message);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const pageIds = placementIds();
      const ready: ShelfConfig = {
        ...draft,
        name: draft.name.trim(),
        mode: (draft.mode === "recent" ||
        draft.mode === "continue" ||
        draft.mode === "favorites" ||
        draft.mode === "collection"
          ? draft.mode
          : "catalog") satisfies ShelfConfig["mode"],
        pageIds,
        collectionFormat:
          draft.mode === "collection"
            ? (draft.cards ?? []).some((card) => card.format === "circle")
              ? "circle"
              : "rectangle"
            : undefined,
        areas: pageIds.filter(isCatalogArea),
        mediaTypes:
          draft.mode === "collection"
            ? (["movie", "series"] as CatalogMediaType[])
            : isShortMode(draft.mode)
              ? (["movie", "series"] as CatalogMediaType[])
              : draft.mediaTypes,
        cards: (draft.cards ?? []).map((card) => {
          const criteria = criteriaFromCard(card);
          const mediaTypes: CatalogMediaType[] =
            card.mediaTypes?.length === 1
              ? card.mediaTypes
              : card.mediaTypes?.includes("series") && !card.mediaTypes?.includes("movie")
                ? ["series"]
                : ["movie"];
          return {
            ...card,
            name: card.name.trim() || "Coleção",
            format: card.format === "circle" ? "circle" : "rectangle",
            mediaTypes,
            imageUrl: card.imageUrl?.trim() ? card.imageUrl.trim() : null,
            criteria,
            optionalFilters: resolveOptionalFilters({
              criteria,
              optionalFilters: card.optionalFilters,
            }),
            genreIds: criteria.genreIds,
            companyIds: criteria.companyIds,
            watchProviderIds: criteria.watchProviderIds,
            matchAll: card.matchAll === true,
            autoShelves: card.autoShelves !== false,
          };
        }),
        source:
          draft.source === "tmdb" || draft.source === "both" ? draft.source : "local",
        libraryId: draft.id.startsWith("library:") ? draft.libraryId : null,
        criteria: appliedShelfCriteria({
          ...draft,
          criteria: {
            ...(hasTrakt ? emptyShelfCriteria({ localLibraryOnly: false }) : draft.criteria),
            // Pasta/biblioteca: só arquivos locais. Demais prateleiras: local + IPTV.
            localLibraryOnly: draft.id.startsWith("library:"),
          },
        }),
        optionalFilters: hasTrakt
          ? {
              genres: false,
              platforms: false,
              year: false,
              rating: false,
              votes: false,
              language: false,
              country: false,
              certification: false,
              people: false,
              collection: false,
              studios: false,
              awards: false,
            }
          : resolveOptionalFilters(draft),
        externalSource:
          hasTrakt && draft.externalSource?.provider === "trakt"
            ? {
                ...draft.externalSource,
                availableCount: preview.length,
              }
            : null,
        sort: hasTrakt ? draft.sort : draft.sort === "trakt" ? "popularity" : draft.sort,
      };
      const shelves = creating
        ? [...settings.shelves, ready]
        : settings.shelves.map((item) => (item.id === ready.id ? ready : item));
      await onPersist({ ...settings, shelves });
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Não foi possível salvar a prateleira.",
      );
    } finally {
      setSaving(false);
    }
  }

  function requestCancel() {
    if (dirty && !window.confirm("Descartar as alterações desta prateleira?")) {
      return;
    }
    onCancel();
  }

  const showFilters =
    ((step === 4 && !isShortMode(draft.mode) && !filtersSkipped) ||
      Boolean(editingCard));
  const previewBlock = (
    <aside
      className={`shelf-wizard-preview shelf-wizard-preview--stage${
        previewState === "loading" ? " is-updating" : ""
      }`}
      aria-live="polite"
    >
      <div className="shelf-wizard-preview-head">
        <h3>Prévia</h3>
        <p>
          {draft.mode === "continue"
            ? "Esta prateleira mostra o que você começou e ainda não terminou."
            : draft.mode === "favorites"
              ? "Esta prateleira mostra os favoritos salvos neste perfil."
              : draft.mode === "collection" && !editingCard
                ? "Os cards abaixo são a prévia da prateleira. Os filtros de cada um definem o que abre ao clicar."
                : previewState === "loading"
                  ? "Atualizando com os filtros atuais…"
                  : previewState === "error"
                    ? "Não foi possível atualizar a prévia agora."
                    : preview.length === 0
                      ? "Nenhum título da biblioteca corresponde aos filtros."
                      : preview.length >= draft.limit
                        ? `Amostra de ${preview.length} títulos, até o limite desta prateleira.`
                        : `${preview.length} título${preview.length === 1 ? "" : "s"} correspondem aos filtros.`}
        </p>
      </div>
      {previewState === "loading" && preview.length === 0 ? (
        <ShelfSkeleton
          orientation={
            draft.cardLayout.includes("horizontal") ? "horizontal" : "vertical"
          }
        />
      ) : (
        <Shelf
          id={`preview-${draft.id}`}
          title={
            editingCard
              ? editingCard.name.trim() || "Card"
              : draft.name.trim() || "Nova prateleira"
          }
          items={draft.mode === "collection" && !editingCard ? [] : preview}
          variant={draft.cardLayout}
          preview
          mode={draft.mode === "collection" && !editingCard ? "collection" : undefined}
          cards={draft.cards ?? []}
          collectionFormat={draft.collectionFormat}
          emptyMessage="Nenhum conteúdo encontrado com os filtros selecionados."
        />
      )}
    </aside>
  );

  return (
    <section className="settings-card shelf-wizard">
      <div className="shelf-wizard-chrome">
        <div className="shelf-wizard-toolbar">
          <button type="button" className="button button-secondary" onClick={requestCancel}>
            Cancelar
          </button>
          <p>
            {editingCard
              ? "Filtros deste card"
              : `${creating ? "Nova prateleira" : "Editar prateleira"} · etapa ${step} de ${stepCount}`}
          </p>
        </div>

        <div
          className="shelf-wizard-stepper"
          style={{ "--shelf-step-count": stepCount } as CSSProperties}
        >
          <div
            className="shelf-wizard-stepper-track"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={stepCount}
            aria-valuenow={step}
            aria-label={`Progresso da configuração: etapa ${step} de ${stepCount}`}
          >
            <span
              style={{
                width:
                  stepCount <= 1
                    ? "100%"
                    : `${((step - 1) / (stepCount - 1)) * 100}%`,
              }}
            />
          </div>
          <ol className="shelf-wizard-steps" aria-label="Etapas da configuração">
            {wizardSteps(draft.mode).map((item) => {
              const skipped = filtersSkipped && item.id === 4;
              const state = skipped
                ? "is-skipped"
                : item.id < step
                  ? "is-done"
                  : item.id === step
                    ? "is-current"
                    : "";
              return (
                <li key={item.id} className={state}>
                  <button
                    type="button"
                    onClick={() => goTo(item.id)}
                    title={
                      skipped
                        ? "Filtros ignorados: a lista do Trakt define o conteúdo"
                        : undefined
                    }
                  >
                    <span className="shelf-wizard-step-index">
                      {skipped ? "×" : item.id}
                    </span>
                    <span className="shelf-wizard-step-label">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {previewBlock}
      </div>

      <div className="shelf-wizard-scroll">
      <div className="shelf-wizard-form">
          {step === 1 ? (
            <div className="shelf-wizard-panel">
              <h2>Identidade</h2>
              <label className="form-field">
                <span className="label-with-tip">
                  Nome da prateleira
                  {draft.mode === "collection" ? (
                    <InfoTip text="Este nome identifica a prateleira nas configurações. Ele não aparece como título na navegação. Na interface, aparecem os cards das coleções." />
                  ) : null}
                </span>
                <input
                  value={draft.name}
                  onChange={(event) => {
                    const name = event.target.value;
                    patch({
                      name,
                      ...(draft.externalSource?.provider === "trakt"
                        ? {
                            externalSource: {
                              ...draft.externalSource,
                              nameEditedByUser: true,
                            },
                          }
                        : {}),
                    });
                  }}
                  placeholder={draft.mode === "collection" ? "Ex.: Coleções da Netflix" : "Ex.: Filmes de ação"}
                  required
                />
              </label>
              {draft.mode === "catalog" ? (
                <div className="form-field shelf-wizard-external">
                  <span className="label-with-tip">
                    Fonte externa
                    <InfoTip
                      label="Sobre: Fonte externa"
                      text={
                        <>
                          Use uma lista pública do{" "}
                          <a
                            href="https://trakt.tv/"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Trakt
                          </a>{" "}
                          como referência de títulos. A disponibilidade continua
                          vindo da Fonte do catálogo (biblioteca, IPTV e add-ons).
                          Smart lists de usuário exigem login no Trakt e não são
                          suportadas.
                        </>
                      }
                    />
                  </span>
                  <label className="shelf-wizard-check">
                    <input
                      type="checkbox"
                      checked={externalEnabled}
                      onChange={(event) => {
                        const on = event.target.checked;
                        setExternalEnabled(on);
                        setTraktMessage(null);
                        if (!on) {
                          patch({
                            externalSource: null,
                            sort:
                              draft.sort === "trakt" ? "popularity" : draft.sort,
                          });
                        }
                      }}
                    />
                    <span>Usar lista do Trakt</span>
                  </label>
                  {externalEnabled ? (
                    <div className="shelf-wizard-trakt-url">
                      <input
                        value={traktUrl}
                        onChange={(event) => setTraktUrl(event.target.value)}
                        onBlur={() => {
                          if (
                            traktUrl.trim() &&
                            traktUrl.trim() !== draft.externalSource?.listUrl
                          ) {
                            void importTraktList(traktUrl);
                          }
                        }}
                        placeholder="https://trakt.tv/users/…/lists/…"
                        disabled={traktBusy}
                      />
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={traktBusy || !traktUrl.trim()}
                        onClick={() => void importTraktList(traktUrl)}
                      >
                        {traktBusy ? "Lendo…" : "Importar"}
                      </button>
                    </div>
                  ) : null}
                  {traktMessage ? (
                    <p
                      className="settings-status"
                      data-state={
                        draft.externalSource ? "ok" : "error"
                      }
                    >
                      {traktMessage}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {draft.mode === "collection" ? (
                <PopupSelect
                  label="Onde exibir a prateleira"
                  multiple
                  value={placementIds()}
                  options={displayPages.map((page) => ({ id: page.id, label: page.label }))}
                  onChange={(pageIds) => patch(placeOn(pageIds))}
                />
              ) : null}
              <PopupSelect
                label="Tipo de prateleira"
                value={[shelfKind]}
                options={SHELF_KINDS.map((item) => ({ id: item.id, label: item.label }))}
                onChange={(kinds) => {
                  const next = kinds[0] as ShelfKind | undefined;
                  if (!next || next === shelfKind) {
                    return;
                  }
                  if (next === "catalog" || next === "recent") {
                    const untitled =
                      !draft.name.trim() || draft.name.trim() === "Nova prateleira";
                    patch({
                      mode: next,
                      // Catálogo segue as prateleiras da home (TMDB + reprodução).
                      // "Recentes" continua só na biblioteca.
                      source: next === "recent" ? "local" : "tmdb",
                      name: untitled && next === "recent" ? "Adicionados recentemente" : draft.name,
                    });
                    return;
                  }
                  patch({
                    mode: next,
                    mediaTypes: ["movie", "series"],
                    areas: draft.areas,
                    // Coleção personalizada: mesma descoberta da home por padrão.
                    source:
                      next === "collection"
                        ? "tmdb"
                        : next === "continue" || next === "favorites"
                          ? "local"
                          : draft.source,
                    pageIds: draft.pageIds ?? [],
                    cardLayout:
                      next === "continue" || next === "favorites" ? "horizontal" : draft.cardLayout,
                    cards: draft.cards ?? [],
                    name:
                      draft.name.trim() && draft.name.trim() !== "Nova prateleira"
                        ? draft.name
                        : next === "continue"
                          ? "Continuar assistindo"
                          : next === "favorites"
                            ? "Favoritos"
                            : "Coleções",
                  });
                }}
              />
              {draft.mode !== "collection" ? (
                <>
                  <PopupSelect
                    label="Tipo de conteúdo"
                    value={[contentLocked ? "both" : contentChoice]}
                    disabled={contentLocked}
                    options={[
                      { id: "movie", label: "Filmes" },
                      { id: "series", label: "Séries" },
                      { id: "both", label: "Filmes e séries" },
                    ]}
                    onChange={(types) => {
                      if (contentLocked) {
                        return;
                      }
                      if (types[0] === "both") {
                        patch({ mediaTypes: ["movie", "series"] });
                        return;
                      }
                      const next = (types[0] ?? "movie") as CatalogMediaType;
                      patch({
                        mediaTypes: [next],
                        criteria: {
                          ...draft.criteria,
                          collectionId: next === "series" ? null : draft.criteria.collectionId,
                        },
                      });
                    }}
                  />
                  {contentLocked ? (
                    <p>Filmes e séries fica obrigatório e bloqueado neste tipo de prateleira.</p>
                  ) : null}
                </>
              ) : (
                <label className="form-field">
                  <span className="label-with-tip">
                    Fonte do catálogo
                    {draft.source === "tmdb" || draft.source === "both" ? (
                      <InfoTip text="Os filtros de cada card (gênero, plataforma, estúdio, etc.) usam o catálogo selecionado. Com TMDB, entram títulos reproduzíveis na biblioteca, IPTV ou add-ons — como na home." />
                    ) : null}
                  </span>
                  <select
                    value={draft.source === "tmdb" || draft.source === "both" ? draft.source : "local"}
                    onChange={(event) =>
                      patch({
                        source: event.target.value as "local" | "tmdb" | "both",
                      })
                    }
                  >
                    <option value="tmdb">
                      Como na home — TMDB com biblioteca, IPTV e add-ons
                    </option>
                    <option value="both">
                      Priorizar biblioteca e completar com TMDB / add-ons
                    </option>
                    <option value="local">Só biblioteca / IPTV (já na sua coleção)</option>
                  </select>
                </label>
              )}
              {draft.mode === "continue" ||
              draft.mode === "favorites" ||
              draft.mode === "recent" ||
              draft.mode === "collection" ? (
                <p className="label-with-tip">
                  Como este tipo funciona
                  <InfoTip
                    text={
                      draft.mode === "continue"
                        ? "A prateleira reúne filmes e episódios que você começou e ainda não terminou. O card mostra a barra de progresso. Só valem os formatos horizontal e vertical."
                        : draft.mode === "favorites"
                          ? "Mostra os favoritos deste perfil que também estão na biblioteca."
                          : draft.mode === "recent"
                            ? "Os títulos que passam nos filtros aparecem sozinhos, do mais recente para o mais antigo, pela data em que entraram na biblioteca."
                            : "A prateleira reúne vários cards. Em cada card você escolhe tipo de conteúdo, aparência, imagem e filtros. A Fonte do catálogo fica na Identidade."
                    }
                  />
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 2 && draft.mode === "collection" && !editingCard ? (
            <div className="shelf-wizard-panel">
              <div className="collection-cards-head">
                <div>
                  <h2>Cards</h2>
                  <p>
                    Cada card é uma coleção. Em Editar card você define tipo de conteúdo, aparência,
                    imagem e filtros — com a Fonte do catálogo escolhida na Identidade.
                  </p>
                </div>
                <button type="button" className="button button-primary" onClick={addCard}>
                  Adicionar card
                </button>
              </div>
              {(draft.cards ?? []).length === 0 ? (
                <div className="collection-empty">
                  <p>Nenhum card ainda. Adicione um card e depois escolha a imagem e os filtros dele.</p>
                </div>
              ) : (
                <ul className="collection-grid">
                  {(draft.cards ?? []).map((card, index) => (
                    <li key={card.id} className="collection-card">
                      <CollectionCardFace imageUrl={card.imageUrl} format={card.format} />
                      <div className="collection-card-actions">
                        <button type="button" onClick={() => openCardEditor(card.id)}>
                          Editar
                        </button>
                        <button
                          type="button"
                          aria-pressed={cardHasFilters(card)}
                          onClick={() => openCardFilters(card.id)}
                        >
                          Filtros
                        </button>
                        <button type="button" onClick={() => removeCard(card)}>
                          Excluir
                        </button>
                      </div>
                      <span className="sr-only">Card {index + 1}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {step === 2 && draft.mode !== "collection" ? (
            <div className="shelf-wizard-panel">
              <h2>Modelo e quantidade</h2>
              <div className="layout-picker" role="radiogroup" aria-label="Modelo do card">
                {(draft.mode === "continue" || draft.mode === "favorites"
                  ? LAYOUTS.filter((item) => item.id === "vertical" || item.id === "horizontal")
                  : LAYOUTS
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={
                      draft.cardLayout === item.id
                        ? "layout-option is-selected"
                        : "layout-option"
                    }
                    role="radio"
                    aria-checked={draft.cardLayout === item.id}
                    onClick={() => patch({ cardLayout: item.id })}
                  >
                    <LayoutPreview layout={item.id} />
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                ))}
              </div>
              <label className="form-field">
                Quantidade máxima de cards
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.limit}
                  onChange={(event) => patch({ limit: Number(event.target.value) })}
                />
              </label>
              {draft.mode === "catalog" ? (
                <label className="form-field">
                  <span className="label-with-tip">
                    Fonte do catálogo
                    {draft.source === "tmdb" || draft.source === "both" ? (
                      <InfoTip text="Os filtros (gênero, ano, etc.) buscam no TMDB. Só entram títulos com reprodução na biblioteca, IPTV ou add-ons — a quantidade é o total final exibido." />
                    ) : null}
                  </span>
                  <select
                    value={draft.source === "tmdb" || draft.source === "both" ? draft.source : "local"}
                    onChange={(event) =>
                      patch({
                        source: event.target.value as "local" | "tmdb" | "both",
                      })
                    }
                  >
                    <option value="tmdb">
                      Como na home — TMDB com biblioteca, IPTV e add-ons
                    </option>
                    <option value="both">
                      Priorizar biblioteca e completar com TMDB / add-ons
                    </option>
                    <option value="local">Só biblioteca / IPTV (já na sua coleção)</option>
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}

          {step === 3 && isShortMode(draft.mode) && draft.mode !== "collection" ? (
            <div className="shelf-wizard-panel">
              <HeadingWithTip tip="As páginas vêm da navegação atual do Atomix.">
                Onde exibir
              </HeadingWithTip>
              <PopupSelect
                label="Onde exibir a prateleira"
                multiple
                value={placementIds()}
                options={displayPages.map((page) => ({ id: page.id, label: page.label }))}
                onChange={(pageIds) => patch(placeOn(pageIds))}
              />
            </div>
          ) : null}

          {step === 3 && !isShortMode(draft.mode) ? (
            <div className="shelf-wizard-panel">
              <HeadingWithTip tip="As páginas são as mesmas da barra de navegação.">
                {draft.mode === "recent" ? "Exibição" : "Ordenação e exibição"}
              </HeadingWithTip>
              {draft.mode === "recent" ? (
                <p className="label-with-tip">
                  Ordem automática
                  <InfoTip text="Entra primeiro o que foi identificado por último na biblioteca. Data de lançamento, de temporada e de alteração do arquivo não entram nessa conta." />
                </p>
              ) : (
                <label className="form-field">
                  Critério de ordenação
                  <select
                    value={draft.sort}
                    onChange={(event) =>
                      patch({ sort: event.target.value as ShelfSort })
                    }
                  >
                    {sortOptions(hasTrakt).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <PopupSelect
                label="Onde exibir a prateleira"
                multiple
                value={placementIds()}
                options={displayPages.map((page) => ({ id: page.id, label: page.label }))}
                onChange={(pageIds) => patch(placeOn(pageIds))}
              />
            </div>
          ) : null}

          {showFilters ? (
            <ShelfFilterPanel
              editingCard={editingCard}
              cardFace={
                editingCard ? (
                  <CollectionCardFace imageUrl={editingCard.imageUrl} format={editingCard.format} />
                ) : null
              }
              filters={filters}
              activeCriteria={activeCriteria}
              matchAll={editingCard ? editingCard.matchAll === true : draft.matchAll}
              facets={facets}
              facetStatus={facetStatus}
              genres={genres}
              genreQuery={genreQuery}
              setGenreQuery={setGenreQuery}
              providerQuery={providerQuery}
              setProviderQuery={setProviderQuery}
              languageQuery={languageQuery}
              setLanguageQuery={setLanguageQuery}
              personQuery={personQuery}
              setPersonQuery={setPersonQuery}
              studioQuery={studioQuery}
              setStudioQuery={setStudioQuery}
              collectionQuery={collectionQuery}
              setCollectionQuery={setCollectionQuery}
              visibleProviders={visibleProviders}
              visiblePeople={visiblePeople}
              visibleCompanies={visibleCompanies}
              visibleCollections={visibleCollections}
              brokenLogos={brokenLogos}
              setBrokenLogos={setBrokenLogos}
              brokenPortraits={brokenPortraits}
              setBrokenPortraits={setBrokenPortraits}
              patchCriteria={patchCriteria}
              patchFilter={patchFilter}
              patchMatchAll={patchMatchAll}
              catalogScope={
                (draft.mode === "catalog" || draft.mode === "collection") &&
                (draft.source === "tmdb" || draft.source === "both")
                  ? "catalog"
                  : "local"
              }
            />
          ) : null}

          {step === 5 ? (
            <div className="shelf-wizard-panel">
              <h2>Revisão</h2>
              <dl className="shelf-review">
                <div>
                  <dt>Nome</dt>
                  <dd>{draft.name.trim() || "Sem nome"}</dd>
                </div>
                <div>
                  <dt>Tipo de prateleira</dt>
                  <dd>
                    {SHELF_KINDS.find((item) => item.id === shelfKind)?.label ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Tipo de conteúdo</dt>
                  <dd>
                    {contentChoice === "both"
                      ? "Filmes e séries"
                      : contentChoice === "series"
                        ? "Séries"
                        : "Filmes"}
                  </dd>
                </div>
                {hasTrakt ? (
                  <>
                    <div>
                      <dt>Fonte externa</dt>
                      <dd>Trakt</dd>
                    </div>
                    <div>
                      <dt>Lista do Trakt</dt>
                      <dd>
                        {draft.externalSource?.listName || "—"}
                        {draft.externalSource?.itemCount != null
                          ? ` · ${draft.externalSource.itemCount} na lista`
                          : null}
                      </dd>
                    </div>
                  </>
                ) : null}
                <div>
                  <dt>Fonte do catálogo</dt>
                  <dd>{sourceLabel(draft.source)}</dd>
                </div>
                <div>
                  <dt>Disponíveis na prévia</dt>
                  <dd>
                    {previewState === "loading"
                      ? "Calculando…"
                      : `${preview.length} título${preview.length === 1 ? "" : "s"}`}
                  </dd>
                </div>
                <div>
                  <dt>Card</dt>
                  <dd>
                    {LAYOUTS.find((item) => item.id === draft.cardLayout)?.label} ·{" "}
                    até {draft.limit} títulos
                  </dd>
                </div>
                <div>
                  <dt>Ordenação</dt>
                  <dd>
                    {draft.mode === "recent"
                      ? "Adição na biblioteca, do mais recente para o mais antigo"
                      : sortOptions(hasTrakt).find((item) => item.id === draft.sort)
                          ?.label}
                  </dd>
                </div>
                <div>
                  <dt>Páginas</dt>
                  <dd>
                    {placementIds()
                      .map(
                        (pageId) =>
                          displayPages.find((page) => page.id === pageId)?.label ??
                          AREAS.find((area) => area.id === pageId)?.label,
                      )
                      .filter(Boolean)
                      .join(", ") || "Nenhuma"}
                  </dd>
                </div>
                <div>
                  <dt>Filtros</dt>
                  <dd>
                    {filtersSkipped
                      ? "Ignorados (conteúdo definido pela lista do Trakt)"
                      : summarizeFilters(draft, filters, genres)}
                  </dd>
                </div>
                <div>
                  <dt>Biblioteca</dt>
                  <dd>Todas as bibliotecas compatíveis</dd>
                </div>
              </dl>
            </div>
          ) : null}

          {stepError ? (
            <p className="settings-status" data-state="error">
              {stepError}
            </p>
          ) : null}
          {saveError ? (
            <p className="settings-status" data-state="error">
              {saveError}
            </p>
          ) : null}
        </div>
      </div>

      <div className="shelf-wizard-actions">
        <button
          type="button"
          className="button button-secondary"
          disabled={(step === 1 && !editingCard) || saving}
          onClick={() => {
            if (editingCard) {
              setEditingCardId(null);
              setStepError(null);
              return;
            }
            setEditorCardId(null);
            setStep((value) => Math.max(1, value - 1));
          }}
        >
          Voltar
        </button>
        {editingCard ? (
          <button type="button" className="button button-primary" onClick={closeCardFilters}>
            Concluir filtros
          </button>
        ) : step < stepCount ? (
          <button type="button" className="button button-primary" onClick={goNext}>
            Continuar
          </button>
        ) : (
          <button
            type="button"
            className="button button-primary"
            disabled={saving}
            onClick={() => void save()}
          >
            {saving
              ? "Salvando…"
              : creating
                ? "Criar prateleira"
                : "Salvar prateleira"}
          </button>
        )}
      </div>
      {editorCard && !editingCard ? (
        <div className="collection-editor-modal">
          <button
            type="button"
            className="collection-editor-backdrop"
            aria-label="Fechar edição do card"
            onClick={() => setEditorCardId(null)}
          />
          <section
            className="collection-editor-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="collection-card-editor-title"
          >
            <header className="collection-editor-head">
              <h2 id="collection-card-editor-title">Editar card</h2>
              <button type="button" className="button button-secondary" onClick={() => setEditorCardId(null)}>
                Concluir
              </button>
            </header>
            <div className="collection-editor-section">
              <h3>Tipo de conteúdo</h3>
              <PopupSelect
                label="Filme ou série"
                value={[
                  editorCard.mediaTypes.includes("series") &&
                  !editorCard.mediaTypes.includes("movie")
                    ? "series"
                    : "movie",
                ]}
                options={[
                  { id: "movie", label: "Filmes" },
                  { id: "series", label: "Séries" },
                ]}
                onChange={(types) => {
                  const next = (types[0] ?? "movie") as CatalogMediaType;
                  const criteria = criteriaFromCard(editorCard);
                  updateCard(editorCard.id, {
                    mediaTypes: [next],
                    criteria: {
                      ...criteria,
                      collectionId: next === "series" ? null : criteria.collectionId,
                    },
                  });
                }}
              />
            </div>
            <div className="collection-editor-section">
              <h3>Aparência</h3>
              <div className="collection-format-picker" role="group" aria-label="Formato do card">
                <button
                  type="button"
                  className={editorCard.format !== "circle" ? "is-selected" : ""}
                  aria-pressed={editorCard.format !== "circle"}
                  onClick={() => updateCard(editorCard.id, { format: "rectangle" })}
                >
                  <span className="collection-format-sample" aria-hidden="true" />
                  <strong>Retangular</strong>
                </button>
                <button
                  type="button"
                  className={editorCard.format === "circle" ? "is-selected" : ""}
                  aria-pressed={editorCard.format === "circle"}
                  onClick={() => updateCard(editorCard.id, { format: "circle" })}
                >
                  <span className="collection-format-sample is-circle" aria-hidden="true" />
                  <strong>Circular</strong>
                </button>
              </div>
            </div>
            <div className="collection-editor-section">
              <h3>Quantidade</h3>
              <label className="form-field">
                Máximo de títulos neste card
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draft.limit}
                  onChange={(event) => patch({ limit: Number(event.target.value) })}
                />
              </label>
              <p className="empty-note">Vale para todos os cards desta prateleira (1 a 100).</p>
            </div>
            <div className="collection-editor-section">
              <h3>Organização</h3>
              <ToggleSwitch
                checked={editorCard.autoShelves !== false}
                label="Organizar em prateleiras automáticas"
                description="Na página do card, monta várias linhas (destaque, nota, lançamentos e gêneros) a partir dos filtros. Desligado: uma lista só."
                onChange={(next) => updateCard(editorCard.id, { autoShelves: next })}
              />
            </div>
            <div className="collection-editor-image">
              <h3>Imagem</h3>
              <div className="collection-editor-image-stage">
                <CollectionCardFace imageUrl={editorCard.imageUrl} format={editorCard.format} />
                <div className="collection-editor-image-actions">
                  <button
                    type="button"
                    className="collection-editor-image-action"
                    aria-label="Enviar imagem ou GIF do computador"
                    title="Enviar arquivo"
                    disabled={uploadingCardId === editorCard.id}
                    onClick={() => cardImageFileRef.current?.click()}
                  >
                    <HugeiconsIcon icon={Upload01Icon} size={18} />
                  </button>
                  <button
                    type="button"
                    className={`collection-editor-image-action${showImageUrlField ? " is-active" : ""}`}
                    aria-label="Colar URL da imagem ou GIF"
                    aria-pressed={showImageUrlField}
                    title="Usar URL"
                    onClick={() => setShowImageUrlField((current) => !current)}
                  >
                    <HugeiconsIcon icon={PaperclipIcon} size={18} />
                  </button>
                </div>
                <input
                  ref={cardImageFileRef}
                  type="file"
                  className="sr-only"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  tabIndex={-1}
                  disabled={uploadingCardId === editorCard.id}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void uploadCardFile(editorCard.id, file);
                  }}
                />
              </div>
              {showImageUrlField ? (
                <label className="form-field">
                  URL da imagem ou GIF
                  <input
                    value={editorCard.imageUrl ?? ""}
                    placeholder="https://"
                    inputMode="url"
                    autoFocus
                    onChange={(event) =>
                      updateCard(editorCard.id, {
                        imageUrl: event.target.value.trim() ? event.target.value : null,
                      })
                    }
                  />
                </label>
              ) : null}
              {uploadingCardId === editorCard.id ? <p className="empty-note">Enviando imagem…</p> : null}
              {imageUrlProblem(editorCard.imageUrl) ? (
                <p className="settings-status" data-state="error">{imageUrlProblem(editorCard.imageUrl)}</p>
              ) : null}
              {cardImageError[editorCard.id] ? (
                <p className="settings-status" data-state="error">{cardImageError[editorCard.id]}</p>
              ) : null}
            </div>
            <div className="collection-editor-filters">
              <h3>Filtros</h3>
              <p>Os filtros deste card não alteram os outros cards da prateleira.</p>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => openCardFilters(editorCard.id)}
              >
                Filtros
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}

function LayoutPreview({ layout }: { layout: CardLayout }) {
  const ranked = layout.startsWith("top10");
  const wide = layout.includes("horizontal");
  return (
    <span className={`layout-mock${wide ? " is-wide" : ""}${ranked ? " is-ranked" : ""}`}>
      {ranked ? <em>1</em> : null}
      <i />
      <i />
    </span>
  );
}

function withCriteria(shelf: ShelfConfig): ShelfConfig {
  const next = { ...shelf, criteria: emptyShelfCriteria(shelf.criteria) };
  if (isShortMode(next.mode)) {
    return { ...next, mediaTypes: ["movie", "series"] };
  }
  return next;
}

function filterNamed(items: NamedId[], query: string) {
  const term = query.trim().toLocaleLowerCase("pt-BR");
  const matched = term
    ? items.filter((item) => item.name.toLocaleLowerCase("pt-BR").includes(term))
    : items;
  return term ? matched : matched.slice(0, 40);
}

function summarizeFilters(
  shelf: ShelfConfig,
  filters: ShelfOptionalFilters,
  genres: CatalogGenre[],
) {
  const parts: string[] = [];
  if (filters.genres && (shelf.criteria.excludeGenreIds?.length ?? 0) > 0) {
    parts.push(`${shelf.criteria.excludeGenreIds?.length} gêneros excluídos`);
  }
  if (filters.genres && shelf.criteria.genreIds.length) {
    parts.push(
      shelf.criteria.genreIds
        .map((id) => genres.find((genre) => genre.id === id)?.name ?? String(id))
        .join(", "),
    );
  }
  if (filters.platforms && shelf.criteria.watchProviderIds.length) {
    parts.push(`${shelf.criteria.watchProviderIds.length} plataformas`);
  }
  if (filters.libraryDate && (shelf.criteria.addedFrom || shelf.criteria.addedTo)) {
    parts.push(
      `na biblioteca ${shelf.criteria.addedFrom ?? "…"}–${shelf.criteria.addedTo ?? "…"}`,
    );
  }
  if (filters.language && (shelf.criteria.originalLanguages?.length ?? 0) > 0) {
    parts.push(`${shelf.criteria.originalLanguages?.length} idiomas`);
  }
  if (filters.year && (shelf.criteria.yearFrom || shelf.criteria.yearTo)) {
    parts.push(
      `${shelf.criteria.yearFrom ?? "…"}–${shelf.criteria.yearTo ?? "…"}`,
    );
  }
  if (filters.rating) {
    parts.push(
      `nota ${shelf.criteria.minRating ?? 0}–${shelf.criteria.maxRating ?? 10}`,
    );
  }
  if (filters.votes) {
    parts.push("filtro de votos");
  }
  if (filters.certification && (shelf.criteria.excludeCertifications?.length ?? 0) > 0) {
    parts.push(`${shelf.criteria.excludeCertifications?.length} classificações excluídas`);
  }
  if (filters.platforms && (shelf.criteria.excludeWatchProviderIds?.length ?? 0) > 0) {
    parts.push(`${shelf.criteria.excludeWatchProviderIds?.length} plataformas excluídas`);
  }
  if (filters.certification) {
    parts.push(
      (shelf.criteria.certifications ?? [])
        .concat(shelf.criteria.certification ? [shelf.criteria.certification] : [])
        .filter((item, index, list) => list.indexOf(item) === index)
        .join(", ") || "classificação",
    );
  }
  if (filters.people && shelf.criteria.personIds.length) {
    parts.push("pessoa selecionada");
  }
  if (filters.awards && (shelf.criteria.awardIds?.length ?? 0) > 0) {
    const mode =
      shelf.criteria.awardMatch === "won"
        ? "vencedores"
        : shelf.criteria.awardMatch === "nominated"
          ? "indicados"
          : "indicados e vencedores";
    parts.push(
      `${shelf.criteria.awardIds?.map((id) => awardLabel(id)).join(", ")} (${mode})`,
    );
  }
  if (filters.studios && shelf.criteria.companyIds.length) {
    parts.push(
      shelf.criteria.companyIds.length === 1
        ? "1 estúdio"
        : `${shelf.criteria.companyIds.length} estúdios`,
    );
  }
  if (filters.collection && shelf.criteria.collectionId) {
    parts.push("coleção já salva");
  }
  return parts.length ? parts.join(" · ") : "Nenhum filtro opcional";
}

export function newShelf(position: number): ShelfConfig {
  return {
    id: `shelf-${Date.now()}`,
    name: "",
    mode: "catalog",
    pageIds: [],
    cards: [],
    areas: [],
    mediaTypes: ["movie"],
    cardLayout: "vertical",
    sort: "popularity",
    limit: 10,
    matchAll: false,
    criteria: emptyShelfCriteria({ localLibraryOnly: false }),
    // Mesma regra das prateleiras da home: Discover TMDB + só títulos playable.
    source: "tmdb",
    imageSource: "local-then-tmdb",
    libraryId: null,
    ownPage: false,
    hidden: false,
    position,
    disabledAreas: [],
    areaPositions: {},
    optionalFilters: {
      genres: false,
      platforms: false,
      year: false,
      rating: false,
      votes: false,
      language: false,
      country: false,
      certification: false,
      people: false,
      collection: false,
      studios: false,
      awards: false,
    },
    externalSource: null,
  };
}
