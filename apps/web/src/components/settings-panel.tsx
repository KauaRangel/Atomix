"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSlidingPill } from "@/lib/use-sliding-pill";
import { AccessRequests } from "@/components/access-requests";
import { AvatarCatalogSettings } from "@/components/avatar-catalog-settings";
import { ActivitiesPanel } from "@/components/activities-panel";
import { IntroSkipSettings } from "@/components/intro-skip-settings";
import { ServerUsers } from "@/components/server-users";
import { NavigationSettings } from "@/components/navigation-settings";
import { ServerDashboard } from "@/components/server-dashboard";
import {
  AccountIcon,
  CardsIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FilmIcon,
  HeroIcon,
  ImageIcon,
  LibraryIcon,
  MenuIcon,
  OrganizeIcon,
  PackageIcon,
  PlayIcon,
  ServerIcon,
  ShelfIcon,
  ThemeIcon,
  TvIcon,
} from "@/components/icons";
import { CardAppearanceSettings } from "@/components/card-appearance-settings";
import { PictoriumSettingsPanel } from "@/components/pictorium-settings";
import { HeadingWithTip, InfoTip } from "@/components/info-tip";
import { ThemeSettings } from "@/components/theme-settings";
import { TrickplaySettings } from "@/components/trickplay-settings";
import { AddonsSettings } from "@/components/addons-settings";
import { IdentitySettings } from "@/components/identity-settings";
import { IptvSourcesSettings } from "@/components/iptv-sources-settings";
import { LibrarySettings } from "@/components/library-settings";
import { OrganizeShelvesForm } from "@/components/organize-shelves";
import { DiscoverListsPanel } from "@/components/discover-lists-panel";
import { ShelvesSettings } from "@/components/shelves-settings";
import type { AppSettings } from "@/lib/catalog";
import { clampClipSeconds, patchSettings, persistableSettings } from "@/lib/catalog";

const HERO_CLIP_DURATION_PRESETS = [10, 15, 20, 30, 45, 60] as const;
import { apiFetch } from "@/lib/http";
import { useCatalog } from "@/lib/use-catalog";

const SECTIONS = [
  { id: "servidor", label: "Servidor", Icon: ServerIcon },
  { id: "hero", label: "Hero", Icon: HeroIcon },
  { id: "prateleiras", label: "Prateleiras", Icon: ShelfIcon },
  { id: "organizar", label: "Organizar estante", Icon: OrganizeIcon },
  { id: "biblioteca", label: "Biblioteca", Icon: LibraryIcon },
  { id: "tv", label: "TV ao Vivo", Icon: TvIcon },
  { id: "addons", label: "Addons", Icon: PackageIcon },
  { id: "atividades", label: "Atividades", Icon: ServerIcon },
  { id: "introducao", label: "Pular Introdução", Icon: ChevronRightIcon },
  { id: "navegacao", label: "Navegação", Icon: MenuIcon },
  { id: "identidade", label: "Identidade", Icon: ImageIcon },
  { id: "tema", label: "Tema", Icon: ThemeIcon },
  { id: "aparencia", label: "Aparência", Icon: CardsIcon },
  { id: "integracoes", label: "Posters personalizados", Icon: ImageIcon },
] as const;

/** Hub de prateleiras: menu pill no topo; Organizar/Navegação saem da sidebar */
const SHELF_HUB_TABS = [
  { id: "prateleiras", label: "Prateleira" },
  { id: "organizar", label: "Organizar estante" },
  { id: "navegacao", label: "Navegação" },
] as const;

type SectionId =
  | (typeof SECTIONS)[number]["id"]
  | "usuarios"
  | "solicitacoes"
  | "avatares"
  | "trickplay"
  | "descobrir-listas";
type ShelfHubSectionId = (typeof SHELF_HUB_TABS)[number]["id"] | "descobrir-listas";

