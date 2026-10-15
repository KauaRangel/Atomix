import type { Metadata } from "next";
import { PageIntro } from "@/components/page-intro";
import { SeriesCatalog } from "@/components/series-catalog";

export const metadata: Metadata = {
  title: "Séries",
};

export default function SeriesPage() {
  return (
    <div className="page">
      <PageIntro
        title="Séries"
        description="Séries populares do TMDB. A reprodução e o progresso ainda não estão disponíveis."
      />
      <SeriesCatalog />
    </div>
  );
}
