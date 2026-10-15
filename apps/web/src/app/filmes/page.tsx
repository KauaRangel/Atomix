import type { Metadata } from "next";
import { MoviesCatalog } from "@/components/movies-catalog";
import { PageIntro } from "@/components/page-intro";

export const metadata: Metadata = {
  title: "Filmes",
};

export default function FilmesPage() {
  return (
    <div className="page">
      <PageIntro
        title="Filmes"
        description="Títulos populares e em cartaz vindos do TMDB. Os filtros atuam só sobre a lista já carregada."
      />
      <MoviesCatalog />
    </div>
  );
}
