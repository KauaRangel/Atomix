"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Card } from "@/components/card";
import { HeroSkeleton, ShelfSkeleton } from "@/components/catalog-skeleton";
import { Hero } from "@/components/hero";
import { Shelf, ShelfSlot } from "@/components/shelf";
import { apiFetch } from "@/lib/http";
import type { CatalogItem, HeroPlaylist } from "@/lib/catalog";

type CollectionShelfRow = {
  id: string;
  name: string;
  items: CatalogItem[];
};

type CollectionPayload = {
  title?: string;
  autoShelves?: boolean;
  shelves?: CollectionShelfRow[];
  items?: CatalogItem[];
  hero?: HeroPlaylist | null;
  notice?: string | null;
  message?: string;
  pendingEnrichment?: boolean;
};

function applyCollectionPayload(payload: CollectionPayload) {
  const rows = Array.isArray(payload.shelves) ? payload.shelves : [];
  const useAuto = payload.autoShelves !== false && rows.length > 0;
  return {
    title: payload.title?.trim() || "Coleção",
    autoShelves: useAuto,
    shelves: useAuto ? rows.filter((row) => (row.items?.length ?? 0) > 0) : [],
    flatItems: useAuto ? [] : (payload.items ?? rows[0]?.items ?? []),
    hero: payload.hero?.items?.length ? payload.hero : null,
    notice: payload.notice ?? null,
    pendingEnrichment: Boolean(payload.pendingEnrichment),
  };
}

export default function CollectionPage() {
  const params = useParams<{ shelfId: string; cardId: string }>();
  const [title, setTitle] = useState("Coleção");
  const [shelves, setShelves] = useState<CollectionShelfRow[]>([]);
  const [flatItems, setFlatItems] = useState<CatalogItem[]>([]);
  const [autoShelves, setAutoShelves] = useState(true);
  const [hero, setHero] = useState<HeroPlaylist | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loadingShelves, setLoadingShelves] = useState(true);
  const [loadingHero, setLoadingHero] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 45_000);
    setLoadingShelves(true);
    setLoadingHero(true);
    setHero(null);

    const basePath = `/browse/collection/${params.shelfId}/${params.cardId}`;

    async function loadPhase(phase: "fast" | "full") {
      const response = await apiFetch(`${basePath}?phase=${phase}`, {
        signal: controller.signal,
      });
      const payload = (await response.json()) as CollectionPayload;
      if (cancelled) {
        return null;
      }
      if (!response.ok) {
        setNotice(payload.message ?? "Coleção não encontrada.");
        setShelves([]);
        setFlatItems([]);
        setHero(null);
        return null;
      }
      return applyCollectionPayload(payload);
    }

    void (async () => {
      try {
        const fast = await loadPhase("fast");
        if (cancelled) {
          return;
        }
        if (fast) {
          setTitle(fast.title);
          setAutoShelves(fast.autoShelves);
          setShelves(fast.shelves);
          setFlatItems(fast.flatItems);
          setNotice(fast.notice);
          // Fase rápida não traz Hero — só prateleiras.
          if (fast.hero) {
            setHero(fast.hero);
            setLoadingHero(false);
          }
        }
        const hasFastContent =
          (fast?.shelves.length ?? 0) > 0 || (fast?.flatItems.length ?? 0) > 0;
        if (hasFastContent || !fast?.pendingEnrichment) {
          setLoadingShelves(false);
        }
        if (!fast?.pendingEnrichment) {
          setLoadingHero(false);
          return;
        }

        const full = await loadPhase("full");
        if (cancelled || !full) {
          if (!cancelled) {
            setLoadingShelves(false);
            setLoadingHero(false);
          }
          return;
        }
        setTitle(full.title);
        setAutoShelves(full.autoShelves);
        setShelves(full.shelves);
        setFlatItems(full.flatItems);
        setHero(full.hero);
        setNotice(full.notice);
        setLoadingShelves(false);
        setLoadingHero(false);
      } catch (error: unknown) {
        if (cancelled) {
          return;
        }
        const aborted =
          (error instanceof DOMException && error.name === "AbortError") ||
          (error instanceof Error && error.name === "AbortError");
        setNotice(
          aborted
            ? "A coleção demorou demais para carregar. Tente de novo."
            : "Não foi possível abrir a coleção.",
        );
        setShelves([]);
        setFlatItems([]);
        setHero(null);
        setLoadingShelves(false);
        setLoadingHero(false);
      } finally {
        window.clearTimeout(timeout);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [params.cardId, params.shelfId]);

  return (
    <main className="page">
      <div className="content-stack">
        <h1 className="sr-only">{title}</h1>
        {loadingHero ? (
          <HeroSkeleton />
        ) : hero ? (
          <Hero playlist={hero} headingLevel={1} />
        ) : null}
        {notice ? <p className="empty-note">{notice}</p> : null}
        {loadingShelves && shelves.length === 0 && flatItems.length === 0 ? (
          <div aria-busy="true">
            <p className="sr-only">Carregando coleção</p>
            <ShelfSkeleton />
            <ShelfSkeleton />
          </div>
        ) : null}
        {autoShelves && shelves.length > 0
          ? shelves.map((shelf, index) => (
              <ShelfSlot key={shelf.id} index={index}>
                <Shelf
                  id={`${params.shelfId}-${params.cardId}-${shelf.id}`}
                  title={shelf.name}
                  items={shelf.items}
                  variant="vertical"
                />
              </ShelfSlot>
            ))
          : null}
        {!autoShelves && flatItems.length > 0 ? (
          <div className="shelf-track shelf-track-vertical">
            {flatItems.map((item) => (
              <Card key={`${item.type}-${item.tmdbId}`} item={item} />
            ))}
          </div>
        ) : null}
      </div>
    </main>
  );
}
