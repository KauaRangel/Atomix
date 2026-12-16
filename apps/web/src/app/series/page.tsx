import type { Metadata } from "next";
import { AreaCatalog } from "@/components/area-catalog";

export const metadata: Metadata = {
  title: "Séries",
};

export default function SeriesPage() {
  return (
    <div className="page">
      <AreaCatalog area="series" heading="Séries" />
    </div>
  );
}