const SECTION_LABEL: Record<SectionId, string> = {
  servidor: "Servidor",
  hero: "Hero",
  prateleiras: "Prateleiras",
  organizar: "Organizar estante",
  biblioteca: "Biblioteca",
  tv: "TV ao Vivo",
  addons: "Addons",
  atividades: "Atividades",
  introducao: "Pular Introdução",
  navegacao: "Navegação",
  identidade: "Identidade",
  tema: "Tema",
  aparencia: "Aparência",
  integracoes: "Posters personalizados",
  usuarios: "Usuários",
  solicitacoes: "Solicitações",
  avatares: "Catálogo de avatares",
  trickplay: "Trickplay",
  "descobrir-listas": "Descobrir listas",
};

/** Textos auxiliares da seção — no ícone de info, não na barra de status. */
const SECTION_TIP: Partial<Record<SectionId, string>> = {
  servidor: "Acompanhe o funcionamento do servidor em tempo real.",
  hero: "Destaque principal do início e das páginas de catálogo.",
  prateleiras: "Crie, edite e organize as prateleiras do catálogo.",
  organizar: "Ordene e ative as prateleiras em cada página.",
  navegacao: "Configure as seções e os atalhos exibidos na barra de navegação.",
  biblioteca: "Pastas desta instalação. Continuam disponíveis sem o catálogo.",
  tv: "Listas M3U/M3U8 para canais ao vivo e VOD nas prateleiras.",
  addons: "Addons Stremio por URL: catálogos, streams HTTP e legendas.",
  atividades: "Tarefas de processamento do Atomix, com progresso, fila e erros.",
  introducao: "Detecção e pulo automático de introduções e créditos das séries.",
  identidade:
    "Protótipo: importe opções visuais de um manifesto externo e veja o efeito só na prévia desta página.",
  tema: "Escolha o visual deste perfil. A troca é imediata e fica salva neste navegador.",
  aparencia:
    "Personalize quais informações aparecem nos cards de filmes e séries em todo o Atomix.",
  integracoes:
    "Integração com o Pictorium para posters personalizados em toda a biblioteca, sem alterar os arquivos locais.",
  usuarios: "Contas que podem entrar neste servidor e o cargo de cada uma.",
  solicitacoes: "Aprovação de contas. O prazo padrão é de 7 dias.",
  avatares: "Essas imagens ficam disponíveis para os usuários escolherem o próprio avatar.",
  trickplay: "Miniaturas de prévia na barra de reprodução. Independente da análise de aberturas.",
  "descobrir-listas":
    "Encontre coleções públicas e transforme-as em prateleiras do Atomix.",
};

function isShelfHubSection(id: SectionId): id is ShelfHubSectionId {
  return (
    id === "prateleiras" ||
    id === "organizar" ||
    id === "navegacao" ||
    id === "descobrir-listas"
  );
}
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function isSection(value: string | null): value is SectionId {
  return (
    value === "usuarios" ||
    value === "solicitacoes" ||
    value === "avatares" ||
    value === "trickplay" ||
    value === "descobrir-listas" ||
    SECTIONS.some((section) => section.id === value)
  );
}

