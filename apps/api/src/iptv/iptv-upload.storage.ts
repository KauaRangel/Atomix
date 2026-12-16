import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { iptvUploadMaxBytes } from './iptv-import-config.js';

const require = createRequire(import.meta.url);

type MulterDiskStorage = {
  diskStorage: (options: {
    destination: (
      req: unknown,
      file: unknown,
      cb: (error: Error | null, dest: string) => void,
    ) => void;
    filename: (
      req: unknown,
      file: { originalname?: string },
      cb: (error: Error | null, name: string) => void,
    ) => void;
  }) => unknown;
};

// multer vem transitivamente via @nestjs/platform-express (sem @types/multer).
const multer = require('multer') as MulterDiskStorage;

/** Diretório de uploads M3U em disco (não usa memoryStorage). */
export function iptvUploadDirectory() {
  const root =
    process.env.ATOMIX_DATA_DIR?.trim() ||
    path.join(process.cwd(), 'data');
  return path.join(root, 'iptv', 'uploads');
}

export function iptvUploadMulterOptions() {
  const destination = iptvUploadDirectory();
  mkdirSync(destination, { recursive: true });
  return {
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        try {
          mkdirSync(destination, { recursive: true });
          cb(null, destination);
        } catch (error) {
          cb(error as Error, destination);
        }
      },
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').slice(0, 12) || '.m3u8';
        cb(null, `${Date.now()}-${randomUUID()}${ext}`);
      },
    }),
    limits: { fileSize: iptvUploadMaxBytes() },
  };
}
