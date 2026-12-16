export type StreamingProvider = {
  id: number;
  name: string;
  logoPath: string | null;
};

type ProviderGroup = {
  flatrate?: RawProvider[];
  free?: RawProvider[];
  ads?: RawProvider[];
};

type RawProvider = {
  provider_id?: number;
  provider_name?: string;
  logo_path?: string | null;
};

export function streamingProviders(
  results: Record<string, ProviderGroup> | null | undefined,
  region = 'BR',
): StreamingProvider[] {
  const group = results?.[region];
  const rows = [...(group?.flatrate ?? []), ...(group?.free ?? []), ...(group?.ads ?? [])];
  const seen = new Set<number>();
  const providers: StreamingProvider[] = [];
  for (const row of rows) {
    const id = row.provider_id;
    const name = row.provider_name?.trim();
    if (typeof id !== 'number' || id <= 0 || !name || seen.has(id)) {
      continue;
    }
    seen.add(id);
    providers.push({ id, name, logoPath: row.logo_path?.trim() || null });
  }
  return providers;
}
