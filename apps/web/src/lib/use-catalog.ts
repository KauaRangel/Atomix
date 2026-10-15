"use client";

import { useEffect, useState } from "react";
import { CatalogRequestError, fetchCatalog } from "@/lib/catalog";

type CatalogState<T> = {
  status: "loading" | "ok" | "error";
  data: T | null;
  message: string | null;
};

export function useCatalog<T>(path: string | null): CatalogState<T> {
  const [state, setState] = useState<CatalogState<T>>({
    status: "loading",
    data: null,
    message: null,
  });

  useEffect(() => {
    if (!path) {
      return;
    }

    const controller = new AbortController();

    fetchCatalog<T>(path, controller.signal)
      .then((data) => {
        setState({ status: "ok", data, message: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        const message =
          error instanceof CatalogRequestError
            ? error.message
            : "Não foi possível conectar à API do Atomix.";
        setState({ status: "error", data: null, message });
      });

    return () => controller.abort();
  }, [path]);

  if (!path) {
    return { status: "ok", data: null, message: null };
  }

  return state;
}
