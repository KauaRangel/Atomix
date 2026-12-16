import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { AppStateService } from './app-state.service.js';
import {
  PARTY_DISCONNECT_MS,
  PARTY_MAX_MEMBERS,
  PartyPlayback,
  PartyStatus,
  expectedPosition,
  roomExpired,
} from './party-rules.js';

export type PartyContent = {
  itemId: string;
  type: 'movie' | 'series';
  title: string;
};

type StoredParty = {
  id: string;
  name: string;
  hostProfileId: string;
  hostAccountId: string;
  hostName: string;
  passwordHash: string | null;
  createdAt: number;
  closed: boolean;
  content: PartyContent | null;
  playback: PartyPlayback;
};

type Member = {
  profileId: string;
  accountId: string;
  name: string;
  avatarUrl: string | null;
  sockets: number;
  lastSeen: number;
  leaving?: ReturnType<typeof setTimeout>;
};

export type PartyView = {
  id: string;
  name: string;
  hostProfileId: string;
  hostName: string;
  hostAvatarUrl: string | null;
  content: PartyContent | null;
  playback: PartyPlayback & { position: number };
  members: Array<{ profileId: string; name: string; avatarUrl: string | null; host: boolean }>;
  memberCount: number;
  statusLabel: 'Aguardando' | 'Reproduzindo' | 'Pausado';
  youAreHost: boolean;
};

@Injectable()
export class PartyService {
  readonly events = new EventEmitter();
  private parties = new Map<string, StoredParty>();
  private members = new Map<string, Map<string, Member>>();
  private emptySince = new Map<string, number>();
  private ready: Promise<void>;

  constructor(private readonly appState: AppStateService) {
    this.events.setMaxListeners(50);
    this.ready = this.load();
    setInterval(() => this.sweep(), 15_000).unref?.();
  }

  async listRooms(): Promise<PartyView[]> {
    await this.ready;
    if (!(await this.featureEnabled())) {
      this.closeAll();
      return [];
    }
    this.sweep();
    return [...this.parties.values()]
      .filter((party) => !party.closed && party.passwordHash && this.memberCount(party.id) > 0)
      .map((party) => this.view(party, null));
  }

  async create(input: {
    accountId: string;
    profileId: string;
    name: string;
    password?: string | null;
    hostName: string;
    avatarUrl: string | null;
  }) {
    await this.ready;
    await this.requireEnabled();
    const name = input.name.trim();
    if (!name) {
      throw new BadRequestException({ status: 'error', message: 'Dê um nome para a sala.' });
    }
    const open = [...this.parties.values()].filter(
      (party) => !party.closed && party.hostProfileId === input.profileId,
    ).length;
    if (open >= 3) {
      throw new BadRequestException({
        status: 'error',
        message: 'Você já tem salas abertas demais. Encerre uma antes de criar outra.',
      });
    }
    const password = input.password?.trim() ?? '';
    if (!password) {
      throw new BadRequestException({
        status: 'error',
        message: 'Defina uma senha para a sala.',
      });
    }
    const party: StoredParty = {
      id: randomUUID(),
      name: name.slice(0, 60),
      hostProfileId: input.profileId,
      hostAccountId: input.accountId,
      hostName: input.hostName,
      passwordHash: await hashPassword(password),
      createdAt: Date.now(),
      closed: false,
      content: null,
      playback: { status: 'idle', position: 0, updatedAt: Date.now(), seq: 0 },
    };
    this.parties.set(party.id, party);
    this.members.set(party.id, new Map());
    this.joinMember(party, input);
    await this.persist();
    this.events.emit('rooms');
    this.events.emit('room', party.id);
    return this.view(party, input.profileId);
  }

