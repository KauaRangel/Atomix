export const CARD_META_FIELD_IDS = [
  'title',
  'year',
  'rating',
  'voteCount',
  'genres',
  'runtime',
  'certification',
  'quality',
  'seasons',
  'providers',
] as const;

export type CardMetaFieldId = (typeof CARD_META_FIELD_IDS)[number];

export type CardMetaZone = 'top' | 'bottom' | 'below';

export type CardFieldConfig = {
  id: CardMetaFieldId;
  visible: boolean;
  zone: CardMetaZone;
  order: number;
};

export type CardTitleFont = 'outfit' | 'system' | 'serif' | 'mono';
export type CardTitleSize = 'sm' | 'md' | 'lg' | 'xl';
export type CardTitleWeight = '400' | '500' | '600' | '700';

export type CardTitleStyle = {
  color: string;
  fontFamily: CardTitleFont;
  fontSize: CardTitleSize;
  fontWeight: CardTitleWeight;
};

export type CardAppearanceSettings = {
  fields: CardFieldConfig[];
  titleAlign: 'left' | 'center';
  metaAlign: 'left' | 'center';
  textSize: 'sm' | 'md' | 'lg';
  ratingStyle: 'plain' | 'star';
  genreStyle: 'text' | 'badges';
  providerStyle: 'badges' | 'icons' | 'names';
  providerShowName: boolean;
  metaLayout: 'stack' | 'inline';
  gap: 'tight' | 'normal' | 'roomy';
  showLogo: boolean;
  titleStyle: CardTitleStyle;
};

const ZONES: CardMetaZone[] = ['top', 'bottom', 'below'];

const DEFAULT_FIELDS: CardFieldConfig[] = [
  { id: 'title', visible: false, zone: 'bottom', order: 0 },
  { id: 'year', visible: false, zone: 'bottom', order: 1 },
  { id: 'rating', visible: false, zone: 'bottom', order: 2 },
  { id: 'voteCount', visible: false, zone: 'bottom', order: 3 },
  { id: 'genres', visible: false, zone: 'below', order: 4 },
  { id: 'runtime', visible: false, zone: 'below', order: 5 },
  { id: 'certification', visible: false, zone: 'top', order: 6 },
  { id: 'quality', visible: false, zone: 'top', order: 7 },
  { id: 'seasons', visible: false, zone: 'below', order: 8 },
  { id: 'providers', visible: false, zone: 'top', order: 9 },
];

export function defaultTitleStyle(): CardTitleStyle {
  return {
    color: '#ffffff',
    fontFamily: 'outfit',
    fontSize: 'md',
    fontWeight: '700',
  };
}

export const defaultCardAppearance = (): CardAppearanceSettings => ({
  fields: DEFAULT_FIELDS.map((field) => ({ ...field })),
  titleAlign: 'left',
  metaAlign: 'left',
  textSize: 'md',
  ratingStyle: 'star',
  genreStyle: 'text',
  providerStyle: 'badges',
  providerShowName: true,
  metaLayout: 'inline',
  gap: 'normal',
  showLogo: true,
  titleStyle: defaultTitleStyle(),
});

function normalizeColor(value: unknown, fallback: string) {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : fallback;
}

function normalizeTitleStyle(
  incoming: Partial<CardTitleStyle> | null | undefined,
): CardTitleStyle {
  const base = defaultTitleStyle();
  if (!incoming || typeof incoming !== 'object') {
    return base;
  }
  const fontFamily =
    incoming.fontFamily === 'system' ||
    incoming.fontFamily === 'serif' ||
    incoming.fontFamily === 'mono'
      ? incoming.fontFamily
      : 'outfit';
  const fontSize =
    incoming.fontSize === 'sm' ||
    incoming.fontSize === 'lg' ||
    incoming.fontSize === 'xl'
      ? incoming.fontSize
      : 'md';
  const fontWeight =
    incoming.fontWeight === '400' ||
    incoming.fontWeight === '500' ||
    incoming.fontWeight === '600' ||
    incoming.fontWeight === '700'
      ? incoming.fontWeight
      : '700';
  return {
    color: normalizeColor(incoming.color, base.color),
    fontFamily,
    fontSize,
    fontWeight,
  };
}

function asZone(value: unknown, fallback: CardMetaZone): CardMetaZone {
  return ZONES.includes(value as CardMetaZone) ? (value as CardMetaZone) : fallback;
}

export function normalizeCardAppearance(
  incoming: Partial<CardAppearanceSettings> | null | undefined,
): CardAppearanceSettings {
  const base = defaultCardAppearance();
  if (!incoming || typeof incoming !== 'object') {
    return base;
  }

  const byId = new Map<CardMetaFieldId, CardFieldConfig>();
  for (const field of base.fields) {
    byId.set(field.id, { ...field });
  }

  if (Array.isArray(incoming.fields)) {
    incoming.fields.forEach((raw, index) => {
      if (!raw || typeof raw !== 'object') {
        return;
      }
      const id = (raw as CardFieldConfig).id;
      if (!CARD_META_FIELD_IDS.includes(id)) {
        return;
      }
      const current = byId.get(id) ?? {
        id,
        visible: false,
        zone: 'bottom' as CardMetaZone,
        order: index,
      };
      byId.set(id, {
        id,
        visible: Boolean((raw as CardFieldConfig).visible),
        zone: asZone((raw as CardFieldConfig).zone, current.zone),
        order: Number.isFinite((raw as CardFieldConfig).order)
          ? Number((raw as CardFieldConfig).order)
          : current.order,
      });
    });
  }

  const fields = [...byId.values()].sort((left, right) => left.order - right.order);
  fields.forEach((field, index) => {
    field.order = index;
  });

  return {
    fields,
    titleAlign: incoming.titleAlign === 'center' ? 'center' : 'left',
    metaAlign: incoming.metaAlign === 'center' ? 'center' : 'left',
    textSize:
      incoming.textSize === 'sm' || incoming.textSize === 'lg' ? incoming.textSize : 'md',
    ratingStyle: incoming.ratingStyle === 'plain' ? 'plain' : 'star',
    genreStyle: incoming.genreStyle === 'badges' ? 'badges' : 'text',
    providerStyle:
      incoming.providerStyle === 'icons' || incoming.providerStyle === 'names'
        ? incoming.providerStyle
        : 'badges',
    providerShowName: incoming.providerShowName !== false,
    metaLayout: incoming.metaLayout === 'stack' ? 'stack' : 'inline',
    gap:
      incoming.gap === 'tight' || incoming.gap === 'roomy' ? incoming.gap : 'normal',
    showLogo: incoming.showLogo !== false,
    titleStyle: normalizeTitleStyle(incoming.titleStyle),
  };
}

export function cardAppearanceNeedsEnrichment(settings: CardAppearanceSettings) {
  return settings.fields.some(
    (field) =>
      field.visible &&
      (field.id === 'genres' ||
        field.id === 'runtime' ||
        field.id === 'seasons' ||
        field.id === 'providers' ||
        field.id === 'certification' ||
        field.id === 'quality'),
  );
}
