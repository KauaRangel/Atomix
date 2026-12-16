import { describe, expect, it } from 'vitest';
import { DiscoveryService } from './discovery.service.js';
import type { ListProvider } from './providers/list-provider.js';
import { ListProviderRegistry } from './providers/provider-registry.js';
import { StubListProvider } from './providers/stub.list-provider.js';

function registryWith(providers: ListProvider[]) {
  const registry = Object.create(ListProviderRegistry.prototype) as ListProviderRegistry;
  const map = new Map(providers.map((p) => [p.id, p]));
  registry.get = (id) => map.get(id) ?? null;
  registry.all = () => [...map.values()];
  return registry;
}

describe('DiscoveryService (etapa 0)', () => {
  it('lista providers e seções vazias no overview', async () => {
    const traktLike = new StubListProvider(
      'trakt',
      'Trakt',
      'teste',
      {
        discoverPublic: true,
        userLists: false,
        oauth: false,
        sync: true,
      },
    );
    // Stub marca comingSoon; forçamos status disponível via override leve
    const available: ListProvider = {
      id: 'trakt',
      label: 'Trakt',
      status: () => ({
        ...traktLike.status(),
        available: true,
        connected: true,
        comingSoon: false,
        unavailableReason: null,
      }),
    };
    const service = new DiscoveryService(registryWith([available]));
    const overview = await service.overview();
    expect(overview.providers).toHaveLength(1);
    expect(overview.categories[0]?.id).toBe('all');
    expect(overview.sections.popular).toEqual([]);
    expect(overview.ai.available).toBe(false);
  });

  it('search sem query devolve vazio', async () => {
    const service = new DiscoveryService(registryWith([]));
    const result = await service.search({ query: '  ' });
    expect(result.total).toBe(0);
    expect(result.items).toEqual([]);
  });
});
