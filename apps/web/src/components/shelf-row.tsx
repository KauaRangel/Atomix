"use client";

import type { ReactNode } from "react";
import { BinIcon, PenIcon, RemoveIcon } from "@/components/icons";
import { ToggleSwitch } from "@/components/toggle-switch";
import { mediaSrc } from "@/lib/http";

export function EditIconButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-button edit-icon-button shelf-icon is-edit"
      aria-label={label}
      onClick={onClick}
    >
      <PenIcon />
    </button>
  );
}

function ShelfDangerButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="icon-button edit-icon-button shelf-icon is-danger"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ShelfRowBody({
  name,
  meta,
  active,
  onToggle,
  onEdit,
  onDelete,
  onRemove,
  toggleDisabled,
}: {
  name: string;
  meta?: string;
  active: boolean;
  onToggle: (next: boolean) => void;
  onEdit: () => void;
  onDelete?: () => void;
  onRemove?: () => void;
  toggleDisabled: boolean;
}) {
  return (
    <>
      <div className="shelf-row-copy">
        <strong>{name}</strong>
        {meta ? <span>{meta}</span> : null}
      </div>
      <div className="shelf-row-tools">
        <EditIconButton label={`Editar ${name}`} onClick={onEdit} />
        {onRemove ? (
          <ShelfDangerButton
            label={`Remover ${name} desta página`}
            onClick={onRemove}
          >
            <RemoveIcon />
          </ShelfDangerButton>
        ) : null}
        {onDelete ? (
          <ShelfDangerButton label={`Excluir ${name}`} onClick={onDelete}>
            <BinIcon />
          </ShelfDangerButton>
        ) : null}
        <ToggleSwitch
          compact
          checked={active}
          disabled={toggleDisabled}
          label={active ? `Desativar ${name}` : `Ativar ${name}`}
          onChange={onToggle}
        />
      </div>
    </>
  );
}

export function ShelfRow({
  name,
  meta,
  placement,
  leading,
  active,
  onToggle,
  onEdit,
  onDelete,
  onRemove,
  toggleDisabled = false,
  variant = "row",
  coverUrl = null,
}: {
  name: string;
  meta?: string;
  placement?: string;
  leading?: ReactNode;
  active: boolean;
  onToggle: (next: boolean) => void;
  onEdit: () => void;
  onDelete?: () => void;
  onRemove?: () => void;
  toggleDisabled?: boolean;
  variant?: "row" | "tile";
  coverUrl?: string | null;
}) {
  const tile = variant === "tile";
  const cover = coverUrl ? mediaSrc(coverUrl, "card") ?? coverUrl : null;

  if (!tile) {
    return (
      <article className="shelf-row">
        {leading}
        <ShelfRowBody
          name={name}
          meta={meta}
          active={active}
          onToggle={onToggle}
          onEdit={onEdit}
          onDelete={onDelete}
          onRemove={onRemove}
          toggleDisabled={toggleDisabled}
        />
      </article>
    );
  }

  return (
    <article
      className={
        active
          ? "shelf-row shelf-row--tile"
          : "shelf-row shelf-row--tile is-disabled"
      }
    >
      <div className="shelf-row-media" aria-hidden="true">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" decoding="async" />
        ) : null}
        <span className="shelf-row-media-scrim" />
      </div>

      <div className="shelf-row-tile-toggle">
        <ToggleSwitch
          compact
          checked={active}
          disabled={toggleDisabled}
          label={active ? `Desativar ${name}` : `Ativar ${name}`}
          onChange={onToggle}
        />
      </div>

      <div className="shelf-row-tile-title">
        <strong>{name}</strong>
        {meta ? <span>{meta}</span> : null}
      </div>

      <div className="shelf-row-pane">
        {placement ? (
          <span className="shelf-row-placement" title={placement}>
            {placement}
          </span>
        ) : (
          <span className="shelf-row-placement is-empty">Sem página</span>
        )}
        <div className="shelf-row-tile-actions">
          <EditIconButton label={`Editar ${name}`} onClick={onEdit} />
          {onRemove ? (
            <ShelfDangerButton
              label={`Remover ${name} desta página`}
              onClick={onRemove}
            >
              <RemoveIcon />
            </ShelfDangerButton>
          ) : null}
          {onDelete ? (
            <ShelfDangerButton label={`Excluir ${name}`} onClick={onDelete}>
              <BinIcon />
            </ShelfDangerButton>
          ) : null}
        </div>
      </div>
    </article>
  );
}
