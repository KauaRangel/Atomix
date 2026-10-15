import type { Metadata } from "next";
import { AnimesCatalog } from "@/components/animes-catalog";
import { PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "Animes",
};

export default function AnimesPage() {
  return (
    <div className="page">
      <PageIntro
        title="Animes"
        description="Esta lista usa o TMDB com um critério explícito: gênero animação e idioma original japonês. Outras animações não entram aqui."
      />
      <AnimesCatalog />
    </div>
  );
}
