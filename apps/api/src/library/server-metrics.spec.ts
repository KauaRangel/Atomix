import { describe, expect, it } from 'vitest';
import type os from 'node:os';
import {
  cpuPercent,
  cpuSpeedGhz,
  dedupeVolumes,
  hostAlerts,
  parseCpuMhz,
  parseDiskstats,
  parseThermalCelsius,
  resolveMemory,
} from './server-metrics.js';

function cpu(idle: number, user: number): os.CpuInfo {
  return {
    model: 'test',
    speed: 1,
    times: { user, nice: 0, sys: 0, idle, irq: 0 },
  };
}

describe('cpuPercent', () => {
  it('mede a fração de tempo que não ficou ociosa', () => {
    expect(cpuPercent([cpu(100, 100)], [cpu(150, 150)])).toBe(50);
  });

  it('não inventa percentual quando os contadores não avançam', () => {
    expect(cpuPercent([cpu(10, 10)], [cpu(10, 10)])).toBeNull();
  });
});

describe('leituras do servidor', () => {
  it('converte a frequência e rejeita sensor inválido', () => {
    expect(cpuSpeedGhz(3800)).toBe(3.8);
    expect(cpuSpeedGhz(0)).toBeNull();
    expect(parseCpuMhz('processor : 0\ncpu MHz : 3393.656\n')).toBe(3393.656);
    expect(parseCpuMhz('processor : 0\n')).toBeNull();
    expect(parseThermalCelsius('45300')).toBe(45.3);
    expect(parseThermalCelsius('0')).toBeNull();
  });

  it('soma a atividade dos discos reais', () => {
    const parsed = parseDiskstats([
      '  7 0 loop0 1 0 2 0 1 0 2 0 0 0 0',
      '  8 0 sda 10 0 100 0 4 0 40 0 0 0 0',
    ].join('\n'));
    expect(parsed).toEqual({ readSectors: 100, writeSectors: 40 });
  });

  it('usa o limite do contêiner quando ele existe', () => {
    const memory = resolveMemory({
      hostTotal: 16 * 1024 ** 3,
      hostFree: 8 * 1024 ** 3,
      cgroupLimit: 2 * 1024 ** 3,
      cgroupUsed: 1024 ** 3,
    });
    expect(memory.scope).toBe('container');
    expect(memory.percent).toBe(50);
  });

  it('não soma duas vezes o mesmo volume', () => {
    const volumes = dedupeVolumes([
      { dev: 'a', libraryName: 'Filmes', totalBytes: 100, usedBytes: 40, freeBytes: 60, usedPercent: 40 },
      { dev: 'a', libraryName: 'Séries', totalBytes: 100, usedBytes: 40, freeBytes: 60, usedPercent: 40 },
      { dev: 'b', libraryName: 'Desenhos', totalBytes: 50, usedBytes: 10, freeBytes: 40, usedPercent: 20 },
    ]);
    expect(volumes).toHaveLength(2);
    expect(volumes[0]?.names).toEqual(['Filmes', 'Séries']);
    expect(volumes[0]?.totalBytes).toBe(100);
  });

  it('só alerta utilização alta de verdade', () => {
    expect(hostAlerts({ cpu: 12, memory: 20, temperature: null, disks: [] })).toEqual([]);
    expect(hostAlerts({
      cpu: 92,
      memory: 23,
      temperature: 86,
      disks: [{ name: 'Filmes', usedPercent: 96 }],
    }).map((item) => item.level)).toEqual(['critical', 'attention', 'critical']);
  });
});
