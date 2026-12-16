"use client";

import { useId } from "react";
import { InfoTip } from "@/components/info-tip";

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  compact = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  /** Explicação auxiliar — aparece no ícone de info, não como parágrafo fixo. */
  description?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const inputId = useId();

  return (
    <div
      className={`toggle-switch${checked ? " is-on" : ""}${disabled ? " is-disabled" : ""}${compact ? " is-compact" : ""}`}
    >
      {compact ? null : (
        <span className="toggle-switch-copy">
          <span className="toggle-switch-label-row">
            <label htmlFor={inputId} className="toggle-switch-label">
              {label}
            </label>
            {description ? (
              <InfoTip text={description} label={`Sobre: ${label}`} />
            ) : null}
          </span>
        </span>
      )}
      <label className="toggle-switch-side" htmlFor={inputId}>
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-label={label}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="toggle-switch-track" aria-hidden="true">
          <span className="toggle-switch-thumb" />
        </span>
      </label>
    </div>
  );
}
