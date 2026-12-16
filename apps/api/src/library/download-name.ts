const VIDEO_EXTENSIONS = new Set([
  'mkv',
  'mp4',
  'avi',
  'm4v',
  'mov',
  'webm',
  'wmv',
  'ts',
  'm2ts',
  'mpg',
  'mpeg',
]);

export function downloadFileName(input: {
  fileName: string;
  title: string;
  season?: number | null;
  episode?: number | null;
  episodeTitle?: string | null;
}) {
  const extension = videoExtension(input.fileName);
  const title = cleanLabel(input.title);
  const episodeTitle = cleanLabel(input.episodeTitle ?? '');
  const season = wholeNumber(input.season);
  const episode = wholeNumber(input.episode);

  if (season != null && episode != null) {
    const parts = [title || 'Episódio', `S${pad(season)}E${pad(episode)}`];
    if (episodeTitle && episodeTitle.toLocaleLowerCase() !== (title || '').toLocaleLowerCase()) {
      parts.push(episodeTitle);
    }
    return limitFileName(`${parts.join(' - ')}${extension}`);
  }

  if (title) {
    return limitFileName(`${title}${extension}`);
  }

  const original = cleanLabel(input.fileName.replace(/\.[^.]+$/, ''));
  return limitFileName(`${original || 'video'}${extension}`);
}

export function contentDispositionAttachment(fileName: string) {
  const safe = fileName.replace(/[\r\n"]/g, '').trim() || 'video';
  const ascii = safe
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/["\\]/g, '')
    .trim();
  return `attachment; filename="${ascii || 'video'}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

function videoExtension(fileName: string) {
  const base = fileName.split(/[/\\]/).pop() ?? fileName;
  const match = /\.([a-z0-9]{1,8})$/i.exec(base);
  if (!match) {
    return '';
  }
  const extension = match[1].toLowerCase();
  return VIDEO_EXTENSIONS.has(extension) ? `.${extension}` : '';
}

function cleanLabel(value: string) {
  return value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 80);
}

function wholeNumber(value: number | null | undefined) {
  if (value == null || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function limitFileName(name: string) {
  if (name.length <= 180) {
    return name;
  }
  const extension = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0] ?? '';
  return `${name.slice(0, 180 - extension.length).trim()}${extension}`;
}
