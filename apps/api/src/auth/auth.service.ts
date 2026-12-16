import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ProfileService } from '../experience/profile.service.js';
import { AuthStoreService, StoredAccount, StoredProfile } from './auth-store.service.js';
import { isFourDigitPin } from './pin.js';
import { hashPassword, verifyPassword } from './password.js';
import { accessMessage, accountAccess, reviewExpiresAt } from './account-access.js';
import { accountDeleteError, accountRole, roleChangeError, type ServerRole } from './roles.js';
import { signSession } from './session-token.js';

const MAX_PROFILES = 5;
const PIN_ATTEMPTS = 5;
const PIN_LOCK_MS = 30_000;

const pinAttempts = new Map<string, { count: number; lockedUntil: number }>();

@Injectable()
export class AuthService {
  constructor(
    private readonly store: AuthStoreService,
    private readonly config: ConfigService,
    @Inject(forwardRef(() => ProfileService))
    private readonly profiles: ProfileService,
  ) {}

  async register(input: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) {
    if (input.password !== input.confirmPassword) {
      throw new BadRequestException({
        status: 'error',
        message: 'A confirmação da senha não confere.',
      });
    }
    const email = input.email.trim().toLowerCase();
    if (await this.store.findByEmail(email)) {
      throw new ConflictException({
        status: 'error',
        message: 'Já existe uma conta com este e-mail.',
      });
    }
    const now = new Date().toISOString();
    const existing = await this.store.listAccounts();
    const accountId = randomUUID();
    const profile: StoredProfile = {
      id: randomUUID(),
      accountId,
      name: input.name.trim() || 'Perfil principal',
      avatarUrl: null,
      isPrimary: true,
      pinHash: null,
      pinEnabled: false,
      pinStamp: 0,
      createdAt: now,
      updatedAt: now,
    };
    const account: StoredAccount = {
      id: accountId,
      name: input.name.trim(),
      email,
      passwordHash: await hashPassword(input.password),
      createdAt: now,
      updatedAt: now,
      profiles: [profile],
      role: existing.length === 0 ? 'admin' : 'user',
      status: existing.length === 0 ? 'active' : 'pending',
      requestedAt: existing.length === 0 ? null : now,
    };
    await this.store.saveAccount(account);
    if (account.status === 'pending') {
      return {
        status: 'pending' as const,
        message: 'Solicitação enviada. Um administrador precisa aprová-la antes do acesso.',
        expiresAt: reviewExpiresAt(now),
      };
    }
    return this.sessionResponse(account, null);
  }

