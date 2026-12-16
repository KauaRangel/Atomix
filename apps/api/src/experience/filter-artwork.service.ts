import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { publicApiBase } from '../http/public-base.js';
import { AppStateService } from './app-state.service.js';

const ALLOWED = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

const MAX_BYTES = 8 * 1024 * 1024;

@Injectable()
export class FilterArtworkService {
  constructor(private readonly appState: AppStateService) {}

  async save(bytes: Buffer, mime: string) {
    const extension = ALLOWED.get(mime);
    if (!extension || bytes.length > MAX_BYTES || !isImageBuffer(bytes)) {
      throw new BadRequestException({
        status: 'error',
        message: 'Envie uma imagem ou GIF de até 8 MB.',
      });
    }
    const filename = `filter-${randomUUID()}.${extension}`;
    const target = path.join(this.directory(), filename);
    await mkdir(this.directory(), { recursive: true });
    await writeFile(target, bytes);
    return { imageUrl: `${this.publicBase()}/media/filter-art/${filename}` };
  }

  filePath(filename: string) {
    if (!/^filter-[a-z0-9-]+\.(gif|png|jpe?g|webp)$/i.test(filename)) {
      throw new NotFoundException({ status: 'error', message: 'Imagem não encontrada.' });
    }
    const target = path.join(this.directory(), filename);
    if (!existsSync(target)) {
      throw new NotFoundException({ status: 'error', message: 'Imagem não encontrada.' });
    }
    return target;
  }

  private directory() {
    return path.join(this.appState.dataDir(), 'filter-art');
  }

  private publicBase() {
    return publicApiBase(process.env.PUBLIC_API_URL, process.env.PORT);
  }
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
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return true;
  }
  return bytes.toString('ascii', 0, 3) === 'GIF';
}