  async join(input: {
    roomId: string;
    accountId: string;
    profileId: string;
    name: string;
    avatarUrl: string | null;
    password?: string | null;
  }) {
    await this.ready;
    await this.requireEnabled();
    const party = this.requireOpen(input.roomId);
    const password = input.password?.trim() ?? '';
    if (!password) {
      throw new ForbiddenException({ status: 'error', message: 'Informe a senha da sala.' });
    }
    if (!party.passwordHash || !(await verifyPassword(password, party.passwordHash))) {
      throw new ForbiddenException({ status: 'error', message: 'Senha da sala incorreta.' });
    }
    const members = this.members.get(party.id) ?? new Map();
    if (!members.has(input.profileId) && members.size >= PARTY_MAX_MEMBERS) {
      throw new BadRequestException({ status: 'error', message: 'Esta sala está cheia.' });
    }
    this.joinMember(party, input);
    this.events.emit('room', party.id);
    this.events.emit('rooms');
    return this.view(party, input.profileId);
  }

  async leave(roomId: string, profileId: string) {
    await this.ready;
    const party = this.parties.get(roomId);
    if (!party || party.closed) {
      return { ok: true };
    }
    if (party.hostProfileId === profileId) {
      this.close(party, 'O host encerrou a sala.');
      return { ok: true, closed: true };
    }
    this.removeMember(roomId, profileId);
    this.events.emit('room', roomId);
    this.events.emit('rooms');
    return { ok: true, closed: false };
  }

  async control(
    roomId: string,
    profileId: string,
    input: {
      status: PartyStatus;
      position: number;
      itemId?: string | null;
      title?: string | null;
      type?: 'movie' | 'series' | null;
    },
  ) {
    await this.ready;
    await this.requireEnabled();
    const party = this.requireOpen(roomId);
    if (party.hostProfileId !== profileId) {
      throw new ForbiddenException({
        status: 'error',
        message: 'Só quem criou a sala controla a reprodução.',
      });
    }
    if (input.itemId) {
      const same = party.content?.itemId === input.itemId;
      const nextTitle = input.title?.trim();
      party.content = {
        itemId: input.itemId,
        type: input.type === 'series' || input.type === 'movie'
          ? input.type
          : same
            ? party.content?.type ?? 'movie'
            : 'movie',
        title: nextTitle
          ? nextTitle.slice(0, 180)
          : same
            ? party.content?.title ?? 'Título'
            : 'Título',
      };
    }
    const position = Number.isFinite(input.position) ? Math.max(0, input.position) : 0;
    party.playback = {
      status: input.status,
      position,
      updatedAt: Date.now(),
      seq: party.playback.seq + 1,
    };
    await this.persist();
    this.events.emit('room', roomId);
    return this.view(party, profileId);
  }

  noteSocket(roomId: string, profileId: string, delta: number) {
    const member = this.members.get(roomId)?.get(profileId);
    if (!member) {
      return;
    }
    member.sockets = Math.max(0, member.sockets + delta);
    member.lastSeen = Date.now();
    if (member.leaving) {
      clearTimeout(member.leaving);
      member.leaving = undefined;
    }
    if (member.sockets === 0) {
      member.leaving = setTimeout(() => {
        void this.leave(roomId, profileId);
      }, PARTY_DISCONNECT_MS);
    }
  }

  viewById(roomId: string, profileId: string | null) {
    const party = this.requireOpen(roomId);
    const members = this.members.get(roomId);
    if (profileId && !members?.has(profileId)) {
      throw new ForbiddenException({ status: 'error', message: 'Entre na sala para ver o estado.' });
    }
    return this.view(party, profileId);
  }

  private joinMember(
    party: StoredParty,
    input: { accountId: string; profileId: string; name: string; avatarUrl: string | null },
  ) {
    const members = this.members.get(party.id) ?? new Map<string, Member>();
    const current = members.get(input.profileId);
    if (current?.leaving) {
      clearTimeout(current.leaving);
    }
    members.set(input.profileId, {
      profileId: input.profileId,
      accountId: input.accountId,
      name: input.name,
      avatarUrl: input.avatarUrl,
      sockets: current?.sockets ?? 0,
      lastSeen: Date.now(),
    });
    this.members.set(party.id, members);
    this.emptySince.delete(party.id);
  }

