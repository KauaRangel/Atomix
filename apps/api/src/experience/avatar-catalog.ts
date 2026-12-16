export function referenceFileName(sourceName: string, extension: string, hash: string) {
  const leaf = sourceName.split(/[\\/]/).pop() ?? '';
  const stem = sanitizeAvatarStem(leaf.replace(/\.[^.]+$/, ''));
  if (stem && stem !== 'avatar' && !/^[0-9a-f]{16,}$/.test(stem)) {
    return `${stem}${normalizeExtension(extension)}`;
  }
  return `avatar-${hash.slice(0, 8)}${normalizeExtension(extension)}`;
}

export function sanitizeAvatarStem(value: string) {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function normalizeExtension(extension: string) {
  const trimmed = extension.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  return trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
}

export function buildAvatarFileName(label: string, extension: string) {
  const stem = sanitizeAvatarStem(label);
  const ext = normalizeExtension(extension);
  if (!stem) {
    return null;
  }
  return `${stem}${ext}`;
}

export function existingAvatarId(
  items: ReadonlyArray<{ id: string; sha256?: string }>,
  hash: string,
): string | null {
  return items.find((item) => item.sha256 === hash)?.id ?? null;
}

export function avatarNameTaken(
  items: ReadonlyArray<{ id: string; name: string; fileName: string }>,
  fileName: string,
  exceptId?: string,
) {
  const target = fileName.toLowerCase();
  return items.some(
    (item) =>
      item.id !== exceptId &&
      (item.fileName.toLowerCase() === target || item.name.toLowerCase() === target),
  );
}
