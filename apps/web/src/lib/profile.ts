import { apiFetch } from "@/lib/http";

export type Profile = {
  avatarUrl: string | null;
};

export async function fetchProfile(): Promise<Profile> {
  const response = await apiFetch("/profile");
  if (response.status === 404) {
    return { avatarUrl: null };
  }
  if (!response.ok) {
    return { avatarUrl: null };
  }
  return (await response.json()) as Profile;
}

export async function uploadAvatar(file: Blob) {
  const body = new FormData();
  body.append("file", file, "avatar.jpg");
  const response = await apiFetch("/profile/avatar", {
    method: "POST",
    body,
  });
  return readProfileResponse(
    response,
    "Não foi possível enviar o arquivo do avatar.",
  );
}

export async function saveAvatarFromUrl(url: string) {
  const response = await apiFetch("/profile/avatar/url", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
  return readProfileResponse(
    response,
    "Não foi possível usar esta URL.",
  );
}

export async function clearAvatar() {
  const response = await apiFetch("/profile/avatar", { method: "DELETE" });
  return readProfileResponse(
    response,
    "Não foi possível restaurar o avatar padrão.",
  );
}

async function readProfileResponse(response: Response, fallback: string) {
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(
        "O servidor da API não reconheceu a rota de avatar. Reinicie o serviço da API na porta 3001.",
      );
    }
    throw new Error(apiErrorMessage(payload, fallback));
  }
  return payload as Profile;
}

function apiErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object" || !("message" in payload)) {
    return fallback;
  }
  const message = (payload as { message?: unknown }).message;
  if (Array.isArray(message)) {
    return message.map(String).join(" ");
  }
  if (typeof message === "string" && message.trim()) {
    return message;
  }
  return fallback;
}
