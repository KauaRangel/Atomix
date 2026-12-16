"use client";

import { useMemo } from "react";
import type { CatalogArea } from "@/lib/catalog";
import { useCatalog } from "@/lib/use-catalog";
import { mainNav } from "@/lib/nav";

const AREA_BY_HREF: Record<string, CatalogArea> = {
  "/": "home",
  "/filmes": "movies",
  "/series": "series",
  "/animes": "animes",
};

export type DisplayPage = {
  id: string;
  label: string;
  area: CatalogArea | null;
};

export function navDisplayPages(): DisplayPage[] {
  return mainNav.flatMap((item) => {
    const area = AREA_BY_HREF[item.href];
    if (!area) {
      return [];
    }
    return [{ id: area, label: item.label, area }];
  });
}

function pageForSection(item: { id: string; name: string; href: string; builtin: boolean }): DisplayPage | null {
  if (item.id === "home" || item.href === "/") {
    return { id: "home", label: item.name, area: "home" };
  }
  if (item.id === "movies" || item.href === "/filmes") {
    return { id: "movies", label: item.name, area: "movies" };
  }
  if (item.id === "series" || item.href === "/series") {
    return { id: "series", label: item.name, area: "series" };
  }
  if (item.id === "tv" || item.href === "/tv") {
    return { id: "tv", label: item.name, area: null };
  }
  if (item.id === "kids" || item.href === "/infantil") {
    return { id: "kids", label: item.name, area: null };
  }
  if (!item.builtin) {
    return { id: `section:${item.id}`, label: item.name, area: null };
  }
  return null;
}

export function isCatalogArea(value: string): value is CatalogArea {
  return value === "home" || value === "movies" || value === "series" || value === "animes";
}

export function useDisplayPages() {
  const nav = useCatalog<Array<{ id: string; name: string }>>("/libraries/nav");
  const navigation = useCatalog<{
    sections: Array<{ id: string; name: string; href: string; enabled: boolean; builtin: boolean }>;
  }>("/navigation");
  return useMemo(() => {
    const sections = navigation.data?.sections?.filter((item) => item.enabled) ?? [];
    const pages: DisplayPage[] = [];
    if (sections.length === 0) {
      pages.push(...navDisplayPages());
    }
    for (const item of sections) {
      const page = pageForSection(item);
      if (page) {
        pages.push(page);
      }
    }
    for (const item of nav.data ?? []) {
      pages.push({ id: `library:${item.id}`, label: item.name, area: null });
    }
    return pages;
  }, [nav.data, navigation.data]);
}
