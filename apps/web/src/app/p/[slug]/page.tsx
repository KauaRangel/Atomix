"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Hero } from "@/components/hero";
import { Shelf, ShelfSlot } from "@/components/shelf";
import { apiFetch } from "@/lib/http";
import type { CatalogItem, ShelfConfig } from "@/lib/catalog";

type SectionResponse = {
  shelves: Array<ShelfConfig & { items: CatalogItem[] }>;
};

export default function CustomSectionPage() {
  const params = useParams<{ slug: string }>();
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [data, setData] = useState<SectionResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch("/navigation")
      .then((response) => response.json())
      .then((payload: { sections: Array<{ id: string; slug: string; name: string }> }) => {
        const section = payload.sections.find((item) => item.slug === params.slug);
        if (!section) {
          setMessage("Esta seção não existe.");
          return;
        }
        setSectionId(section.id);
      })
      .catch(() => setMessage("Não foi possível abrir a seção."));
  }, [params.slug]);

  useEffect(() => {
    if (!sectionId) {
      return;
    }
    void apiFetch(`/browse/section/${encodeURIComponent(sectionId)}`)
      .then((response) => response.json())
      .then((payload: SectionResponse) => setData(payload))
      .catch(() => setMessage("Não foi possível carregar as prateleiras desta seção."));
  }, [sectionId]);

  return (
    <main className="page">
      {sectionId ? <Hero sectionId={sectionId} /> : null}
      {message ? <p className="empty-note">{message}</p> : null}
      {data?.shelves.length === 0 ? <p className="empty-note">Nenhuma prateleira aponta para esta seção.</p> : null}
      {data?.shelves.map((shelf, index) => (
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
    </main>
  );
}
