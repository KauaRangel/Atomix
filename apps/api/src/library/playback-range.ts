import path from 'node:path';

export type ByteRange = {
  start: number;
  end: number;
};

export function parseByteRange(
  header: string | undefined,
  size: number,
): ByteRange | null {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || size <= 0) {
    return null;
  }
  const startRaw = match[1];
  const endRaw = match[2];
  if (!startRaw && !endRaw) {
    return null;
  }
  let start: number;
  let end: number;
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return null;
    }
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(startRaw);
    end = endRaw ? Number(endRaw) : size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    return null;
  }
  if (start >= size) {
    return null;
  }
  return { start, end: Math.min(end, size - 1) };
}

export function mediaContentType(fileName: string) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.mp4' || ext === '.m4v') {
    return 'video/mp4';
  }
  if (ext === '.webm') {
    return 'video/webm';
  }
  if (ext === '.ogg' || ext === '.ogv') {
    return 'video/ogg';
  }
  if (ext === '.mov') {
    return 'video/quicktime';
  }
  if (ext === '.mkv') {
    return 'video/x-matroska';
  }
  return 'application/octet-stream';
}
