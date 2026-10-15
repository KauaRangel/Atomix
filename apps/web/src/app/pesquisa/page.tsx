import type { Metadata } from "next";
import { Suspense } from "react";
import { PageIntro } from "@/components/page-intro";
import { SearchPanel } from "@/components/search-panel";

export const metadata: Metadata = {
  title: "Pesquisa",
};

export default function PesquisaPage() {
  return (
    <div className="page">
      <PageIntro
        title="Pesquisa"
        description="A busca consulta filmes e séries no TMDB por meio da API do Atomix."
      />
      <Suspense
        fallback={
          <section className="placeholder-panel">
            <h2>Carregando busca</h2>
            <p className="empty-note">Abrindo os termos informados.</p>
          </section>
        }
      >
        <SearchPanel />
      </Suspense>
    </div>
  );
}
