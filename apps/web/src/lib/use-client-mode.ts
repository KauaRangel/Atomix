"use client";

import { useSyncExternalStore } from "react";
import { readClientMode, type AtomixClientMode } from "@/lib/client-mode";

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function getSnapshot(): AtomixClientMode {
  return readClientMode();
}

function getServerSnapshot(): AtomixClientMode {
  return "web";
}

export function useClientMode(): AtomixClientMode {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useIsTvClient(): boolean {
  return useClientMode() === "tv";
}
