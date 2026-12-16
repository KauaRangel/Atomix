export type TrickplaySprite = {
  file: string;
  startIndex: number;
  count: number;
};

export type TrickplaySheet = {
  intervalSeconds: number;
  tileWidth: number;
  tileHeight: number;
  columns: number;
  rows: number;
  count: number;
  sprites: TrickplaySprite[];
};

export const TRICKPLAY_PREVIEW_WIDTH = 168;

export function trickplaySlot(timeSeconds: number, sheet: TrickplaySheet) {
  if (sheet.count <= 0 || sheet.intervalSeconds <= 0 || sheet.columns <= 0 || sheet.rows <= 0) {
    return null;
  }
  const index = Math.min(
    sheet.count - 1,
    Math.max(0, Math.floor(timeSeconds / sheet.intervalSeconds)),
  );
  const sprite = sheet.sprites
    .filter((item) => item.startIndex <= index)
    .sort((left, right) => right.startIndex - left.startIndex)[0];
  if (!sprite || index >= sprite.startIndex + sprite.count) {
    return null;
  }
  const local = index - sprite.startIndex;
  return {
    index,
    file: sprite.file,
    column: local % sheet.columns,
    row: Math.floor(local / sheet.columns),
    capturedAt: index * sheet.intervalSeconds,
  };
}

export function trickplayBackground(
  sheet: Pick<TrickplaySheet, "columns" | "rows">,
  column: number,
  row: number,
) {
  return {
    backgroundSize: `${sheet.columns * 100}% ${sheet.rows * 100}%`,
    backgroundPosition: `${sheet.columns <= 1 ? 0 : (column / (sheet.columns - 1)) * 100}% ${sheet.rows <= 1 ? 0 : (row / (sheet.rows - 1)) * 100}%`,
  };
}

export function trickplayPreviewAllowed(showPreviews: boolean | null) {
  return showPreviews === true;
}

export function trickplayLeft(ratio: number, barWidth: number, previewWidth: number) {
  const half = previewWidth / 2;
  const x = Math.min(1, Math.max(0, ratio)) * barWidth;
  if (barWidth <= previewWidth) {
    return barWidth / 2;
  }
  return Math.min(barWidth - half, Math.max(half, x));
}
