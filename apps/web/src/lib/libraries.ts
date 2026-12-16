import { CatalogRequestError } from "@/lib/catalog";
import { apiFetch } from "@/lib/http";

export type LibraryKind = "movie" | "series" | "both";
export type LibraryStatus = "ready" | "scanning" | "error";

export type LibraryDisplayTarget =
  | "home"
  | "movies"
  | "series"
  | "own"
  | `section:${string}`;

export type MediaLibrary = {
  id: string;
  name: string;
  kind: LibraryKind;
  rootPath: string;
  displayTarget: LibraryDisplayTarget;
  displayTargets?: LibraryDisplayTarget[];
  slug: string;
  enabled: boolean;
  status: LibraryStatus;
  errorMessage: string | null;
  foundCount: number;
  matchedCount: number;
  pendingCount: number;
  lastScanAt: string | null;
  itemCount: number;
};

export type LibraryFolderEntry = {
  name: string;
  path: string;
  source?: "env" | "saved" | "drive";
};

export type LibraryFolderPage = {
  path: string;
  parent: string | null;
  locations: boolean;
  directories: LibraryFolderEntry[];
};

export type LibraryRootsPage = {
  directories: LibraryFolderEntry[];
  notice: string | null;
};

async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await apiFetch(path, init);
  const text = await response.text();
  const payload = (text ? JSON.parse(text) : null) as unknown;
  if (!response.ok) {
    throw new CatalogRequestError(
      messageFrom(payload, "Não foi possível concluir a operação da biblioteca."),
      response.status,
    );
  }
  return (payload ?? {}) as T;
}

export function listLibraries() {
  return requestJson<MediaLibrary[]>("/libraries");
}

export function listLibraryNav() {
  return requestJson<Array<{ id: string; name: string; slug: string; href: string }>>(
    "/libraries/nav",
  );
}

export function getLibraryBySlug(slug: string) {
  return requestJson<MediaLibrary>(`/libraries/slug/${encodeURIComponent(slug)}`);
}

export async function listLibraryRoots() {
  const payload = await requestJson<LibraryRootsPage | LibraryFolderEntry[]>(
    "/libraries/roots",
  );
  if (Array.isArray(payload)) {
    return { directories: payload, notice: null };
  }
  return payload;
}

export function authorizeLibraryRoot(dir: string) {
  return requestJson<LibraryRootsPage>("/libraries/roots", {
    method: "POST",
    body: JSON.stringify({ path: dir }),
  });
}

export function revokeLibraryRoot(dir: string) {
  return requestJson<LibraryRootsPage>(
    `/libraries/roots?path=${encodeURIComponent(dir)}`,
    { method: "DELETE" },
  );
}

export function listLibraryFolders(dir?: string) {
  const query = dir ? `?path=${encodeURIComponent(dir)}` : "";
  return requestJson<LibraryFolderPage>(`/libraries/folders${query}`);
}

export function createLibrary(
  body: {
    name: string;
    kind: LibraryKind;
    rootPath: string;
    displayTarget?: LibraryDisplayTarget;
    displayTargets: LibraryDisplayTarget[];
    enabled?: boolean;
  },
  signal?: AbortSignal,
) {
  return requestJson<MediaLibrary>("/libraries", {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
}

export function updateLibrary(
  id: string,
  body: {
    name?: string;
    rootPath?: string;
    displayTarget?: LibraryDisplayTarget;
    displayTargets?: LibraryDisplayTarget[];
    enabled?: boolean;
  },
  signal?: AbortSignal,
) {
  return requestJson<MediaLibrary>(`/libraries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
    signal,
  });
}

export function removeLibrary(id: string) {
  return requestJson<unknown>(`/libraries/${id}`, { method: "DELETE" });
}

export function scanLibrary(id: string, scope: "full" | "new" = "full") {
  const query = scope === "new" ? "?scope=new" : "";
  return requestJson<MediaLibrary>(`/libraries/${id}/scan${query}`, { method: "POST" });
}

function messageFrom(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object" || !("message" in payload)) {
    return fallback;
  }
  const message = payload.message;
  if (Array.isArray(message)) {
    return message.map(String).join(" ");
  }
  if (message && typeof message === "object" && "message" in message) {
    const nested = (message as { message?: unknown }).message;
    if (typeof nested === "string" && nested.trim()) {
      return nested;
    }
  }
  return typeof message === "string" && message.trim() ? message : fallback;
}
