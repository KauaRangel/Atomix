"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, useId, useState } from "react";
import { CloseIcon, MenuIcon, SearchIcon, SettingsIcon } from "@/components/icons";
import { SiteLogo } from "@/components/site-logo";
import { mainNav, utilityNav } from "@/lib/nav";

function isActivePath(pathname: string, href: string) {
  if (href === "/") {
    return pathname === "/";
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = String(form.get("q") ?? "").trim();
    const url = query
      ? `${utilityNav.search.href}?q=${encodeURIComponent(query)}`
      : utilityNav.search.href;

    setMenuOpen(false);
    router.push(url);
  }

  return (
    <header className="site-header">
      <div className="site-header-bar">
        <SiteLogo />

        <nav className="main-nav" aria-label="Seções principais">
          {mainNav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={isActivePath(pathname, item.href) ? "nav-link is-active" : "nav-link"}
              aria-current={isActivePath(pathname, item.href) ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="header-actions">
          <form className="search-form" onSubmit={onSearch} role="search">
            <label className="sr-only" htmlFor="site-search">
              Pesquisar títulos
            </label>
            <SearchIcon className="search-icon" />
            <input
              id="site-search"
              name="q"
              type="search"
              placeholder="Pesquisar"
              autoComplete="off"
            />
          </form>

          <Link
            href={utilityNav.settings.href}
            className={
              isActivePath(pathname, utilityNav.settings.href)
                ? "icon-button is-active"
                : "icon-button"
            }
            aria-current={
              isActivePath(pathname, utilityNav.settings.href) ? "page" : undefined
            }
            aria-label={utilityNav.settings.label}
            title={utilityNav.settings.label}
          >
            <SettingsIcon className="action-icon" />
          </Link>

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
      </div>

      {menuOpen ? (
        <nav id={menuId} className="mobile-nav" aria-label="Menu">
          {mainNav.map((item) => (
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
        </nav>
      ) : null}
    </header>
  );
}
