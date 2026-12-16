import { awardFactMatches, classifyAward, collapseAwardFacts } from './award-catalog.js';

describe('catálogo de premiações', () => {
  it('reconhece Oscar, BAFTA e Critics Choice sem confundir outro prêmio Academy', () => {
    expect(classifyAward('Academy Award for Best Picture', 'movie')).toBe('oscar');
    expect(classifyAward('Japan Academy Prize for Outstanding Foreign Language Film', 'movie')).toBeNull();
    expect(classifyAward('BAFTA Award for Best Sound', 'movie')).toBe('bafta-film');
    expect(classifyAward('Broadcast Film Critics Association Award for Best Family Film', 'movie')).toBe(
      'critics-choice-film',
    );
  });

  it('separa cinema e televisão da mesma instituição', () => {
    expect(classifyAward('Golden Globe Award for Best Motion Picture', 'movie')).toBe('golden-globe-film');
    expect(classifyAward('Golden Globe Award for Best Television Series – Drama', 'series')).toBe(
      'golden-globe-tv',
    );
    expect(classifyAward('Primetime Emmy Award for Outstanding Drama Series', 'series')).toBe('emmy');
    expect(classifyAward('Screen Actors Guild Award for Outstanding Performance by an Ensemble in a Drama Series', 'series')).toBe(
      'sag-tv',
    );
  });

  it('guarda vitória quando o mesmo prêmio também aparece como indicação', () => {
    expect(
      collapseAwardFacts(
        [
          { label: 'Academy Award for Best Picture', won: false },
          { label: 'Academy Award for Best Director', won: true },
          { label: 'Saturn Award for Best Costume', won: true },
        ],
        'movie',
      ),
    ).toEqual([{ id: 'oscar', won: true }]);
  });

  it('diferencia indicado e vencedor', () => {
    const nominee = { id: 'oscar' as const, won: false };
    const winner = { id: 'oscar' as const, won: true };
    expect(awardFactMatches(nominee, 'any')).toBe(true);
    expect(awardFactMatches(nominee, 'nominated')).toBe(true);
    expect(awardFactMatches(nominee, 'won')).toBe(false);
    expect(awardFactMatches(winner, 'nominated')).toBe(false);
    expect(awardFactMatches(winner, 'won')).toBe(true);
    expect(awardFactMatches(undefined, 'any')).toBe(false);
  });
});
