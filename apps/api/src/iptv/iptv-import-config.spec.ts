import { afterEach, describe, expect, it } from 'vitest';
import {
  iptvDeferProbeBytes,
  iptvImportPublicLimits,
  iptvImportUpsertBatchSize,
  iptvMaxImportEntries,
  iptvUploadMaxBytes,
  iptvUploadMinFreeBytes,
} from './iptv-import-config.js';

const KEYS = [
  'ATOMIX_IPTV_UPLOAD_MAX_BYTES',
  'ATOMIX_IPTV_MAX_ENTRIES',
  'ATOMIX_IPTV_IMPORT_BATCH_SIZE',
  'ATOMIX_IPTV_DEFER_PROBE_BYTES',
  'ATOMIX_IPTV_UPLOAD_MIN_FREE_BYTES',
] as const;

describe('iptv-import-config', () => {
  const previous = new Map<string, string | undefined>();

  afterEach(() => {
    for (const key of KEYS) {
      const value = previous.get(key);
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    previous.clear();
  });

  function setEnv(key: (typeof KEYS)[number], value: string) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }

  it('usa defaults seguros para listas grandes (não 25 MB)', () => {
    for (const key of KEYS) {
      previous.set(key, process.env[key]);
      delete process.env[key];
    }
    expect(iptvUploadMaxBytes()).toBe(512 * 1024 * 1024);
    expect(iptvMaxImportEntries()).toBe(200_000);
    expect(iptvImportUpsertBatchSize()).toBe(250);
    expect(iptvDeferProbeBytes()).toBe(32 * 1024 * 1024);
    expect(iptvUploadMinFreeBytes()).toBe(256 * 1024 * 1024);
    const pub = iptvImportPublicLimits();
    expect(pub.uploadMaxMb).toBe(512);
    expect(pub.maxEntries).toBe(200_000);
  });

  it('respeita limites configuráveis e clipa extremos', () => {
    setEnv('ATOMIX_IPTV_UPLOAD_MAX_BYTES', String(100 * 1024 * 1024));
    setEnv('ATOMIX_IPTV_MAX_ENTRIES', '5000');
    setEnv('ATOMIX_IPTV_IMPORT_BATCH_SIZE', '100');
    expect(iptvUploadMaxBytes()).toBe(100 * 1024 * 1024);
    expect(iptvMaxImportEntries()).toBe(5000);
    expect(iptvImportUpsertBatchSize()).toBe(100);

    setEnv('ATOMIX_IPTV_UPLOAD_MAX_BYTES', '1');
    expect(iptvUploadMaxBytes()).toBe(5 * 1024 * 1024);
    setEnv('ATOMIX_IPTV_IMPORT_BATCH_SIZE', '99999');
    expect(iptvImportUpsertBatchSize()).toBe(2000);
  });
});
