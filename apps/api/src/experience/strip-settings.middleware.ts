import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const HERO_KEYS = ['playSeconds', 'clipSeconds', 'gapSeconds', 'volume', 'audioEnabled', 'titlePresentation', 'mediaTypes', 'sectionIds', 'genreKeys', 'playbackMode'];
const FEATURE_KEYS = ['watchParty'];
const IMAGE_KEYS = ['source', 'downloadArtwork', 'saveArtworkToFolder'];
const CARD_APPEARANCE_KEYS = [
  'fields',
  'titleAlign',
  'metaAlign',
  'textSize',
  'ratingStyle',
  'genreStyle',
  'providerStyle',
  'providerShowName',
  'metaLayout',
  'gap',
  'showLogo',
  'titleStyle',
];
const CARD_APPEARANCE_FIELD_KEYS = ['id', 'visible', 'zone', 'order'];
const CARD_TITLE_STYLE_KEYS = ['color', 'fontFamily', 'fontSize', 'fontWeight'];
const PICTORIUM_KEYS = ['enabled', 'templateUrl'];
const FILTER_KEYS = [
  'id',
  'name',
  'format',
  'purpose',
  'areas',
  'pageIds',
  'imageUrl',
  'action',
  'enabled',
  'watchProviderIds',
  'companyIds',
  'characterIds',
  'group',
  'position',
];
const ACTION_KEYS = ['kind', 'genreId', 'mediaType'];
const SHELF_KEYS = [
  'id',
  'name',
  'areas',
  'mediaTypes',
  'cardLayout',
  'sort',
  'limit',
  'matchAll',
  'criteria',
  'source',
  'imageSource',
  'libraryId',
  'ownPage',
  'hidden',
  'position',
  'disabledAreas',
  'areaPositions',
  'optionalFilters',
  'mode',
  'collectionFormat',
  'pageIds',
  'cards',
  'externalSource',
];
const CARD_KEYS = [
  'id',
  'name',
  'format',
  'imageUrl',
  'mediaTypes',
  'genreIds',
  'companyIds',
  'watchProviderIds',
  'matchAll',
  'criteria',
  'optionalFilters',
];
const OPTIONAL_FILTER_KEYS = [
  'genres',
  'platforms',
  'year',
  'rating',
  'votes',
  'language',
  'country',
  'certification',
  'people',
  'collection',
  'studios',
  'libraryDate',
  'releaseWindow',
  'awards',
];
const CRITERIA_KEYS = [
  'genreIds',
  'excludeGenreIds',
  'yearFrom',
  'yearTo',
  'minRating',
  'maxRating',
  'minVotes',
  'maxVotes',
  'originalLanguage',
  'originalLanguages',
  'excludeLanguages',
  'originCountry',
  'certification',
  'certifications',
  'personIds',
  'excludePersonIds',
  'personDepartment',
  'watchProviderIds',
  'watchRegion',
  'collectionId',
  'companyIds',
  'excludeCompanyIds',
  'includeUnrated',
  'addedFrom',
  'addedTo',
  'releaseWindow',
  'awardIds',
  'awardMatch',
  'requirePoster',
  'excludeUnmatched',
  'localLibraryOnly',
];

@Injectable()
export class StripSettingsMiddleware implements NestMiddleware {
  use(request: Request, _response: Response, next: NextFunction) {
    if (request.body && typeof request.body === 'object') {
      const body = request.body as Record<string, unknown>;
      const nextBody: Record<string, unknown> = {};

      if ('hero' in body) {
        nextBody.hero = pick(body.hero, HERO_KEYS);
      }
      if ('features' in body) {
        nextBody.features = pick(body.features, FEATURE_KEYS);
      }
      if ('images' in body) {
        nextBody.images = pick(body.images, IMAGE_KEYS);
      }
      if ('cardAppearance' in body) {
        const appearance = pick(body.cardAppearance, CARD_APPEARANCE_KEYS) as Record<
          string,
          unknown
        >;
        if (Array.isArray(appearance.fields)) {
          appearance.fields = appearance.fields.map((field) =>
            pick(field, CARD_APPEARANCE_FIELD_KEYS),
          );
        }
        if ('titleStyle' in appearance) {
          appearance.titleStyle = pick(appearance.titleStyle, CARD_TITLE_STYLE_KEYS);
        }
        nextBody.cardAppearance = appearance;
      }
      if ('pictorium' in body) {
        nextBody.pictorium = pick(body.pictorium, PICTORIUM_KEYS);
      }
      if ('filters' in body && Array.isArray(body.filters)) {
        nextBody.filters = body.filters.map((item) => {
          const filter = pick(item, FILTER_KEYS) as Record<string, unknown>;
          if ('action' in filter) {
            filter.action = pick(filter.action, ACTION_KEYS);
          }
          return filter;
        });
      }
      if ('shelves' in body && Array.isArray(body.shelves)) {
        nextBody.shelves = body.shelves.map((item) => {
          const shelf = pick(item, SHELF_KEYS) as Record<string, unknown>;
          if ('criteria' in shelf) {
            shelf.criteria = pick(shelf.criteria, CRITERIA_KEYS);
          }
          if ('areaPositions' in shelf) {
            shelf.areaPositions = numberMap(shelf.areaPositions);
          }
          if ('optionalFilters' in shelf) {
            shelf.optionalFilters = pick(
              shelf.optionalFilters,
              OPTIONAL_FILTER_KEYS,
            );
          }
          if (Array.isArray(shelf.cards)) {
            shelf.cards = shelf.cards.map((card) => {
              const nextCard = pick(card, CARD_KEYS) as Record<string, unknown>;
              if ('criteria' in nextCard) {
                nextCard.criteria = pick(nextCard.criteria, CRITERIA_KEYS);
              }
              if ('optionalFilters' in nextCard) {
                nextCard.optionalFilters = pick(nextCard.optionalFilters, OPTIONAL_FILTER_KEYS);
              }
              return nextCard;
            });
          }
          if (shelf.libraryId === '') {
            shelf.libraryId = null;
          }
          return shelf;
        });
      }

      request.body = nextBody;
    }

    next();
  }
}

function pick(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const source = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const key of keys) {
    if (key in source) {
      next[key] = source[key];
    }
  }
  return next;
}

function numberMap(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const next: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const parsed = Number(raw);
    if (key && Number.isFinite(parsed)) {
      next[key] = parsed;
    }
  }
  return next;
}
