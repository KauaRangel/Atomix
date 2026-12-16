import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ensureListsSchema } from './lists-ensure-schema.js';
import type {
  DiscoverCategory,
  DiscoverListCard,
  ListContentKind,
  ListProviderId,
} from './providers/list-provider.js';
import { ListProviderRegistry } from './providers/provider-registry.js';

const CATEGORIES: Array<{ id: DiscoverCategory; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'movies', label: 'Filmes' },
  { id: 'series', label: 'Séries' },
  { id: 'animes', label: 'Animes' },
  { id: 'documentaries', label: 'Documentários' },
  { id: 'franchises', label: 'Franquias' },
  { id: 'genres', label: 'Gêneros' },
  { id: 'thematic', label: 'Coleções temáticas' },
];

@Injectable()
export class DiscoveryService implements OnModuleInit {
  private readonly logger = new Logger(DiscoveryService.name);

  constructor(
    private readonly registry: ListProviderRegistry,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async onModuleInit() {
    if (!this.prisma) {
      return;
    }
    await ensureListsSchema(this.prisma, this.logger);
  }

  async overview() {
    const providers = await Promise.all(
      this.registry.all().map((provider) =>
        Promise.resolve(provider.status()),
      ),
    );

    // Seções leves: a grade principal usa /discovery/browse (paginado).
    return {
      providers,
      categories: CATEGORIES,
      ai: {
        available: false,
        label: 'Atomix IA',
        message:
          'Em breve: descreva a lista em linguagem natural e salve como prateleira.',
      },
      sections: {
        popular: [] as DiscoverListCard[],
        recent: [] as DiscoverListCard[],
        recommended: [] as DiscoverListCard[],
      },
    };
  }

  async browse(params: {
    page?: number;
    limit?: number;
    sort?: 'popular' | 'trending';
    provider?: ListProviderId;
  }) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(Math.max(params.limit ?? 30, 1), 100);
    const sort = params.sort === 'trending' ? 'trending' : 'popular';

    const target = params.provider
      ? [this.registry.get(params.provider)].filter(Boolean)
      : this.registry
          .all()
          .filter((provider) => typeof provider.browse === 'function');

    for (const provider of target) {
      if (!provider?.browse) {
        continue;
      }
      const status = await Promise.resolve(provider.status());
      if (!status.available || status.comingSoon) {
        continue;
      }
      try {
        return await provider.browse({ page, limit, sort });
      } catch {
        // Tenta a próxima fonte.
      }
    }

    return {
      items: [] as DiscoverListCard[],
      page,
      pageCount: 1,
      total: 0,
    };
  }

  async search(params: {
    query?: string;
    category?: DiscoverCategory;
    contentKind?: ListContentKind;
    provider?: ListProviderId;
    limit?: number;
  }) {
    const query = params.query?.trim() ?? '';
    if (!query) {
      return { items: [] as DiscoverListCard[], query, total: 0 };
    }

    const target = params.provider
      ? [this.registry.get(params.provider)].filter(Boolean)
      : this.registry.all();

    const collected: DiscoverListCard[] = [];
    const limit = Math.min(Math.max(params.limit ?? 24, 1), 50);

    for (const provider of target) {
      if (!provider?.search) {
        continue;
      }
      const status = await Promise.resolve(provider.status());
      if (!status.available || status.comingSoon) {
        continue;
      }
      try {
        const chunk = await provider.search({
          query,
          category: params.category,
          contentKind: params.contentKind,
          limit,
        });
        collected.push(...chunk);
      } catch {
        // Fonte isolada: falha não interrompe as demais.
      }
      if (collected.length >= limit) {
        break;
      }
    }

    const items = collected.slice(0, limit);
    return { items, query, total: items.length };
  }

  async getDetail(providerId: ListProviderId, externalId: string) {
    const id = externalId?.trim() ?? '';
    if (!id) {
      throw new NotFoundException({
        status: 'error',
        code: 'list_not_found',
        message: 'Informe o identificador da lista.',
      });
    }
    const provider = this.registry.get(providerId);
    if (!provider?.getDetail) {
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'provider_unavailable',
        message: 'Esta fonte ainda não abre o detalhe da lista.',
      });
    }
    const status = await Promise.resolve(provider.status());
    if (!status.available || status.comingSoon) {
      throw new ServiceUnavailableException({
        status: 'error',
        code: 'provider_unavailable',
        message: status.unavailableReason || 'Fonte indisponível.',
      });
    }
    const detail = await provider.getDetail(id);
    if (!detail) {
      throw new NotFoundException({
        status: 'error',
        code: 'list_not_found',
        message: 'Lista não encontrada nesta fonte.',
      });
    }
    return detail;
  }
}
