import {
  BadRequestException,
  Injectable,
  OnModuleInit,
} from '@nestjs/common';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { copyFile, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { currentProfileId } from '../auth/request-context.js';
import {
  avatarNameTaken,
  buildAvatarFileName,
  existingAvatarId,
  referenceFileName,
} from './avatar-catalog.js';
import { publicApiBase } from '../http/public-base.js';
import { AppStateService } from './app-state.service.js';

const MAX_BYTES = 2 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const CATALOG_LIMIT = 80;
const ALLOWED = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

@Injectable()
export class ProfileService implements OnModuleInit {
  constructor(private readonly appState: AppStateService) {}

  async onModuleInit() {
    await this.claimLegacyAvatar();
  }

  async getProfile() {
    const state = await this.appState.getState();
    const file = this.avatarPath();
    const available = existsSync(file);
    return {
      avatarUrl: available
        ? this.avatarPublicUrl(state.profile.avatarUpdatedAt)
        : null,
    };
  }

  avatarUrlForProfile(profileId: string | null | undefined) {
    const id = profileId?.trim();
    if (!id) {
      return null;
    }
    const file = this.avatarPath(id);
    if (!existsSync(file)) {
      return null;
    }
    let stamp = '1';
    try {
      stamp = String(statSync(file).mtimeMs);
    } catch {
      stamp = '1';
    }
    const params = new URLSearchParams({
      t: stamp,
      profile: id,
    });
    return `${this.publicBase()}/media/profile/avatar?${params.toString()}`;
  }

  avatarPath(profileId = currentProfileId()) {
    const folder = profileId?.trim() || 'default';
    const selected = this.selectedFile(folder);
    if (selected) {
      return selected;
    }
    return path.join(this.appState.dataDir(), 'profile', folder, 'avatar.jpg');
  }

  listAvatars(profileId = currentProfileId()) {
    const folder = profileId?.trim() || 'default';
    const catalog = this.ensureSharedCatalog();
    return {
      selectedId: this.readSelection(folder),
      items: catalog.items.map((item) => ({
        id: item.id,
        name: item.name,
        mime: item.mime,
        createdAt: item.createdAt,
        url: this.fileUrl(item.id),
      })),
    };
  }

  async uploadCatalog(files: Array<{ buffer: Buffer; mimetype: string; originalname: string }>) {
    const folder = currentProfileId()?.trim() || 'default';
    await this.storeAvatarFiles(files);
    return this.listAvatars(folder);
  }

  private async storeAvatarFiles(
    files: Array<{ buffer: Buffer; mimetype: string; originalname: string }>,
  ) {
    const catalog = this.ensureSharedCatalog();
    if (files.length === 0) {
      throw new BadRequestException({ status: 'error', message: 'Escolha ao menos uma imagem.' });
    }
    if (files.length > 12) {
      throw new BadRequestException({
        status: 'error',
        message: `Envie até 12 imagens por vez, com no máximo ${CATALOG_LIMIT} no catálogo compartilhado.`,
      });
    }
    const directory = this.sharedFilesDir();
    await mkdir(directory, { recursive: true });
    const storedIds: string[] = [];
    for (const file of files) {
      const mime = file.mimetype?.split(';')[0]?.trim().toLowerCase() || sniffMime(file.buffer);
      const extension = ALLOWED.get(mime);
      if (!extension || !isImageBuffer(file.buffer) || file.buffer.length > MAX_BYTES) {
        throw new BadRequestException({
          status: 'error',
          message: 'Use JPEG, PNG, WebP ou GIF de até 2 MB.',
        });
      }
      const sha256 = createHash('sha256').update(file.buffer).digest('hex');
      const existingId = existingAvatarId(catalog.items, sha256);
      if (existingId) {
        storedIds.push(existingId);
        continue;
      }
      if (catalog.items.length >= CATALOG_LIMIT) {
        throw new BadRequestException({
          status: 'error',
          message: `Envie até 12 imagens por vez, com no máximo ${CATALOG_LIMIT} no catálogo compartilhado.`,
        });
      }
      const id = randomUUID();
      const preferred = referenceFileName(file.originalname, extension, sha256);
      const fileName =
        !avatarNameTaken(catalog.items, preferred) && this.safeFileName(preferred)
          ? preferred
          : `${id}${extension}`;
      await writeFile(path.join(directory, fileName), file.buffer);
      catalog.items.push({
        id,
        fileName,
        mime,
        name: preferred,
        createdAt: new Date().toISOString(),
        sha256,
      });
      storedIds.push(id);
    }
    this.writeSharedCatalog(catalog);
    return storedIds;
  }

  async selectAvatar(avatarId: string) {
    const folder = currentProfileId()?.trim() || 'default';
    const catalog = this.ensureSharedCatalog();
    const item = catalog.items.find((entry) => entry.id === avatarId);
    if (!item) {
      throw new BadRequestException({ status: 'error', message: 'Esse avatar não está no catálogo.' });
    }
    this.writeSelection(folder, item.id);
    await this.appState.patchState({ profile: { avatarUpdatedAt: new Date().toISOString() } });
    return this.getProfile();
  }

  async removeAvatar(avatarId: string) {
    const folder = currentProfileId()?.trim() || 'default';
    const catalog = this.ensureSharedCatalog();
    const item = catalog.items.find((entry) => entry.id === avatarId);
    if (!item) {
      throw new BadRequestException({ status: 'error', message: 'Esse avatar não está no catálogo.' });
    }
    catalog.items = catalog.items.filter((entry) => entry.id !== avatarId);
    if (this.profilesUsing(avatarId).length > 0) {
      catalog.retired = [...(catalog.retired ?? []).filter((entry) => entry.id !== avatarId), item];
    } else if (item.fileName && this.safeFileName(item.fileName)) {
      await rm(path.join(this.sharedFilesDir(), item.fileName), { force: true });
    }
    this.writeSharedCatalog(catalog);
    return this.listAvatars(folder);
  }

  async replaceAvatarFromUrl(avatarId: string, url: string) {
    const catalog = this.ensureSharedCatalog();
    const index = catalog.items.findIndex((entry) => entry.id === avatarId);
    const current = catalog.items[index];
    if (!current) {
      throw new BadRequestException({ status: 'error', message: 'Esse avatar não está no catálogo.' });
    }
    const downloaded = await this.downloadAvatar(url);
    const mime = downloaded.mimetype?.split(';')[0]?.trim().toLowerCase() || sniffMime(downloaded.buffer);
    const extension = ALLOWED.get(mime);
    if (!extension || !isImageBuffer(downloaded.buffer) || downloaded.buffer.length > MAX_BYTES) {
      throw new BadRequestException({
        status: 'error',
        message: 'Use JPEG, PNG, WebP ou GIF de até 2 MB.',
      });
    }
    const sha256 = createHash('sha256').update(downloaded.buffer).digest('hex');
    const directory = this.sharedFilesDir();
    await mkdir(directory, { recursive: true });
    const nextFileName = `${current.id}${extension}`;
    const tempPath = path.join(directory, `.${current.id}.incoming`);
    const nextPath = path.join(directory, nextFileName);
    const previousFile = current.fileName;
    const backupPath = path.join(directory, `.${current.id}.previous`);
    await writeFile(tempPath, downloaded.buffer);
    const sameFile = previousFile === nextFileName && existsSync(nextPath);
    if (sameFile) {
      try {
        await rename(nextPath, backupPath);
      } catch {
        await rm(tempPath, { force: true });
        throw new BadRequestException({ status: 'error', message: 'Não foi possível guardar a nova imagem.' });
      }
    }
    try {
      await rename(tempPath, nextPath);
      catalog.items[index] = {
        ...current,
        fileName: nextFileName,
        mime,
        name: referenceFileName(downloaded.originalname, extension, sha256),
        sha256,
      };
      this.writeSharedCatalog(catalog);
    } catch (error) {
      catalog.items[index] = current;
      await rm(tempPath, { force: true });
      if (sameFile && existsSync(backupPath)) {
        await rm(nextPath, { force: true }).catch(() => undefined);
        await rename(backupPath, nextPath).catch(() => undefined);
      } else if (!sameFile) {
        await rm(nextPath, { force: true }).catch(() => undefined);
      }
      throw error instanceof BadRequestException
        ? error
        : new BadRequestException({ status: 'error', message: 'Não foi possível guardar a nova imagem.' });
    }
    await rm(backupPath, { force: true });
    if (previousFile !== nextFileName && this.safeFileName(previousFile)) {
      await rm(path.join(directory, previousFile), { force: true });
    }
    return this.listAvatars();
  }

  async addFromUrl(url: string) {
    const file = await this.downloadAvatar(url);
    await this.storeAvatarFiles([file]);
    return this.listAvatars();
  }

  async renameAvatar(avatarId: string, label: string) {
    const catalog = this.ensureSharedCatalog();
    const index = catalog.items.findIndex((entry) => entry.id === avatarId);
    const current = catalog.items[index];
    if (!current) {
      throw new BadRequestException({ status: 'error', message: 'Esse avatar não está no catálogo.' });
    }
    const extension = ALLOWED.get(current.mime) ?? path.extname(current.fileName).toLowerCase();
    if (!extension || !ALLOWED.has(current.mime)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível preservar o formato deste avatar.',
      });
    }
    const nextName = buildAvatarFileName(label, extension);
    if (!nextName || !this.safeFileName(nextName)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe um nome com letras ou números. Evite caminhos e caracteres especiais.',
      });
    }
    if (avatarNameTaken(catalog.items, nextName, current.id)) {
      throw new BadRequestException({
        status: 'error',
        message: `Já existe um avatar chamado “${nextName}”. Escolha outro nome.`,
      });
    }
    const directory = this.sharedFilesDir();
    const currentPath = path.join(directory, current.fileName);
    if (!this.safeFileName(current.fileName) || !existsSync(currentPath)) {
      throw new BadRequestException({
        status: 'error',
        message: 'O arquivo deste avatar não está disponível no armazenamento local.',
      });
    }
    const nextPath = path.join(directory, nextName);
    if (current.fileName !== nextName) {
      if (existsSync(nextPath)) {
        throw new BadRequestException({
          status: 'error',
          message: `Já existe um arquivo “${nextName}” no armazenamento. Escolha outro nome.`,
        });
      }
      await rename(currentPath, nextPath);
    }
    catalog.items[index] = {
      ...current,
      fileName: nextName,
      name: nextName,
    };
    this.writeSharedCatalog(catalog);
    return this.listAvatars();
  }

  private async claimLegacyAvatar() {
    const legacy = path.join(this.appState.dataDir(), 'profile', 'avatar.jpg');
    if (!existsSync(legacy)) {
      return;
    }
    let primaries: string[] = [];
    try {
      const raw = JSON.parse(
        await readFile(path.join(this.appState.dataDir(), 'accounts.json'), 'utf8'),
      ) as {
        accounts?: Array<{ profiles?: Array<{ id?: string; isPrimary?: boolean }> }>;
      };
      let unresolved = false;
      for (const account of raw.accounts ?? []) {
        const profiles = account.profiles ?? [];
        if (profiles.length === 0) {
          continue;
        }
        const primary =
          profiles.find((profile) => profile.isPrimary && profile.id) ??
          (profiles.length === 1 ? profiles[0] : null);
        if (!primary?.id) {
          unresolved = true;
          continue;
        }
        primaries.push(primary.id);
      }
      if (unresolved) {
        return;
      }
    } catch {
      return;
    }
    if (primaries.length === 0) {
      return;
    }
    for (const id of primaries) {
      if (!/^[a-z0-9-]{8,80}$/i.test(id)) {
        return;
      }
      const destination = path.join(this.appState.dataDir(), 'profile', id, 'avatar.jpg');
      if (existsSync(destination)) {
        continue;
      }
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(legacy, destination);
    }
    await unlink(legacy);
  }

  private avatarPublicUrl(updatedAt: string | null) {
    const profileId = currentProfileId();
    const fromFile = this.avatarUrlForProfile(profileId);
    if (fromFile) {
      return fromFile;
    }
    const params = new URLSearchParams({
      t: updatedAt ?? '1',
    });
    if (profileId) {
      params.set('profile', profileId);
    }
    return `${this.publicBase()}/media/profile/avatar?${params.toString()}`;
  }

  async saveAvatar(bytes: Buffer, mime: string) {
    const extension = ALLOWED.get(mime);
    if (!extension) {
      throw new BadRequestException({
        status: 'error',
        message: 'Envie uma imagem JPEG, PNG, WebP ou GIF.',
      });
    }
    if (bytes.length > MAX_BYTES) {
      throw new BadRequestException({
        status: 'error',
        message: 'A imagem deve ter no máximo 2 MB.',
      });
    }
    if (!isImageBuffer(bytes)) {
      throw new BadRequestException({
        status: 'error',
        message: 'O arquivo enviado não é uma imagem válida.',
      });
    }
    const [id] = await this.storeAvatarFiles([
      { buffer: bytes, mimetype: mime, originalname: `avatar${extension}` },
    ]);
    if (!id) {
      throw new BadRequestException({ status: 'error', message: 'A imagem não pôde ser salva.' });
    }
    return this.selectAvatar(id);
  }

  async saveFromUrl(url: string) {
    const file = await this.downloadAvatar(url);
    return this.saveAvatar(file.buffer, file.mimetype);
  }

  private async downloadAvatar(url: string) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BadRequestException({
        status: 'error',
        message: 'Informe um endereço de imagem válido.',
      });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException({
        status: 'error',
        message: 'A URL da imagem precisa usar http ou https.',
      });
    }
    let current = parsed;
    let response: Response | null = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      for (let hop = 0; hop < 3; hop += 1) {
        await assertPublicHttp(current);
        response = await fetch(current, { redirect: 'manual', signal: controller.signal });
        if (![301, 302, 303, 307, 308].includes(response.status)) {
          break;
        }
        const next = response.headers.get('location');
        if (!next) {
          break;
        }
        current = new URL(next, current);
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new BadRequestException({
          status: 'error',
          message: 'O download demorou demais. Tente outra URL.',
        });
      }
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível carregar a imagem deste endereço.',
      });
    } finally {
      clearTimeout(timer);
    }
    if (!response?.ok) {
      throw new BadRequestException({
        status: 'error',
        message: 'Não foi possível carregar a imagem deste endereço.',
      });
    }
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      throw new BadRequestException({
        status: 'error',
        message: 'Use JPEG, PNG, WebP ou GIF de até 2 MB.',
      });
    }
    const mime = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_BYTES) {
      throw new BadRequestException({
        status: 'error',
        message: 'Use JPEG, PNG, WebP ou GIF de até 2 MB.',
      });
    }
    const sniffed = sniffMime(bytes);
    const resolved = sniffed || mime;
    if (!ALLOWED.has(resolved) || !isImageBuffer(bytes)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Formato não suportado. Use JPEG, PNG, WebP ou GIF.',
      });
    }
    const extension = ALLOWED.get(resolved) ?? '.img';
    const leaf = decodeURIComponent(current.pathname.split('/').pop() ?? '');
    return {
      buffer: bytes,
      mimetype: resolved,
      originalname: leaf || `avatar${extension}`,
    };
  }

  async clearAvatar() {
    const folder = currentProfileId()?.trim() || 'default';
    this.ensureSharedCatalog();
    this.writeSelection(folder, null);
    const legacy = path.join(this.appState.dataDir(), 'profile', folder, 'avatar.jpg');
    if (existsSync(legacy)) {
      await unlink(legacy);
    }
    await this.appState.patchState({ profile: { avatarUpdatedAt: null } });
    return this.getProfile();
  }

  private selectedFile(folder: string) {
    const catalog = this.ensureSharedCatalog();
    const selectedId = this.readSelection(folder);
    const item = this.findCatalogItem(catalog, selectedId);
    return this.sharedItemFile(item);
  }

  private findCatalogItem(catalog: SharedAvatarCatalog, avatarId: string | null) {
    if (!avatarId) {
      return undefined;
    }
    return (
      catalog.items.find((entry) => entry.id === avatarId) ??
      catalog.retired?.find((entry) => entry.id === avatarId)
    );
  }

  private profilesUsing(avatarId: string) {
    const root = path.join(this.appState.dataDir(), 'profile');
    if (!existsSync(root)) {
      return [];
    }
    const folders: string[] = [];
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && this.readSelection(entry.name) === avatarId) {
        folders.push(entry.name);
      }
    }
    return folders;
  }

  private ensureSharedCatalog(): SharedAvatarCatalog {
    const destination = this.sharedCatalogPath();
    if (existsSync(destination)) {
      return this.readSharedCatalog();
    }
    const items: SharedAvatar[] = [];
    const root = path.join(this.appState.dataDir(), 'profile');
    const selections: Array<{ folder: string; avatarId: string }> = [];
    if (existsSync(root)) {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) {
          continue;
        }
        const legacy = this.readLegacyCatalog(entry.name);
        if (legacy.selectedId) {
          selections.push({ folder: entry.name, avatarId: legacy.selectedId });
        }
        for (const item of legacy.items) {
          const source = path.join(this.profileDir(entry.name), 'avatars', item.fileName);
          if (!this.safeFileName(item.fileName) || !existsSync(source)) {
            continue;
          }
          const bytes = readFileSync(source);
          const sha256 = createHash('sha256').update(bytes).digest('hex');
          const duplicate = items.find((current) => current.sha256 === sha256);
          if (duplicate) {
            if (legacy.selectedId === item.id) {
              const pending = selections.find((selection) => selection.folder === entry.name);
              if (pending) {
                pending.avatarId = duplicate.id;
              }
            }
            continue;
          }
          mkdirSync(this.sharedFilesDir(), { recursive: true });
          const target = path.join(this.sharedFilesDir(), item.fileName);
          if (!existsSync(target)) {
            copyFileSync(source, target);
          }
          items.push({ ...item, sha256 });
        }
      }
    }
    const catalog = { items };
    this.writeSharedCatalog(catalog);
    for (const selection of selections) {
      if (!existsSync(this.selectionPath(selection.folder))) {
        this.writeSelection(selection.folder, selection.avatarId);
      }
    }
    return catalog;
  }

  private readLegacyCatalog(folder: string): AvatarCatalog {
    try {
      const raw = JSON.parse(
        readFileSync(path.join(this.profileDir(folder), 'avatars.json'), 'utf8'),
      ) as AvatarCatalog;
      return {
        selectedId: typeof raw.selectedId === 'string' ? raw.selectedId : null,
        items: Array.isArray(raw.items) ? raw.items.filter((item) => item?.id && item.fileName) : [],
      };
    } catch {
      return { selectedId: null, items: [] };
    }
  }

  private readSharedCatalog(): SharedAvatarCatalog {
    try {
      const raw = JSON.parse(readFileSync(this.sharedCatalogPath(), 'utf8')) as SharedAvatarCatalog;
      return {
        items: Array.isArray(raw.items) ? raw.items : [],
        retired: Array.isArray(raw.retired) ? raw.retired : [],
      };
    } catch {
      return { items: [] };
    }
  }

  private writeSharedCatalog(catalog: SharedAvatarCatalog) {
    const destination = this.sharedCatalogPath();
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, `${JSON.stringify(catalog, null, 2)}\n`);
  }

  private readSelection(folder: string) {
    try {
      const raw = JSON.parse(readFileSync(this.selectionPath(folder), 'utf8')) as {
        selectedId?: string | null;
      };
      if (typeof raw.selectedId === 'string' || raw.selectedId === null) {
        return raw.selectedId;
      }
    } catch {
      /* O perfil ainda não tem um arquivo próprio de escolha. */
    }
    return this.readLegacyCatalog(folder).selectedId;
  }

  private writeSelection(folder: string, selectedId: string | null) {
    const destination = this.selectionPath(folder);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, `${JSON.stringify({ selectedId }, null, 2)}\n`);
  }

  catalogFile(_profileId: string | undefined, avatarId: string) {
    const catalog = this.ensureSharedCatalog();
    return this.sharedItemFile(this.findCatalogItem(catalog, avatarId));
  }

  reorderAvatars(ids: string[]) {
    const catalog = this.ensureSharedCatalog();
    const byId = new Map(catalog.items.map((item) => [item.id, item]));
    const next = ids.flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
    for (const item of catalog.items) {
      if (!next.some((entry) => entry.id === item.id)) {
        next.push(item);
      }
    }
    catalog.items = next;
    this.writeSharedCatalog(catalog);
    return this.listAvatars();
  }

  private sharedItemFile(item: SharedAvatar | undefined) {
    if (!item || !this.safeFileName(item.fileName)) {
      return null;
    }
    const file = path.join(this.sharedFilesDir(), item.fileName);
    return existsSync(file) ? file : null;
  }

  private fileUrl(avatarId: string) {
    const params = new URLSearchParams({ avatar: avatarId });
    return `${this.publicBase()}/media/profile/avatar?${params.toString()}`;
  }

  private sharedDir() {
    return path.join(this.appState.dataDir(), 'avatars');
  }

  private sharedFilesDir() {
    return path.join(this.sharedDir(), 'files');
  }

  private sharedCatalogPath() {
    return path.join(this.sharedDir(), 'catalog.json');
  }

  private selectionPath(folder: string) {
    return path.join(this.profileDir(folder), 'avatar-selection.json');
  }

  private profileDir(folder: string) {
    return path.join(this.appState.dataDir(), 'profile', folder);
  }

  private safeFileName(fileName: string) {
    return Boolean(fileName) && !/[\\/]/.test(fileName) && !fileName.includes('..');
  }

  private publicBase() {
    return publicApiBase(process.env.PUBLIC_API_URL, process.env.PORT);
  }
}

