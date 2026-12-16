"use client";

import { useEffect } from "react";
import { restoreAcrylicBackdrop } from "@/components/page-acrylic-backdrop";

/**
 * Na ficha de filme/série: esconde o fundo global (CSS) e, ao sair,
 * pede para o backdrop acrílico reaparecer — sem depender de :has().
 */
export function AcrylicDetailsMark() {
  useEffect(() => {
    document.documentElement.setAttribute("data-acrylic-details", "on");
    return () => {
      document.documentElement.removeAttribute("data-acrylic-details");
      restoreAcrylicBackdrop();
    };
  }, []);

  return null;
}
