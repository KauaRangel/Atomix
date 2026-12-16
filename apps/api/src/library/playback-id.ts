export function playbackItemId(
  requestPath: string,
  param?: string,
  queryItem?: string | string[],
) {
  const fromQuery = Array.isArray(queryItem) ? queryItem[0] : queryItem;
  if (fromQuery?.trim()) {
    return decodeSafe(fromQuery.trim());
  }
  const pathOnly = (requestPath.split('?')[0] ?? '').replace(/\\/g, '/');
  const marker = '/playback/';
  const index = pathOnly.indexOf(marker);
  if (index >= 0) {
    return decodeSafe(pathOnly.slice(index + marker.length));
  }
  if (param?.trim()) {
    return decodeSafe(param.trim());
  }
  return '';
}

function decodeSafe(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
