"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/http";

type RequestStatus = "pending" | "active" | "rejected" | "expired";

type RequestItem = {
  id: string;
  name: string;
  status: RequestStatus;
  requestedAt: string;
  expiresAt: string | null;
};

type RequestCounts = {
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
};

type RequestPayload = {
  items: RequestItem[];
  counts: RequestCounts;
};

const FILTERS: Array<{ id: RequestStatus; label: string; count: keyof RequestCounts }> = [
  { id: "pending", label: "Pendentes", count: "pending" },
  { id: "active", label: "Aprovadas", count: "approved" },
  { id: "rejected", label: "Recusadas", count: "rejected" },
  { id: "expired", label: "Expiradas", count: "expired" },
];

const EMPTY: Record<RequestStatus, string> = {
  pending: "Nenhuma solicitação aguardando análise.",
  active: "Nenhuma conta aprovada por esta lista.",
  rejected: "Nenhuma solicitação recusada.",
  expired: "Nenhuma solicitação expirada.",
};

export function AccessRequests() {
  const [payload, setPayload] = useState<RequestPayload | null>(null);
  const [filter, setFilter] = useState<RequestStatus>("pending");
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<"saved" | "error">("saved");
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    void apiFetch("/auth/requests")
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as
          | (Partial<RequestPayload> & { message?: string })
          | null;
        if (!response.ok || !body || !Array.isArray(body.items) || !body.counts) {
          setMessage(body?.message ?? "Não foi possível carregar as solicitações.");
          setMessageTone("error");
          setPayload({ items: [], counts: { pending: 0, approved: 0, rejected: 0, expired: 0 } });
          return;
        }
        setPayload({ items: body.items, counts: body.counts });
      })
      .catch(() => {
        setMessage("Não foi possível carregar as solicitações.");
        setMessageTone("error");
      });
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(id: string, decision: "approve" | "reject") {
    if (busyId) {
      return;
    }
    setBusyId(id);
    setMessage(null);
    const response = await apiFetch(`/auth/requests/${id}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    });
    const body = (await response.json().catch(() => null)) as { message?: string; status?: string } | null;
    if (!response.ok) {
      setBusyId(null);
      setMessage(body?.message ?? "Não foi possível decidir a solicitação.");
      setMessageTone("error");
      return;
    }
    const nextStatus: RequestStatus = decision === "approve" ? "active" : "rejected";
    setPayload((current) => {
      if (!current) {
        return current;
      }
      const target = current.items.find((item) => item.id === id);
      if (!target || target.status !== "pending") {
        return current;
      }
      return {
        items: current.items.map((item) => (item.id === id ? { ...item, status: nextStatus } : item)),
        counts: {
          ...current.counts,
          pending: Math.max(0, current.counts.pending - 1),
          approved: current.counts.approved + (decision === "approve" ? 1 : 0),
          rejected: current.counts.rejected + (decision === "reject" ? 1 : 0),
        },
      };
    });
    setMessage(decision === "approve" ? "Solicitação aprovada." : "Solicitação recusada.");
    setMessageTone("saved");
    setBusyId(null);
    load();
  }

  const visible = payload?.items.filter((item) => item.status === filter) ?? [];

  return (
    <div className="requests-page">
      <div className="requests-summary" aria-label="Resumo das solicitações">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`requests-filter${filter === item.id ? " is-selected" : ""}`}
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            <span>{item.label}</span>
            <strong>{payload ? payload.counts[item.count] : "…"}</strong>
          </button>
        ))}
      </div>
      {message ? (
        <p className="settings-status" data-state={messageTone} role="status">
          {message}
        </p>
      ) : null}
      {payload === null ? <p className="requests-empty">Carregando solicitações…</p> : null}
      {payload && visible.length === 0 ? <p className="requests-empty">{EMPTY[filter]}</p> : null}
      <ul className="requests-list">
        {visible.map((item) => {
          const busy = busyId === item.id;
          return (
            <li key={item.id} className="requests-card">
              <span className="requests-avatar" aria-hidden="true">
                {item.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="requests-copy">
                <strong>{item.name}</strong>
                <p>
                  Solicitação de acesso
                  <span> · {formatWhen(item.requestedAt)}</span>
                  {item.status === "pending" && item.expiresAt ? <span> · expira {formatWhen(item.expiresAt)}</span> : null}
                </p>
              </div>
              <span className={`requests-state is-${item.status}`}>{statusLabel(item.status)}</span>
              {item.status === "pending" ? (
                <div className="requests-actions">
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={busyId !== null}
                    onClick={() => void decide(item.id, "approve")}
                  >
                    {busy ? "Aprovando…" : "Aprovar"}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={busyId !== null}
                    onClick={() => void decide(item.id, "reject")}
                  >
                    {busy ? "Recusando…" : "Recusar"}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function statusLabel(status: RequestStatus) {
  if (status === "pending") return "Pendente";
  if (status === "active") return "Aprovada";
  if (status === "rejected") return "Recusada";
  return "Expirada";
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
