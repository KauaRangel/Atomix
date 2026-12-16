import { authHeaders, sessionToken } from "@/lib/auth-session";
import { resolveApiBase, resolveMediaUrl, socketOrigin } from "@/lib/api-origin";
import { withMediaImageWidth, type MediaImageSize } from "@/lib/media-image";

export const apiBase = resolveApiBase(process.env.NEXT_PUBLIC_API_URL);

export function apiWsBase() {
  const page = typeof window === "undefined" ? null : window.location;
  return socketOrigin(apiBase, page);
}

export function profileAvatarSrc(
  profileId: string,
  avatarUrl?: string | null,
  size: MediaImageSize = "thumb",
) {
  if (avatarUrl) {
    return mediaSrc(avatarUrl, size);
  }
  const params = new URLSearchParams({ profile: profileId });
  return mediaSrc(`${apiBase}/media/profile/avatar?${params.toString()}`, size);
}

export function mediaSrc(
  url: string | null | undefined,
  size?: MediaImageSize,
) {
  if (!url) {
    return null;
  }
  try {
    const resolved = resolveMediaUrl(url, apiBase, sessionToken());
    return withMediaImageWidth(resolved, size, apiBase || "http://local.atomix");
  } catch {
    return url;
  }
}

export async function apiFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const tokenHeaders = authHeaders();
  for (const [key, value] of Object.entries(tokenHeaders)) {
    headers.set(key, value);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers,
  });
  if (response.status === 401 && typeof window !== "undefined") {
    const payload = (await response.clone().json().catch(() => null)) as { code?: string } | null;
    if (payload?.code === "pin_required") {
      window.dispatchEvent(new Event("atomix-pin-required"));
    }
  }
  return response;
}
