"use client";

import { useEffect, useRef, useState } from "react";
import { GripIcon, PlusIcon } from "@/components/icons";
import { HeadingWithTip } from "@/components/info-tip";
import { ToggleSwitch } from "@/components/toggle-switch";
import { apiFetch } from "@/lib/http";

type Section = {
  id: string;
  name: string;
  slug: string;
  href: string;
  enabled: boolean;
  position: number;
  builtin: boolean;
};

type Navigation = {
  sections: Section[];
  shortcuts: { random: boolean; recent: boolean; calendar: boolean; party: boolean };
};

const SHORTCUTS = [
  { key: "random", label: "Escolha aleatória" },
  { key: "recent", label: "Adicionados recentemente" },
  { key: "calendar", label: "Calendário" },
  { key: "party", label: "Assistir juntos" },
] as const;

export function NavigationSettings() {
  const [navigation, setNavigation] = useState<Navigation | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const savedRef = useRef<Navigation | null>(null);
  const focusId = useRef<string | null>(null);

  useEffect(() => {
    void apiFetch("/navigation")
      .then((response) => response.json())
      .then((payload: Navigation) => {
        const next = withParty(payload);
        savedRef.current = next;
        setNavigation(next);
      })
      .catch(() => setError("Não foi possível carregar a navegação."));
  }, []);

  useEffect(() => {
    const id = focusId.current;
    if (!id || !navigation) {
      return;
    }
    const input = document.querySelector<HTMLInputElement>(`[data-section-name="${id}"]`);
    if (!input) {
      return;
    }
    input.focus();
    input.select();
    focusId.current = null;
  }, [navigation]);

  async function save(next: Navigation) {
    if (saving) {
      return false;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiFetch("/navigation", {
        method: "PUT",
        body: JSON.stringify(withParty(next)),
      });
      if (!response.ok) {
        if (savedRef.current) {
          setNavigation(savedRef.current);
        }
        setError("Não foi possível salvar a navegação.");
        return false;
      }
      const saved = withParty((await response.json()) as Navigation);
      savedRef.current = saved;
      setNavigation(saved);
      setMessage("Navegação salva.");
      window.dispatchEvent(new Event("atomix-navigation-changed"));
      window.dispatchEvent(new Event("atomix-catalog-changed"));
      return true;
    } catch {
      if (savedRef.current) {
        setNavigation(savedRef.current);
      }
      setError("Não foi possível salvar a navegação.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function createSection() {
    if (!navigation) {
      return;
    }
    const slug = `secao-${crypto.randomUUID().slice(0, 8)}`;
    const id = `section-${slug}`;
    focusId.current = id;
    void save({
      ...navigation,
      sections: [
        ...navigation.sections,
        {
          id,
          name: "Nova seção",
          slug,
          href: `/p/${slug}`,
          enabled: true,
          position: navigation.sections.length,
          builtin: false,
        },
      ],
    });
  }

  function reorder(targetId: string) {
    if (!navigation || !dragId || dragId === targetId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    const items = [...navigation.sections];
    const from = items.findIndex((section) => section.id === dragId);
    const to = items.findIndex((section) => section.id === targetId);
    if (from < 0 || to < 0) {
      return;
    }
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    setDragId(null);
    setOverId(null);
    void save({
      ...navigation,
      sections: items.map((section, index) => ({ ...section, position: index })),
    });
  }

  if (!navigation) {
    return (
      <section className="settings-card">
        <p>{error ?? "Carregando navegação…"}</p>
      </section>
    );
  }

  return (
    <section className="settings-card settings-navigation">
      <header className="form-section-head settings-nav-head">
        <div>
          <HeadingWithTip tip="Arraste para mudar a ordem. A barra principal usa esta mesma ordem.">
            Seções
          </HeadingWithTip>
        </div>
        <button
          type="button"
          className="settings-nav-add"
          aria-label="Criar seção"
          disabled={saving}
          onClick={createSection}
        >
          <PlusIcon />
        </button>
      </header>
      {message ? (
        <p className="settings-status" data-state="saved">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="settings-status" data-state="error">
          {error}
        </p>
      ) : null}

      <ul className="settings-nav-sections">
        {navigation.sections.map((section) => (
          <li
            key={section.id}
            className={`settings-nav-row${dragId === section.id ? " is-dragging" : ""}${overId === section.id ? " is-over" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              if (overId !== section.id) {
                setOverId(section.id);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              reorder(section.id);
            }}
          >
            <button
              type="button"
              className="settings-nav-grip"
              draggable={!saving}
              aria-label={`Mover ${section.name}`}
              onDragStart={() => setDragId(section.id)}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
            >
              <GripIcon />
            </button>
            <label className="form-field">
              <span className="sr-only">Nome da seção</span>
              <input
                value={section.name}
                data-section-name={section.id}
                aria-label={`Nome da seção ${section.name}`}
                disabled={saving}
                onChange={(event) =>
                  setNavigation({
                    ...navigation,
                    sections: navigation.sections.map((item) =>
                      item.id === section.id ? { ...item, name: event.target.value } : item,
                    ),
                  })
                }
                onBlur={() => {
                  const saved = savedRef.current?.sections.find((item) => item.id === section.id);
                  if (saved && saved.name !== section.name.trim()) {
                    void save({
                      ...navigation,
                      sections: navigation.sections.map((item) =>
                        item.id === section.id ? { ...item, name: section.name.trim() || saved.name } : item,
                      ),
                    });
                  }
                }}
              />
            </label>
            <div className="settings-nav-controls">
              <ToggleSwitch
                compact
                disabled={saving}
                checked={section.enabled}
                label={`${section.enabled ? "Desativar" : "Ativar"} ${section.name}`}
                onChange={(enabled) =>
                  void save({
                    ...navigation,
                    sections: navigation.sections.map((item) =>
                      item.id === section.id ? { ...item, enabled } : item,
                    ),
                  })
                }
              />
              {section.builtin ? null : (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() =>
                    void save({
                      ...navigation,
                      sections: navigation.sections.filter((item) => item.id !== section.id),
                    })
                  }
                >
                  Excluir
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <section className="form-section">
        <header className="form-section-head">
          <HeadingWithTip
            as="h3"
            tip="Eles aparecem no cabeçalho, separados das seções da barra."
          >
            Atalhos
          </HeadingWithTip>
        </header>
        <div className="settings-nav-shortcuts">
          {SHORTCUTS.map((shortcut) => (
            <ToggleSwitch
              key={shortcut.key}
              disabled={saving}
              checked={navigation.shortcuts[shortcut.key]}
              label={shortcut.label}
              onChange={(enabled) =>
                void save({
                  ...navigation,
                  shortcuts: { ...navigation.shortcuts, [shortcut.key]: enabled },
                })
              }
            />
          ))}
        </div>
      </section>
    </section>
  );
}

function withParty(navigation: Navigation): Navigation {
  return {
    ...navigation,
    shortcuts: {
      random: navigation.shortcuts?.random !== false,
      recent: navigation.shortcuts?.recent !== false,
      calendar: navigation.shortcuts?.calendar !== false,
      party: navigation.shortcuts?.party !== false,
    },
  };
}
