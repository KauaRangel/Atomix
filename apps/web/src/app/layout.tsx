import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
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
    <html lang="pt-BR" className={`${outfit.variable} h-full antialiased`}>
      <body className="min-h-full">
        <a className="skip-link" href="#conteudo">
          Ir para o conteúdo
        </a>
        <div className="app-shell">
          <SiteHeader />
          <main id="conteudo">{children}</main>
        </div>
      </body>
    </html>
  );
}
