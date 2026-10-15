"use client";

import { Filter } from "@/components/filter";
import type { CatalogGenre } from "@/lib/catalog";

type GenreFiltersProps = {
  genres: CatalogGenre[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  variant?: "rectangle" | "circle";
};

export function GenreFilters({
  genres,
  selectedId,
  onSelect,
  variant = "rectangle",
}: GenreFiltersProps) {
  if (genres.length === 0) {
    return null;
  }

  return (
    <div className="filter-row" role="group" aria-label="Gêneros">
      {genres.slice(0, 10).map((genre, index) => (
        <Filter
          key={genre.id}
          label={genre.name}
          variant={index % 5 === 0 ? "circle" : variant}
          selected={selectedId === genre.id}
          onSelect={() => onSelect(selectedId === genre.id ? null : genre.id)}
        />
      ))}
    </div>
  );
}
