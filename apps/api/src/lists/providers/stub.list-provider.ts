import type {
  ListProvider,
  ListProviderId,
  ListProviderStatus,
} from './list-provider.js';

/** Providers planejados, ainda sem integração (Etapa 0). */
export class StubListProvider implements ListProvider {
  constructor(
    readonly id: ListProviderId,
    readonly label: string,
    private readonly description: string,
    private readonly capabilities: ListProviderStatus['capabilities'],
  ) {}

  status(): ListProviderStatus {
    return {
      id: this.id,
      label: this.label,
      description: this.description,
      available: false,
      connected: false,
      unavailableReason: 'Integração ainda não disponível nesta versão.',
      comingSoon: true,
      capabilities: this.capabilities,
    };
  }
}

export function createPlannedProviders(): StubListProvider[] {
  return [
    new StubListProvider(
      'mdblist',
      'MDBList',
      'Listas e charts com IDs TMDB — próxima fonte após o Trakt.',
      {
        discoverPublic: true,
        userLists: true,
        oauth: true,
        sync: true,
      },
    ),
    new StubListProvider(
      'anilist',
      'AniList',
      'Listas e coleções de anime via GraphQL oficial.',
      {
        discoverPublic: true,
        userLists: true,
        oauth: true,
        sync: true,
      },
    ),
    new StubListProvider(
      'myanimelist',
      'MyAnimeList',
      'Listas do usuário MAL (descoberta comunitária limitada).',
      {
        discoverPublic: false,
        userLists: true,
        oauth: true,
        sync: true,
      },
    ),
    new StubListProvider(
      'simkl',
      'Simkl',
      'Listas customizadas (exige conta PRO/VIP na API).',
      {
        discoverPublic: false,
        userLists: true,
        oauth: true,
        sync: true,
      },
    ),
    new StubListProvider(
      'letterboxd',
      'Letterboxd',
      'API privada sob aprovação — aguardando acesso oficial.',
      {
        discoverPublic: true,
        userLists: true,
        oauth: true,
        sync: true,
      },
    ),
  ];
}
