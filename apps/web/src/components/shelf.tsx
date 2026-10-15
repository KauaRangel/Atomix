"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Card } from "@/components/card";
import { Top10Card } from "@/components/top10-card";
import type { CatalogItem } from "@/lib/catalog";

export type ShelfProps = {
  id: string;
  title: string;
  description?: string;
  items: CatalogItem[];
  variant?: "vertical" | "horizontal" | "top10";
  emptyMessage?: string;
};

export function Shelf({
  id,
  title,
  description,
  items,
  variant = "vertical",
  emptyMessage = "Nenhum título para mostrar agora.",
}: ShelfProps) {
  const headingId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);

  useEffect(() => {
    const node = scrollerRef.current;

    if (!node) {
      return;
    }

    const update = () => {
      setCanScroll(node.scrollWidth > node.clientWidth + 8);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [items]);

  function scrollByDirection(direction: -1 | 1) {
    const node = scrollerRef.current;
    if (!node) {
      return;
    }
    node.scrollBy({ left: direction * node.clientWidth * 0.8, behavior: "smooth" });
  }

  return (
    <section className="shelf" aria-labelledby={headingId}>
      <div className="shelf-header">
        <div className="section-heading">
          <h2 id={headingId}>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {canScroll ? (
          <div className="shelf-controls">
            <button
              type="button"
              className="icon-button"
              aria-label={`Rolar ${title} para a esquerda`}
              onClick={() => scrollByDirection(-1)}
            >
              ‹
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Rolar ${title} para a direita`}
              onClick={() => scrollByDirection(1)}
            >
              ›
            </button>
          </div>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="empty-note">{emptyMessage}</p>
      ) : (
        <div ref={scrollerRef} className="shelf-track">
          {items.map((item, index) =>
            variant === "top10" ? (
              <Top10Card
                key={`${id}-${item.type}-${item.tmdbId}`}
                item={item}
                rank={index + 1}
                orientation="vertical"
              />
            ) : (
              <Card
                key={`${id}-${item.type}-${item.tmdbId}`}
                item={item}
                orientation={variant}
              />
            ),
          )}
        </div>
      )}
    </section>
  );
}
