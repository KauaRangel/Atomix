export function accountById<T extends { id: string }>(
  items: readonly T[],
  id: string | null,
): T | null {
  if (!id) {
    return null;
  }
  return items.find((item) => item.id === id) ?? null;
}
