"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ShelfSkeleton } from "@/components/catalog-skeleton";
import { Card } from "@/components/card";
import { ChevronLeftIcon, ChevronRightIcon, RefreshIcon } from "@/components/icons";
import { Top10Card } from "@/components/top10-card";
import type { CardLayout, CatalogItem, CollectionCardConfig, ShelfConfig } from "@/lib/catalog";
import { imageAlreadyLoaded, preloadImage, rememberImage } from "@/lib/known-image";
import { mediaSrc } from "@/lib/http";
import {
  shelfAlignedScrollTarget,
  shelfLoopCenteredScroll,
  shelfLoopNeedsNormalize,
  shelfLoopPhase,
  shelfNearestCardIndex,
  shelfPageCardCount,
} from "@/lib/shelf-loop";

/** Três cópias no DOM para loop visual — não altera a biblioteca. */
const SHELF_LOOP_COPIES = 3;

export type ShelfProps = {
  id: string;
  title: string;
  description?: string;
  items: CatalogItem[];
  variant?: CardLayout;
  emptyMessage?: string;
  preview?: boolean;
  mode?: ShelfConfig["mode"];
  cards?: CollectionCardConfig[];
  collectionFormat?: ShelfConfig["collectionFormat"];
  refreshable?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
};

function CollectionTile({
  imageUrl,
  href,
  preview,
  format,
  label,
}: {
  imageUrl: string | null;
  href: string;
  preview: boolean;
  format: "rectangle" | "circle";
  label: string;
}) {
  const [broken, setBroken] = useState(false);
  const src = mediaSrc(imageUrl);
  useEffect(() => {
    setBroken(false);
  }, [src]);

  return (
    <Link
      href={href}
      className={`collection-tile${format === "circle" ? " is-circle" : ""}`}
      aria-label={label}
      onClick={preview ? (event) => event.preventDefault() : undefined}
    >
      <span className="collection-tile-media">
        {src && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            decoding="async"
            loading={imageAlreadyLoaded(src) ? "eager" : "lazy"}
            onLoad={() => rememberImage(src)}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="collection-tile-placeholder">
            {broken ? "Imagem indisponível" : preview ? "Falta a imagem" : "Sem imagem"}
          </span>
        )}
      </span>
    </Link>
  );
}

export function ShelfSlot({ index, children }: { index: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(index < 2);

  useEffect(() => {
    if (show) {
      return;
    }
    const node = ref.current;
    if (!node) {
      return;
    }
    const revealIfNear = () => {
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight + 720) {
        setShow(true);
      }
    };
    revealIfNear();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShow(true);
          observer.disconnect();
        }
      },
      { rootMargin: "720px 0px" },
    );
    observer.observe(node);
    window.addEventListener("scroll", revealIfNear, { passive: true });
    window.addEventListener("resize", revealIfNear);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", revealIfNear);
      window.removeEventListener("resize", revealIfNear);
    };
  }, [show]);

  return (
    <div className="shelf-slot" ref={ref}>
      {show ? children : <ShelfSkeleton />}
    </div>
  );
}

