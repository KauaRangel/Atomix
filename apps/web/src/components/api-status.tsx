"use client";

import { useEffect, useState } from "react";
import { apiBase } from "@/lib/http";

type HealthResponse = {
  status?: string;
  database?: string;
};

type StatusState = "loading" | "ok" | "error";

export function ApiStatus() {
  const [state, setState] = useState<StatusState>("loading");
  const [detail, setDetail] = useState("Consultando a API...");
  const apiUrl = apiBase;

  useEffect(() => {
    const controller = new AbortController();

    async function loadHealth() {
      try {
        const response = await fetch(`${apiUrl}/health`, {
          signal: controller.signal,
        });
        const payload = (await response.json()) as HealthResponse;

        if (response.ok && payload.status === "ok") {
          setState("ok");
          setDetail(
            `API disponível. Banco de dados: ${payload.database ?? "desconhecido"}.`,
          );
          return;
        }

        setState("error");
        setDetail("A API respondeu, mas o serviço não está saudável.");
      } catch {
        setState("error");
        setDetail(
          apiUrl
            ? `Não foi possível conectar em ${apiUrl}/health. Suba o PostgreSQL e a API.`
            : "Não foi possível conectar à API do Atomix.",
        );
      }
    }

    void loadHealth();

    return () => controller.abort();
  }, [apiUrl]);

  return (
    <p className={`status-note status-${state}`} role="status">
      {detail}
    </p>
  );
}
