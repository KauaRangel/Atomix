"use client";

import { useEffect } from "react";
import { readClientMode } from "@/lib/client-mode";
import { TvSpatialNav } from "@/components/tv-spatial-nav";
import { useIsTvClient } from "@/lib/use-client-mode";

/** Mantém data-client alinhado após navegação SPA. */
export function ClientModeSync() {
  const isTv = useIsTvClient();

  useEffect(() => {
    const mode = readClientMode();
    document.documentElement.setAttribute("data-client", mode);
    document.documentElement.classList.toggle("is-tv-client", mode === "tv");
  }, []);

  return isTv ? <TvSpatialNav /> : null;
}
