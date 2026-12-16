"use client";

import { readSession } from "@/lib/auth-session";
import {
  ACRYLIC_STORAGE_KEY,
  acrylicFor,
  readAcrylicMap,
  themeOwnerId,
} from "@/lib/acrylic";

export function currentAcrylicBackground(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const owner = themeOwnerId(readSession()?.activeProfileId);
  return acrylicFor(readAcrylicMap(window.localStorage.getItem(ACRYLIC_STORAGE_KEY)), owner);
}

export function applyAcrylicBackground(enabled: boolean) {
  if (enabled) {
    document.documentElement.setAttribute("data-acrylic-bg", "on");
    return;
  }
  document.documentElement.removeAttribute("data-acrylic-bg");
}

export function applyStoredAcrylicBackground() {
  applyAcrylicBackground(currentAcrylicBackground());
}

export function saveAcrylicBackground(enabled: boolean) {
  const owner = themeOwnerId(readSession()?.activeProfileId);
  const map = readAcrylicMap(window.localStorage.getItem(ACRYLIC_STORAGE_KEY));
  map[owner] = enabled;
  window.localStorage.setItem(ACRYLIC_STORAGE_KEY, JSON.stringify(map));
  applyAcrylicBackground(enabled);
  window.dispatchEvent(new Event("atomix-acrylic"));
}
