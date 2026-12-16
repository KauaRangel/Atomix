"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { BinIcon, ImageIcon, PencilIcon, SearchIcon } from "@/components/icons";
import { MediaDialog, type MediaAction, type MediaTarget } from "@/components/media-dialog";
import { MovieRemovalDialog } from "@/components/movie-removal-dialog";
import { clampMenuPosition } from "@/lib/menu-position";

const ACTIONS: Array<{ id: MediaAction; label: string; icon: ReactNode }> = [
  { id: "identify", label: "Identificar mídia", icon: <SearchIcon /> },
  { id: "images", label: "Editar imagens", icon: <ImageIcon /> },
  { id: "metadata", label: "Editar metadados", icon: <PencilIcon /> },
  { id: "tags", label: "Gerenciar tags", icon: <TagIcon /> },
];

export function MediaShell({
  target,
  children,
  onRemoveContinue,
}: {
  target: MediaTarget;
  children: ReactNode;
  onRemoveContinue?: () => void;
}) {
  const pathname = usePathname();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [action, setAction] = useState<MediaAction | null>(null);
  const [removing, setRemoving] = useState(false);
  const actions =
    target.scope === "season"
      ? ACTIONS.filter((item) => item.id === "images")
      : target.iptvOnly
        ? ACTIONS.filter((item) => item.id === "identify")
        : target.catalogOnly
          ? // Add-on / Discover: sem arquivo local — só troca de imagens.
            ACTIONS.filter((item) => item.id === "images")
          : ACTIONS;

  useEffect(() => {
    setMenu(null);
    setAction(null);
    setRemoving(false);
  }, [pathname]);

  return (
    <div
      className="media-shell"
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {children}
      {menu ? (
        <ContextMenu
          point={menu}
          actions={actions}
          onRemoveContinue={onRemoveContinue}
          onRemoveMovie={
            target.scope === "movie" && !target.catalogOnly && !target.iptvOnly
              ? () => {
                  setMenu(null);
                  setRemoving(true);
                }
              : undefined
          }
          onClose={() => setMenu(null)}
          onPick={(next) => {
            setMenu(null);
            setAction(next);
          }}
        />
      ) : null}
      {action ? (
        <MediaDialog target={target} action={action} onClose={() => setAction(null)} />
      ) : null}
      {removing ? <MovieRemovalDialog target={target} onClose={() => setRemoving(false)} /> : null}
    </div>
  );
}

function ContextMenu({
  point,
  actions,
  onClose,
  onPick,
  onRemoveContinue,
  onRemoveMovie,
}: {
  point: { x: number; y: number };
  actions: Array<{ id: MediaAction; label: string; icon: ReactNode }>;
  onClose: () => void;
  onPick: (action: MediaAction) => void;
  onRemoveContinue?: () => void;
  onRemoveMovie?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(point);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const rect = node.getBoundingClientRect();
    setPosition(
      clampMenuPosition(
        point,
        { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [point]);

  useEffect(() => {
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) {
        onClose();
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = [...ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []];
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? current + 1 : current - 1;
        items[(next + items.length) % items.length]?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="media-context-menu"
      role="menu"
      style={{ top: position.y, left: position.x }}
    >
      {actions.map((item) => (
        <button key={item.id} type="button" role="menuitem" onClick={() => onPick(item.id)}>
          {item.icon}
          {item.label}
        </button>
      ))}
      {onRemoveMovie ? (
        <button type="button" role="menuitem" onClick={onRemoveMovie}>
          <BinIcon />
          Remover filme
        </button>
      ) : null}
      {onRemoveContinue ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onRemoveContinue();
          }}
        >
          Remover de Continuar assistindo
        </button>
      ) : null}
    </div>
  );
}

function TagIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 12.5 11.5 5H19v7.5L11.5 20 4 12.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" />
    </svg>
  );
}
