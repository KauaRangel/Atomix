import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { AppStateService } from './app-state.service.js';
import { defaultAppState } from './default-state.js';

describe('AppStateService', () => {
  it('grava e relê as configurações no disco', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-state-'));
    const service = new AppStateService({
      get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dir : undefined),
    } as unknown as ConfigService);

    const saved = await service.patchState({
      hero: { ...defaultAppState.hero, playSeconds: 42 },
    });

    expect(saved.hero.playSeconds).toBe(42);
    const raw = await readFile(path.join(dir, 'app-state.json'), 'utf8');
    expect(JSON.parse(raw).hero.playSeconds).toBe(42);

    const reloaded = await service.getState();
    expect(reloaded.hero.playSeconds).toBe(42);
  });

  it('persiste ordem e desativação das prateleiras', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-state-'));
    const service = new AppStateService({
      get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dir : undefined),
    } as unknown as ConfigService);

    const first = defaultAppState.shelves[0];
    const second = defaultAppState.shelves[1];
    const saved = await service.patchState({
      shelves: defaultAppState.shelves.map((shelf) => {
        if (shelf.id === first.id) {
          return {
            ...shelf,
            disabledAreas: ['home'],
            areaPositions: { ...shelf.areaPositions, home: 1 },
          };
        }
        if (shelf.id === second.id) {
          return {
            ...shelf,
            areaPositions: { ...shelf.areaPositions, home: 0 },
          };
        }
        return shelf;
      }),
    });

    const storedFirst = saved.shelves.find((shelf) => shelf.id === first.id);
    const storedSecond = saved.shelves.find((shelf) => shelf.id === second.id);
    expect(storedFirst?.disabledAreas).toEqual(['home']);
    expect(storedSecond?.areaPositions.home).toBe(0);
    expect(storedFirst?.areaPositions.home).toBe(1);

    const reloaded = await service.getState();
    expect(
      reloaded.shelves.find((shelf) => shelf.id === first.id)?.disabledAreas,
    ).toEqual(['home']);
    expect(
      reloaded.shelves.find((shelf) => shelf.id === second.id)?.areaPositions
        .home,
    ).toBe(0);
  });

  it('usa a cópia com seção personalizada como configuração da instalação', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atomix-state-'));
    const service = new AppStateService({
      get: (key: string) => (key === 'ATOMIX_DATA_DIR' ? dir : undefined),
    } as unknown as ConfigService);
    const shared = {
      ...defaultAppState,
      hero: { ...defaultAppState.hero, playSeconds: 12 },
      navigation: {
        ...defaultAppState.navigation,
        sections: [
          ...(defaultAppState.navigation?.sections ?? []),
          {
            id: 'section-desenhos',
            name: 'Desenhos',
            slug: 'desenhos',
            href: '/s/desenhos',
            enabled: true,
            position: 4,
            builtin: false,
          },
        ],
      },
    };
    await writeFile(path.join(dir, 'app-state.json'), JSON.stringify(defaultAppState));
    await writeFile(
      path.join(dir, 'app-state-032cd3ae-b8a3-40a9-8dc6-db510766af9d.json'),
      JSON.stringify(shared),
    );

    const loaded = await service.getState();
    expect(loaded.hero.playSeconds).toBe(12);
    expect(loaded.hero.volume).toBe(35);
    expect(loaded.features.watchParty).toBe(true);
    expect(loaded.navigation?.sections.some((section) => section.id === 'section-desenhos')).toBe(true);
    await expect(
      readFile(path.join(dir, 'app-state-032cd3ae-b8a3-40a9-8dc6-db510766af9d.json'), 'utf8'),
    ).rejects.toThrow();
  });
});
