"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type PopupOption<T extends string> = {
  id: T;
  label: string;
  hint?: string;
  logoUrl?: string | null;
};

export function PopupSelect<T extends string>({
  label,
  value,
  options,
  multiple = false,
  onChange,
  disabled = false,
  emptyLabel = "Selecionar",
}: {
  label: string;
  value: T[];
  options: PopupOption<T>[];
  multiple?: boolean;
  onChange: (next: T[]) => void;
  disabled?: boolean;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = options.filter((item) => value.includes(item.id));
  const summary =
    selected.length === 0
      ? emptyLabel
      : selected.map((item) => item.label).join(", ");

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="popup-select" ref={rootRef}>
      <span className="popup-select-label">{label}</span>
      <button
        type="button"
        className="popup-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{summary}</span>
      </button>
      {multiple && selected.length > 0 ? (
        <div className="popup-select-chips">
          {selected.map((item) => (
            <button
              key={item.id}
              type="button"
              className="option-chip is-selected"
              onClick={() => onChange(value.filter((id) => id !== item.id))}
            >
              {item.label} ×
            </button>
          ))}
        </div>
      ) : null}
      {open ? (
        <div id={listId} className="popup-select-menu" role="listbox" aria-multiselectable={multiple}>
          {options.map((item) => {
            const checked = value.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={checked}
                className={`popup-select-option${checked ? " is-selected" : ""}`}
                onClick={() => {
                  if (multiple) {
                    onChange(
                      checked
                        ? value.filter((id) => id !== item.id)
                        : [...value, item.id],
                    );
                    return;
                  }
                  onChange([item.id]);
                  setOpen(false);
                }}
              >
                {item.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.logoUrl} alt="" width={20} height={20} />
                ) : null}
                <span>
                  <strong>{item.label}</strong>
                  {item.hint ? <small>{item.hint}</small> : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function PopupSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="form-section">
      <h4>{title}</h4>
      {children}
    </section>
  );
}
