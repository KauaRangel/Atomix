"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FormEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import GooeyNav from "@/components/GooeyNav";
import { CloseIcon, MenuIcon, SearchIcon } from "@/components/icons";
import { SiteLogo } from "@/components/site-logo";
import { UserMenu } from "@/components/user-menu";
import { HeaderTools } from "@/components/header-tools";
import { WatchPartyMenu } from "@/components/watch-party";
import { apiFetch } from "@/lib/http";
import { listLibraryNav } from "@/lib/libraries";
import { mainNav, utilityNav } from "@/lib/nav";
import { useIsTvClient } from "@/lib/use-client-mode";

function isActivePath(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Longest matching href wins — avoids selecting a parent when a more specific nav item matches. */
function resolveActiveIndex(
  pathname: string,
  links: Array<{ href: string }>,
) {
  let best = -1;
  let bestLength = -1;
  links.forEach((item, index) => {
    if (!isActivePath(pathname, item.href)) {
      return;
    }
    if (item.href.length > bestLength) {
      bestLength = item.href.length;
      best = index;
    }
  });
  return best;
}

function readCssColor(variable: string, fallback: string) {
  if (typeof window === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(variable)
    .trim();
  return value || fallback;
}

function useThemeNavColors() {
  const [colors, setColors] = useState({
    pill: "#3d8bfd",
    onPill: "#071018",
    tint: "#5aa0ff",
  });

  useEffect(() => {
    function refresh() {
      setColors({
        pill: readCssColor("--atomix-accent", "#3d8bfd"),
        onPill: readCssColor("--atomix-on-accent", "#071018"),
        tint: readCssColor("--atomix-accent-hover", "#5aa0ff"),
      });
    }

    refresh();
    window.addEventListener("atomix-theme", refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "style", "class"],
    });
    return () => {
      window.removeEventListener("atomix-theme", refresh);
      observer.disconnect();
    };
  }, []);

  return colors;
}

const HIDDEN = ["/entrar", "/criar-conta", "/perfis", "/assistir"];

