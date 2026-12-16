"use client";

import { useEffect } from "react";
import { readClientMode } from "@/lib/client-mode";

/** Mantém data-client alinhado após navegação SPA. */
export function ClientModeSync() {
  useEffect(() => {
    const mode = readClientMode();
    document.documentElement.setAttribute("data-client", mode);
    document.documentElement.classList.toggle("is-tv-client", mode === "tv");
  }, []);
  return null;
}
