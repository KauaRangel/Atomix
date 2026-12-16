// Parâmetros iniciais do Trickplay. Uma tela de configuração pode
// substituir este objeto depois, sem mudar o restante do fluxo.
export const TRICKPLAY_DEFAULTS = {
  enabled: true,
  autoGenerate: true,
  showPreviews: true,
  previewWidth: 160,
  intervalSeconds: 10,
  width: 320,
  columns: 10,
  rows: 10,
  quality: 3,
};

export type TrickplaySettings = {
  enabled: boolean;
  autoGenerate: boolean;
  showPreviews: boolean;
  previewWidth: number;
  intervalSeconds: number;
  width: number;
  columns: number;
  rows: number;
  quality: number;
};

export type TrickplayOptions = Pick<
  TrickplaySettings,
  'enabled' | 'intervalSeconds' | 'width' | 'columns' | 'rows' | 'quality'
>;

export type TrickplaySprite = {
  file: string;
  startIndex: number;
  count: number;
};

export type TrickplayIndex = {
  version: 1;
  generator: 'atomix-trickplay';
  intervalSeconds: number;
  width: number;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  rows: number;
  quality: number;
  count: number;
  durationSeconds: number;
  fileSize: number;
  fileModifiedAt: string;
  sprites: TrickplaySprite[];
};

export type TrickplayView = {
  intervalSeconds: number;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  rows: number;
  count: number;
  sprites: TrickplaySprite[];
};

const SPRITE_NAME = /^sprite-\d{4}\.jpg$/;

export function tilesPerSprite(options: Pick<TrickplayOptions, 'columns' | 'rows'>) {
  return Math.max(0, options.columns) * Math.max(0, options.rows);
}

export function thumbnailCount(durationSeconds: number, intervalSeconds: number) {
  if (!(durationSeconds > 0) || !(intervalSeconds > 0)) {
    return 0;
  }
  return Math.floor((durationSeconds - 0.001) / intervalSeconds) + 1;
}

export function spriteFileName(sheet: number) {
  return `sprite-${String(sheet).padStart(4, '0')}.jpg`;
}

export function planSprites(count: number, options: Pick<TrickplayOptions, 'columns' | 'rows'>) {
  const perSheet = tilesPerSprite(options);
  const sprites: TrickplaySprite[] = [];
  if (count <= 0 || perSheet <= 0) {
    return sprites;
  }
  for (let start = 0; start < count; start += perSheet) {
    sprites.push({
      file: spriteFileName(sprites.length),
      startIndex: start,
      count: Math.min(perSheet, count - start),
    });
  }
  return sprites;
}

// O muxer image2 trata todo "%" do caminho como sequência. O cache usa
// encodeURIComponent, então "%20" num diretório precisa ir como "%%20".
// Só a numeração "%05d" do nome do arquivo permanece como padrão.
export function ffmpegImageSequence(filePath: string) {
  const split = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const directory = split >= 0 ? filePath.slice(0, split + 1) : '';
  const base = split >= 0 ? filePath.slice(split + 1) : filePath;
  return `${directory.replace(/%/g, '%%')}${base.replace(/%/g, '%%').replace('%%05d', '%05d')}`;
}

// Uma folha por execução. Pedir tantos quadros de saída quantas miniaturas
// a folha contém faz o filtro emitir uma segunda imagem quando a pasta tem
// mais arquivos, e o FFmpeg recusa gravar dois JPEGs no mesmo nome.
export function spriteSheetArguments(
  pattern: string,
  output: string,
  sprite: Pick<TrickplaySprite, 'startIndex' | 'count'>,
  options: Pick<TrickplayOptions, 'columns' | 'rows' | 'quality'>,
) {
  return [
    '-hide_banner',
    '-y',
    '-threads',
    '1',
    '-start_number',
    String(sprite.startIndex + 1),
    '-i',
    ffmpegImageSequence(pattern),
    '-frames:v',
    '1',
    '-update',
    '1',
    '-vf',
    `tile=${options.columns}x${options.rows}:nb_frames=${sprite.count}:padding=0:margin=0:color=black`,
    '-q:v',
    String(options.quality),
    output,
  ];
}

export function describeFfmpegFailure(stage: string, stderr: string, code: number | null) {
  const detail = ffmpegDetail(stderr);
  const status = code == null ? '' : ` O FFmpeg encerrou com o código ${code}.`;
  const pattern = /pattern is invalid|return code -22|invalid argument/i.test(detail)
    ? ' O padrão de imagens enviado ao FFmpeg é inválido.'
    : '';
  return detail ? `${stage}${status}${pattern} ${detail}` : `${stage}${status}${pattern}`.trim();
}

