"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  AccountIcon,
  CrownIcon,
  LogoutIcon,
  SettingsIcon,
  UserIcon,
} from "@/components/icons";
import { utilityNav } from "@/lib/nav";
import { clearSession } from "@/lib/auth-session";
import { mediaSrc } from "@/lib/http";
import { fetchProfile } from "@/lib/profile";
import { useIsTvClient } from "@/lib/use-client-mode";

export function UserMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const isTv = useIsTvClient();
  const [open, setOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    void fetchProfile().then((profile) =>
      setAvatarUrl(mediaSrc(profile.avatarUrl)),
    );
  }, [pathname]);

  useEffect(() => {
    function refresh() {
      void fetchProfile().then((profile) => setAvatarUrl(mediaSrc(profile.avatarUrl)));
    }
    window.addEventListener("atomix-profile-changed", refresh);
    return () => window.removeEventListener("atomix-profile-changed", refresh);
  }, []);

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
    <div className="user-menu" ref={rootRef}>
      <button
        type="button"
        className={open ? "icon-button is-active avatar-button" : "icon-button avatar-button"}
        aria-label="Menu do usuário"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        title="Conta e configurações"
        onClick={() => setOpen((value) => !value)}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="user-avatar" src={avatarUrl} alt="" />
        ) : (
          <UserIcon className="action-icon" />
        )}
      </button>
      {open ? (
        <div id={menuId} className="user-menu-panel" role="menu">
          <Link
            href={utilityNav.account.href}
            role="menuitem"
            className="user-menu-item"
            onClick={() => setOpen(false)}
          >
            <AccountIcon className="action-icon" />
            Conta
          </Link>
          {/* TV / Fire TV: sem Admin nem configurações de servidor — só assistir. */}
          {!isTv ? (
            <Link
              href={utilityNav.settings.href}
              role="menuitem"
              className="user-menu-item"
              onClick={() => setOpen(false)}
            >
              <CrownIcon className="action-icon" />
              Admin
            </Link>
          ) : null}
          {!isTv ? (
            <button
              type="button"
              role="menuitem"
              className="user-menu-item"
              title="Em breve"
              onClick={() => setOpen(false)}
            >
              <SettingsIcon className="action-icon" />
              Configurações
            </button>
          ) : null}
          <Link
            href="/perfis"
            role="menuitem"
            className="user-menu-item"
            onClick={() => setOpen(false)}
          >
            <UserIcon className="action-icon" />
            Trocar perfil
          </Link>
          <button
            type="button"
            role="menuitem"
            className="user-menu-item is-danger"
            onClick={() => {
              clearSession();
              setOpen(false);
              router.replace("/entrar");
            }}
          >
            <LogoutIcon className="action-icon" />
            Sair
          </button>
        </div>
      ) : null}
    </div>
  );
}
