"use client";

import { FormEvent, useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./library-settings.css";
import { FolderPathField } from "@/components/folder-path-field";
import { LibraryIcon, PlayIcon, ShelfIcon } from "@/components/icons";
import { HeadingWithTip } from "@/components/info-tip";
import { PopupSelect } from "@/components/popup-select";
import { ToggleSwitch } from "@/components/toggle-switch";
import { apiFetch } from "@/lib/http";
import { useCatalog } from "@/lib/use-catalog";
import {
  createLibrary,
  listLibraries,
  removeLibrary,
  scanLibrary,
  updateLibrary,
  type LibraryDisplayTarget,
  type LibraryKind,
  type MediaLibrary,
} from "@/lib/libraries";

type FormState = {
  id?: string;
  name: string;
  kind: LibraryKind;
  rootPath: string;
  displayTargets: LibraryDisplayTarget[];
  enabled: boolean;
};

function defaultDisplayTargets(kind: LibraryKind): LibraryDisplayTarget[] {
  if (kind === "series") {
    return ["home", "series"];
  }
  if (kind === "both") {
    return ["home", "movies", "series"];
  }
  return ["home", "movies"];
}

const emptyForm: FormState = {
  name: "",
  kind: "movie",
  rootPath: "",
  displayTargets: defaultDisplayTargets("movie"),
  enabled: true,
};

type VolumeSummary = {
  id: string;
  names: string[];
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
};

type LibrarySummary = {
  libraries: number;
  identified: number;
  unidentified: number;
  disks: VolumeSummary[];
};

export function LibrarySettings() {
  const [libraries, setLibraries] = useState<MediaLibrary[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "error">("loading");
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [summaryState, setSummaryState] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const sawScanning = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const formKey = form ? form.id ?? "new" : "";
  const navigation = useCatalog<{
    sections: Array<{ id: string; name: string; href: string; enabled: boolean; builtin: boolean }>;
  }>("/navigation");

  async function refresh() {
    const items = await listLibraries();
    setLibraries(items);
    setLoadState("ok");
  }

  async function refreshSummary() {
    const next = await readSummary();
    if (!next) {
      setSummaryState("error");
      return;
    }
    setSummary(next);
    setSummaryState("ok");
  }

  useEffect(() => {
    let cancelled = false;
    listLibraries()
      .then((items) => {
        if (!cancelled) {
          setLibraries(items);
          setLoadState("ok");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState("error");
        }
      });
    void readSummary()
      .then((next) => {
        if (cancelled) {
          return;
        }
        if (!next) {
          setSummaryState("error");
          return;
        }
        setSummary(next);
        setSummaryState("ok");
      })
      .catch(() => {
        if (!cancelled) {
          setSummaryState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const scanning = libraries.some((item) => item.status === "scanning");
    if (sawScanning.current && !scanning) {
      window.dispatchEvent(new Event("atomix-catalog-changed"));
      window.dispatchEvent(new Event("atomix-libraries-changed"));
      void refreshSummary();
    }
    sawScanning.current = scanning;
    if (!scanning) {
      return;
    }
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [libraries]);

  useEffect(() => {
    if (!formKey) {
      return;
    }
    formRef.current?.scrollIntoView({ block: "nearest" });
  }, [formKey]);

  function startScan(id: string, scope: "full" | "new") {
    if (scanningId === id) {
      return;
    }
    setScanningId(id);
    setError(null);
    setLibraries((current) =>
      current.map((item) => (item.id === id ? { ...item, status: "scanning" } : item)),
    );
    void scanLibrary(id, scope)
      .then(() => refresh())
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? reason.message
            : "Não foi possível iniciar a varredura.",
        );
        return refresh();
      })
      .finally(() => setScanningId(null));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!form || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20_000);
    try {
      if (form.id) {
        await updateLibrary(
          form.id,
          {
            name: form.name,
            rootPath: form.rootPath,
            displayTargets: form.displayTargets,
            enabled: form.enabled,
          },
          controller.signal,
        );
        setMessage("Biblioteca atualizada.");
      } else {
        await createLibrary(
          {
            name: form.name,
            kind: form.kind,
            rootPath: form.rootPath,
            displayTargets: form.displayTargets,
            enabled: form.enabled,
          },
          controller.signal,
        );
        setMessage("Biblioteca criada. A varredura foi iniciada.");
      }
      setForm(null);
      await refresh();
      await refreshSummary();
      window.dispatchEvent(new Event("atomix-libraries-changed"));
    } catch (reason) {
      const aborted =
        reason instanceof DOMException && reason.name === "AbortError";
      setError(
        aborted
          ? "O salvamento demorou demais e foi interrompido. Tente novamente."
          : reason instanceof Error
            ? reason.message
            : "Não foi possível salvar.",
      );
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }

  function openCreate() {
    if (form && !form.id) {
      return;
    }
    if (
      form?.id &&
      !window.confirm("Descartar a edição e cadastrar outra biblioteca?")
    ) {
      return;
    }
    setMessage(null);
    setForm(emptyForm);
  }

  function setEnabled(library: MediaLibrary, enabled: boolean) {
    if (togglingId === library.id) {
      return;
    }
    setTogglingId(library.id);
    setError(null);
    void updateLibrary(library.id, { enabled })
      .then(() => {
        window.dispatchEvent(new Event("atomix-libraries-changed"));
        return refresh();
      })
      .catch((reason: unknown) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Não foi possível atualizar a exibição.",
        ),
      )
      .finally(() => setTogglingId(null));
  }

  function remove(library: MediaLibrary) {
    if (removingId === library.id) {
      return;
    }
    if (
      !window.confirm(
        `Remover o cadastro de “${library.name}”? Os arquivos originais não serão apagados.`,
      )
    ) {
      return;
    }
    setRemovingId(library.id);
    setError(null);
    void removeLibrary(library.id)
      .then(() => {
        window.dispatchEvent(new Event("atomix-libraries-changed"));
        return Promise.all([refresh(), refreshSummary()]);
      })
      .catch((reason: unknown) =>
        setError(
          reason instanceof Error ? reason.message : "Não foi possível remover.",
        ),
      )
      .finally(() => setRemovingId(null));
  }

  return (
    <section className="settings-card library-board">
      <header className="library-head">
        <div>
          <HeadingWithTip tip="Gerencie as pastas de mídia que o servidor lê.">
            Biblioteca
          </HeadingWithTip>
        </div>
        <button type="button" className="button button-primary" onClick={openCreate}>
          Adicionar biblioteca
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

      <section className="library-summary" aria-label="Resumo da biblioteca">
        <SummaryStat
          icon={<LibraryIcon />}
          label="Bibliotecas"
          value={loadState === "ok" ? libraries.length : null}
          state={loadState}
        />
        <SummaryStat
          icon={<PlayIcon />}
          label="Títulos identificados"
          value={summaryState === "ok" ? summary?.identified ?? null : null}
          state={summaryState}
        />
        <SummaryStat
          icon={<ShelfIcon />}
          label="Pendentes de identificação"
          value={summaryState === "ok" ? summary?.unidentified ?? null : null}
          state={summaryState}
        />
      </section>

      <LibraryVolumes volumes={summary?.disks ?? []} state={summaryState} />

      {loadState === "loading" ? (
        <div className="library-list" aria-busy="true">
          <div className="library-skeleton" />
          <div className="library-skeleton" />
          <p className="empty-note">Carregando bibliotecas…</p>
        </div>
      ) : loadState === "error" ? (
        <div className="library-empty">
          <p>Não foi possível carregar as bibliotecas.</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              setLoadState("loading");
              setError(null);
              void refresh().catch((reason: unknown) => {
                setLoadState("error");
                setError(
                  reason instanceof Error
                    ? reason.message
                    : "Não foi possível carregar as bibliotecas.",
                );
              });
            }}
          >
            Tentar novamente
          </button>
        </div>
      ) : libraries.length === 0 ? (
        <div className="library-empty">
          <p>Nenhuma biblioteca cadastrada. Adicione a pasta de mídia do servidor para começar.</p>
          <button type="button" className="button button-primary" onClick={openCreate}>
            Adicionar biblioteca
          </button>
        </div>
      ) : (
        <ul className="library-list">
          {libraries.map((library) => (
            <li key={library.id}>
              <article className="library-card">
                <span className="library-card-icon" aria-hidden="true">
                  <KindIcon kind={library.kind} />
                </span>
                <div className="library-card-main">
                  <h3>{library.name}</h3>
                  <p className="library-card-meta">
                    {kindLabel(library.kind)}
                    {library.enabled ? "" : " · Oculta"}
                    {" · "}
                    {library.foundCount} encontrados · {library.matchedCount} identificados ·{" "}
                    {library.pendingCount} pendentes
                  </p>
                  <p className="library-card-path" title={library.rootPath}>
                    {library.rootPath}
                  </p>
                  {library.errorMessage ? (
                    <p className="library-card-error">{library.errorMessage}</p>
                  ) : null}
                </div>
                <p className="library-state" data-state={scanTone(library)}>
                  <i aria-hidden="true" />
                  {statusLabel(library)}
                </p>
                <LibraryMenu
                  library={library}
                  busy={
                    scanningId === library.id ||
                    togglingId === library.id ||
                    removingId === library.id
                  }
                  onEdit={() =>
                    setForm({
                      id: library.id,
                      name: library.name,
                      kind: library.kind,
                      rootPath: library.rootPath,
                      displayTargets: library.displayTargets ?? [library.displayTarget],
                      enabled: library.enabled,
                    })
                  }
                  onScan={(scope) => startScan(library.id, scope)}
                  onToggle={(enabled) => setEnabled(library, enabled)}
                  onRemove={() => remove(library)}
                />
              </article>
            </li>
          ))}
        </ul>
      )}

      {form ? (
        <form ref={formRef} className="settings-library-form" onSubmit={onSubmit}>
          <header className="form-section-head">
            <h3>{form.id ? "Editar biblioteca" : "Criar biblioteca"}</h3>
          </header>

          <section className="form-section">
            <label className="form-field">
              Nome da biblioteca
              <input
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                placeholder="Comédia"
                required
              />
            </label>
          </section>

          <section className="form-section">
            <FolderPathField
              value={form.rootPath}
              onChange={(rootPath) => setForm({ ...form, rootPath })}
            />
          </section>

          <section className="form-section">
            <PopupSelect
              label="Tipo de conteúdo"
              value={[form.kind]}
              disabled={Boolean(form.id)}
              options={[
                { id: "movie", label: "Filmes" },
                { id: "series", label: "Séries" },
                { id: "both", label: "Ambos" },
              ]}
              onChange={(next) => {
                const kind = (next[0] ?? "movie") as LibraryKind;
                setForm({
                  ...form,
                  kind,
                  displayTargets: form.id
                    ? form.displayTargets.filter((item) =>
                        kind === "movie"
                          ? item !== "series"
                          : kind === "series"
                            ? item !== "movies"
                            : true,
                      )
                    : defaultDisplayTargets(kind),
                });
              }}
            />
          </section>

          {form.id ? (
            <section className="form-section">
              {navigation.status === "loading" && !navigation.data ? (
                <p>Carregando páginas da navegação…</p>
              ) : null}
              {navigation.status === "error" ? (
                <p className="settings-status" data-state="error">
                  {navigation.message ?? "Não foi possível carregar as seções."}{" "}
                  <button type="button" className="button button-secondary" onClick={navigation.retry}>
                    Tentar novamente
                  </button>
                </p>
              ) : null}
              {navigation.data ? (
              <PopupSelect
                label="Onde exibir"
                multiple
                value={form.displayTargets}
                options={displayOptions(form.kind, navigation.data.sections, form.displayTargets)}
                onChange={(displayTargets) =>
                  setForm({
                    ...form,
                    displayTargets:
                      displayTargets.length > 0 ? displayTargets : ["home"],
                  })
                }
              />
              ) : null}
              {form.displayTargets.includes("own") ? (
                <p className="form-context-note">
                  A página própria usa o nome da biblioteca na navegação, por
                  exemplo “{form.name.trim() || "Comédia"}”.
                </p>
              ) : null}
            </section>
          ) : null}

          {form.id ? (
            <ToggleSwitch
              checked={form.enabled}
              label="Exibir esta biblioteca"
              onChange={(enabled) => setForm({ ...form, enabled })}
            />
          ) : null}

          <div className="form-actions">
            <button
              type="submit"
              className="button button-primary"
              disabled={busy}
            >
              {busy
                ? "Salvando…"
                : form.id
                  ? "Salvar biblioteca"
                  : "Criar biblioteca"}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setForm(null)}
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function displayOptions(
  kind: LibraryKind,
  sections: Array<{ id: string; name: string; href: string; enabled: boolean; builtin: boolean }>,
  selected: LibraryDisplayTarget[],
): Array<{
  id: LibraryDisplayTarget;
  label: string;
}> {
  const enabled = sections.filter((section) => section.enabled);
  const home = enabled.find((section) => section.builtin && (section.href === "/" || section.id === "home"));
  const movies = enabled.find((section) => section.builtin && (section.href === "/filmes" || section.id === "movies"));
  const series = enabled.find((section) => section.builtin && (section.href === "/series" || section.id === "series"));
  const options: Array<{ id: LibraryDisplayTarget; label: string }> = [
    { id: "home", label: home?.name ?? "Início" },
  ];
  if (kind !== "series") {
    options.push({ id: "movies", label: movies?.name ?? "Filmes" });
  }
  if (kind !== "movie") {
    options.push({ id: "series", label: series?.name ?? "Séries" });
  }
  for (const section of sections) {
    if (section.builtin) {
      continue;
    }
    const id = `section:${section.id}` as const;
    if (!section.enabled && !selected.includes(id)) {
      continue;
    }
    options.push({
      id,
      label: section.enabled ? section.name : `${section.name} (desativada)`,
    });
  }
  for (const id of selected) {
    if (id.startsWith("section:") && !options.some((option) => option.id === id)) {
      options.push({ id, label: "Seção removida" });
    }
  }
  options.push({ id: "own", label: "Página própria" });
  return options;
}

function SummaryStat({
  icon,
  label,
  value,
  state,
}: {
  icon: ReactNode;
  label: string;
  value: number | null;
  state: "loading" | "ok" | "error";
}) {
  const text =
    state === "loading" ? "…" : state === "error" || value == null ? "Indisponível" : String(value);
  return (
    <article className="library-stat" data-state={state}>
      <span className="library-stat-icon" aria-hidden="true">
        {icon}
      </span>
      <p>{label}</p>
      <strong>{text}</strong>
    </article>
  );
}

function KindIcon({ kind }: { kind: LibraryKind }) {
  if (kind === "series") {
    return <ShelfIcon />;
  }
  if (kind === "both") {
    return <LibraryIcon />;
  }
  return <PlayIcon />;
}

function LibraryMenu({
  library,
  busy,
  onEdit,
  onScan,
  onToggle,
  onRemove,
}: {
  library: MediaLibrary;
  busy: boolean;
  onEdit: () => void;
  onScan: (scope: "full" | "new") => void;
  onToggle: (enabled: boolean) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; left: number } | null>(null);
  const menuId = useId();
  const scanning = library.status === "scanning";

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 224;
      const height = 250;
      let top = rect.bottom + 6;
      let left = Math.min(rect.right - width, window.innerWidth - width - 8);
      if (left < 8) {
        left = 8;
      }
      if (top + height > window.innerHeight - 8) {
        top = Math.max(8, rect.top - height - 6);
      }
      setBox({ top, left });
    }
    setOpen(true);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    const menu = menuRef.current;
    const focusable = () =>
      [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    focusable()[0]?.focus();
    function onPointer(event: MouseEvent) {
      const target = event.target as Node;
      if (menu?.contains(target) || buttonRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const items = focusable();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      const next =
        event.key === "ArrowDown"
          ? (index + 1) % items.length
          : (index - 1 + items.length) % items.length;
      items[next]?.focus();
    }
    function close() {
      setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <div className="library-menu">
      <button
        ref={buttonRef}
        type="button"
        className="button button-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Ações de ${library.name}`}
        onClick={toggle}
      >
        Ações
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          className="library-menu-popover"
          role="menu"
          style={box ? { top: box.top, left: box.left } : { visibility: "hidden" }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit();
            }}
          >
            Editar biblioteca
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy || scanning}
            onClick={() => {
              setOpen(false);
              onScan("full");
            }}
          >
            {scanning ? "Varredura em andamento" : "Atualizar varredura"}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy || scanning}
            onClick={() => {
              setOpen(false);
              onScan("new");
            }}
          >
            Buscar novos arquivos
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onToggle(!library.enabled);
            }}
          >
            {library.enabled ? "Ocultar biblioteca" : "Exibir biblioteca"}
          </button>
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onRemove();
            }}
          >
            Remover biblioteca
          </button>
        </div>
      ) : null}
    </div>
  );
}

