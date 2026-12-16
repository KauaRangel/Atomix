import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { noteDatabaseError } from '../common/database-gate.js';
import { PlaybackAvailabilityHub } from '../common/playback-availability-hub.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { addonCapabilities } from './stremio-manifest.js';
import { StremioProtocolClient } from './stremio-protocol.client.js';

export type AddonPublic = {
  id: string;
  manifestUrl: string;
  transportUrl: string;
  name: string;
  description: string;
  version: string | null;
  logo: string | null;
  types: string[];
  resources: string[];
  idPrefixes: string[];
  catalogs: unknown;
  behaviorHints: unknown;
  config: unknown;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  capabilities: ReturnType<typeof addonCapabilities>;
  createdAt: string;
  updatedAt: string;
};

@Injectable()
export class AddonStoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly protocol: StremioProtocolClient,
    private readonly availabilityHub: PlaybackAvailabilityHub,
  ) {}

  async list(): Promise<AddonPublic[]> {
    try {
      const rows = await this.prisma.stremioAddon.findMany({
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((row) => this.toPublic(row));
    } catch (error) {
      noteDatabaseError(error);
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível listar os addons. Verifique o banco de dados.',
      });
    }
  }

  async get(id: string): Promise<AddonPublic> {
    const row = await this.findOrThrow(id);
    return this.toPublic(row);
  }

  async listEnabled() {
    try {
      return await this.prisma.stremioAddon.findMany({
        where: { enabled: true },
        orderBy: { createdAt: 'asc' },
      });
    } catch (error) {
      noteDatabaseError(error);
      return [];
    }
  }

  async install(rawUrl: string): Promise<AddonPublic> {
    let fetched: Awaited<ReturnType<StremioProtocolClient['fetchManifest']>>;
    try {
      fetched = await this.protocol.fetchManifest(rawUrl);
    } catch (error) {
      throw new BadRequestException({
        status: 'error',
        message: this.installErrorMessage(error),
      });
    }
    const { transportUrl, manifestUrl, manifest } = fetched;
    const caps = addonCapabilities(manifest);
    try {
      const existing = await this.prisma.stremioAddon.findUnique({
        where: { transportUrl },
      });
      if (existing) {
        const updated = await this.prisma.stremioAddon.update({
          where: { id: existing.id },
          data: this.manifestFields(manifestUrl, transportUrl, manifest, null),
        });
        this.availabilityHub.invalidate();
        return this.toPublic(updated);
      }
      const created = await this.prisma.stremioAddon.create({
        data: {
          ...this.manifestFields(manifestUrl, transportUrl, manifest, null),
          enabled: true,
        },
      });
      this.availabilityHub.invalidate();
      return this.toPublic(created);
    } catch (error) {
      noteDatabaseError(error);
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível salvar o addon no banco de dados.',
      });
    }
  }

  async refresh(id: string): Promise<AddonPublic> {
    const row = await this.findOrThrow(id);
    try {
      const fetched = await this.protocol.fetchManifest(row.transportUrl);
      const updated = await this.prisma.stremioAddon.update({
        where: { id },
        data: this.manifestFields(
          fetched.manifestUrl,
          fetched.transportUrl,
          fetched.manifest,
          null,
        ),
      });
      this.availabilityHub.invalidate();
      return this.toPublic(updated);
    } catch (error) {
      const message = this.installErrorMessage(error);
      const updated = await this.prisma.stremioAddon.update({
        where: { id },
        data: {
          lastCheckedAt: new Date(),
          lastError: message,
        },
      });
      return this.toPublic(updated);
    }
  }

  async setEnabled(id: string, enabled: boolean): Promise<AddonPublic> {
    await this.findOrThrow(id);
    const updated = await this.prisma.stremioAddon.update({
      where: { id },
      data: { enabled },
    });
    this.availabilityHub.invalidate();
    return this.toPublic(updated);
  }

  async remove(id: string) {
    await this.findOrThrow(id);
    await this.prisma.stremioAddon.delete({ where: { id } });
    this.availabilityHub.invalidate();
    return { status: 'ok' as const };
  }

  async preview(rawUrl: string) {
    try {
      const fetched = await this.protocol.fetchManifest(rawUrl);
      const caps = addonCapabilities(fetched.manifest);
      return {
        transportUrl: fetched.transportUrl,
        manifestUrl: fetched.manifestUrl,
        name: fetched.manifest.name,
        description: fetched.manifest.description ?? '',
        version: fetched.manifest.version ?? null,
        logo: fetched.manifest.logo ?? null,
        types: fetched.manifest.types,
        resources: caps.resources,
        capabilities: caps,
      };
    } catch (error) {
      throw new BadRequestException({
        status: 'error',
        message: this.installErrorMessage(error),
      });
    }
  }

  private async findOrThrow(id: string) {
    try {
      const row = await this.prisma.stremioAddon.findUnique({ where: { id } });
      if (!row) {
        throw new NotFoundException({
          status: 'error',
          message: 'Addon não encontrado.',
        });
      }
      return row;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      noteDatabaseError(error);
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível acessar os addons no banco de dados.',
      });
    }
  }

  private manifestFields(
    manifestUrl: string,
    transportUrl: string,
    manifest: Awaited<ReturnType<StremioProtocolClient['fetchManifest']>>['manifest'],
    lastError: string | null,
  ) {
    return {
      manifestUrl,
      transportUrl,
      name: manifest.name,
      description: manifest.description ?? '',
      version: manifest.version ?? null,
      logo: manifest.logo ?? null,
      types: manifest.types as Prisma.InputJsonValue,
      resources: manifest.resources as Prisma.InputJsonValue,
      idPrefixes: (manifest.idPrefixes ?? []) as Prisma.InputJsonValue,
      catalogs: (manifest.catalogs ?? []) as Prisma.InputJsonValue,
      behaviorHints: (manifest.behaviorHints ?? {}) as Prisma.InputJsonValue,
      config: (manifest.config ?? []) as Prisma.InputJsonValue,
      lastCheckedAt: new Date(),
      lastError,
    };
  }

  private toPublic(row: {
    id: string;
    manifestUrl: string;
    transportUrl: string;
    name: string;
    description: string;
    version: string | null;
    logo: string | null;
    types: unknown;
    resources: unknown;
    idPrefixes: unknown;
    catalogs: unknown;
    behaviorHints: unknown;
    config: unknown;
    enabled: boolean;
    lastCheckedAt: Date | null;
    lastError: string | null;
    createdAt: Date;
    updatedAt: Date;
  }): AddonPublic {
    const types = Array.isArray(row.types)
      ? row.types.filter((item): item is string => typeof item === 'string')
      : [];
    const resources = Array.isArray(row.resources) ? row.resources : [];
    const idPrefixes = Array.isArray(row.idPrefixes)
      ? row.idPrefixes.filter((item): item is string => typeof item === 'string')
      : [];
    const manifest = {
      id: row.id,
      name: row.name,
      description: row.description,
      version: row.version ?? undefined,
      logo: row.logo ?? undefined,
      types,
      resources: resources as never,
      idPrefixes,
    };
    const caps = addonCapabilities(manifest);
    return {
      id: row.id,
      manifestUrl: row.manifestUrl,
      transportUrl: row.transportUrl,
      name: row.name,
      description: row.description,
      version: row.version,
      logo: row.logo,
      types,
      resources: caps.resources,
      idPrefixes,
      catalogs: row.catalogs,
      behaviorHints: row.behaviorHints,
      config: row.config,
      enabled: row.enabled,
      lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
      lastError: row.lastError,
      capabilities: caps,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private installErrorMessage(error: unknown) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'protocolo' || code === 'host' || code === 'rede' || code === 'credencial') {
      return 'Este endereço não pode ser usado por segurança.';
    }
    if (code === 'url_invalida' || code === 'url_vazia') {
      return 'Informe uma URL válida do addon (HTTP ou HTTPS).';
    }
    if (code === 'manifesto_invalido' || code === 'manifesto_incompleto' || code === 'sem_recursos') {
      return 'O manifesto do addon é inválido ou incompleto.';
    }
    if (code.startsWith('http_')) {
      return 'O addon não respondeu corretamente ao pedido do manifesto.';
    }
    if (code === 'resposta_grande') {
      return 'A resposta do addon é grande demais.';
    }
    return 'Não foi possível validar o addon neste endereço.';
  }
}
