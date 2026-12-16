import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaService } from '../prisma/prisma.service.js';
import { databaseReadsEnabled, noteDatabaseError } from '../common/database-gate.js';
import { withDeadline } from '../common/with-deadline.js';

export type StoredProfile = {
  id: string;
  accountId: string;
  name: string;
  avatarUrl: string | null;
  isPrimary: boolean;
  pinHash: string | null;
  pinEnabled: boolean;
  pinStamp: number;
  createdAt: string;
  updatedAt: string;
};

export type StoredAccount = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  profiles: StoredProfile[];
  role?: 'admin' | 'user' | 'member';
  status?: 'active' | 'pending' | 'rejected' | 'expired';
  requestedAt?: string | null;
};

type FilePayload = { accounts: StoredAccount[] };

@Injectable()
export class AuthStoreService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async listAccounts(): Promise<StoredAccount[]> {
    return this.serialize(async () => this.readAll());
  }

  async findByEmail(email: string): Promise<StoredAccount | null> {
    const normalized = email.trim().toLowerCase();
    return (await this.listAccounts()).find((item) => item.email === normalized) ?? null;
  }

  async findById(id: string): Promise<StoredAccount | null> {
    return (await this.listAccounts()).find((item) => item.id === id) ?? null;
  }

  async deleteAccount(id: string): Promise<boolean> {
    return this.serialize(async () => {
      const accounts = await this.readAll();
      const next = accounts.filter((item) => item.id !== id);
      if (next.length === accounts.length) {
        return false;
      }
      await this.writeAll(next);
      void this.removeDatabaseAccount(id);
      return true;
    });
  }

  async saveAccount(account: StoredAccount): Promise<StoredAccount> {
    return this.serialize(async () => {
      const accounts = await this.readAll();
      const index = accounts.findIndex((item) => item.id === account.id);
      if (index >= 0) {
        accounts[index] = account;
      } else {
        accounts.push(account);
      }
      await this.writeAll(accounts);
      return account;
    });
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private filePath() {
    const dir =
      this.configService.get<string>('ATOMIX_DATA_DIR')?.trim() ||
      path.join(process.cwd(), 'data');
    return path.join(dir, 'accounts.json');
  }

  private prismaAccounts() {
    return (
      this.prisma as unknown as {
        account?: {
          findMany: (args: unknown) => Promise<Array<Record<string, unknown>>>;
          findUnique: (args: unknown) => Promise<Record<string, unknown> | null>;
          upsert: (args: unknown) => Promise<Record<string, unknown>>;
        };
        profile?: {
          deleteMany: (args: unknown) => Promise<unknown>;
          createMany: (args: unknown) => Promise<unknown>;
        };
      }
    );
  }

  private async readAll(): Promise<StoredAccount[]> {
    const fromFile = await this.readFileAccounts();
    if (fromFile.length > 0 || !databaseReadsEnabled()) {
      return fromFile;
    }
    const fromDb = await this.readDatabase();
    if (fromDb && fromDb.length > 0) {
      return fromDb;
    }
    return fromFile;
  }

  private async readFileAccounts(): Promise<StoredAccount[]> {
    try {
      const raw = await readFile(this.filePath(), 'utf8');
      const parsed = JSON.parse(raw) as FilePayload;
      const accounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
      return accounts.map((account) => ({
        ...account,
        profiles: (account.profiles ?? []).map(normalizeProfile),
      }));
    } catch {
      return [];
    }
  }

  private async writeAll(accounts: StoredAccount[]): Promise<void> {
    await mkdir(path.dirname(this.filePath()), { recursive: true });
    await writeFile(
      this.filePath(),
      `${JSON.stringify({ accounts }, null, 2)}\n`,
      'utf8',
    );
    void this.writeDatabase(accounts);
  }

  private async readDatabase(): Promise<StoredAccount[] | null> {
    if (!databaseReadsEnabled()) {
      return null;
    }
    const client = this.prismaAccounts().account;
    if (!client) {
      return null;
    }
    try {
      const rows = await withDeadline(
        client.findMany({
          include: { profiles: true },
        }),
        800,
      );
      return rows.map(fromPrisma);
    } catch (error) {
      noteDatabaseError(error);
      return null;
    }
  }

  private async removeDatabaseAccount(id: string): Promise<void> {
    if (!databaseReadsEnabled()) {
      return;
    }
    const client = this.prismaAccounts().account as
      | { delete?: (args: unknown) => Promise<unknown> }
      | undefined;
    if (!client?.delete) {
      return;
    }
    try {
      await withDeadline(client.delete({ where: { id } }), 800);
    } catch (error) {
      noteDatabaseError(error);
    }
  }

  private async writeDatabase(accounts: StoredAccount[]): Promise<void> {
    if (!databaseReadsEnabled()) {
      return;
    }
    const client = this.prismaAccounts();
    if (!client.account || !client.profile) {
      return;
    }
    try {
      for (const account of accounts) {
        await withDeadline(
          client.account.upsert({
            where: { id: account.id },
            update: {
              name: account.name,
              email: account.email,
              passwordHash: account.passwordHash,
            },
            create: {
              id: account.id,
              name: account.name,
              email: account.email,
              passwordHash: account.passwordHash,
            },
          }),
          800,
        );
        await withDeadline(
          client.profile.deleteMany({ where: { accountId: account.id } }),
          800,
        );
        if (account.profiles.length > 0) {
          await withDeadline(
            client.profile.createMany({
              data: account.profiles.map((profile) => ({
                id: profile.id,
                accountId: account.id,
                name: profile.name,
                avatarUrl: profile.avatarUrl,
                isPrimary: profile.isPrimary,
              })),
            }),
            800,
          );
        }
      }
    } catch (error) {
      noteDatabaseError(error);
    }
  }
}

function normalizeProfile(profile: StoredProfile): StoredProfile {
  const stamp = Number(profile.pinStamp);
  return {
    ...profile,
    pinHash: typeof profile.pinHash === 'string' && profile.pinHash.startsWith('scrypt:')
      ? profile.pinHash
      : null,
    pinEnabled: profile.pinEnabled === true && typeof profile.pinHash === 'string',
    pinStamp: Number.isInteger(stamp) && stamp >= 0 ? stamp : 0,
  };
}

function isoDate(value: unknown) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === 'string' ? value : new Date().toISOString();
}

function fromPrisma(row: Record<string, unknown>): StoredAccount {
  const profiles = Array.isArray(row.profiles) ? row.profiles : [];
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    passwordHash: String(row.passwordHash),
    createdAt: isoDate(row.createdAt),
    updatedAt: isoDate(row.updatedAt),
    profiles: profiles.map((item) => {
      const profile = item as Record<string, unknown>;
      return {
        id: String(profile.id),
        accountId: String(profile.accountId ?? row.id),
        name: String(profile.name),
        avatarUrl:
          typeof profile.avatarUrl === 'string' ? profile.avatarUrl : null,
        isPrimary: Boolean(profile.isPrimary),
        pinHash: null,
        pinEnabled: false,
        pinStamp: 0,
        createdAt: isoDate(profile.createdAt),
        updatedAt: isoDate(profile.updatedAt),
      };
    }),
  };
}