async function readSummary(): Promise<LibrarySummary | null> {
  const response = await apiFetch("/libraries/metrics");
  const payload = (await response.json().catch(() => null)) as {
    libraries?: number;
    identified?: number;
    unidentified?: number;
    disks?: VolumeSummary[];
  } | null;
  if (
    !response.ok ||
    !payload ||
    typeof payload.identified !== "number" ||
    typeof payload.unidentified !== "number"
  ) {
    return null;
  }
  return {
    libraries: typeof payload.libraries === "number" ? payload.libraries : 0,
    identified: payload.identified,
    unidentified: payload.unidentified,
    disks: Array.isArray(payload.disks) ? payload.disks : [],
  };
}

function LibraryVolumes({ volumes, state }: { volumes: VolumeSummary[]; state: "loading" | "ok" | "error" }) {
  return (
    <section className="library-volumes" aria-label="Armazenamento">
      <h3>Armazenamento</h3>
      {state === "loading" ? <p className="empty-note">Lendo os volumes…</p> : null}
      {state === "error" ? <p className="empty-note">Não foi possível ler o espaço dos volumes.</p> : null}
      {state === "ok" && volumes.length === 0 ? (
        <p className="empty-note">Nenhum volume das bibliotecas pôde ser medido.</p>
      ) : null}
      {volumes.length > 0 ? (
        <ul>
          {volumes.map((volume) => (
            <li key={volume.id}>
              <div>
                <strong>{volume.names.join(" · ")}</strong>
                <span>{volume.usedPercent.toLocaleString("pt-BR")}%</span>
              </div>
              <span className="library-volume-bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, volume.usedPercent)}%` }} />
              </span>
              <small>
                {formatBytes(volume.usedBytes)} usados · {formatBytes(volume.freeBytes)} livres · {formatBytes(volume.totalBytes)} no total
              </small>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
  }
  return `${(bytes / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MB`;
}

function kindLabel(kind: LibraryKind) {
  if (kind === "series") {
    return "Séries";
  }
  if (kind === "both") {
    return "Filmes e séries";
  }
  return "Filmes";
}

function statusLabel(library: MediaLibrary) {
  if (library.status === "scanning") {
    return "Em andamento";
  }
  if (library.status === "error") {
    return "Com erro";
  }
  if (library.pendingCount > 0) {
    return "Concluída com pendências";
  }
  return "Concluída";
}

function scanTone(library: MediaLibrary) {
  if (library.status === "scanning") {
    return "scanning";
  }
  if (library.status === "error") {
    return "error";
  }
  if (library.pendingCount > 0) {
    return "pending";
  }
  return "ready";
}
