import { describe, expect, it } from "vitest";
import { applyMediaPatch } from "./media-patch";

describe("atualização imediata do card", () => {
  it("troca pôster e título do item identificado sem mexer nos demais", () => {
    const page = {
      shelves: [
        {
          id: "series",
          items: [
            { libraryItemId: "ep-1", title: "Antigo", posterUrl: "http://local/old.jpg", year: "2005" },
            { libraryItemId: "ep-2", title: "Outro", posterUrl: "http://local/other.jpg" },
          ],
        },
      ],
    };
    const next = applyMediaPatch(page, {
      itemId: "ep-1",
      title: "Ben 10",
      year: "2005",
      posterUrl: "https://image.tmdb.org/t/p/w342/new.jpg",
    });
    expect(next.shelves[0]?.items[0]).toMatchObject({
      title: "Ben 10",
      posterUrl: "https://image.tmdb.org/t/p/w342/new.jpg",
    });
    expect(next.shelves[0]?.items[1]?.title).toBe("Outro");
    expect(applyMediaPatch(page, { itemId: "ausente", title: "Nada" })).toBe(page);
  });

  it("atualiza card de add-on/catálogo pelo id tmdb:tipo:id", () => {
    const page = {
      shelves: [
        {
          id: "movies",
          items: [
            {
              type: "movie",
              tmdbId: 550,
              title: "Clube da Luta",
              posterUrl: "http://old/poster.jpg",
            },
          ],
        },
      ],
    };
    const next = applyMediaPatch(page, {
      itemId: "tmdb:movie:550",
      posterUrl: "https://image.tmdb.org/t/p/w342/new.jpg",
    });
    expect(next.shelves[0]?.items[0]?.posterUrl).toBe(
      "https://image.tmdb.org/t/p/w342/new.jpg",
    );
  });
});