  async login(email: string, password: string) {
    const account = await this.store.findByEmail(email.trim().toLowerCase());
    if (!account || !(await verifyPassword(password, account.passwordHash))) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'E-mail ou senha inválidos.',
      });
    }
    const access = accountAccess(account);
    if (access === 'expired' && account.status === 'pending') {
      await this.store.saveAccount({ ...account, status: 'expired', updatedAt: new Date().toISOString() });
    }
    if (access !== 'active') {
      throw new ForbiddenException({
        status: 'error',
        code: access,
        message: accessMessage(access),
      });
    }
    await this.ensureAdminRole();
    const current = await this.store.findById(account.id);
    return this.sessionResponse(current ?? account, null);
  }

  async listRequests(accountId: string) {
    await this.assertAdmin(accountId);
    const accounts = await this.store.listAccounts();
    const rows = accounts
      .filter((account) => account.role !== 'admin')
      .map((account) => ({
        id: account.id,
        name: account.name,
        status: accountAccess(account),
        requestedAt: account.requestedAt ?? account.createdAt,
        expiresAt: reviewExpiresAt(account.requestedAt ?? account.createdAt),
      }));
    const count = (status: string) => rows.filter((row) => row.status === status).length;
    return {
      items: rows,
      counts: {
        pending: count('pending'),
        approved: count('active'),
        rejected: count('rejected'),
        expired: count('expired'),
      },
    };
  }

  async requireAdmin(accountId: string) {
    await this.assertAdmin(accountId);
  }

  async listUsers(accountId: string) {
    await this.assertAdmin(accountId);
    const accounts = await this.store.listAccounts();
    return {
      items: accounts
        .map((account) => this.publicUser(account))
        .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR')),
    };
  }

  async changeRole(actorId: string, targetId: string, role: ServerRole) {
    await this.assertAdmin(actorId);
    const accounts = await this.store.listAccounts();
    const target = accounts.find((account) => account.id === targetId);
    if (!target) {
      throw new NotFoundException({ status: 'error', message: 'Usuário não encontrado.' });
    }
    const adminIds = accounts
      .filter((account) => account.role === 'admin' && accountAccess(account) === 'active')
      .map((account) => account.id);
    const problem = roleChangeError({ actorId, targetId, nextRole: role, adminIds });
    if (problem) {
      throw new BadRequestException({ status: 'error', message: problem });
    }
    if (role === 'admin' && accountAccess(target) !== 'active') {
      throw new BadRequestException({
        status: 'error',
        message: 'Só uma conta ativa pode ser administrador.',
      });
    }
    const saved = await this.store.saveAccount({
      ...target,
      role,
      updatedAt: new Date().toISOString(),
    });
    return this.publicUser(saved);
  }

  async renameAccount(actorId: string, targetId: string, name: string) {
    await this.assertAdmin(actorId);
    const target = await this.store.findById(targetId);
    if (!target) {
      throw new NotFoundException({ status: 'error', message: 'Usuário não encontrado.' });
    }
    const trimmed = name.trim();
    if (!trimmed) {
      throw new BadRequestException({ status: 'error', message: 'Informe o nome da conta.' });
    }
    const saved = await this.store.saveAccount({
      ...target,
      name: trimmed,
      updatedAt: new Date().toISOString(),
    });
    return this.publicUser(saved);
  }

  async deleteUser(actorId: string, targetId: string) {
    await this.assertAdmin(actorId);
    const accounts = await this.store.listAccounts();
    const target = accounts.find((account) => account.id === targetId);
    if (!target) {
      throw new NotFoundException({ status: 'error', message: 'Usuário não encontrado.' });
    }
    const adminIds = accounts
      .filter((account) => account.role === 'admin' && accountAccess(account) === 'active')
      .map((account) => account.id);
    const problem = accountDeleteError({ actorId, targetId, adminIds });
    if (problem) {
      throw new BadRequestException({ status: 'error', message: problem });
    }
    const removed = await this.store.deleteAccount(targetId);
    if (!removed) {
      throw new NotFoundException({ status: 'error', message: 'Usuário não encontrado.' });
    }
    return { ok: true };
  }

  async addProfileFor(
    actorId: string,
    accountId: string,
    input: { name: string; avatarUrl?: string | null },
  ) {
    await this.assertAdmin(actorId);
    await this.requireListedAccount(accountId);
    return this.addProfile(accountId, input);
  }

  async updateProfileFor(
    actorId: string,
    accountId: string,
    profileId: string,
    input: { name: string; avatarUrl?: string | null },
  ) {
    await this.assertAdmin(actorId);
    await this.requireListedAccount(accountId);
    return this.updateProfile(accountId, profileId, input);
  }

  async removeProfileFor(actorId: string, accountId: string, profileId: string) {
    await this.assertAdmin(actorId);
    await this.requireListedAccount(accountId);
    return this.removeProfile(accountId, profileId);
  }

  private async requireListedAccount(accountId: string) {
    const account = await this.store.findById(accountId);
    if (!account) {
      throw new NotFoundException({ status: 'error', message: 'Usuário não encontrado.' });
    }
    return account;
  }

  async decideRequest(accountId: string, requestId: string, decision: 'approve' | 'reject') {
    await this.assertAdmin(accountId);
    const account = await this.store.findById(requestId);
    if (!account || account.role === 'admin') {
      throw new NotFoundException({ status: 'error', message: 'Solicitação não encontrada.' });
    }
    const access = accountAccess(account);
    if (access === 'expired') {
      await this.store.saveAccount({ ...account, status: 'expired', updatedAt: new Date().toISOString() });
      throw new BadRequestException({
        status: 'error',
        message: 'O prazo de 7 dias terminou. A solicitação não pode mais ser decidida.',
      });
    }
    await this.store.saveAccount({
      ...account,
      status: decision === 'approve' ? 'active' : 'rejected',
      updatedAt: new Date().toISOString(),
    });
    return { ok: true, status: decision === 'approve' ? 'active' : 'rejected' };
  }

  async selectProfile(accountId: string, profileId: string, pin?: string) {
    const account = await this.requireAccount(accountId);
    const profile = account.profiles.find((item) => item.id === profileId);
    if (!profile) {
      throw new BadRequestException({
        status: 'error',
        message: 'Perfil não encontrado nesta conta.',
      });
    }
    if (profile.pinEnabled) {
      this.assertPinOpen(profile.id);
      const matches = Boolean(profile.pinHash && pin && (await verifyPassword(pin, profile.pinHash)));
      if (!matches) {
        this.notePinFailure(profile.id);
        throw new UnauthorizedException({
          status: 'error',
          code: 'pin_invalid',
          message: 'PIN incorreto.',
        });
      }
      pinAttempts.delete(profile.id);
    }
    return this.sessionResponse(account, profile.id);
  }

  async configurePin(
    accountId: string,
    profileId: string,
    input: { enabled: boolean; pin?: string; currentPin?: string },
  ) {
    const account = await this.requireAccount(accountId);
    const profile = account.profiles.find((item) => item.id === profileId);
    if (!profile) {
      throw new BadRequestException({
        status: 'error',
        message: 'Perfil não encontrado nesta conta.',
      });
    }
    if (profile.pinHash) {
      const currentOk = Boolean(
        input.currentPin && (await verifyPassword(input.currentPin, profile.pinHash)),
      );
      if (!currentOk) {
        throw new UnauthorizedException({
          status: 'error',
          code: 'pin_invalid',
          message: 'O PIN atual não confere.',
        });
      }
    }
    if (input.enabled) {
      if (!isFourDigitPin(input.pin)) {
        throw new BadRequestException({
          status: 'error',
          message: 'O PIN precisa ter exatamente 4 números.',
        });
      }
      profile.pinHash = await hashPassword(input.pin);
      profile.pinEnabled = true;
    } else {
      profile.pinHash = null;
      profile.pinEnabled = false;
    }
    profile.pinStamp += 1;
    profile.updatedAt = new Date().toISOString();
    pinAttempts.delete(profile.id);
    await this.store.saveAccount(account);
    return this.publicProfile(profile);
  }

  async changePassword(
    accountId: string,
    input: { currentPassword: string; newPassword: string; confirmPassword: string },
  ) {
    const account = await this.requireAccount(accountId);
    if (input.newPassword !== input.confirmPassword) {
      throw new BadRequestException({
        status: 'error',
        message: 'A confirmação não é igual à nova senha.',
      });
    }
    if (input.newPassword.length < 8) {
      throw new BadRequestException({
        status: 'error',
        message: 'A nova senha precisa ter pelo menos 8 caracteres.',
      });
    }
    if (!(await verifyPassword(input.currentPassword, account.passwordHash))) {
      throw new BadRequestException({
        status: 'error',
        message: 'A senha atual está incorreta.',
      });
    }
    account.passwordHash = await hashPassword(input.newPassword);
    account.updatedAt = new Date().toISOString();
    await this.store.saveAccount(account);
    return { ok: true };
  }

  async me(accountId: string, profileId: string | null) {
    await this.ensureAdminRole();
    const account = await this.requireAccount(accountId);
    return this.sessionResponse(account, profileId, false);
  }

  async addProfile(
    accountId: string,
    input: { name: string; avatarUrl?: string | null },
  ) {
    const account = await this.requireAccount(accountId);
    if (account.profiles.length >= MAX_PROFILES) {
      throw new BadRequestException({
        status: 'error',
        message: 'Cada conta pode ter no máximo cinco perfis.',
      });
    }
    const now = new Date().toISOString();
    const profile: StoredProfile = {
      id: randomUUID(),
      accountId,
      name: input.name.trim(),
      avatarUrl: input.avatarUrl?.trim() || null,
      isPrimary: false,
      pinHash: null,
      pinEnabled: false,
      pinStamp: 0,
      createdAt: now,
      updatedAt: now,
    };
    account.profiles.push(profile);
    account.updatedAt = now;
    await this.store.saveAccount(account);
    return this.publicProfile(profile);
  }

  async updateProfile(
    accountId: string,
    profileId: string,
    input: { name: string; avatarUrl?: string | null },
  ) {
    const account = await this.requireAccount(accountId);
    const profile = account.profiles.find((item) => item.id === profileId);
    if (!profile) {
      throw new BadRequestException({
        status: 'error',
        message: 'Perfil não encontrado nesta conta.',
      });
    }
    profile.name = input.name.trim();
    if (input.avatarUrl !== undefined) {
      profile.avatarUrl = input.avatarUrl?.trim() || null;
    }
    profile.updatedAt = new Date().toISOString();
    await this.store.saveAccount(account);
    return this.publicProfile(profile);
  }

  async removeProfile(accountId: string, profileId: string) {
    const account = await this.requireAccount(accountId);
    const profile = account.profiles.find((item) => item.id === profileId);
    if (!profile) {
      throw new BadRequestException({
        status: 'error',
        message: 'Perfil não encontrado nesta conta.',
      });
    }
    if (profile.isPrimary) {
      throw new BadRequestException({
        status: 'error',
        message: 'O perfil principal não pode ser removido.',
      });
    }
    account.profiles = account.profiles.filter((item) => item.id !== profileId);
    await this.store.saveAccount(account);
    return { ok: true };
  }

  private async requireAccount(id: string) {
    const account = await this.store.findById(id);
    if (!account) {
      throw new UnauthorizedException({
        status: 'error',
        message: 'Sessão inválida.',
      });
    }
    return account;
  }

  private sessionResponse(
    account: StoredAccount,
    profileId: string | null,
    includeToken = true,
  ) {
    const payload = {
      account: {
        id: account.id,
        name: account.name,
        email: account.email,
        role: accountRole(account.role),
      },
      profiles: account.profiles.map((item) => this.publicProfile(item)),
      activeProfileId: profileId,
      maxProfiles: MAX_PROFILES,
    };
    if (!includeToken) {
      return payload;
    }
    return {
      ...payload,
      token: signSession(
        {
          sub: account.id,
          email: account.email,
          profileId,
          pinStamp: account.profiles.find((item) => item.id === profileId)?.pinStamp ?? 0,
        },
        this.secret(),
      ),
    };
  }

  private publicProfile(profile: StoredProfile) {
    return {
      id: profile.id,
      name: profile.name,
      avatarUrl:
        this.profiles.avatarUrlForProfile(profile.id) ?? profile.avatarUrl,
      isPrimary: profile.isPrimary,
      pinEnabled: profile.pinEnabled === true,
    };
  }

  private assertPinOpen(profileId: string) {
    const state = pinAttempts.get(profileId);
    if (state && state.lockedUntil > Date.now()) {
      throw new UnauthorizedException({
        status: 'error',
        code: 'pin_locked',
        message: 'Muitas tentativas. Espere um pouco e tente de novo.',
      });
    }
  }

  private notePinFailure(profileId: string) {
    const state = pinAttempts.get(profileId) ?? { count: 0, lockedUntil: 0 };
    const count = state.lockedUntil > Date.now() ? state.count : state.count + 1;
    pinAttempts.set(profileId, {
      count,
      lockedUntil: count >= PIN_ATTEMPTS ? Date.now() + PIN_LOCK_MS : 0,
    });
  }

  private async assertAdmin(accountId: string) {
    const accounts = await this.ensureAdminRole();
    const account = accounts.find((item) => item.id === accountId);
    if (!account || account.role !== 'admin' || accountAccess(account) !== 'active') {
      throw new ForbiddenException({
        status: 'error',
        message: 'Só um administrador pode fazer esta alteração.',
      });
    }
  }

  private async ensureAdminRole() {
    const accounts = await this.store.listAccounts();
    if (accounts.some((account) => account.role === 'admin')) {
      return accounts;
    }
    const oldest = [...accounts].sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0];
    if (!oldest) {
      return accounts;
    }
    const saved = await this.store.saveAccount({
      ...oldest,
      role: 'admin',
      updatedAt: new Date().toISOString(),
    });
    return accounts.map((account) => (account.id === saved.id ? saved : account));
  }

  private publicUser(account: StoredAccount) {
    const profiles = account.profiles.map((item) => this.publicProfile(item));
    const primary = profiles.find((item) => item.isPrimary) ?? profiles[0] ?? null;
    return {
      id: account.id,
      name: account.name,
      email: account.email,
      role: accountRole(account.role),
      status: accountAccess(account),
      avatarUrl: primary?.avatarUrl ?? null,
      profileCount: profiles.length,
      maxProfiles: MAX_PROFILES,
      profiles,
      createdAt: account.createdAt,
    };
  }

  private secret() {
    return (
      this.config.get<string>('JWT_SECRET')?.trim() ||
      this.config.get<string>('ATOMIX_JWT_SECRET')?.trim() ||
      'atomix-dev-jwt-secret'
    );
  }
}
