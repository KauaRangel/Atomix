import { placeSeasonReleases } from './release-calendar.js';

describe('placeSeasonReleases', () => {
  it('coloca a temporada no dia informado e não inventa dia para mês incompleto', () => {
    const placed = placeSeasonReleases('2026-11', [
      { season: 6, name: 'Season 6', airDate: '2026-11-15' },
      { season: 7, name: 'Season 7', airDate: '2026-11' },
      { season: 5, name: 'Season 5', airDate: '2025-06-15' },
      { season: 0, name: 'Specials', airDate: '2026-11-15' },
      { season: 8, name: 'Season 8', airDate: null },
    ]);

    expect(placed.scheduled).toEqual([
      { season: 6, name: 'Season 6', releaseDate: '2026-11-15' },
    ]);
    expect(placed.unscheduled).toEqual([{ season: 7, name: 'Season 7' }]);
  });
});
