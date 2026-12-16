"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  ClockIcon,
  CloseIcon,
  FilmIcon,
  HeartIcon,
  ListPlusIcon,
  RowsViewIcon,
  SearchIcon,
  SortAzIcon,
  TraktMarkIcon,
  TrophyIcon,
  TvIcon,
} from "@/components/icons";
import { DiscoverListModal } from "@/components/discover-list-modal";
import { PageIntro } from "@/components/page-intro";
import {
  browseDiscoveryLists,
  fetchDiscoveryOverview,
  importDiscoveryList,
  searchDiscoveryLists,
  type DiscoverListCard,
  type DiscoveryOverview,
  type ListProviderId,
} from "@/lib/list-discovery";
import "./discover-lists.css";

type MosaicLayout = "empty" | "1" | "2" | "3" | "4" | "5";
type ContentFilter = "both" | "movies" | "series";
type SortMode = "position" | "updated" | "likes" | "title";

/** 5 fileiras × 5 cards — grade completa sem buraco na última linha. */
const BROWSE_PAGE_SIZE = 25;
/** Quantas páginas da fonte varrer ao filtrar Filmes/Séries. */
const FILTER_SCAN_LIMIT = 40;
const FILTER_FETCH_SIZE = 50;

function formatInteger(value: number) {
  return Math.round(value).toLocaleString("pt-BR");
}

function formatListDate(value: string) {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) {
    return null;
  }
  return new Date(at).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function providerLabel(id: ListProviderId) {
  switch (id) {
    case "trakt":
      return "Trakt";
    case "mdblist":
      return "MDBList";
    case "anilist":
      return "AniList";
    case "myanimelist":
      return "MyAnimeList";
    case "simkl":
      return "Simkl";
    case "letterboxd":
      return "Letterboxd";
    default:
      return id;
  }
}

function getListMosaic(item: DiscoverListCard): {
  layout: MosaicLayout;
  tiles: string[];
} {
  const posters = item.posterUrls.filter(Boolean).slice(0, 5);
  if (item.coverUrl && posters.length === 0) {
    return { layout: "1", tiles: [item.coverUrl] };
  }
  if (posters.length === 0) {
    return { layout: "empty", tiles: [] };
  }
  if (posters.length >= 5) {
    return { layout: "5", tiles: posters.slice(0, 5) };
  }
  return {
    layout: String(posters.length) as MosaicLayout,
    tiles: posters,
  };
}

function SectionSkeleton({ title }: { title: string }) {
  return (
    <section className="discover-section" aria-busy="true">
      <div className="section-heading">
        <h2>{title}</h2>
      </div>
      <div className="discover-skeleton-grid">
        {Array.from({ length: BROWSE_PAGE_SIZE }, (_, i) => (
          <div key={i} className="discover-skeleton-card" />
        ))}
      </div>
    </section>
  );
}

function ProviderMark({ provider }: { provider: ListProviderId }) {
  if (provider === "trakt") {
    return <TraktMarkIcon className="discover-list-source-badge__icon" />;
  }
  const letter = providerLabel(provider).charAt(0).toUpperCase();
  return <span className="discover-list-source-badge__letter">{letter}</span>;
}

