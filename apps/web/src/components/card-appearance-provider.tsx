"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  defaultCardAppearance,
  normalizeCardAppearance,
  type CardAppearanceSettings,
} from "@/lib/card-appearance";
import { apiFetch } from "@/lib/http";

const CardAppearanceContext = createContext<CardAppearanceSettings>(
  defaultCardAppearance(),
);

export function CardAppearanceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<CardAppearanceSettings>(
    defaultCardAppearance,
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await apiFetch("/settings");
        if (!response.ok || cancelled) {
          return;
        }
        const body = (await response.json()) as {
          cardAppearance?: Partial<CardAppearanceSettings>;
        };
        if (!cancelled) {
          setSettings(normalizeCardAppearance(body.cardAppearance));
        }
      } catch {
        // Mantém o padrão (cards sem metadados visíveis).
      }
    }

    void load();

    function onChanged(event: Event) {
      const detail = (event as CustomEvent<Partial<CardAppearanceSettings>>)
        .detail;
      if (detail) {
        setSettings(normalizeCardAppearance(detail));
        return;
      }
      void load();
    }

    window.addEventListener("atomix-card-appearance", onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("atomix-card-appearance", onChanged);
    };
  }, []);

  return (
    <CardAppearanceContext.Provider value={settings}>
      {children}
    </CardAppearanceContext.Provider>
  );
}

export function useCardAppearance() {
  return useContext(CardAppearanceContext);
}

export function publishCardAppearance(settings: CardAppearanceSettings) {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent("atomix-card-appearance", {
      detail: normalizeCardAppearance(settings),
    }),
  );
}