export function SiteHeader() {
  const pathname = usePathname();
  const hidden = HIDDEN.some((route) => pathname.startsWith(route));
  const router = useRouter();
  const isTv = useIsTvClient();
  const themeColors = useThemeNavColors();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLFormElement>(null);
  const [libraryLinks, setLibraryLinks] = useState<
    Array<{ href: string; label: string }>
  >([]);
  const [sectionLinks, setSectionLinks] = useState<Array<{ href: string; label: string }> | null>(null);
  const [shortcuts, setShortcuts] = useState({ random: true, recent: true, calendar: true, party: true });
  const [compactHeader, setCompactHeader] = useState(false);
  const menuId = useId();
  const links = useMemo(
    () => [
      ...(sectionLinks ?? mainNav.map((item) => ({ href: item.href, label: item.label }))),
      ...libraryLinks,
    ],
    [sectionLinks, libraryLinks],
  );
  const routeActiveIndex = useMemo(
    () => resolveActiveIndex(pathname, links),
    [pathname, links],
  );
  /** Índice otimista: a pill anima no clique, antes da rota terminar de mudar. */
  const [pendingActiveIndex, setPendingActiveIndex] = useState<number | null>(null);
  const activeIndex = pendingActiveIndex ?? routeActiveIndex;
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setPendingActiveIndex(null);
  }, [routeActiveIndex]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 720px)");
    function sync() {
      setCompactHeader(media.matches);
    }
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    function updateScrolled() {
      const hero = document.querySelector(".hero-stage, .hero-banner");
      // Sem Hero (filme/série/config): véu azulado já ativo — não fica transparente.
      if (!(hero instanceof HTMLElement)) {
        setScrolled(true);
        return;
      }
      // Com Hero: transparente no topo; véu a partir da ~metade.
      const threshold = hero.offsetTop + hero.offsetHeight * 0.5;
      setScrolled(window.scrollY >= Math.max(24, threshold - 8));
    }

    updateScrolled();
    const delayed = window.setTimeout(updateScrolled, 350);
    const delayedAgain = window.setTimeout(updateScrolled, 1200);
    window.addEventListener("scroll", updateScrolled, { passive: true });
    window.addEventListener("resize", updateScrolled);
    return () => {
      window.clearTimeout(delayed);
      window.clearTimeout(delayedAgain);
      window.removeEventListener("scroll", updateScrolled);
      window.removeEventListener("resize", updateScrolled);
    };
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    function load() {
      void apiFetch("/navigation")
        .then((response) => response.json())
        .then((payload: {
          sections?: Array<{ href: string; name: string; enabled: boolean }>;
          shortcuts?: { random: boolean; recent: boolean; calendar: boolean; party?: boolean };
        }) => {
          if (cancelled) {
            return;
          }
          setSectionLinks(
            (payload.sections ?? [])
              .filter((item) => item.enabled)
              .map((item) => ({ href: item.href, label: item.name })),
          );
          if (payload.shortcuts) {
            setShortcuts({
              random: payload.shortcuts.random !== false,
              recent: payload.shortcuts.recent !== false,
              calendar: payload.shortcuts.calendar !== false,
              party: payload.shortcuts.party !== false,
            });
          }
        })
        .catch(() => undefined);
    }
    load();
    window.addEventListener("atomix-navigation-changed", load);
    return () => {
      cancelled = true;
      window.removeEventListener("atomix-navigation-changed", load);
    };
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;
    function load() {
      listLibraryNav()
        .then((items) => {
          if (!cancelled) {
            setLibraryLinks(
              items.map((item) => ({ href: item.href, label: item.name })),
            );
          }
        })
        .catch(() => {
          if (!cancelled) {
            setLibraryLinks([]);
          }
        });
    }
    load();
    window.addEventListener("atomix-libraries-changed", load);
    return () => {
      cancelled = true;
      window.removeEventListener("atomix-libraries-changed", load);
    };
  }, [pathname]);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    // Ao sair da página de pesquisa, não deixa o termo antigo no campo.
    if (!pathname.startsWith(utilityNav.search.href)) {
      clearSearchInput();
      setSearchOpen(false);
    }
  }, [pathname]);

  useEffect(() => {
    if (!searchOpen) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!searchRef.current?.contains(event.target as Node)) {
        clearSearchInput();
        setSearchOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        clearSearchInput();
        setSearchOpen(false);
        searchInputRef.current?.blur();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [searchOpen]);

  function clearSearchInput() {
    if (searchInputRef.current) {
      searchInputRef.current.value = "";
    }
  }

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = String(form.get("q") ?? "").trim();
    const url = query
      ? `${utilityNav.search.href}?q=${encodeURIComponent(query)}`
      : utilityNav.search.href;

    clearSearchInput();
    setMenuOpen(false);
    setSearchOpen(false);
    router.push(url);
  }

  if (hidden) {
    return null;
  }

  const searchForm = (
    <form
      ref={searchRef}
      className={searchOpen ? "search-form is-open" : "search-form"}
      onSubmit={onSearch}
      role="search"
    >
      <button
        type="button"
        className="search-toggle"
        aria-label={searchOpen ? "Fechar pesquisa" : "Abrir pesquisa"}
        aria-expanded={searchOpen}
        onClick={() => {
          setSearchOpen((open) => {
            clearSearchInput();
            return !open;
          });
        }}
      >
        <SearchIcon className="search-icon" />
      </button>
      <label className="sr-only" htmlFor="site-search">
        Pesquisar títulos
      </label>
      <input
        ref={searchInputRef}
        id="site-search"
        name="q"
        type="search"
        placeholder="Títulos, pessoas, gêneros"
        autoComplete="off"
        tabIndex={searchOpen ? 0 : -1}
      />
    </form>
  );

  const mainNav = links.length > 0 ? (
    <div className="main-nav">
      <GooeyNav
        className="atomix-gooey-nav"
        aria-label="Seções principais"
        items={links}
        activeIndex={activeIndex}
        onChange={(index) => setPendingActiveIndex(index)}
        theme="dark"
        frame={false}
        size="lg"
        animationTime={520}
        particleCount={isTv ? 0 : 12}
        timeVariance={220}
        spread={48}
        gooeyness={0.48}
        wobble={0.42}
        hoverEffect={!isTv}
        color={themeColors.pill}
        activeTextColor={themeColors.onPill}
        colors={[themeColors.pill, themeColors.tint]}
        style={
          {
            "--gn-ink": "var(--atomix-text)",
            "--gn-muted": "var(--atomix-muted)",
            "--gn-font": isTv ? "1.15rem" : "1.08rem",
            "--gn-x": "0.9rem",
            "--gn-y": "0.55rem",
            "--gn-gap": isTv ? "0.55rem" : "0.35rem",
          } as CSSProperties
        }
      />
    </div>
  ) : null;

  return (
    <header
      className={`site-header${scrolled ? " is-scrolled" : ""}${isTv ? " is-tv-header" : ""}`}
    >
      <div className={`site-header-bar${isTv ? " is-tv" : ""}`}>
        {isTv ? (
          <>
            {/* TV / Netflix: avatar à esquerda · busca+menus ao centro · logo à direita */}
            <div className="tv-header-left">
              <UserMenu />
            </div>
            <div className="tv-header-center">
              {searchForm}
              {mainNav}
            </div>
            <div className="tv-header-right">
              <SiteLogo />
            </div>
          </>
        ) : (
          <>
            <SiteLogo />
            {mainNav}
            <div className="header-actions">
              {searchForm}
              {!compactHeader ? (
                <>
                  {shortcuts.party ? <WatchPartyMenu /> : null}
                  <HeaderTools shortcuts={shortcuts} />
                </>
              ) : null}
              <UserMenu />
              <button
                type="button"
                className="icon-button menu-toggle"
                aria-expanded={menuOpen}
                aria-controls={menuId}
                aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
                onClick={() => setMenuOpen((open) => !open)}
              >
                {menuOpen ? (
                  <CloseIcon className="action-icon" />
                ) : (
                  <MenuIcon className="action-icon" />
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {menuOpen ? (
        <nav id={menuId} className="mobile-nav" aria-label="Menu">
          {compactHeader ? (
            <div className="mobile-nav-tools" aria-label="Atalhos">
              {shortcuts.party ? <WatchPartyMenu /> : null}
              <HeaderTools shortcuts={shortcuts} />
            </div>
          ) : null}
          {links.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={isActivePath(pathname, item.href) ? "nav-link is-active" : "nav-link"}
              aria-current={isActivePath(pathname, item.href) ? "page" : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </Link>
          ))}
          <Link
            href={utilityNav.search.href}
            className={
              isActivePath(pathname, utilityNav.search.href)
                ? "nav-link is-active"
                : "nav-link"
            }
            onClick={() => setMenuOpen(false)}
          >
            Pesquisa
          </Link>
          <Link
            href={utilityNav.account.href}
            className={
              isActivePath(pathname, utilityNav.account.href)
                ? "nav-link is-active"
                : "nav-link"
            }
            onClick={() => setMenuOpen(false)}
          >
            Conta
          </Link>
          {!isTv ? (
            <Link
              href={utilityNav.settings.href}
              className={
                isActivePath(pathname, utilityNav.settings.href)
                  ? "nav-link is-active"
                  : "nav-link"
              }
              onClick={() => setMenuOpen(false)}
            >
              Configurações
            </Link>
          ) : null}
        </nav>
      ) : null}
    </header>
  );
}
