"use client";

import { readSession } from "@/lib/auth-session";
import {
  THEME_STORAGE_KEY,
  themeFor,
  themeOwnerId,
  readThemeMap,
  type ThemeId,
} from "@/lib/theme";

export function currentTheme(): ThemeId {
  if (typeof window === "undefined") {
    return "atomix";
  }
  const owner = themeOwnerId(readSession()?.activeProfileId);
  return themeFor(readThemeMap(window.localStorage.getItem(THEME_STORAGE_KEY)), owner);
}

export function applyTheme(theme: ThemeId) {
  if (theme === "atomix") {
    document.documentElement.removeAttribute("data-theme");
    return;
  }
  document.documentElement.setAttribute("data-theme", theme);
}

export function applyStoredTheme() {
  applyTheme(currentTheme());
}

export function saveTheme(theme: ThemeId) {
  const owner = themeOwnerId(readSession()?.activeProfileId);
  const map = readThemeMap(window.localStorage.getItem(THEME_STORAGE_KEY));
  map[owner] = theme;
  window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(map));
  applyTheme(theme);
  window.dispatchEvent(new Event("atomix-theme"));
}
