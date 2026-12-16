import type { Metadata } from "next";
import { AreaCatalog } from "@/components/area-catalog";

export const metadata: Metadata = {
  title: "Filmes",
};

export default function FilmesPage() {
  return (
    <div className="page">
      <AreaCatalog area="movies" heading="Filmes" />
    </div>
  );
}
