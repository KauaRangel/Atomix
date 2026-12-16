"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

export function PinPad({
  title,
  hint,
  error,
  busy = false,
  submitLabel = "Confirmar",
  mode = "dialog",
  profileName,
  lockStatus,
  avatar,
  onSubmit,
  onCancel,
}: {
  title: string;
  hint?: string;
  error?: string | null;
  busy?: boolean;
  submitLabel?: string;
  /** `screen` = tela cheia (desbloqueio). `dialog` = painel na gestão de PIN. */
  mode?: "screen" | "dialog";
  profileName?: string;
  lockStatus?: string;
  avatar?: ReactNode;
  onSubmit: (pin: string) => void;
  onCancel: () => void;
}) {
  const [pin, setPin] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const submittedRef = useRef(false);
  const onSubmitRef = useRef(onSubmit);
  const onCancelRef = useRef(onCancel);
  const titleId = useId();
  const statusId = useId();
  const isScreen = mode === "screen";

  onSubmitRef.current = onSubmit;
  onCancelRef.current = onCancel;

  useEffect(() => {
    setPin("");
    submittedRef.current = false;
  }, [title, profileName, error]);

  useEffect(() => {
    if (!isScreen) {
      return;
    }
    inputRef.current?.focus();
  }, [isScreen, title, profileName]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (isScreen) {
        // Dígitos vêm do input focado (evita duplicar com onChange).
        return;
      }
      if (event.key >= "0" && event.key <= "9") {
        event.preventDefault();
        pushDigit(event.key);
        return;
      }
      if (event.key === "Backspace") {
        event.preventDefault();
        setPin((current) => current.slice(0, -1));
        submittedRef.current = false;
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        setPin((current) => {
          if (current.length === 4) {
            onSubmitRef.current(current);
          }
          return current;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isScreen]);

  function pushDigit(digit: string) {
    if (busy) {
      return;
    }
    setPin((current) => {
      if (current.length >= 4) {
        return current;
      }
      const next = (current + digit).slice(0, 4);
      if (isScreen && next.length === 4 && !submittedRef.current) {
        submittedRef.current = true;
        queueMicrotask(() => onSubmitRef.current(next));
      }
      return next;
    });
  }

  const boxes = (
    <div className="pin-boxes" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <span
          key={index}
          className={[
            "pin-box",
            index < pin.length ? "is-filled" : "",
            index === pin.length && pin.length < 4 ? "is-active" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {index < pin.length ? "•" : null}
        </span>
      ))}
    </div>
  );

  if (isScreen) {
    return (
      <section className="pin-unlock" aria-labelledby={titleId} aria-describedby={statusId}>
        <button
          type="button"
          className="pin-unlock-close"
          onClick={onCancel}
          disabled={busy}
          aria-label="Fechar"
        >
          <CloseIcon />
        </button>

        <div className="pin-unlock-main">
          {avatar ? <div className="pin-unlock-avatar">{avatar}</div> : null}
          {profileName ? <p className="pin-unlock-name">{profileName}</p> : null}
          <p id={statusId} className="pin-unlock-status">
            {lockStatus ?? "O bloqueio de perfil está ativo."}
          </p>
          <h1 id={titleId} className="pin-unlock-title">
            {title}
          </h1>

          <label className="pin-unlock-field">
            <span className="sr-only">PIN de 4 números</span>
            <input
              ref={inputRef}
              className="pin-unlock-input"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={4}
              value={pin}
              disabled={busy}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
                submittedRef.current = false;
                setPin(digits);
                if (digits.length === 4 && !busy) {
                  submittedRef.current = true;
                  onSubmit(digits);
                }
              }}
            />
            {boxes}
          </label>

          {error ? (
            <p className="settings-status pin-unlock-error" data-state="error" role="alert">
              {error}
            </p>
          ) : hint ? (
            <p className="pin-unlock-hint">{hint}</p>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <div className="pin-pad-backdrop" role="presentation">
      <form
        className="pin-pad"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          if (pin.length === 4) {
            onSubmit(pin);
          }
        }}
      >
        <header className="pin-pad-head">
          <h2 id={titleId}>{title}</h2>
          {hint ? <p className="pin-pad-hint">{hint}</p> : null}
        </header>

        <p className="pin-dots" aria-live="polite">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className={index < pin.length ? "is-filled" : undefined} />
          ))}
          <span className="sr-only">
            {pin.length} de 4 números
          </span>
        </p>

        <div className="pin-keys" role="group" aria-label="Teclado numérico">
          {KEYS.map((digit) => (
            <button
              key={digit}
              type="button"
              className="pin-key"
              onClick={() => pushDigit(digit)}
              disabled={busy}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            className="pin-key pin-key-action"
            onClick={() => {
              submittedRef.current = false;
              setPin((current) => current.slice(0, -1));
            }}
            disabled={busy || pin.length === 0}
          >
            Apagar
          </button>
          <button
            type="button"
            className="pin-key"
            onClick={() => pushDigit("0")}
            disabled={busy}
          >
            0
          </button>
          <button
            type="submit"
            className="pin-key pin-key-submit"
            disabled={busy || pin.length !== 4}
          >
            {submitLabel}
          </button>
        </div>

        {error ? (
          <p className="settings-status" data-state="error">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          className="button button-secondary pin-pad-cancel"
          onClick={onCancel}
          disabled={busy}
        >
          Cancelar
        </button>
      </form>
    </div>
  );
}
