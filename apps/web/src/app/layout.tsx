import type { Metadata } from "next";
import { Heebo, Outfit, Plus_Jakarta_Sans } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import { AuthGate } from "@/components/auth-gate";
import { CardAppearanceProvider } from "@/components/card-appearance-provider";
import { PlaybackRoot } from "@/components/playback-provider";
import { PageAcrylicBackdrop } from "@/components/page-acrylic-backdrop";
import { ThemeSync } from "@/components/theme-sync";
import { WatchPartyProvider } from "@/components/watch-party";
import { ClientModeSync } from "@/components/client-mode-sync";
import { SiteHeader } from "@/components/site-header";
import { ACRYLIC_BOOT_SCRIPT } from "@/lib/acrylic";
import { CLIENT_MODE_BOOT_SCRIPT } from "@/lib/client-mode";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";
import "./appearance-acrylic.css";
import "./theme-crimson.css";
import "./theme-glass.css";
import "./theme-orbit.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

/** Títulos das prateleiras (Séries populares, etc.) — não troca a fonte global. */
const heebo = Heebo({
  variable: "--font-heebo",
  subsets: ["latin"],
  weight: ["600", "700"],
});

/** Fonte do tema opcional Órbita — só aplicada via CSS em [data-theme="orbit"]. */
const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-orbit",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Atomix",
    template: "%s · Atomix",
  },
  description: "Organize e reproduza sua biblioteca de filmes e séries.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pt-BR"
      className={`${outfit.variable} ${heebo.variable} ${plusJakarta.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full">
        <Script id="atomix-theme" strategy="beforeInteractive">
          {THEME_BOOT_SCRIPT}
        </Script>
        <Script id="atomix-client" strategy="beforeInteractive">
          {CLIENT_MODE_BOOT_SCRIPT}
        </Script>
        <Script id="atomix-acrylic" strategy="beforeInteractive">
          {ACRYLIC_BOOT_SCRIPT}
        </Script>
        <a className="skip-link" href="#conteudo">
          Ir para o conteúdo
        </a>
        {/* Fora do Suspense: fallback null desmontava o fundo em toda navegação SPA. */}
        <PageAcrylicBackdrop />
        <div className="app-shell">
          <Suspense fallback={null}>
            <ThemeSync />
          </Suspense>
          <ClientModeSync />
          <Suspense fallback={null}>
            <AuthGate>
              <CardAppearanceProvider>
                <PlaybackRoot>
                  <WatchPartyProvider>
                    <Suspense fallback={null}>
                      <SiteHeader />
                    </Suspense>
                    <main id="conteudo">{children}</main>
                  </WatchPartyProvider>
                </PlaybackRoot>
              </CardAppearanceProvider>
            </AuthGate>
          </Suspense>
        </div>
      </body>
    </html>
  );
}