export function Shelf({
  id,
  title,
  description,
  items,
  variant = "vertical",
  emptyMessage = "Nenhum título para mostrar agora.",
  preview = false,
  mode,
  cards = [],
  collectionFormat: _collectionFormat,
  refreshable = false,
  refreshing = false,
  onRefresh,
}: ShelfProps) {
  const headingId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const normalizingRef = useRef(false);
  const loopOffsetRef = useRef(0);
  const itemCountRef = useRef(items.length);
  const scrollingRef = useRef(false);
  /** Depois da seta, ignora snap de gesto livre (scroll atrasado parece “reajuste”). */
  const arrowQuietUntilRef = useRef(0);
  const normalizeTimerRef = useRef<number | null>(null);
  const normalizeLoopRef = useRef<() => void>(() => undefined);
  const [loopActive, setLoopActive] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const orientation = variant.includes("horizontal") ? "horizontal" : "vertical";
  const isTop10 = variant.startsWith("top10");
  itemCountRef.current = items.length;

  /** Só reinicia o loop quando o conteúdo muda de verdade — não a cada render. */
  const itemsKey = useMemo(
    () =>
      items
        .map((item) => `${item.type}:${item.libraryItemId ?? item.tmdbId}`)
        .join("|"),
    [items],
  );

  const loopItems = useMemo(() => {
    if (items.length === 0) {
      return [] as Array<{ item: CatalogItem; sourceIndex: number; copy: number }>;
    }
    const copies = loopActive ? SHELF_LOOP_COPIES : 1;
    const rows: Array<{ item: CatalogItem; sourceIndex: number; copy: number }> = [];
    for (let copy = 0; copy < copies; copy++) {
      items.forEach((item, sourceIndex) => {
        rows.push({ item, sourceIndex, copy });
      });
    }
    return rows;
  }, [items, loopActive]);

  useEffect(() => {
    if (preview) {
      return;
    }
    // Pré-carrega todas as capas da prateleira — o 1º clique não espera decode.
    for (const item of items) {
      if (orientation === "horizontal") {
        preloadImage(mediaSrc(item.landscapeUrl ?? item.backdropUrl, "detail"));
        preloadImage(mediaSrc(item.logoUrl, "card"));
      } else {
        preloadImage(mediaSrc(item.posterUrl, "card"));
      }
    }
  }, [items, orientation, preview]);

  // Remedir overflow quando a lista muda — só ativa o loop se houver rolagem real.
  // Zera o scroll: se a prateleira estava em loop (3 cópias) e volta a 1 cópia,
  // o scrollLeft antigo fica no fim e some a seta da direita.
  useEffect(() => {
    setLoopActive(false);
    loopOffsetRef.current = 0;
    setCanScrollLeft(false);
    setCanScrollRight(false);
    const node = scrollerRef.current;
    if (node) {
      node.scrollLeft = 0;
    }
  }, [itemsKey]);

  useLayoutEffect(() => {
    const node = scrollerRef.current;
    if (!node || items.length === 0) {
      return;
    }

    let lastUnit = 0;
    let settleTimer: number | null = null;

    /**
     * Largura de UMA cópia da sequência.
     * Não usar scrollWidth/3: com `gap` no flex isso drift e “muda” o 1º card a cada volta.
     */
    function unitWidth() {
      const count = itemCountRef.current;
      if (!loopActive || count <= 0) {
        return 0;
      }
      const children = node!.children;
      if (children.length < count * 2) {
        return 0;
      }
      const first = children[0] as HTMLElement;
      const mid = children[count] as HTMLElement;
      return mid.offsetLeft - first.offsetLeft;
    }

    /** Teleporte sem scroll-snap puxar de volta o primeiro card. */
    function setScrollLeftSilent(value: number) {
      normalizingRef.current = true;
      const previousSnap = node!.style.scrollSnapType;
      node!.style.scrollSnapType = "none";
      node!.scrollLeft = value;
      void node!.offsetWidth;
      node!.style.scrollSnapType = previousSnap;
      normalizingRef.current = false;
    }

    function syncArrows() {
      if (loopActive) {
        const overflow = node!.scrollWidth - node!.clientWidth > 8;
        setCanScrollLeft(overflow);
        setCanScrollRight(overflow);
        return;
      }
      const max = Math.max(0, node!.scrollWidth - node!.clientWidth);
      const left = node!.scrollLeft;
      setCanScrollLeft(max > 8 && left > 8);
      setCanScrollRight(max > 8 && left < max - 8);
    }

    /** Com loop o snap CSS fica off — ancora no início do card mais perto. */
    function snapToNearestCard(scrollLeft: number) {
      const offsets: number[] = [];
      for (let i = 0; i < node!.children.length; i++) {
        offsets.push((node!.children[i] as HTMLElement).offsetLeft);
      }
      if (offsets.length === 0) {
        return scrollLeft;
      }
      const index = shelfNearestCardIndex(offsets, scrollLeft);
      return offsets[index] ?? scrollLeft;
    }

    /**
     * Recentra a cópia do meio sem “puxar” o card.
     * `alignCards` só no gesto livre (roda/touch); nas setas o alvo já vem alinhado
     * e um snap depois da animação parece reajuste.
     */
    function normalizeLoop(options?: { alignCards?: boolean }) {
      if (!loopActive || normalizingRef.current || scrollingRef.current) {
        return;
      }
      const unit = unitWidth();
      if (unit <= 8) {
        return;
      }
      const alignCards = options?.alignCards === true;
      let left = node!.scrollLeft;
      if (alignCards) {
        const snapped = snapToNearestCard(left);
        // Ignora micro-diferença de subpixel — evita tremer no fim do gesto.
        if (Math.abs(snapped - left) > 4) {
          left = snapped;
        }
      }
      if (shelfLoopNeedsNormalize(left, unit)) {
        // Mantém a fase (ex.: …D E A B…); não zera no início da sequência.
        left = shelfLoopCenteredScroll(left, unit);
      }
      if (Math.abs(left - node!.scrollLeft) > 1) {
        setScrollLeftSilent(left);
      }
      loopOffsetRef.current = shelfLoopPhase(node!.scrollLeft, unit);
      syncArrows();
    }

    normalizeLoopRef.current = () => normalizeLoop();

    function measure() {
      if (!loopActive) {
        const max = Math.max(0, node!.scrollWidth - node!.clientWidth);
        if (max > 8) {
          loopOffsetRef.current = node!.scrollLeft;
          setLoopActive(true);
          return;
        }
        if (node!.scrollLeft < 0) {
          node!.scrollLeft = 0;
        }
        syncArrows();
        return;
      }

      const unit = unitWidth();
      if (unit <= 8) {
        setLoopActive(false);
        return;
      }

      if (lastUnit <= 8) {
        // Ativou o loop: mesma fase da lista única, na cópia do meio.
        // Sem clamp em (unit - clientWidth) — isso forçava o 1º card à esquerda.
        const phase = Math.min(
          Math.max(0, loopOffsetRef.current),
          Math.max(0, unit - 1),
        );
        setScrollLeftSilent(unit + phase);
      } else if (Math.abs(unit - lastUnit) > 1) {
        const phase = shelfLoopPhase(node!.scrollLeft, lastUnit);
        const scaled = unit * (lastUnit > 0 ? phase / lastUnit : 0);
        setScrollLeftSilent(unit + scaled);
      }
      lastUnit = unit;
      loopOffsetRef.current = shelfLoopPhase(node!.scrollLeft, unit);
      syncArrows();
    }

    measure();

    const onScroll = () => {
      if (normalizingRef.current) {
        return;
      }
      syncArrows();
      if (!loopActive) {
        return;
      }
      // Durante animação suave: não recentrar (evita puxar o A para o início).
      if (scrollingRef.current) {
        return;
      }
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
      }
      settleTimer = window.setTimeout(() => {
        const quiet = performance.now() < arrowQuietUntilRef.current;
        // Gesto livre: alinha card. Na janela pós-seta, só recentra cópia se precisar.
        normalizeLoop({ alignCards: !quiet });
        settleTimer = null;
      }, 160);
    };

    const onScrollEnd = () => {
      if (normalizeTimerRef.current != null) {
        window.clearTimeout(normalizeTimerRef.current);
        normalizeTimerRef.current = null;
      }
      const wasArrowScroll = scrollingRef.current;
      scrollingRef.current = false;
      // Após seta: não mexe no fim da animação — o movimento fica contínuo.
      // O próximo clique recentra antes de animar (invisível).
      if (!wasArrowScroll && performance.now() >= arrowQuietUntilRef.current) {
        normalizeLoop({ alignCards: true });
      }
    };

    node.addEventListener("scroll", onScroll, { passive: true });
    node.addEventListener("scrollend", onScrollEnd);
    const observer = new ResizeObserver(() => {
      measure();
    });
    observer.observe(node);
    return () => {
      if (settleTimer != null) {
        window.clearTimeout(settleTimer);
      }
      if (normalizeTimerRef.current != null) {
        window.clearTimeout(normalizeTimerRef.current);
        normalizeTimerRef.current = null;
      }
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("scrollend", onScrollEnd);
      observer.disconnect();
    };
  }, [itemsKey, items.length, loopActive]);

  function scrollByDirection(direction: -1 | 1) {
    const node = scrollerRef.current;
    if (!node) {
      return;
    }
    const max = Math.max(0, node.scrollWidth - node.clientWidth);
    if (max <= 8) {
      return;
    }

    // Recentra ANTES da animação — o salto fica invisível e o scrollTo corre limpo.
    if (loopActive) {
      scrollingRef.current = false;
      normalizeLoopRef.current();
    }
    // ~1s sem snap pós-seta (evita o “puxão” no fim do deslize).
    arrowQuietUntilRef.current = performance.now() + 1000;

    const first = node.children[0] as HTMLElement | undefined;
    if (!first) {
      return;
    }
    const second = node.children[1] as HTMLElement | undefined;
    const gap = second
      ? Math.max(0, second.offsetLeft - first.offsetLeft - first.offsetWidth)
      : 16;
    const stride = first.offsetWidth + gap;
    if (stride <= 0) {
      return;
    }

    const offsets: number[] = [];
    for (let i = 0; i < node.children.length; i++) {
      offsets.push((node.children[i] as HTMLElement).offsetLeft);
    }
    // Floor: cards inteiros + peek à direita; alvo sempre no início de um card.
    const pageCards = shelfPageCardCount(node.clientWidth, stride);
    const target = shelfAlignedScrollTarget(
      offsets,
      node.scrollLeft,
      direction,
      pageCards,
    );
    if (Math.abs(target - node.scrollLeft) < 1) {
      return;
    }

    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";

    if (normalizeTimerRef.current != null) {
      window.clearTimeout(normalizeTimerRef.current);
      normalizeTimerRef.current = null;
    }

    scrollingRef.current = behavior === "smooth";
    node.scrollTo({ left: target, behavior });

    if (!loopActive) {
      if (behavior === "auto") {
        scrollingRef.current = false;
      }
      return;
    }
    if (behavior === "auto") {
      scrollingRef.current = false;
      return;
    }
    // Só limpa a flag; recentrar fica para o próximo clique (movimento contínuo).
    normalizeTimerRef.current = window.setTimeout(() => {
      normalizeTimerRef.current = null;
      scrollingRef.current = false;
    }, 900);
  }

  const hasContent = mode === "collection" ? cards.length > 0 : items.length > 0;
  if (!preview && !hasContent) {
    return null;
  }

  if (mode === "collection") {
    return (
      <section className="shelf" aria-labelledby={headingId}>
        <h2 id={headingId} className="sr-only">
          {title}
        </h2>
        {cards.length === 0 ? (
          <p className="empty-note">Nenhum card nesta coleção.</p>
        ) : (
          <div
            className={`collection-row${cards.every((card) => card.format === "circle") ? " is-circle" : ""}`}
          >
            {cards.map((card, index) => (
              <CollectionTile
                key={`${card.id}:${card.imageUrl ?? ""}:${card.format}`}
                imageUrl={card.imageUrl}
                format={card.format === "circle" ? "circle" : "rectangle"}
                href={preview ? "#" : `/colecao/${id}/${card.id}`}
                preview={preview}
                label={preview ? `Card ${index + 1}` : `Abrir coleção ${index + 1}`}
              />
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="shelf" aria-labelledby={headingId}>
      <div className="shelf-header">
        <div className="section-heading">
          <h2 id={headingId}>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {refreshable && onRefresh && !preview ? (
          <button
            type="button"
            className={`shelf-refresh${refreshing ? " is-busy" : ""}`}
            aria-label={`Trocar títulos de ${title}`}
            aria-busy={refreshing}
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshIcon />
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <p className="empty-note">{emptyMessage}</p>
      ) : (
        <div className="shelf-viewport">
          <button
            type="button"
            className={`shelf-arrow shelf-arrow-left${canScrollLeft ? " is-available" : ""}`}
            aria-label={`Rolar ${title} para a esquerda`}
            disabled={!canScrollLeft}
            tabIndex={canScrollLeft ? 0 : -1}
            onClick={() => scrollByDirection(-1)}
          >
            <ChevronLeftIcon />
          </button>
          <div
            ref={scrollerRef}
            className={`shelf-track shelf-track-${variant}${loopActive ? " is-looping" : ""}`}
          >
            {loopItems.map(({ item, sourceIndex, copy }) =>
              isTop10 ? (
                <Top10Card
                  key={`${id}-c${copy}-${item.libraryItemId ?? item.tmdbId}-${item.type}-${sourceIndex}`}
                  item={item}
                  rank={sourceIndex + 1}
                  orientation={orientation}
                  preview={preview}
                />
              ) : (
                <Card
                  key={`${id}-c${copy}-${item.libraryItemId ?? item.tmdbId}-${item.type}-${sourceIndex}`}
                  item={item}
                  orientation={orientation}
                  preview={preview}
                  continueWatching={mode === "continue"}
                />
              ),
            )}
          </div>
          <button
            type="button"
            className={`shelf-arrow shelf-arrow-right${canScrollRight ? " is-available" : ""}`}
            aria-label={`Rolar ${title} para a direita`}
            disabled={!canScrollRight}
            tabIndex={canScrollRight ? 0 : -1}
            onClick={() => scrollByDirection(1)}
          >
            <ChevronRightIcon />
          </button>
        </div>
      )}
    </section>
  );
}
