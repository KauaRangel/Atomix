"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/card";
import { Shelf, ShelfSlot } from "@/components/shelf";
import { apiFetch } from "@/lib/http";
import type { CatalogItem, ShelfConfig } from "@/lib/catalog";

export default function KidsPage() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [shelves, setShelves] = useState<Array<ShelfConfig & { items: CatalogItem[] }>>([]);

  useEffect(() => {
    void apiFetch("/libraries/kids")
      .then((response) => response.json())
      .then((payload: { items: CatalogItem[]; notice: string | null }) => {
        setItems(payload.items ?? []);
        setNotice(payload.notice);
      })
      .catch(() => setNotice("Não foi possível carregar a área infantil."));
    void apiFetch("/browse/kids")
      .then((response) => response.json())
      .then((payload: { shelves?: Array<ShelfConfig & { items: CatalogItem[] }> }) => {
        setShelves(payload.shelves ?? []);
      })
      .catch(() => undefined);
  }, []);

  return (
    <main className="page">
      <h1>Infantil</h1>
      {notice ? <p className="empty-note">{notice}</p> : null}
      {shelves.map((shelf, index) => (
        <ShelfSlot key={shelf.id} index={index}>
          <Shelf
            id={shelf.id}
            title={shelf.name}
            collectionFormat={shelf.collectionFormat}
            items={shelf.items}
            variant={shelf.cardLayout}
            mode={shelf.mode}
            cards={shelf.cards}
          />
        </ShelfSlot>
      ))}
      <div className="shelf-track shelf-track-vertical">
        {items.map((item) => (
          <Card key={`${item.type}-${item.tmdbId}`} item={item} />
        ))}
      </div>
    </main>
  );
}