type AvatarItem = {
  id: string;
  fileName: string;
  mime: string;
  name: string;
  createdAt: string;
};

type AvatarCatalog = {
  selectedId: string | null;
  items: AvatarItem[];
};

type SharedAvatar = AvatarItem & { sha256?: string };

type SharedAvatarCatalog = {
  items: SharedAvatar[];
  retired?: SharedAvatar[];
};

async function assertPublicHttp(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('protocolo');
  }
  if (url.username || url.password) {
    throw new Error('credencial');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host === 'metadata.google.internal') {
    throw new Error('host');
  }
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((item) => item.address);
  if (addresses.length === 0 || addresses.some(isBlockedAddress)) {
    throw new Error('rede');
  }
}

function isBlockedAddress(address: string) {
  const normalized = address.toLowerCase();
  if (normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80')) {
    return true;
  }
  const mapped = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  const parts = mapped.split('.').map((item) => Number(item));
  if (parts.length !== 4 || parts.some((item) => !Number.isInteger(item))) {
    return normalized.includes(':');
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isImageBuffer(bytes: Buffer) {
  if (bytes.length < 12) {
    return false;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return true;
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return true;
  }
  if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return true;
  }
  if (bytes.toString('ascii', 0, 3) === 'GIF') {
    return true;
  }
  return false;
}

function sniffMime(bytes: Buffer) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    return 'image/png';
  }
  if (bytes.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (bytes.toString('ascii', 0, 3) === 'GIF') {
    return 'image/gif';
  }
  return 'application/octet-stream';
}
