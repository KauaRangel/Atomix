"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { InfoIcon } from "@/components/icons";

/**
 * Ícone de informação discreto com tooltip sob demanda (hover, foco e toque).
 * Interação só no ícone — o painel nunca captura clique nem hover.
 */
export function InfoTip({
  text,
  label = "Mais informações",
  className,
}: {
  text: ReactNode;
  label?: string;
  className?: string;
}) {
  const tipId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const pinnedRef = useRef(false);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    pinnedRef.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
      }
    }
    function onPointer(event: MouseEvent | TouchEvent) {
      const target = event.target;
      if (!(target instanceof Node) || !rootRef.current?.contains(target)) {
        close();
      }
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
    };
  }, [close, open]);

  if (typeof text === "string" && !text.trim()) {
    return null;
  }
  if (text == null || text === false) {
    return null;
  }

  function stopLabelActivation(event: SyntheticEvent) {
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <span
      ref={rootRef}
      className={`${className ? `info-tip ${className}` : "info-tip"}${open ? " is-open" : ""}`}
    >
      <button
        type="button"
        className="info-tip-trigger"
        aria-label={label}
        aria-expanded={open}
        aria-controls={tipId}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => {
          if (!pinnedRef.current) {
            setOpen(false);
          }
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onMouseDown={stopLabelActivation}
        onClick={(event) => {
          stopLabelActivation(event);
          pinnedRef.current = !pinnedRef.current;
          setOpen(pinnedRef.current);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            close();
          }
        }}
      >
        <InfoIcon className="info-tip-icon" />
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={open ? "info-tip-panel is-open" : "info-tip-panel"}
        aria-hidden={!open}
      >
        {text}
      </span>
    </span>
  );
}

/** Título com ícone de info opcional (settings, seções, labels). */
export function HeadingWithTip({
  as: Tag = "h2",
  id,
  children,
  tip,
  tipLabel,
  className,
}: {
  as?: "h1" | "h2" | "h3" | "h4";
  id?: string;
  children: ReactNode;
  tip?: string;
  tipLabel?: string;
  className?: string;
}) {
  return (
    <div className={className ? `heading-with-tip ${className}` : "heading-with-tip"}>
      <Tag id={id}>{children}</Tag>
      {tip ? <InfoTip text={tip} label={tipLabel} /> : null}
    </div>
  );
}
