import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ListProvider, ListProviderId } from './list-provider.js';
import { createPlannedProviders } from './stub.list-provider.js';
import { TraktListProvider } from './trakt.list-provider.js';

@Injectable()
export class ListProviderRegistry implements OnModuleInit {
  private readonly byId = new Map<ListProviderId, ListProvider>();

  constructor(private readonly trakt: TraktListProvider) {}

  onModuleInit() {
    this.register(this.trakt);
    for (const stub of createPlannedProviders()) {
      this.register(stub);
    }
  }

  register(provider: ListProvider) {
    this.byId.set(provider.id, provider);
  }

  get(id: ListProviderId) {
    return this.byId.get(id) ?? null;
  }

  all() {
    return [...this.byId.values()];
  }
}
