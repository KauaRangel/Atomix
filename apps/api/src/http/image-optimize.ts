import { createHash } from 'node:crypto';
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const IMAGE_WIDTH_BUCKETS = [185, 342, 500, 780, 1280, 1920] as const;

export type ImageOutputFormat = 'avif' | 'webp' | 'jpeg' | 'png';

export type OptimizeRequest = {
  width?: number | string | null;
  format?: string | null;
  accept?: string | null;
};

export type OptimizedImage = {
  filePath: string;
  contentType: string;
  transformed: boolean;
};

const inflight = new Map<string, Promise<OptimizedImage>>();

export function normalizeImageWidth(value: number | string | null | undefined): number | null {
  const raw = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(raw) || (raw as number) <= 0) {
    return null;
  }
  const requested = Math.round(raw as number);
  let best = IMAGE_WIDTH_BUCKETS[IMAGE_WIDTH_BUCKETS.length - 1];
  for (const bucket of IMAGE_WIDTH_BUCKETS) {
    if (bucket >= requested) {
      best = bucket;
      break;
    }
  }
  return best;
}

export function negotiateImageFormat(
  accept: string | null | undefined,
  forced: string | null | undefined,
): ImageOutputFormat | null {
  const asked = (forced ?? '').trim().toLowerCase();
  if (asked === 'avif' || asked === 'webp' || asked === 'jpeg' || asked === 'jpg' || asked === 'png') {
    return asked === 'jpg' ? 'jpeg' : asked;
  }
  const header = accept ?? '';
  if (/\bimage\/avif\b/i.test(header)) {
    return 'avif';
  }
  if (/\bimage\/webp\b/i.test(header)) {
    return 'webp';
  }
  return null;
}

export function shouldSkipImageOptimize(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();
  return (
    extension === '.gif' ||
    extension === '.svg' ||
    extension === '.mp4' ||
    extension === '.webm' ||
    extension === '.mkv'
  );
}

export function imageContentType(format: ImageOutputFormat | 'original', filePath: string) {
  if (format === 'avif') {
    return 'image/avif';
  }
  if (format === 'webp') {
    return 'image/webp';
  }
  if (format === 'png') {
    return 'image/png';
  }
  if (format === 'jpeg') {
    return 'image/jpeg';
  }
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.png') {
    return 'image/png';
  }
  if (extension === '.webp') {
    return 'image/webp';
  }
  if (extension === '.avif') {
    return 'image/avif';
  }
  if (extension === '.gif') {
    return 'image/gif';
  }
  return 'image/jpeg';
}

function sourceFormat(filePath: string): ImageOutputFormat | null {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.png') {
    return 'png';
  }
  if (extension === '.webp') {
    return 'webp';
  }
  if (extension === '.avif') {
    return 'avif';
  }
  if (extension === '.jpg' || extension === '.jpeg') {
    return 'jpeg';
  }
  return null;
}

function extensionFor(format: ImageOutputFormat) {
  return format === 'jpeg' ? '.jpg' : `.${format}`;
}

export function derivativeCacheKey(
  sourcePath: string,
  mtimeMs: number,
  size: number,
  width: number | null,
  format: ImageOutputFormat,
) {
  return createHash('sha1')
    .update(
      `${sourcePath}|${Math.round(mtimeMs)}|${size}|w=${width ?? 'full'}|f=${format}`,
    )
    .digest('hex');
}

export async function optimizeImageFile(
  sourcePath: string,
  cacheRoot: string,
  request: OptimizeRequest = {},
): Promise<OptimizedImage> {
  if (shouldSkipImageOptimize(sourcePath)) {
    return {
      filePath: sourcePath,
      contentType: imageContentType('original', sourcePath),
      transformed: false,
    };
  }

  const width = normalizeImageWidth(request.width);
  const negotiated = negotiateImageFormat(request.accept, request.format);
  const original = sourceFormat(sourcePath);
  const format = negotiated ?? original ?? 'jpeg';

  if (!width && (!negotiated || negotiated === original)) {
    return {
      filePath: sourcePath,
      contentType: imageContentType('original', sourcePath),
      transformed: false,
    };
  }

  const info = await stat(sourcePath);
  const key = derivativeCacheKey(sourcePath, info.mtimeMs, info.size, width, format);
  const pending = inflight.get(key);
  if (pending) {
    return pending;
  }

  const job = (async () => {
    const folder = path.join(cacheRoot, key.slice(0, 2), key.slice(2, 4));
    const target = path.join(folder, `${key}${extensionFor(format)}`);
    try {
      const cached = await stat(target);
      if (cached.mtimeMs >= info.mtimeMs && cached.size > 0) {
        return {
          filePath: target,
          contentType: imageContentType(format, target),
          transformed: true,
        };
      }
    } catch {
      // gera abaixo
    }

    await mkdir(folder, { recursive: true });
    const temp = path.join(folder, `.${key}.${process.pid}.${Date.now()}.tmp`);
    try {
      const meta = await sharp(sourcePath, { failOn: 'none' }).metadata();
      const sourceWidth = meta.width ?? 0;
      if (width && sourceWidth > 0 && width >= sourceWidth && (!negotiated || negotiated === original)) {
        return {
          filePath: sourcePath,
          contentType: imageContentType('original', sourcePath),
          transformed: false,
        };
      }

      let pipeline = sharp(sourcePath, { failOn: 'none' }).rotate();
      if (width && (sourceWidth === 0 || width < sourceWidth)) {
        pipeline = pipeline.resize({
          width,
          withoutEnlargement: true,
          fit: 'inside',
        });
      }

      if (format === 'avif') {
        pipeline = pipeline.avif({ quality: 52, effort: 4 });
      } else if (format === 'webp') {
        pipeline = pipeline.webp({ quality: 74 });
      } else if (format === 'png') {
        pipeline = pipeline.png({ compressionLevel: 8 });
      } else {
        pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true });
      }

      const bytes = await pipeline.toBuffer();
      await writeFile(temp, bytes);
      await rename(temp, target);
      return {
        filePath: target,
        contentType: imageContentType(format, target),
        transformed: true,
      };
    } catch {
      await unlink(temp).catch(() => undefined);
      return {
        filePath: sourcePath,
        contentType: imageContentType('original', sourcePath),
        transformed: false,
      };
    }
  })();

  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}
