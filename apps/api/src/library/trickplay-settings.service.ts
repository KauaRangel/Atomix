import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  TRICKPLAY_DEFAULTS,
  normalizeTrickplaySettings,
  type TrickplaySettings,
} from './trickplay-plan.js';

@Injectable()
export class TrickplaySettingsService {
  constructor(private readonly config: ConfigService) {}

  async get(): Promise<TrickplaySettings> {
    try {
      const parsed = JSON.parse(await readFile(this.file(), 'utf8')) as Partial<TrickplaySettings>;
      return normalizeTrickplaySettings(TRICKPLAY_DEFAULTS, parsed);
    } catch {
      return { ...TRICKPLAY_DEFAULTS };
    }
  }

  async save(patch: Partial<TrickplaySettings>): Promise<TrickplaySettings> {
    const next = normalizeTrickplaySettings(await this.get(), patch);
    await mkdir(this.dataDir(), { recursive: true });
    await writeFile(this.file(), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    return next;
  }

  dataDir() {
    return this.config.get<string>('ATOMIX_DATA_DIR')?.trim() || path.join(process.cwd(), 'data');
  }

  private file() {
    return path.join(this.dataDir(), 'trickplay.json');
  }
}
