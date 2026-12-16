export type AvatarUrlPreview = {
  request: number;
  src: string | null;
  error: string | null;
};

export const avatarUrlLoadError = "Não foi possível carregar a imagem deste endereço.";

export function beginAvatarUrlPreview(current: AvatarUrlPreview): AvatarUrlPreview {
  return {
    request: current.request + 1,
    src: null,
    error: null,
  };
}

export function settleAvatarUrlPreview(
  current: AvatarUrlPreview,
  result: { request: number; href: string; ok: boolean },
): AvatarUrlPreview | null {
  if (result.request !== current.request) {
    return null;
  }
  if (!result.ok) {
    return {
      request: current.request,
      src: null,
      error: avatarUrlLoadError,
    };
  }
  return {
    request: current.request,
    src: result.href,
    error: null,
  };
}
