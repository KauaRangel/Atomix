"use client";

import type { CatalogItem } from "@/lib/catalog";
import {
  fieldsForZone,
  titleFontSizeRem,
  titleFontStack,
  type CardAppearanceSettings,
  type CardMetaFieldId,
  type CardMetaZone,
} from "@/lib/card-appearance";
import { mediaSrc } from "@/lib/http";
import { StarIcon } from "@/components/icons";

type CardMetaProps = {
  item: CatalogItem;
  settings: CardAppearanceSettings;
  zone: CardMetaZone;
};

function formatRating(value: number) {
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

function formatVotes(value: number) {
  if (value >= 1000) {
    return `${(value / 1000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })} mil`;
  }
  return value.toLocaleString("pt-BR");
}

function formatRuntime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) {
    return `${rest} min`;
  }
  if (rest <= 0) {
    return `${hours} h`;
  }
  return `${hours} h ${rest} min`;
}

function formatSeasons(item: CatalogItem) {
  const parts: string[] = [];
  if (item.seasonCount && item.seasonCount > 0) {
    parts.push(
      item.seasonCount === 1 ? "1 temporada" : `${item.seasonCount} temporadas`,
    );
  }
  if (item.episodeCount && item.episodeCount > 0) {
    parts.push(
      item.episodeCount === 1 ? "1 episódio" : `${item.episodeCount} episódios`,
    );
  }
  return parts.join(" · ") || null;
}

function genreLabels(item: CatalogItem) {
  if (item.genres?.length) {
    return item.genres.map((genre) => genre.name).filter(Boolean);
  }
  return [];
}

function providerEntries(item: CatalogItem) {
  if (item.watchProviders?.length) {
    return item.watchProviders.filter(
      (provider) => provider.id > 0 && Boolean(provider.name?.trim()),
    );
  }
  return [];
}

function resolveFieldValue(
  id: CardMetaFieldId,
  item: CatalogItem,
  settings: CardAppearanceSettings,
): string | null {
  switch (id) {
    case "title":
      return item.title?.trim() || null;
    case "year":
      return item.year?.trim() || null;
    case "rating":
      return typeof item.rating === "number" && item.rating > 0
        ? formatRating(item.rating)
        : null;
    case "voteCount":
      return typeof item.voteCount === "number" && item.voteCount > 0
        ? formatVotes(item.voteCount)
        : null;
    case "genres": {
      const names = genreLabels(item);
      return names.length ? names.join(settings.genreStyle === "badges" ? "\0" : " · ") : null;
    }
    case "runtime":
      return typeof item.runtimeMinutes === "number" && item.runtimeMinutes > 0
        ? formatRuntime(item.runtimeMinutes)
        : null;
    case "certification":
      return item.certification?.trim() || null;
    case "quality":
      return item.qualityLabel?.trim() || null;
    case "seasons":
      return item.type === "series" ? formatSeasons(item) : null;
    case "providers":
      return providerEntries(item).length ? "providers" : null;
    default:
      return null;
  }
}

function MetaChip({ children }: { children: React.ReactNode }) {
  return <span className="media-card-chip">{children}</span>;
}

function FieldContent({
  id,
  item,
  settings,
  value,
}: {
  id: CardMetaFieldId;
  item: CatalogItem;
  settings: CardAppearanceSettings;
  value: string;
}) {
  if (id === "title") {
    const titleStyle = settings.titleStyle;
    return (
      <strong
        className="media-card-title"
        style={{
          color: titleStyle.color,
          fontFamily: titleFontStack(titleStyle.fontFamily),
          fontSize: titleFontSizeRem(titleStyle.fontSize),
          fontWeight: Number(titleStyle.fontWeight),
        }}
      >
        {value}
      </strong>
    );
  }

  if (id === "rating") {
    return (
      <span className="media-card-rating">
        {settings.ratingStyle === "star" ? <StarIcon className="media-card-star" /> : null}
        {settings.ratingStyle === "plain" ? <span className="media-card-rating-label">Nota </span> : null}
        <em>{value}</em>
      </span>
    );
  }

  if (id === "voteCount") {
    return <span className="media-card-votes">{value} aval.</span>;
  }

  if (id === "genres") {
    const names = genreLabels(item);
    if (!names.length) {
      return null;
    }
    if (settings.genreStyle === "badges") {
      return (
        <span className="media-card-genre-list">
          {names.map((name) => (
            <MetaChip key={name}>{name}</MetaChip>
          ))}
        </span>
      );
    }
    return <span className="media-card-genres">{names.join(" · ")}</span>;
  }

  if (id === "certification" || id === "quality") {
    return <MetaChip>{value}</MetaChip>;
  }

  if (id === "providers") {
    const providers = providerEntries(item);
    if (!providers.length) {
      return null;
    }
    const style = settings.providerStyle;
    return (
      <span className={`media-card-providers is-${style}`}>
        {providers.map((provider) => {
          const logo = provider.logoUrl ? mediaSrc(provider.logoUrl, "thumb") : null;
          const showIcon = style === "icons" || style === "badges";
          const showName =
            style === "names" ||
            (style === "badges" && settings.providerShowName) ||
            (style === "icons" && (!logo || settings.providerShowName));
          if (style === "icons" && logo && !settings.providerShowName) {
            return (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={provider.id}
                className="media-card-provider-logo"
                src={logo}
                alt=""
                title={provider.name}
              />
            );
          }
          return (
            <span key={provider.id} className="media-card-provider">
              {showIcon && logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="media-card-provider-logo" src={logo} alt="" />
              ) : null}
              {showName ? <em>{provider.name}</em> : null}
            </span>
          );
        })}
      </span>
    );
  }

  return <span>{value}</span>;
}

export function CardMetaZone({ item, settings, zone }: CardMetaProps) {
  const fields = fieldsForZone(settings, zone)
    .map((field) => {
      const value = resolveFieldValue(field.id, item, settings);
      return value ? { field, value } : null;
    })
    .filter(Boolean) as Array<{ field: { id: CardMetaFieldId }; value: string }>;

  if (!fields.length) {
    return null;
  }

  const align =
    zone === "bottom" || zone === "below"
      ? settings.titleAlign
      : settings.metaAlign;

  return (
    <div
      className={`media-card-meta media-card-meta-${zone} is-${settings.metaLayout} is-gap-${settings.gap} is-size-${settings.textSize} is-align-${align}`}
    >
      {fields.map(({ field, value }) => (
        <div key={field.id} className={`media-card-meta-item is-${field.id}`}>
          <FieldContent
            id={field.id}
            item={item}
            settings={settings}
            value={value}
          />
        </div>
      ))}
    </div>
  );
}

export function cardHasVisibleMeta(
  item: CatalogItem,
  settings: CardAppearanceSettings,
) {
  return (["top", "bottom", "below"] as CardMetaZone[]).some((zone) =>
    fieldsForZone(settings, zone).some(
      (field) => resolveFieldValue(field.id, item, settings) !== null,
    ),
  );
}
