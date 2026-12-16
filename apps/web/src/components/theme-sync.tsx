"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { applyStoredAcrylicBackground } from "@/lib/acrylic-client";
import { applyStoredTheme } from "@/lib/theme-client";

export function ThemeSync() {
  const pathname = usePathname();

  useEffect(() => {
    applyStoredTheme();
    applyStoredAcrylicBackground();
  }, [pathname]);

  useEffect(() => {
    function refresh() {
      applyStoredTheme();
      applyStoredAcrylicBackground();
    }
    window.addEventListener("atomix-theme", refresh);
    window.addEventListener("atomix-acrylic", refresh);
    window.addEventListener("atomix-profile-changed", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("atomix-theme", refresh);
      window.removeEventListener("atomix-acrylic", refresh);
      window.removeEventListener("atomix-profile-changed", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return (
    <div className="theme-scene" aria-hidden="true">
      <span className="theme-blob theme-blob-1" />
      <span className="theme-blob theme-blob-2" />
      <span className="theme-blob theme-blob-3" />
    </div>
  );
}
