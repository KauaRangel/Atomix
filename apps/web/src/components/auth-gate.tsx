"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { readSession, saveSession } from "@/lib/auth-session";
import { LibraryEvents } from "@/components/library-events";

const AUTH_ROUTES = ["/entrar", "/criar-conta"];

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const onAuthPage = AUTH_ROUTES.some((route) => pathname.startsWith(route));
  const onProfiles = pathname.startsWith("/perfis");

  useEffect(() => {
    const session = readSession();
    if (!session?.token && !onAuthPage) {
      router.replace("/entrar");
      return;
    }
    if (session?.token && !session.activeProfileId && !onProfiles && !onAuthPage) {
      router.replace("/perfis");
      return;
    }
    if (session?.token && session.activeProfileId && onAuthPage) {
      router.replace("/");
    }
  }, [pathname, router, onAuthPage, onProfiles]);

  useEffect(() => {
    function onPinRequired() {
      const session = readSession();
      if (session) {
        saveSession({ ...session, activeProfileId: null });
      }
      if (!pathname.startsWith("/perfis")) {
        router.replace("/perfis");
      }
    }
    window.addEventListener("atomix-pin-required", onPinRequired);
    return () => window.removeEventListener("atomix-pin-required", onPinRequired);
  }, [pathname, router]);

  return (
    <>
      <LibraryEvents />
      {children}
    </>
  );
}
