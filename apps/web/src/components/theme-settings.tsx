"use client";

import { useEffect, useState } from "react";
import { HeadingWithTip } from "@/components/info-tip";
import { ToggleSwitch } from "@/components/toggle-switch";
import {
  currentAcrylicBackground,
  saveAcrylicBackground,
} from "@/lib/acrylic-client";
import { currentTheme, saveTheme } from "@/lib/theme-client";
import { THEMES, type ThemeId } from "@/lib/theme";

export function ThemeSettings() {
  const [theme, setTheme] = useState<ThemeId>("atomix");
  const [acrylic, setAcrylic] = useState(false);

  useEffect(() => {
    function refresh() {
      setTheme(currentTheme());
      setAcrylic(currentAcrylicBackground());
    }
    refresh();
    window.addEventListener("atomix-theme", refresh);
    window.addEventListener("atomix-acrylic", refresh);
    window.addEventListener("atomix-profile-changed", refresh);
    return () => {
      window.removeEventListener("atomix-theme", refresh);
      window.removeEventListener("atomix-acrylic", refresh);
      window.removeEventListener("atomix-profile-changed", refresh);
    };
  }, []);

  return (
    <section className="settings-card theme-picker" aria-labelledby="tema-titulo">
      <HeadingWithTip
        id="tema-titulo"
        tip="A escolha vale para o perfil ativo neste navegador. Ela não altera a biblioteca, a reprodução nem as configurações do servidor."
      >
        Tema
      </HeadingWithTip>
      <div className="theme-options" role="radiogroup" aria-label="Tema visual">
        {THEMES.map((item) => {
          const selected = theme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={selected ? "theme-option is-selected" : "theme-option"}
              onClick={() => {
                saveTheme(item.id);
                setTheme(item.id);
              }}
            >
              <span
                className={
                  item.id === "glass"
                    ? "theme-swatch is-glass"
                    : item.id === "crimson"
                      ? "theme-swatch is-crimson"
                      : item.id === "orbit"
                        ? "theme-swatch is-orbit"
                        : "theme-swatch"
                }
                aria-hidden="true"
              />
              <span>
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </span>
              <em>{selected ? "Em uso" : "Usar"}</em>
            </button>
          );
        })}
      </div>
      <div className="theme-acrylic-option">
        <ToggleSwitch
          checked={acrylic}
          label="Fundo em acrílico"
          description="Usa a arte da Hero já ofuscada por trás (efeito fosco sem travar o app) e um véu claro por cima. Não altera o tema nem os cartões."
          onChange={(next) => {
            saveAcrylicBackground(next);
            setAcrylic(next);
          }}
        />
      </div>
    </section>
  );
}
