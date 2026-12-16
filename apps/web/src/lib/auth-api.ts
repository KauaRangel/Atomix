import { apiFetch } from "@/lib/http";
import type { AuthSession } from "@/lib/auth-session";
import { CatalogRequestError } from "@/lib/catalog";

async function readAuth(path: string, init?: RequestInit): Promise<AuthSession> {
  const response = await apiFetch(path, init);
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    throw new CatalogRequestError(
      messageFrom(payload, "Não foi possível autenticar."),
      response.status,
    );
  }
  return payload as AuthSession;
}

export async function registerAccount(body: {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}) {
  const response = await apiFetch("/auth/register", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as
    | (AuthSession & { status?: string; message?: string })
    | null;
  if (!response.ok) {
    throw new CatalogRequestError(
      messageFrom(payload, "Não foi possível criar a conta."),
      response.status,
    );
  }
  return payload as AuthSession & { status?: string; message?: string; expiresAt?: string | null };
}

export function loginAccount(email: string, password: string) {
  return readAuth("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchMe() {
  return readAuth("/auth/me");
}

export function selectProfile(profileId: string, pin?: string) {
  return readAuth("/auth/select-profile", {
    method: "POST",
    body: JSON.stringify({ profileId, ...(pin ? { pin } : {}) }),
  });
}

export function configureProfilePin(
  id: string,
  body: { enabled: boolean; pin?: string; currentPin?: string },
) {
  return apiFetch(`/auth/profiles/${id}/pin`, {
    method: "POST",
    body: JSON.stringify(body),
  }).then(async (response) => {
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new CatalogRequestError(
        messageFrom(payload, "Não foi possível atualizar o PIN."),
        response.status,
      );
    }
    return payload as AuthSession["profiles"][number];
  });
}

export function createProfile(body: { name: string; avatarUrl?: string | null }) {
  return apiFetch("/auth/profiles", {
    method: "POST",
    body: JSON.stringify(body),
  }).then(async (response) => {
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new CatalogRequestError(
        messageFrom(payload, "Não foi possível criar o perfil."),
        response.status,
      );
    }
    return payload as AuthSession["profiles"][number];
  });
}

export function updateProfile(
  id: string,
  body: { name: string; avatarUrl?: string | null },
) {
  return apiFetch(`/auth/profiles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  }).then(async (response) => {
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new CatalogRequestError(
        messageFrom(payload, "Não foi possível atualizar o perfil."),
        response.status,
      );
    }
    return payload as AuthSession["profiles"][number];
  });
}

export function deleteProfile(id: string) {
  return apiFetch(`/auth/profiles/${id}`, {
    method: "DELETE",
  }).then(async (response) => {
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new CatalogRequestError(
        messageFrom(payload, "Não foi possível excluir o perfil."),
        response.status,
      );
    }
    return payload as { ok?: boolean } | AuthSession["profiles"][number] | null;
  });
}

function messageFrom(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object" || !("message" in payload)) {
    return fallback;
  }
  const message = (payload as { message?: unknown }).message;
  if (Array.isArray(message)) {
    return message.map(String).join(" ");
  }
  return typeof message === "string" && message.trim() ? message : fallback;
}
