import { createReadStream, statSync, type Stats } from 'node:fs';
import type { Response } from 'express';
import {
  optimizeImageFile,
  type OptimizeRequest,
} from './image-optimize.js';

export type ImageCachePolicy = 'versioned' | 'shared' | 'private';

export function imageCacheControl(policy: ImageCachePolicy) {
  if (policy === 'versioned') {
    return 'public, max-age=31536000, immutable';
  }
  if (policy === 'shared') {
    return 'public, max-age=86400, stale-while-revalidate=604800';
  }
  return 'private, max-age=3600, must-revalidate';
}

export function imageEtag(mtimeMs: number, size: number) {
  return `"${Math.round(mtimeMs).toString(16)}-${size.toString(16)}"`;
}

export function artworkCachePolicy(version: string | undefined, mtimeMs: number): ImageCachePolicy {
  return version && version === String(Math.round(mtimeMs)) ? 'versioned' : 'shared';
}

export function imageNotModified(ifNoneMatch: string | undefined, etag: string, hasRange: boolean) {
  if (hasRange || !ifNoneMatch) {
    return false;
  }
  return ifNoneMatch.split(',').some((part) => part.trim() === etag);
}

export function sendImageFile(
  response: Response,
  filePath: string,
  contentType: string,
  policy: ImageCachePolicy,
) {
  const info = statSync(filePath);
  writeImageHeaders(response, info, contentType, policy);
  if (
    imageNotModified(
      headerValue(response.req.headers['if-none-match']),
      imageEtag(info.mtimeMs, info.size),
      Boolean(response.req.headers.range),
    )
  ) {
    response.status(304).end();
    return;
  }
  response.setHeader('Content-Length', String(info.size));
  const stream = createReadStream(filePath);
  const stop = () => stream.destroy();
  response.on('close', stop);
  stream.on('close', () => response.removeListener('close', stop));
  stream.pipe(response);
}

export async function sendOptimizedImageFile(
  response: Response,
  sourcePath: string,
  policy: ImageCachePolicy,
  cacheRoot: string,
  request: OptimizeRequest = {},
) {
  const optimized = await optimizeImageFile(sourcePath, cacheRoot, {
    width: request.width,
    format: request.format,
    accept: request.accept ?? headerValue(response.req.headers.accept),
  });
  if (optimized.transformed || request.width || request.format) {
    response.setHeader('Vary', 'Accept');
  }
  sendImageFile(response, optimized.filePath, optimized.contentType, policy);
}

function writeImageHeaders(
  response: Response,
  info: Stats,
  contentType: string,
  policy: ImageCachePolicy,
) {
  response.setHeader('Content-Type', contentType);
  response.setHeader('Cache-Control', imageCacheControl(policy));
  response.setHeader('ETag', imageEtag(info.mtimeMs, info.size));
  response.setHeader('Last-Modified', info.mtime.toUTCString());
}

function headerValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
