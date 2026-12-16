import { describe, expect, it } from 'vitest';
import {
  eligibleHeroPageIds,
  heroPageId,
  heroServesPage,
  normalizeHeroSections,
  type NavSection,
} from './experience.types.js';

function section(partial: Partial<NavSection> & Pick<NavSection, 'id'>): NavSection {
  return {
    name: partial.id,
    slug: partial.id,
    href: '/',
    enabled: true,
    position: 0,
    builtin: false,
    ...partial,
  };
}

describe('hero sections', () => {
  it('lista as seções compatíveis e ignora a área infantil', () => {
    const pages = eligibleHeroPageIds({
      shortcuts: { random: true, recent: true, calendar: true, party: true },
      sections: [
        section({ id: 'home', builtin: true, name: 'Início' }),
        section({ id: 'kids', builtin: true, enabled: true }),
        section({ id: 'section-desenhos', name: 'Desenhos' }),
        section({ id: 'section-oculta', enabled: false }),
      ],
    });
    expect(pages).toEqual(['home', 'section:section-desenhos']);
  });

  it('trata a opção todas como exclusiva e preserva uma seleção antiga ausente', () => {
    expect(normalizeHeroSections(undefined)).toEqual(['*']);
    expect(normalizeHeroSections(['movies', '*', 'series'])).toEqual(['*']);
    expect(normalizeHeroSections(['movies', 'section:section-desenhos'])).toEqual([
      'movies',
      'section:section-desenhos',
    ]);
  });

  it('não leva o trailer de uma seção para outra', () => {
    const eligible = ['home', 'movies', 'section:section-desenhos'];
    expect(heroServesPage(['*'], 'section:section-desenhos', eligible)).toBe(true);
    expect(heroServesPage(['movies'], 'section:section-desenhos', eligible)).toBe(false);
    expect(heroServesPage(['*'], 'kids', eligible)).toBe(false);
    expect(heroPageId(section({ id: 'kids', builtin: true }))).toBeNull();
  });
});