export function SettingsPanel() {
  const remote = useCatalog<AppSettings>("/settings", {
    timeoutMessage: "Não foi possível carregar as preferências agora.",
  });
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [committed, setCommitted] = useState<AppSettings | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [usersOpen, setUsersOpen] = useState(false);
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const [access, setAccess] = useState<"loading" | "admin" | "user" | "error">("loading");
  const [accessAttempt, setAccessAttempt] = useState(0);
  const [tvClient, setTvClient] = useState(false);
  const settingsNavRef = useRef<HTMLElement>(null);
  const settingsNavPillRef = useRef<HTMLSpanElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get("secao");
  const section: SectionId =
    requested === "imagens"
      ? "prateleiras"
      : isSection(requested)
        ? requested
        : "servidor";

  useSlidingPill(
    settingsNavRef,
    settingsNavPillRef,
    `${section}:${usersOpen ? 1 : 0}:${playbackOpen ? 1 : 0}`,
    ".settings-nav-item.settings-nav-sub.is-active, .settings-nav-item.is-active",
    { enabled: access === "admin" },
  );
  const settings = draft ?? committed ?? remote.data;
  const baseline = committed ?? remote.data;
  const dirty =
    Boolean(settings && baseline) &&
    JSON.stringify(persistableSettings(settings as AppSettings)) !==
      JSON.stringify(persistableSettings(baseline as AppSettings));
  const status: SaveState =
    saveState === "saving"
      ? "saving"
      : saveState === "error"
        ? "error"
        : dirty
          ? "dirty"
          : saveState === "saved"
            ? "saved"
            : "idle";

  useEffect(() => {
    if (section === "usuarios" || section === "solicitacoes" || section === "avatares") {
      setUsersOpen(true);
    }
    if (section === "trickplay") {
      setPlaybackOpen(true);
    }
  }, [section]);

  useEffect(() => {
    // Fire TV / Android TV: nunca trata como admin, mesmo com cargo no servidor.
    let cancelled = false;
    void import("@/lib/client-mode").then(({ isTvClient }) => {
      if (cancelled) {
        return;
      }
      if (isTvClient()) {
        setTvClient(true);
        setAccess("user");
        return;
      }
      void apiFetch("/auth/me")
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as {
            account?: { role?: string };
          } | null;
          if (cancelled) {
            return;
          }
          if (!response.ok) {
            setAccess("error");
            return;
          }
          setAccess(body?.account?.role === "admin" ? "admin" : "user");
        })
        .catch(() => {
          if (!cancelled) {
            setAccess("error");
          }
        });
    });
    return () => {
      cancelled = true;
    };
  }, [accessAttempt]);

  const activeLabel = SECTION_LABEL[section];
  const sectionTip =
    section === "usuarios" && searchParams.get("conta")
      ? "Configuração da conta selecionada."
      : SECTION_TIP[section];
  const shelfHub = isShelfHubSection(section);
  const standalone =
    section === "servidor" ||
    section === "biblioteca" ||
    section === "tv" ||
    section === "addons" ||
    section === "atividades" ||
    section === "introducao" ||
    section === "navegacao" ||
    section === "identidade" ||
    section === "tema" ||
    section === "aparencia" ||
    section === "integracoes" ||
    section === "usuarios" ||
    section === "solicitacoes" ||
    section === "avatares" ||
    section === "trickplay" ||
    section === "descobrir-listas";
  const preferencesUnavailable = !settings;
  const toolbarStatus = preferencesUnavailable
    ? remote.status === "error"
      ? (remote.message ?? "Não foi possível carregar as preferências agora.")
      : "Carregando preferências desta seção…"
    : status === "saving"
      ? "Salvando no servidor…"
      : status === "dirty"
        ? "Há alterações não salvas."
        : status === "error"
          ? (errorMessage ?? "Não foi possível salvar.")
          : status === "saved"
            ? "Alterações salvas neste servidor."
            : null;

  function selectSection(id: SectionId, shelfId?: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("secao", id);
    params.delete("conta");
    if (id === "prateleiras" && shelfId) {
      params.set("prateleira", shelfId);
    } else {
      params.delete("prateleira");
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function save(next: AppSettings) {
    setDraft(next);
    setSaveState("dirty");
    setErrorMessage(null);
  }

  async function persist(override?: AppSettings) {
    const current = override ?? settings;
    if (!current || saveState === "saving") {
      return;
    }
    setDraft(current);
    setSaveState("saving");
    setErrorMessage(null);
    try {
      const saved = await patchSettings(current);
      setDraft(saved);
      setCommitted(saved);
      setSaveState("saved");
      window.dispatchEvent(new Event("atomix-catalog-changed"));
    } catch (error) {
      setSaveState("error");
      setErrorMessage(
        error instanceof Error ? error.message : "Não foi possível salvar.",
      );
      throw error;
    }
  }

  if (access !== "admin") {
    return (
      <div className="settings-layout">
        <section className="settings-card">
          <h1>{tvClient ? "Televisão" : "Configurações do servidor"}</h1>
          <p className="settings-status" role="status">
            {tvClient
              ? "Neste aparelho você só assiste. Administração do servidor fica no computador ou no celular."
              : access === "loading"
                ? "Carregando permissões…"
                : access === "error"
                  ? "Não foi possível confirmar o seu cargo."
                  : "Bibliotecas, prateleiras e páginas pertencem ao servidor. Só um administrador pode alterá-las."}
          </p>
          {!tvClient && access === "error" ? (
            <button
              type="button"
              className="button button-info"
              onClick={() => {
                setAccess("loading");
                setAccessAttempt((current) => current + 1);
              }}
            >
              Tentar novamente
            </button>
          ) : null}
        </section>
        {!tvClient ? <ThemeSettings /> : null}
      </div>
    );
  }

  return (
    <div className="settings-layout">
      <nav
        ref={settingsNavRef}
        className="settings-nav"
        aria-label="Categorias de configuração"
      >
        <span
          ref={settingsNavPillRef}
          className="settings-nav-pill"
          aria-hidden="true"
        />
        <p className="settings-nav-label">Visão geral</p>
        {SECTIONS.filter((item) => item.id === "servidor").map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === section ? "settings-nav-item is-active" : "settings-nav-item"}
            aria-current={item.id === section ? "page" : undefined}
            onClick={() => selectSection(item.id)}
          >
            <item.Icon />
            <span>{item.label}</span>
          </button>
        ))}
        <p className="settings-nav-label">Catálogo</p>
        {SECTIONS.filter((item) =>
          ["hero", "prateleiras", "biblioteca", "tv", "addons"].includes(item.id),
        ).map((item) => {
          const active =
            item.id === "prateleiras" ? shelfHub : item.id === section;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "settings-nav-item is-active" : "settings-nav-item"}
              aria-current={active ? "page" : undefined}
              onClick={() =>
                selectSection(item.id === "prateleiras" ? "prateleiras" : item.id)
              }
            >
              <item.Icon />
              <span>{item.label}</span>
            </button>
          );
        })}
        <p className="settings-nav-label">Processamento</p>
        {SECTIONS.filter((item) => item.id === "atividades" || item.id === "introducao").map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === section ? "settings-nav-item is-active" : "settings-nav-item"}
            aria-current={item.id === section ? "page" : undefined}
            onClick={() => selectSection(item.id)}
          >
            <item.Icon />
            <span>{item.label}</span>
            {item.id === "atividades" ? <ActivityRunningBadge /> : null}
          </button>
        ))}
        <div className={`settings-nav-group${playbackOpen ? " is-open" : ""}`}>
          <div className="settings-nav-branch">
            <button
              type="button"
              className={section === "trickplay" ? "settings-nav-item is-active" : "settings-nav-item"}
              aria-current={section === "trickplay" ? "page" : undefined}
              onClick={() => selectSection("trickplay")}
            >
              <PlayIcon />
              <span>Reprodução</span>
            </button>
            <button
              type="button"
              className="settings-nav-disclosure"
              aria-expanded={playbackOpen}
              aria-label={playbackOpen ? "Recolher Reprodução" : "Expandir Reprodução"}
              onClick={() => setPlaybackOpen((open) => !open)}
            >
              <ChevronDownIcon className={playbackOpen ? undefined : "is-collapsed"} />
            </button>
          </div>
          {playbackOpen ? (
            <button
              type="button"
              className={section === "trickplay" ? "settings-nav-item settings-nav-sub is-active" : "settings-nav-item settings-nav-sub"}
              aria-current={section === "trickplay" ? "page" : undefined}
              onClick={() => selectSection("trickplay")}
            >
              <span>Trickplay</span>
            </button>
          ) : null}
        </div>
        <p className="settings-nav-label">Interface</p>
        {SECTIONS.filter(
          (item) =>
            item.id === "identidade" ||
            item.id === "tema" ||
            item.id === "aparencia",
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === section ? "settings-nav-item is-active" : "settings-nav-item"}
            aria-current={item.id === section ? "page" : undefined}
            onClick={() => selectSection(item.id)}
          >
            <item.Icon />
            <span>{item.label}</span>
          </button>
        ))}
        <p className="settings-nav-label">Integrações</p>
        {SECTIONS.filter((item) => item.id === "integracoes").map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === section ? "settings-nav-item is-active" : "settings-nav-item"}
            aria-current={item.id === section ? "page" : undefined}
            onClick={() => selectSection(item.id)}
          >
            <item.Icon />
            <span>{item.label}</span>
          </button>
        ))}
        <p className="settings-nav-label">Contas</p>
        <div className={`settings-nav-group${usersOpen ? " is-open" : ""}`}>
          <div className="settings-nav-branch">
            <button
              type="button"
              className={section === "usuarios" ? "settings-nav-item is-active" : "settings-nav-item"}
              aria-current={section === "usuarios" ? "page" : undefined}
              onClick={() => selectSection("usuarios")}
            >
              <AccountIcon />
              <span>Usuários</span>
            </button>
            <button
              type="button"
              className="settings-nav-disclosure"
              aria-expanded={usersOpen}
              aria-label={usersOpen ? "Recolher Usuários" : "Expandir Usuários"}
              onClick={() => setUsersOpen((open) => !open)}
            >
              <ChevronDownIcon className={usersOpen ? undefined : "is-collapsed"} />
            </button>
          </div>
          {usersOpen ? (
            <button
              type="button"
              className={section === "solicitacoes" ? "settings-nav-item settings-nav-sub is-active" : "settings-nav-item settings-nav-sub"}
              aria-current={section === "solicitacoes" ? "page" : undefined}
              onClick={() => selectSection("solicitacoes")}
            >
              <span>Solicitações</span>
            </button>
          ) : null}
          {usersOpen ? (
            <button
              type="button"
              className={section === "avatares" ? "settings-nav-item settings-nav-sub is-active" : "settings-nav-item settings-nav-sub"}
              aria-current={section === "avatares" ? "page" : undefined}
              onClick={() => selectSection("avatares")}
            >
              <span>Catálogo de avatares</span>
            </button>
          ) : null}
        </div>
      </nav>

      <div className="settings-main">
        <header className="settings-toolbar">
          {shelfHub ? (
            <div className="settings-toolbar-hub">
              <div
                className="settings-segment"
                role="tablist"
                aria-label="Prateleira, organizar estante e navegação"
              >
                {SHELF_HUB_TABS.map((tab) => {
                  const selected = section === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={
                        selected
                          ? "settings-segment-item is-active"
                          : "settings-segment-item"
                      }
                      onClick={() => selectSection(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <div className="settings-toolbar-meta">
                {sectionTip ? (
                  <InfoTip text={sectionTip} label={`Sobre: ${activeLabel}`} />
                ) : null}
                {toolbarStatus ? (
                  <p className="settings-status" data-state={status} role="status">
                    {toolbarStatus}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div>
              <HeadingWithTip as="h1" tip={sectionTip}>
                {activeLabel}
              </HeadingWithTip>
              {toolbarStatus ? (
                <p className="settings-status" data-state={status} role="status">
                  {toolbarStatus}
                </p>
              ) : null}
            </div>
          )}
          {!standalone &&
          settings &&
          section !== "hero" &&
          section !== "prateleiras" &&
          section !== "organizar" &&
          !searchParams.get("prateleira") ? (
            <button
              type="button"
              className="button button-primary"
              disabled={status === "saving" || !dirty}
              onClick={() => void persist().catch(() => undefined)}
            >
              Salvar
            </button>
          ) : null}
        </header>

        {preferencesUnavailable && remote.status === "error" && !standalone ? (
          <button type="button" className="button button-info" onClick={remote.retry}>
            Tentar novamente
          </button>
        ) : null}

        {section === "servidor" ? <ServerDashboard /> : null}

        {section === "hero" && settings ? (
          <HeroSettingsForm
            settings={settings}
            onChange={save}
            canSave={dirty}
            saving={status === "saving"}
            onSave={() => void persist().catch(() => undefined)}
          />
        ) : null}

        {section === "prateleiras" && settings ? (
          <ShelvesSettings
            settings={settings}
            onChange={save}
            onPersist={persist}
            selectedId={searchParams.get("prateleira")}
            onSelect={(id) => selectSection("prateleiras", id)}
            onDiscover={() => selectSection("descobrir-listas")}
          />
        ) : null}

        {section === "descobrir-listas" ? (
          <section className="settings-card">
            <DiscoverListsPanel embedded />
          </section>
        ) : null}

        {section === "organizar" && settings ? (
          <OrganizeShelvesForm
            settings={settings}
            onChange={save}
            onPersist={persist}
            onEdit={(id) => selectSection("prateleiras", id)}
          />
        ) : null}

        {section === "biblioteca" ? <LibrarySettings /> : null}
        {section === "tv" ? <IptvSourcesSettings /> : null}
        {section === "addons" ? <AddonsSettings /> : null}
        {section === "atividades" ? <ActivitiesPanel /> : null}
        {section === "introducao" ? <IntroSkipSettings /> : null}
        {section === "navegacao" ? <NavigationSettings /> : null}
        {section === "identidade" ? <IdentitySettings /> : null}
        {section === "tema" ? <ThemeSettings /> : null}
        {section === "aparencia" ? <CardAppearanceSettings /> : null}
        {section === "integracoes" ? <PictoriumSettingsPanel /> : null}
        {section === "usuarios" ? <ServerUsers /> : null}
        {section === "solicitacoes" ? <AccessRequests /> : null}
        {section === "avatares" ? <AvatarCatalogSettings /> : null}
        {section === "trickplay" ? <TrickplaySettings /> : null}
      </div>
    </div>
  );
}

function ActivityRunningBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await apiFetch("/activities/summary");
      if (!response.ok || cancelled) {
        return;
      }
      const body = (await response.json()) as { running?: number };
      if (!cancelled) {
        setCount(typeof body.running === "number" ? body.running : 0);
      }
    }
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    const poll = window.setInterval(() => {
      void load();
    }, 4000);
    window.addEventListener("atomix-tasks-changed", load);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener("atomix-tasks-changed", load);
    };
  }, []);

  if (count < 1) {
    return null;
  }
  return (
    <span className="settings-nav-count" aria-label={`${count} em andamento`}>
      {count}
    </span>
  );
}

