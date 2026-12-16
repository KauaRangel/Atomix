export function catalogLocalId(value: string) {
  let hash = 0;
  for (const char of value) {
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  }
  return hash === 0 ? -1 : -Math.abs(hash);
}