function ListCard({
  item,
  busyId,
  onImport,
  onOpen,
}: {
  item: DiscoverListCard;
  busyId: string | null;
  onImport: (item: DiscoverListCard) => void;
  onOpen: (item: DiscoverListCard) => void;
}) {
  const key = `${item.provider}:${item.externalId}`;
  const busy = busyId === key;
  const mosaic = getListMosaic(item);
  const updated = item.updatedAt ? formatListDate(item.updatedAt) : null;
  const sourceName = providerLabel(item.provider);
  const author = item.author?.trim() || null;
  const subtitle =
    item.description?.trim() ||
    (author
      ? `Uma lista pública de ${author}. por ${author}`
      : `Uma lista pública de ${sourceName}.`);
  const movieCount = item.movieCount ?? null;
  const seriesCount = item.seriesCount ?? null;
  const hasSplitCounts =
    (movieCount != null && movieCount > 0) ||
    (seriesCount != null && seriesCount > 0);
  const fallbackCount =
    !hasSplitCounts && item.itemCount != null ? item.itemCount : null;
  const likes = item.popularity != null && item.popularity > 0 ? item.popularity : null;
  const mosaicCount =
    mosaic.layout === "empty" ? "empty" : String(mosaic.tiles.length);

  return (
    <article
      className="discover-list-card"
      role="button"
      tabIndex={0}
      aria-label={`Abrir lista ${item.name}`}
      onClick={() => onOpen(item)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(item);
        }
      }}
    >
      <div className="discover-list-hero">
        <div
          className="discover-list-mosaic discover-list-mosaic--fan"
          data-count={mosaicCount}
          aria-hidden="true"
        >
          {mosaic.layout === "empty" ? (
            <span className="discover-list-mosaic-fallback">{sourceName}</span>
          ) : (
            mosaic.tiles.map((url, index) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${url}-${index}`}
                className="discover-list-mosaic__tile"
                src={url}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ))
          )}
        </div>

        <span className="discover-list-source-badge">
          <ProviderMark provider={item.provider} />
          {sourceName}
        </span>
      </div>

      <div className="discover-list-body">
        <div className="discover-list-stats">
          <div className="discover-list-stats-left">
            {hasSplitCounts ? (
              <>
                {movieCount != null && movieCount > 0 ? (
                  <span className="discover-list-stat">
                    <FilmIcon />
                    {formatInteger(movieCount)} Filmes
                  </span>
                ) : null}
                {seriesCount != null && seriesCount > 0 ? (
                  <span className="discover-list-stat">
                    <TvIcon />
                    {formatInteger(seriesCount)} Séries
                  </span>
                ) : null}
              </>
            ) : fallbackCount != null ? (
              <span className="discover-list-stat">
                {item.contentKind === "series" || item.contentKind === "anime" ? (
                  <TvIcon />
                ) : (
                  <FilmIcon />
                )}
                {formatInteger(fallbackCount)}{" "}
                {item.contentKind === "series"
                  ? "Séries"
                  : item.contentKind === "anime"
                    ? "Animes"
                    : item.contentKind === "movie"
                      ? "Filmes"
                      : "títulos"}
              </span>
            ) : null}
          </div>
          {likes != null ? (
            <span className="discover-list-stat discover-list-stat--likes">
              <HeartIcon />
              {formatInteger(likes)} curtidas
            </span>
          ) : null}
        </div>

        <h3 className="discover-list-title">{item.name}</h3>
        <p className="discover-list-desc">{subtitle}</p>
      </div>

      <footer className="discover-list-footer">
        {updated ? (
          <time
            className="discover-list-date"
            dateTime={item.updatedAt ?? undefined}
          >
            <ClockIcon />
            Atualizado: {updated}
          </time>
        ) : null}
        <button
          type="button"
          className="button discover-list-add"
          disabled={busy || !item.listUrl}
          onClick={(event) => {
            event.stopPropagation();
            onImport(item);
          }}
        >
          <ListPlusIcon />
          {busy ? "Importando…" : "Adicionar"}
        </button>
      </footer>
    </article>
  );
}

function matchesContentFilter(item: DiscoverListCard, filter: ContentFilter) {
  if (filter === "both") {
    return true;
  }
  const movies = item.movieCount;
  const series = item.seriesCount;
  const hasCounts = movies != null || series != null;
  const movieTotal = movies ?? 0;
  const seriesTotal = series ?? 0;

  if (filter === "movies") {
    if (hasCounts) {
      // Lista só de filmes, ou com maioria de filmes.
      return movieTotal > 0 && movieTotal >= seriesTotal;
    }
    return item.contentKind === "movie";
  }

  if (hasCounts) {
    return seriesTotal > 0 && seriesTotal >= movieTotal;
  }
  return item.contentKind === "series" || item.contentKind === "anime";
}

function sortListsLocal(items: DiscoverListCard[], mode: SortMode) {
  if (mode !== "title" && mode !== "likes" && mode !== "updated") {
    return items;
  }
  const next = [...items];
  next.sort((a, b) => {
    if (mode === "likes") {
      return (b.popularity ?? -1) - (a.popularity ?? -1);
    }
    if (mode === "updated") {
      return Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? "");
    }
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });
  return next;
}

export function DiscoverListsPanel({
  embedded = false,
}: {
  embedded?: boolean;
} = {}) {
  const [data, setData] = useState<DiscoveryOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [enabledProviders, setEnabledProviders] = useState<Set<ListProviderId>>(
    () => new Set(),
  );
  const [contentFilter, setContentFilter] = useState<ContentFilter>("both");
  const [sortMode, setSortMode] = useState<SortMode>("likes");
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [browseItems, setBrowseItems] = useState<DiscoverListCard[]>([]);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [searchItems, setSearchItems] = useState<DiscoverListCard[] | null>(
    null,
  );
  const [searchBusy, setSearchBusy] = useState(false);
  const [importBusy, setImportBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [openList, setOpenList] = useState<DiscoverListCard | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const providersBootstrapped = useRef(false);
  const listsTopRef = useRef<HTMLElement | null>(null);
  const shouldScrollOnPage = useRef(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const overview = await fetchDiscoveryOverview();
      setData(overview);
      if (!providersBootstrapped.current) {
        const initial = overview.providers
          .filter((provider) => provider.available && !provider.comingSoon)
          .map((provider) => provider.id);
        setEnabledProviders(new Set(initial));
        providersBootstrapped.current = true;
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar a descoberta de listas.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const activeProviderParam = useMemo(() => {
    const enabled = [...enabledProviders];
    if (enabled.length === 1) {
      return enabled[0];
    }
    return "all" as const;
  }, [enabledProviders]);

  const browseSort =
    sortMode === "updated" ? ("trending" as const) : ("popular" as const);

  const runSearch = useCallback(
    async (value: string, providerFilter: ListProviderId | "all") => {
      const trimmed = value.trim();
      if (!trimmed) {
        setSearchItems(null);
        setSearchBusy(false);
        return;
      }
      setSearchBusy(true);
      try {
        const result = await searchDiscoveryLists({
          query: trimmed,
          provider: providerFilter,
        });
        setSearchItems(result.items);
        setPage(1);
      } catch (err) {
        setToast(
          err instanceof Error ? err.message : "Falha na pesquisa de listas.",
        );
        setSearchItems([]);
      } finally {
        setSearchBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }
    searchTimer.current = setTimeout(() => {
      void runSearch(query, activeProviderParam);
    }, 400);
    return () => {
      if (searchTimer.current) {
        clearTimeout(searchTimer.current);
      }
    };
  }, [query, activeProviderParam, runSearch]);

  useEffect(() => {
    if (query.trim()) {
      return;
    }
    const controller = new AbortController();
    setBrowseBusy(true);

    async function loadBrowse() {
      try {
        if (contentFilter === "both") {
          const result = await browseDiscoveryLists({
            page,
            limit: BROWSE_PAGE_SIZE,
            sort: browseSort,
            provider: activeProviderParam,
            signal: controller.signal,
          });
          if (controller.signal.aborted) {
            return;
          }
          setBrowseItems(result.items);
          setPageCount(Math.max(1, result.pageCount));
          if (result.page !== page && result.pageCount > 0) {
            setPage(Math.min(page, result.pageCount));
          }
          return;
        }

        // Filmes/Séries: varre páginas da fonte até encher a grade filtrada.
        const needed = page * BROWSE_PAGE_SIZE;
        const collected: DiscoverListCard[] = [];
        const seen = new Set<string>();
        let sourcePage = 1;
        let sourcePageCount = 1;

        while (
          collected.length < needed &&
          sourcePage <= sourcePageCount &&
          sourcePage <= FILTER_SCAN_LIMIT
        ) {
          const result = await browseDiscoveryLists({
            page: sourcePage,
            limit: FILTER_FETCH_SIZE,
            sort: browseSort,
            provider: activeProviderParam,
            signal: controller.signal,
          });
          if (controller.signal.aborted) {
            return;
          }
          sourcePageCount = Math.max(1, result.pageCount);
          for (const item of result.items) {
            const key = `${item.provider}:${item.externalId}`;
            if (seen.has(key)) {
              continue;
            }
            if (!matchesContentFilter(item, contentFilter)) {
              continue;
            }
            seen.add(key);
            collected.push(item);
          }
          if (result.items.length === 0) {
            break;
          }
          sourcePage += 1;
        }

        if (controller.signal.aborted) {
          return;
        }

        const start = (page - 1) * BROWSE_PAGE_SIZE;
        const pageItems = collected.slice(start, start + BROWSE_PAGE_SIZE);
        const scannedAll =
          sourcePage > sourcePageCount || sourcePage > FILTER_SCAN_LIMIT;
        const filledPage = pageItems.length >= BROWSE_PAGE_SIZE;
        const estimatedPages = Math.max(
          1,
          Math.ceil(collected.length / BROWSE_PAGE_SIZE),
        );
        const nextPageCount =
          !scannedAll && filledPage
            ? Math.max(estimatedPages, page + 1)
            : estimatedPages;

        setBrowseItems(pageItems);
        setPageCount(nextPageCount);
        if (pageItems.length === 0 && page > 1) {
          setPage(Math.max(1, nextPageCount));
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) {
          return;
        }
        setBrowseItems([]);
        setToast(
          err instanceof Error ? err.message : "Falha ao carregar as listas.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setBrowseBusy(false);
        }
      }
    }

    void loadBrowse();
    return () => controller.abort();
  }, [page, browseSort, activeProviderParam, query, contentFilter]);

  useEffect(() => {
    setPage(1);
  }, [sortMode, activeProviderParam, contentFilter]);

  function scrollListsToTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
    listsTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function goToPage(nextPage: number, maxPages: number) {
    const clamped = Math.min(Math.max(1, nextPage), Math.max(1, maxPages));
    shouldScrollOnPage.current = true;
    if (clamped === page) {
      scrollListsToTop();
      shouldScrollOnPage.current = false;
      return;
    }
    setPage(clamped);
  }

  function toggleProvider(id: ListProviderId, disabled: boolean) {
    if (disabled) {
      return;
    }
    setEnabledProviders((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        if (next.size <= 1) {
          return current;
        }
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  async function handleImport(item: DiscoverListCard) {
    if (!item.listUrl) {
      return;
    }
    const key = `${item.provider}:${item.externalId}`;
    setImportBusy(key);
    setToast(null);
    try {
      const result = await importDiscoveryList({
        provider: item.provider,
        listUrl: item.listUrl,
        displayName: item.name,
        areas: ["home"],
      });
      setToast(
        `“${result.name}” adicionada às prateleiras${
          result.itemCount ? ` (${result.itemCount} títulos)` : ""
        }.`,
      );
    } catch (err) {
      setToast(
        err instanceof Error
          ? err.message
          : "Não foi possível importar a lista.",
      );
    } finally {
      setImportBusy(null);
    }
  }

  const searching = query.trim().length > 0;

  const visibleLists = useMemo(() => {
    const source = searching ? (searchItems ?? []) : browseItems;
    const filtered = source.filter((item) => {
      if (enabledProviders.size > 0 && !enabledProviders.has(item.provider)) {
        return false;
      }
      // No browse filtrado, a API/cliente já entregou só o tipo pedido.
      if (!searching && contentFilter !== "both") {
        return true;
      }
      return matchesContentFilter(item, contentFilter);
    });
    if (searching) {
      return sortListsLocal(filtered, sortMode);
    }
    if (sortMode === "title") {
      return sortListsLocal(filtered, "title");
    }
    return filtered;
  }, [
    searching,
    searchItems,
    browseItems,
    enabledProviders,
    contentFilter,
    sortMode,
  ]);

  const searchPageCount = Math.max(
    1,
    Math.ceil(visibleLists.length / BROWSE_PAGE_SIZE) || 1,
  );
  const effectivePageCount = searching ? searchPageCount : pageCount;
  const effectivePage = searching
    ? Math.min(page, searchPageCount)
    : page;
  const pagedLists = searching
    ? visibleLists.slice(
        (effectivePage - 1) * BROWSE_PAGE_SIZE,
        effectivePage * BROWSE_PAGE_SIZE,
      )
    : visibleLists;

  useEffect(() => {
    if (!shouldScrollOnPage.current) {
      return;
    }
    if (browseBusy || searchBusy) {
      return;
    }
    shouldScrollOnPage.current = false;
    scrollListsToTop();
  }, [page, browseBusy, searchBusy, pagedLists]);

  return (
    <div
      className={`discover-page content-stack${
        embedded ? " discover-page--embedded" : ""
      }`}
    >
      {!embedded ? (
        <Link
          href="/configuracoes?secao=prateleiras"
          className="discover-back"
        >
          ← Voltar para prateleiras
        </Link>
      ) : null}

      <PageIntro
        title="Descobrir listas"
        description="Encontre coleções públicas em fontes externas e transforme-as em prateleiras do Atomix. O catálogo e as bibliotecas locais continuam como estão."
      />

      <div className="discover-toolbar">
        <div className="discover-search-panel">
          <div className="discover-search-field">
            <SearchIcon className="discover-search-field__icon" />
            <label className="sr-only" htmlFor="discover-lists-q">
              Pesquisar listas
            </label>
            <input
              id="discover-lists-q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Título, usuário, palavra-chave"
              autoComplete="off"
            />
          </div>

          {data ? (
            <div className="discover-source-row" role="list">
              {data.providers.map((provider) => {
                const disabled = provider.comingSoon || !provider.available;
                const selected = enabledProviders.has(provider.id);
                return (
                  <button
                    key={provider.id}
                    type="button"
                    role="listitem"
                    className={`discover-source-chip${
                      selected ? " is-selected" : ""
                    }${disabled ? " is-soon" : ""}`}
                    disabled={disabled}
                    aria-pressed={selected}
                    title={
                      provider.comingSoon
                        ? "Em breve"
                        : provider.unavailableReason ?? provider.description
                    }
                    onClick={() => toggleProvider(provider.id, disabled)}
                  >
                    <ProviderMark provider={provider.id} />
                    <span>{provider.label}</span>
                    {provider.comingSoon ? (
                      <em className="discover-source-chip__soon">Em breve</em>
                    ) : selected ? (
                      <CheckIcon className="discover-source-chip__mark" />
                    ) : (
                      <CloseIcon className="discover-source-chip__mark" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="discover-control-bar">
          <div className="discover-control-group">
            <p className="discover-control-label">Tipo de conteúdo</p>
            <div className="discover-control-buttons" role="group">
              <button
                type="button"
                className={`discover-control-btn${
                  contentFilter === "both" ? " is-selected" : ""
                }`}
                aria-pressed={contentFilter === "both"}
                onClick={() => setContentFilter("both")}
              >
                <RowsViewIcon />
                Ambos
              </button>
              <button
                type="button"
                className={`discover-control-btn${
                  contentFilter === "movies" ? " is-selected" : ""
                }`}
                aria-pressed={contentFilter === "movies"}
                onClick={() => setContentFilter("movies")}
              >
                <FilmIcon />
                Filmes
              </button>
              <button
                type="button"
                className={`discover-control-btn${
                  contentFilter === "series" ? " is-selected" : ""
                }`}
                aria-pressed={contentFilter === "series"}
                onClick={() => setContentFilter("series")}
              >
                <TvIcon />
                Séries
              </button>
            </div>
          </div>

          <div className="discover-control-group discover-control-group--sort">
            <p className="discover-control-label">ordenar por</p>
            <div className="discover-control-buttons" role="group">
              <button
                type="button"
                className={`discover-control-btn${
                  sortMode === "position" ? " is-selected" : ""
                }`}
                aria-pressed={sortMode === "position"}
                onClick={() => setSortMode("position")}
              >
                <TrophyIcon />
                Posição
              </button>
              <button
                type="button"
                className={`discover-control-btn${
                  sortMode === "updated" ? " is-selected" : ""
                }`}
                aria-pressed={sortMode === "updated"}
                onClick={() => setSortMode("updated")}
              >
                <ClockIcon />
                Atualizado
              </button>
              <button
                type="button"
                className={`discover-control-btn${
                  sortMode === "likes" ? " is-selected" : ""
                }`}
                aria-pressed={sortMode === "likes"}
                onClick={() => setSortMode("likes")}
              >
                <HeartIcon />
                Curtidas
              </button>
              <button
                type="button"
                className={`discover-control-btn${
                  sortMode === "title" ? " is-selected" : ""
                }`}
                aria-pressed={sortMode === "title"}
                onClick={() => setSortMode("title")}
              >
                <SortAzIcon />
                Título
              </button>
            </div>
          </div>
        </div>
      </div>

      {toast ? <p className="discover-toast">{toast}</p> : null}

      {loading && !data ? <SectionSkeleton title="Listas" /> : null}

      {error ? (
        <section className="placeholder-panel">
          <h2>Listas indisponíveis</h2>
          <p className="empty-note">{error}</p>
          <button
            type="button"
            className="button button-info"
            onClick={() => void load()}
          >
            Tentar novamente
          </button>
        </section>
      ) : null}

      {data ? (
        <>
          <section className="discover-section" ref={listsTopRef}>
            <div className="section-heading">
              <h2>{searching ? "Resultados da busca" : "Listas em destaque"}</h2>
            </div>

            {(searching ? searchBusy : browseBusy) ? (
              <p className="discover-empty-inline">
                {searching ? "Pesquisando listas…" : "Carregando listas…"}
              </p>
            ) : pagedLists.length === 0 ? (
              <section className="placeholder-panel">
                <h2>
                  {searching
                    ? `Nenhuma lista para “${query.trim()}”`
                    : "Nenhuma lista no momento"}
                </h2>
                <p className="empty-note">
                  {searching
                    ? "Tente outro termo ou mude a fonte. Listas privadas não entram nesta busca."
                    : "Confira se o Trakt está configurado (TRAKT_CLIENT_ID)."}
                </p>
              </section>
            ) : (
              <div className="discover-grid">
                {pagedLists.map((item) => (
                  <ListCard
                    key={`${item.provider}:${item.externalId}`}
                    item={item}
                    busyId={importBusy}
                    onImport={handleImport}
                    onOpen={setOpenList}
                  />
                ))}
              </div>
            )}

            {pagedLists.length > 0 || effectivePageCount > 1 ? (
              <nav className="discover-pagination" aria-label="Paginação de listas">
                <button
                  type="button"
                  className="discover-pagination-btn"
                  disabled={effectivePage <= 1 || browseBusy || searchBusy}
                  onClick={() => goToPage(effectivePage - 1, effectivePageCount)}
                >
                  ← Anterior
                </button>
                <p className="discover-pagination-status">
                  Página {effectivePage} de {effectivePageCount}
                </p>
                <button
                  type="button"
                  className="discover-pagination-btn"
                  disabled={
                    effectivePage >= effectivePageCount ||
                    browseBusy ||
                    searchBusy
                  }
                  onClick={() => goToPage(effectivePage + 1, effectivePageCount)}
                >
                  Próxima →
                </button>
              </nav>
            ) : null}
          </section>

          <section className="discover-ai-panel">
            <div className="section-heading">
              <h2>{data.ai.label}</h2>
            </div>
            <div className="placeholder-panel">
              <span className="discover-ai-badge">Em breve</span>
              <p className="empty-note">{data.ai.message}</p>
            </div>
          </section>
        </>
      ) : null}

      {openList ? (
        <DiscoverListModal
          list={openList}
          busyImport={
            importBusy === `${openList.provider}:${openList.externalId}`
          }
          onClose={() => setOpenList(null)}
          onImport={handleImport}
        />
      ) : null}
    </div>
  );
}