function heroPageId(section: { id: string; enabled: boolean; builtin: boolean }) {
  if (!section.enabled || section.id === "kids") {
    return null;
  }
  if (section.builtin) {
    return section.id === "home" || section.id === "movies" || section.id === "series"
      ? section.id
      : null;
  }
  return /^[a-z0-9-]{1,80}$/.test(section.id) ? `section:${section.id}` : null;
}

function HeroSettingsForm({
  settings,
  onChange,
  canSave,
  saving,
  onSave,
}: {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
}) {
  const navigation = useCatalog<{
    sections: Array<{ id: string; name: string; enabled: boolean; builtin: boolean }>;
  }>("/navigation");
  const pages = (navigation.data?.sections ?? [])
    .map((section) => {
      const id = heroPageId(section);
      return id ? { id, name: section.name } : null;
    })
    .filter((section): section is { id: string; name: string } => Boolean(section));
  const selected =
    !settings.hero.sectionIds?.length || settings.hero.sectionIds.includes("*")
      ? ["*"]
      : settings.hero.sectionIds;
  const all = selected.includes("*");
  const known = new Set(pages.map((page) => page.id));
  const missing = selected.filter((id) => id !== "*" && !known.has(id));

  function setSections(sectionIds: string[]) {
    onChange({
      ...settings,
      hero: {
        ...settings.hero,
        sectionIds,
      },
    });
  }

  function togglePage(id: string) {
    if (all) {
      const next = pages.map((page) => page.id).filter((pageId) => pageId !== id);
      setSections(next.length > 0 ? next : ["*"]);
      return;
    }
    const next = selected.includes(id)
      ? selected.filter((item) => item !== id)
      : [...selected, id];
    setSections(next.length > 0 ? next : ["*"]);
  }

  const volume = Math.min(100, Math.max(0, Math.round(settings.hero.volume ?? 35)));
  const mode = settings.hero.playbackMode === "clip" ? "clip" : "trailer";
  const audioEnabled = settings.hero.audioEnabled !== false;
  const titlePresentation = settings.hero.titlePresentation === "image" ? "image" : "excerpt";
  const clipSeconds = clampClipSeconds(settings.hero.clipSeconds);

  function setClipSeconds(seconds: number) {
    onChange({
      ...settings,
      hero: {
        ...settings.hero,
        clipSeconds: clampClipSeconds(seconds),
      },
    });
  }

  return (
    <div className="hero-settings">
      <section className="hero-block" aria-labelledby="hero-playback-title">
        <h2 id="hero-playback-title">Reprodução</h2>
        <div className="hero-fields">
          <label>
            Tempo de cada trailer (segundos)
            <input
              type="number"
              min={8}
              max={180}
              value={settings.hero.playSeconds}
              onChange={(event) =>
                onChange({
                  ...settings,
                  hero: {
                    ...settings.hero,
                    playSeconds: Number(event.target.value),
                  },
                })
              }
            />
          </label>
          <label>
            Duração do trecho (Hero e páginas de título)
            <input
              type="number"
              min={5}
              max={60}
              value={clipSeconds}
              onChange={(event) => setClipSeconds(Number(event.target.value))}
            />
          </label>
          <label>
            Intervalo até o próximo trailer (segundos)
            <input
              type="number"
              min={0}
              max={30}
              value={settings.hero.gapSeconds}
              onChange={(event) =>
                onChange({
                  ...settings,
                  hero: {
                    ...settings.hero,
                    gapSeconds: Number(event.target.value),
                  },
                })
              }
            />
          </label>
          <label className="hero-volume">
            Volume ao ativar o som
            <span className="hero-volume-row">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={volume}
                aria-valuetext={`${volume}%`}
                onChange={(event) =>
                  onChange({
                    ...settings,
                    hero: { ...settings.hero, volume: Number(event.target.value) },
                  })
                }
              />
              <strong>{volume}%</strong>
            </span>
          </label>
        </div>
      </section>

      <section className="hero-block" aria-labelledby="hero-pages-title">
        <h2 id="hero-pages-title">Páginas de exibição</h2>
        {navigation.status === "loading" && pages.length === 0 ? (
          <p className="hero-note">Carregando seções da navegação…</p>
        ) : null}
        {navigation.status === "error" ? (
          <p className="hero-note">Não foi possível carregar as seções.</p>
        ) : null}
        <div className="hero-pages" role="group" aria-label="Páginas de exibição">
          <button
            type="button"
            className={all ? "hero-pick is-selected" : "hero-pick"}
            aria-pressed={all}
            onClick={() => setSections(["*"])}
          >
            Todas as seções
          </button>
          {pages.map((page) => {
            const on = all || selected.includes(page.id);
            return (
              <button
                key={page.id}
                type="button"
                className={on ? "hero-pick is-selected" : "hero-pick"}
                aria-pressed={on}
                onClick={() => togglePage(page.id)}
              >
                {page.name}
              </button>
            );
          })}
          {missing.map((id) => (
            <button
              key={id}
              type="button"
              className="hero-pick is-selected"
              aria-pressed="true"
              onClick={() => {
                const next = selected.filter((item) => item !== id);
                setSections(next.length > 0 ? next : ["*"]);
              }}
            >
              Seção removida
            </button>
          ))}
        </div>
      </section>

      <section className="hero-block" aria-labelledby="hero-mode-title">
        <h2 id="hero-mode-title">Modo de reprodução</h2>
        <div className="hero-modes" role="radiogroup" aria-labelledby="hero-mode-title">
          <button
            type="button"
            role="radio"
            aria-checked={mode === "clip"}
            className={mode === "clip" ? "hero-mode is-selected" : "hero-mode"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, playbackMode: "clip" },
              })
            }
          >
            <FilmIcon />
            <strong>Trecho do conteúdo</strong>
            <span>Usa um trecho do arquivo local ou de uma fonte externa compatível.</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "trailer"}
            className={mode === "trailer" ? "hero-mode is-selected" : "hero-mode"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, playbackMode: "trailer" },
              })
            }
          >
            <PlayIcon />
            <strong>Trailer</strong>
            <span>Usa o trailer do título e prefere a dublagem em português, quando existir.</span>
          </button>
        </div>
      </section>

      <section className="hero-block" aria-labelledby="hero-audio-title">
        <h2 id="hero-audio-title">Áudio do Hero</h2>
        <div className="hero-modes" role="radiogroup" aria-labelledby="hero-audio-title">
          <button
            type="button"
            role="radio"
            aria-checked={audioEnabled}
            className={audioEnabled ? "hero-mode is-selected" : "hero-mode"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, audioEnabled: true },
              })
            }
          >
            <strong>Áudio habilitado por padrão</strong>
            <span>Cada Hero começa com som. O ícone continua disponível para silenciar só aquela exibição.</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!audioEnabled}
            className={audioEnabled ? "hero-mode" : "hero-mode is-selected"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, audioEnabled: false },
              })
            }
          >
            <strong>Áudio desabilitado por padrão</strong>
            <span>Cada Hero começa mudo. O ícone continua disponível para ligar o som só naquela exibição.</span>
          </button>
        </div>
      </section>

      <section className="hero-block" aria-labelledby="hero-title-media">
        <h2 id="hero-title-media">Páginas de filmes e séries</h2>
        <div className="hero-modes" role="radiogroup" aria-labelledby="hero-title-media">
          <button
            type="button"
            role="radio"
            aria-checked={titlePresentation === "image"}
            className={titlePresentation === "image" ? "hero-mode is-selected" : "hero-mode"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, titlePresentation: "image" },
              })
            }
          >
            <strong>Somente imagem</strong>
            <span>Mostra a imagem de fundo do título, sem vídeo.</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={titlePresentation === "excerpt"}
            className={titlePresentation === "excerpt" ? "hero-mode is-selected" : "hero-mode"}
            onClick={() =>
              onChange({
                ...settings,
                hero: { ...settings.hero, titlePresentation: "excerpt" },
              })
            }
          >
            <strong>Trecho do conteúdo</strong>
            <span>Reproduz o trecho ou o trailer, conforme o modo de reprodução acima.</span>
          </button>
        </div>
        {titlePresentation === "excerpt" ? (
          <div className="hero-clip-duration">
            <p id="hero-clip-duration-label" className="hero-note">
              Quanto tempo o trecho toca nestas páginas (e no Hero em modo trecho)
            </p>
            <div
              className="hero-pages"
              role="radiogroup"
              aria-labelledby="hero-clip-duration-label"
            >
              {HERO_CLIP_DURATION_PRESETS.map((seconds) => {
                const selectedDuration = clipSeconds === seconds;
                return (
                  <button
                    key={seconds}
                    type="button"
                    role="radio"
                    aria-checked={selectedDuration}
                    className={selectedDuration ? "hero-pick is-selected" : "hero-pick"}
                    onClick={() => setClipSeconds(seconds)}
                  >
                    {seconds}s
                  </button>
                );
              })}
            </div>
            {!HERO_CLIP_DURATION_PRESETS.includes(
              clipSeconds as (typeof HERO_CLIP_DURATION_PRESETS)[number],
            ) ? (
              <p className="hero-note">Valor atual: {clipSeconds}s (ajuste fino em Reprodução).</p>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="hero-save">
        <button
          type="button"
          className="button button-primary"
          disabled={saving || !canSave}
          onClick={onSave}
        >
          Salvar
        </button>
      </div>
    </div>
  );
}

