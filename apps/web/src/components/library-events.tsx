"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { readSession } from "@/lib/auth-session";
import { apiBase } from "@/lib/http";

export function libraryEventShouldRefresh(data: string) {
  try {
    const payload = JSON.parse(data) as { type?: string };
    return payload.type === "library";
  } catch {
    return false;
  }
}

export function LibraryEvents() {
  const pathname = usePathname();

  useEffect(() => {
    let source: EventSource | null = null;
    let timer = 0;
    let stopped = false;

    const open = () => {
      const token = readSession()?.token;
      if (!token || stopped) {
        return;
      }
      source = new EventSource(
        `${apiBase}/libraries/events?token=${encodeURIComponent(token)}`,
      );
      source.onmessage = (event) => {
        if (libraryEventShouldRefresh(event.data)) {
          window.dispatchEvent(new Event("atomix-catalog-changed"));
        }
        try {
          const payload = JSON.parse(event.data) as { type?: string };
          if (payload.type === "task") {
            window.dispatchEvent(new Event("atomix-tasks-changed"));
          }
        } catch {
          return;
        }
      };
      source.onerror = () => {
        source?.close();
        source = null;
        if (!stopped) {
          timer = window.setTimeout(open, 5000);
        }
      };
    };

    open();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      source?.close();
    };
  }, [pathname]);

  return null;
}