  private removeMember(roomId: string, profileId: string) {
    const members = this.members.get(roomId);
    const member = members?.get(profileId);
    if (member?.leaving) {
      clearTimeout(member.leaving);
    }
    members?.delete(profileId);
    if (!members || members.size === 0) {
      this.emptySince.set(roomId, Date.now());
    }
  }

  async isEnabled() {
    return true;
  }

  closeAll() {
    for (const party of this.parties.values()) {
      if (!party.closed) {
        this.close(party, 'Assistir em sincronia foi desativado.');
      }
    }
  }

  private async featureEnabled() {
    return this.isEnabled();
  }

  private async requireEnabled() {
    if (await this.featureEnabled()) {
      return;
    }
    this.closeAll();
    throw new ForbiddenException({
      status: 'error',
      message: 'Assistir em sincronia está desativado.',
    });
  }

  private close(party: StoredParty, _reason: string) {
    party.closed = true;
    for (const member of this.members.get(party.id)?.values() ?? []) {
      if (member.leaving) {
        clearTimeout(member.leaving);
      }
    }
    this.members.delete(party.id);
    this.emptySince.delete(party.id);
    this.events.emit('room', party.id);
    this.events.emit('rooms');
    void this.persist();
  }

  private sweep() {
    const now = Date.now();
    for (const party of this.parties.values()) {
      const count = this.memberCount(party.id);
      if (count === 0 && !this.emptySince.has(party.id) && !party.closed) {
        this.emptySince.set(party.id, now);
      }
      if (
        roomExpired({
          closed: party.closed,
          createdAt: party.createdAt,
          emptySince: this.emptySince.get(party.id) ?? null,
          now,
        })
      ) {
        if (!party.closed) {
          this.close(party, 'A sala expirou.');
        }
      }
    }
  }

  private memberCount(roomId: string) {
    return this.members.get(roomId)?.size ?? 0;
  }

  private requireOpen(roomId: string) {
    const party = this.parties.get(roomId);
    if (!party || party.closed) {
      throw new NotFoundException({ status: 'error', message: 'Esta sala não está mais disponível.' });
    }
    return party;
  }

  private view(party: StoredParty, profileId: string | null): PartyView {
    const members = [...(this.members.get(party.id)?.values() ?? [])];
    const playback = {
      ...party.playback,
      position: expectedPosition(party.playback),
    };
    const host = members.find((member) => member.profileId === party.hostProfileId);
    return {
      id: party.id,
      name: party.name,
      hostProfileId: party.hostProfileId,
      hostName: party.hostName,
      hostAvatarUrl: host?.avatarUrl ?? null,
      content: party.content,
      playback,
      members: members.map((member) => ({
        profileId: member.profileId,
        name: member.name,
        avatarUrl: member.avatarUrl,
        host: member.profileId === party.hostProfileId,
      })),
      memberCount: members.length,
      statusLabel:
        playback.status === 'playing'
          ? 'Reproduzindo'
          : playback.status === 'paused'
            ? 'Pausado'
            : 'Aguardando',
      youAreHost: profileId === party.hostProfileId,
    };
  }

  private filePath() {
    return path.join(this.appState.dataDir(), 'watch-parties.json');
  }

  private async load() {
    try {
      const raw = JSON.parse(await readFile(this.filePath(), 'utf8')) as { parties?: StoredParty[] };
      let dropped = false;
      for (const party of raw.parties ?? []) {
        if (party.closed) {
          continue;
        }
        if (!party.passwordHash) {
          dropped = true;
          continue;
        }
        this.parties.set(party.id, party);
        this.members.set(party.id, new Map());
        this.emptySince.set(party.id, Date.now());
      }
      if (dropped) {
        await this.persist();
      }
    } catch {
      this.parties = new Map();
    }
  }

  private async persist() {
    const parties = [...this.parties.values()].filter((party) => !party.closed).slice(-40);
    await mkdir(path.dirname(this.filePath()), { recursive: true });
    await writeFile(this.filePath(), `${JSON.stringify({ parties }, null, 2)}\n`, 'utf8');
  }
}
