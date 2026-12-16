import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TrickplaySettingsService } from './trickplay-settings.service.js';

describe('persistência das configurações do Trickplay', () => {
  it('grava os valores e lê de novo como se o servidor tivesse reiniciado', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-trickplay-settings-'));
    try {
      const first = new TrickplaySettingsService({ get: () => dir } as never);
      expect((await first.get()).intervalSeconds).toBe(10);
      const saved = await first.save({
        intervalSeconds: 15,
        width: 480,
        columns: 8,
        rows: 8,
        quality: 4,
        showPreviews: false,
        autoGenerate: false,
      });
      const restarted = new TrickplaySettingsService({ get: () => dir } as never);
      expect(await restarted.get()).toEqual(saved);
      expect(saved.showPreviews).toBe(false);
      expect(saved.autoGenerate).toBe(false);
      expect(saved.width).toBe(480);
      expect(saved.previewWidth).toBe(160);
      const scaled = await restarted.save({ previewWidth: 320 });
      expect(scaled.previewWidth).toBe(320);
      expect(scaled.width).toBe(480);
      expect(scaled.intervalSeconds).toBe(15);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