function ffmpegDetail(stderr: string) {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.replace(/\r/g, '').trim())
    .filter((line) => line && !/^frame=\s/.test(line));
  const useful = lines.filter(
    (line) => !/^(Input |Output |Stream |Duration:|Press |Metadata:|encoder |Side data:|cpb:|video:|audio:|subtitle:)/.test(line),
  );
  const specific = [...useful]
    .reverse()
    .find((line) => /cannot|could not|invalid|no such|error/i.test(line) && !/conversion failed/i.test(line));
  const chosen = specific ?? [...useful].reverse().find((line) => /failed/i.test(line)) ?? useful.at(-1) ?? '';
  return chosen
    .replace(/[A-Za-z]:\\[^\s'"]+/g, '[arquivo]')
    .replace(/(?:\/[\w .()[\]{}+-]+)+/g, '[arquivo]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

export function trickplaySlot(timeSeconds: number, index: Pick<TrickplayIndex, 'intervalSeconds' | 'count' | 'columns' | 'rows' | 'sprites'>) {
  if (index.count <= 0 || index.intervalSeconds <= 0) {
    return null;
  }
  const slot = Math.min(index.count - 1, Math.max(0, Math.floor(timeSeconds / index.intervalSeconds)));
  const sprite = index.sprites
    .filter((item) => item.startIndex <= slot)
    .sort((left, right) => right.startIndex - left.startIndex)[0];
  if (!sprite || slot >= sprite.startIndex + sprite.count) {
    return null;
  }
  const local = slot - sprite.startIndex;
  return {
    index: slot,
    file: sprite.file,
    column: local % index.columns,
    row: Math.floor(local / index.columns),
    capturedAt: slot * index.intervalSeconds,
  };
}

export function trickplayParametersMatch(index: TrickplayIndex, options: TrickplayOptions) {
  return (
    index.intervalSeconds === options.intervalSeconds &&
    index.width === options.width &&
    index.columns === options.columns &&
    index.rows === options.rows &&
    index.quality === options.quality
  );
}

export function trickplayIsCurrent(
  index: TrickplayIndex | null,
  file: { size: number; modifiedAt: string },
  options: TrickplayOptions,
) {
  if (!index || index.version !== 1 || index.generator !== 'atomix-trickplay') {
    return false;
  }
  if (!trickplayParametersMatch(index, options)) {
    return false;
  }
  if (index.fileSize !== file.size || index.fileModifiedAt !== file.modifiedAt) {
    return false;
  }
  if (!(index.count > 0) || !(index.tileWidth > 0) || !(index.tileHeight > 0)) {
    return false;
  }
  const expected = planSprites(index.count, options);
  if (expected.length !== index.sprites.length) {
    return false;
  }
  return expected.every((sprite, position) => {
    const saved = index.sprites[position];
    return (
      saved?.file === sprite.file &&
      saved.startIndex === sprite.startIndex &&
      saved.count === sprite.count &&
      SPRITE_NAME.test(saved.file)
    );
  });
}

export function trickplayView(index: TrickplayIndex): TrickplayView {
  return {
    intervalSeconds: index.intervalSeconds,
    tileWidth: index.tileWidth,
    tileHeight: index.tileHeight,
    columns: index.columns,
    rows: index.rows,
    count: index.count,
    sprites: index.sprites.map((sprite) => ({
      file: sprite.file,
      startIndex: sprite.startIndex,
      count: sprite.count,
    })),
  };
}

export function safeSpriteName(name: string) {
  if (name.includes('/') || name.includes('\\') || name.includes('..')) {
    return null;
  }
  return SPRITE_NAME.test(name) ? name : null;
}

export function normalizeTrickplaySettings(
  current: TrickplaySettings,
  patch: Partial<TrickplaySettings> = {},
): TrickplaySettings {
  const merged = { ...current, ...patch };
  let columns = clampInteger(merged.columns, 4, 10, TRICKPLAY_DEFAULTS.columns);
  let rows = clampInteger(merged.rows, 4, 10, TRICKPLAY_DEFAULTS.rows);
  while (columns * rows > 100 && rows > 4) {
    rows -= 1;
  }
  while (columns * rows > 100 && columns > 4) {
    columns -= 1;
  }
  let width = clampInteger(merged.width, 160, 640, TRICKPLAY_DEFAULTS.width);
  if (width % 2 !== 0) {
    width -= 1;
  }
  return {
    enabled: typeof merged.enabled === 'boolean' ? merged.enabled : current.enabled,
    autoGenerate: typeof merged.autoGenerate === 'boolean' ? merged.autoGenerate : current.autoGenerate,
    showPreviews: typeof merged.showPreviews === 'boolean' ? merged.showPreviews : current.showPreviews,
    previewWidth: clampInteger(merged.previewWidth, 120, 480, TRICKPLAY_DEFAULTS.previewWidth),
    intervalSeconds: clampInteger(merged.intervalSeconds, 5, 60, TRICKPLAY_DEFAULTS.intervalSeconds),
    width,
    columns,
    rows,
    quality: clampInteger(merged.quality, 2, 8, TRICKPLAY_DEFAULTS.quality),
  };
}

export function trickplayQueueDecision(input: {
  enabled: boolean;
  autoGenerate: boolean;
  manual: boolean;
  current: boolean;
}) {
  if (!input.enabled) {
    return 'disabled' as const;
  }
  if (!input.manual && !input.autoGenerate) {
    return 'automatic-off' as const;
  }
  if (input.current) {
    return 'current' as const;
  }
  return 'queue' as const;
}

function clampInteger(value: unknown, min: number, max: number, fallback: number) {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function trickplaySeriesKey(
  libraryId: string,
  item: { season?: number | null; title?: string | null; fileName: string; tmdbId?: number | null },
) {
  if (item.season == null) {
    return null;
  }
  const title = (item.title || item.fileName).trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
  const identity = item.tmdbId && item.tmdbId > 0 ? `tmdb:${item.tmdbId}` : `title:${title}`;
  return `${libraryId}:${identity}`;
}

export function isTrickplayDirectory(name: string) {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.trickplay') ||
    lower.endsWith('.trickplay-staging') ||
    lower.endsWith('.trickplay-previous')
  );
}
