"use client";

import { useEffect, useMemo, useState } from "react";
import { usePlayback } from "@/components/playback-provider";
import { apiFetch } from "@/lib/http";

type Channel = {
  id: string;
  name: string;
  groupTitle: string | null;
  logoUrl: string | null;
  sourceName: string;
  playItemId: string;
};

type ChannelsResponse = {
  items: Channel[];
  groups: string[];
};

export function LiveTvPage() {
  const { watch } = usePlayback();
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [data, setData] = useState<ChannelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams();
      if (q.trim()) {
        params.set("q", q.trim());
      }
      if (group.trim()) {
        params.set("group", group.trim());
      }
      void apiFetch(`/iptv/channels?${params.toString()}`)
        .then(async (response) => {
          if (!response.ok) {
            throw new Error("Não foi possível carregar os canais.");
          }
          return (await response.json()) as ChannelsResponse;
        })
        .then((payload) => {
          if (!cancelled) {
            setData(payload);
            setError(null);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Falha ao carregar.");
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, group]);

  const groups = useMemo(() => data?.groups ?? [], [data]);
  const items = data?.items ?? [];

  return (
    <section className="live-tv">
      <header className="live-tv-head">
        <h1>TV ao Vivo</h1>
        <p>Canais sincronizados das suas listas M3U/M3U8.</p>
      </header>

      <div className="live-tv-toolbar">
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Buscar canal"
          aria-label="Buscar canal"
        />
        <select
          value={group}
          onChange={(event) => setGroup(event.target.value)}
          aria-label="Categoria"
        >
          <option value="">Todas as categorias</option>
          {groups.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      {loading ? <p className="empty-note">Carregando canais…</p> : null}
      {error ? <p className="settings-error">{error}</p> : null}
      {!loading && !error && items.length === 0 ? (
        <p className="empty-note">
          Nenhum canal ao vivo. Crie uma lista própria em Configurações → TV ao Vivo e importe um M3U.
        </p>
      ) : null}

      <div className="live-tv-grid">
        {items.map((channel) => (
          <button
            key={channel.id}
            type="button"
            className="live-tv-card"
            onClick={() =>
              watch({
                itemId: channel.playItemId,
                title: channel.name,
                meta: channel.groupTitle || channel.sourceName,
              })
            }
          >
            {channel.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={channel.logoUrl} alt="" loading="lazy" />
            ) : (
              <span className="live-tv-fallback" aria-hidden>
                {channel.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="live-tv-name">{channel.name}</span>
            <span className="live-tv-meta">{channel.groupTitle || channel.sourceName}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
