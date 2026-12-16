import { apiFetch } from "@/lib/http";

export type ListProviderId =
  | "trakt"
  | "mdblist"
  | "anilist"
  | "myanimelist"
  | "simkl"
  | "letterboxd";

export type DiscoverCategory =
  | "all"
  | "movies"
  | "series"
  | "animes"
  | "documentaries"
  | "franchises"
  | "genres"
  | "thematic";

export type ListProviderStatus = {
  id: ListProviderId;
  label: string;
  description: string;
  available: boolean;
  connected: boolean;
  unavailableReason: string | null;
  comingSoon: boolean;
  capabilities: {
    discoverPublic: boolean;
    userLists: boolean;
    oauth: boolean;
    sync: boolean;
  };
};

export type DiscoverListCard = {
  provider: ListProviderId;
  externalId: string;
  name: string;
  description: string | null;
  author: string | null;
  itemCount: number | null;
  movieCount?: number | null;
  seriesCount?: number | null;
  contentKind: string;
  coverUrl: string | null;
  posterUrls: string[];
  updatedAt: string | null;
  popularity: number | null;
  listUrl: string | null;
};

export type DiscoverListItem = {
  mediaType: "movie" | "series";
  tmdbId: number | null;
  title: string | null;
  year: number | null;
  rank: number | null;
  posterUrl: string | null;
};

export type DiscoverListDetail = {
  card: DiscoverListCard;
  items: DiscoverListItem[];
};

export type DiscoveryOverview = {
  providers: ListProviderStatus[];
  categories: Array<{ id: DiscoverCategory; label: string }>;
  ai: {
    available: boolean;
    label: string;
    message: string;
  };
  sections: {
    popular: DiscoverListCard[];
    recent: DiscoverListCard[];
    recommended: DiscoverListCard[];
  };
  message?: string;
};

export async function fetchDiscoveryOverview(): Promise<DiscoveryOverview> {
  const response = await apiFetch("/lists/discovery");
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(
      payload?.message || "Não foi possível carregar a descoberta de listas.",
    );
  }
  return (await response.json()) as DiscoveryOverview;
}

export async function searchDiscoveryLists(input: {
  query: string;
  provider?: ListProviderId | "all";
  category?: DiscoverCategory;
}): Promise<{ items: DiscoverListCard[]; query: string; total: number }> {
  const params = new URLSearchParams();
  params.set("q", input.query);
  if (input.provider && input.provider !== "all") {
    params.set("provider", input.provider);
  }
  if (input.category && input.category !== "all") {
    params.set("category", input.category);
  }
  const response = await apiFetch(`/lists/discovery/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error("Não foi possível pesquisar listas.");
  }
  return (await response.json()) as {
    items: DiscoverListCard[];
    query: string;
    total: number;
  };
}

export type DiscoveryBrowseResult = {
  items: DiscoverListCard[];
  page: number;
  pageCount: number;
  total: number | null;
};

export async function browseDiscoveryLists(input: {
  page: number;
  limit?: number;
  sort?: "popular" | "trending";
  provider?: ListProviderId | "all";
  signal?: AbortSignal;
}): Promise<DiscoveryBrowseResult> {
  const params = new URLSearchParams();
  params.set("page", String(Math.max(1, input.page)));
  params.set("limit", String(input.limit ?? 30));
  params.set("sort", input.sort === "trending" ? "trending" : "popular");
  if (input.provider && input.provider !== "all") {
    params.set("provider", input.provider);
  }
  const response = await apiFetch(
    `/lists/discovery/browse?${params.toString()}`,
    { signal: input.signal },
  );
  if (!response.ok) {
    throw new Error("Não foi possível carregar as listas.");
  }
  const payload = (await response.json()) as DiscoveryBrowseResult;
  return {
    items: Array.isArray(payload.items) ? payload.items : [],
    page: payload.page || input.page,
    pageCount: Math.max(1, payload.pageCount || 1),
    total: payload.total ?? null,
  };
}

export async function fetchDiscoveryListDetail(input: {
  provider: ListProviderId;
  externalId: string;
  signal?: AbortSignal;
}): Promise<DiscoverListDetail> {
  const params = new URLSearchParams();
  params.set("provider", input.provider);
  params.set("externalId", input.externalId);
  const response = await apiFetch(
    `/lists/discovery/detail?${params.toString()}`,
    { signal: input.signal },
  );
  const payload = (await response.json().catch(() => null)) as
    | (DiscoverListDetail & {
        itemsPreview?: DiscoverListItem[];
        message?: string;
      })
    | null;
  if (!response.ok || !payload) {
    throw new Error(
      payload?.message || "Não foi possível abrir os títulos desta lista.",
    );
  }
  const items = Array.isArray(payload.items)
    ? payload.items
    : Array.isArray(payload.itemsPreview)
      ? payload.itemsPreview
      : [];
  return {
    card: payload.card,
    items,
  };
}

export async function importDiscoveryList(input: {
  provider: ListProviderId;
  listUrl: string;
  displayName?: string;
  areas?: Array<"home" | "movies" | "series" | "animes">;
}): Promise<{ shelfId: string; name: string; itemCount: number }> {
  const response = await apiFetch("/lists/discovery/import", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => null)) as {
    shelfId?: string;
    name?: string;
    itemCount?: number;
    message?: string;
    code?: string;
  } | null;
  if (!response.ok) {
    throw new Error(
      payload?.message || "Não foi possível importar a lista para o Atomix.",
    );
  }
  return {
    shelfId: payload?.shelfId || "",
    name: payload?.name || "Prateleira",
    itemCount: payload?.itemCount ?? 0,
  };
}
