import { Injectable } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import { connectedAccounts } from '../auth/presence.js';
import { LibraryStoreService } from './library-store.service.js';
import {
  cpuPercent,
  cpuSpeedGhz,
  dedupeVolumes,
  diskOf,
  hostAlerts,
  parseCpuMhz,
  parseDiskstats,
  parseThermalCelsius,
  readNetBytes,
  resolveMemory,
  type VolumeReading,
} from './server-metrics.js';

export type HostPoint = {
  at: string;
  cpu: number | null;
  memory: number | null;
  receiveBytesPerSec: number | null;
  transmitBytesPerSec: number | null;
};

export type HostSnapshot = {
  sampledAt: string;
  scope: 'container' | 'host';
  cpu: {
    percent: number | null;
    cores: number;
    speedGhz: number | null;
    history: Array<{ at: string; percent: number | null }>;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    percent: number | null;
    processRssBytes: number;
    scope: 'container' | 'host';
    note: string;
    history: Array<{ at: string; percent: number | null }>;
  };
  network: {
    receiveBytesPerSec: number;
    transmitBytesPerSec: number;
    note: string;
    history: Array<{ at: string; receive: number | null; transmit: number | null }>;
  } | null;
  disks: Array<{
    id: string;
    names: string[];
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usedPercent: number;
  }>;
  diskActivity: {
    readBytesPerSec: number;
    writeBytesPerSec: number;
    note: string;
  } | null;
  temperatureCelsius: number | null;
  temperatureNote: string;
  uptime: {
    processSeconds: number;
    systemSeconds: number;
    inContainer: boolean;
  };
  connectedUsers: number;
  alerts: Array<{ level: 'attention' | 'critical'; message: string }>;
};

const HISTORY_LIMIT = 180;
const DISK_TTL_MS = 30_000;

@Injectable()
export class HostSampler {
  private previousCpu: os.CpuInfo[] | null = null;
  private previousNet: { rx: number; tx: number; at: number } | null = null;
  private previousDisk: { readSectors: number; writeSectors: number; at: number } | null = null;
  private history: HostPoint[] = [];
  private disks: HostSnapshot['disks'] = [];
  private diskAt = 0;
  private latest: HostSnapshot | null = null;
  private pending: Promise<HostSnapshot> | null = null;

  constructor(private readonly store: LibraryStoreService) {}

  snapshot() {
    if (this.pending) {
      return this.pending;
    }
    this.pending = this.sample().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async sample(): Promise<HostSnapshot> {
    const now = Date.now();
    const cpus = os.cpus();
    const cpu = this.previousCpu ? cpuPercent(this.previousCpu, cpus) : null;
    this.previousCpu = cpus;
    const speedGhz = cpuSpeedGhz(cpus[0]?.speed) ?? (await this.cpuFrequency());
    const net = await this.networkRate(now);
    const diskActivity = await this.diskRate(now);
    const memory = await this.memory();
    const temperature = await this.temperature();
    const sampledAt = new Date(now).toISOString();
    this.history.push({
      at: sampledAt,
      cpu,
      memory: memory.percent,
      receiveBytesPerSec: net?.receiveBytesPerSec ?? null,
      transmitBytesPerSec: net?.transmitBytesPerSec ?? null,
    });
    if (this.history.length > HISTORY_LIMIT) {
      this.history.splice(0, this.history.length - HISTORY_LIMIT);
    }
    if (now - this.diskAt > DISK_TTL_MS) {
      this.disks = await this.readVolumes();
      this.diskAt = now;
    }
    const alerts = hostAlerts({
      cpu,
      memory: memory.percent,
      temperature: temperature.celsius,
      disks: this.disks.map((disk) => ({
        usedPercent: disk.usedPercent,
        name: disk.names.join(', ') || 'Volume',
      })),
    });
    this.latest = {
      sampledAt,
      scope: existsSync('/.dockerenv') ? 'container' : 'host',
      cpu: {
        percent: cpu,
        cores: cpus.length,
        speedGhz,
        history: this.history.map((point) => ({ at: point.at, percent: point.cpu })),
      },
      memory: {
        ...memory,
        processRssBytes: process.memoryUsage().rss,
        history: this.history.map((point) => ({ at: point.at, percent: point.memory })),
      },
      network: net
        ? {
            ...net,
            history: this.history.map((point) => ({
              at: point.at,
              receive: point.receiveBytesPerSec,
              transmit: point.transmitBytesPerSec,
            })),
          }
        : null,
      disks: this.disks,
      diskActivity,
      temperatureCelsius: temperature.celsius,
      temperatureNote: temperature.note,
      uptime: {
        processSeconds: Math.round(process.uptime()),
        systemSeconds: Math.round(os.uptime()),
        inContainer: existsSync('/.dockerenv'),
      },
      connectedUsers: connectedAccounts(),
      alerts,
    };
    return this.latest;
  }

  private async cpuFrequency() {
    try {
      const text = await readFile('/proc/cpuinfo', 'utf8');
      return cpuSpeedGhz(parseCpuMhz(text));
    } catch {
      return null;
    }
  }

  private async networkRate(now: number) {
    const reading = await readNetBytes();
    if (!reading) {
      return null;
    }
    const previous = this.previousNet;
    this.previousNet = { ...reading, at: now };
    if (!previous) {
      return null;
    }
    const seconds = Math.max(0.2, (now - previous.at) / 1000);
    return {
      receiveBytesPerSec: Math.max(0, (reading.rx - previous.rx) / seconds),
      transmitBytesPerSec: Math.max(0, (reading.tx - previous.tx) / seconds),
      note: existsSync('/.dockerenv')
        ? 'Tráfego somado das interfaces visíveis para o contêiner da API, sem o loopback. Não é a rede inteira do computador hospedeiro.'
        : 'Tráfego somado das interfaces deste computador, sem o loopback.',
    };
  }

  private async diskRate(now: number) {
    let text: string;
    try {
      text = await readFile('/proc/diskstats', 'utf8');
    } catch {
      return null;
    }
    const parsed = parseDiskstats(text);
    if (!parsed) {
      return null;
    }
    const previous = this.previousDisk;
    this.previousDisk = { ...parsed, at: now };
    if (!previous) {
      return null;
    }
    const seconds = Math.max(0.2, (now - previous.at) / 1000);
    return {
      readBytesPerSec: Math.max(0, ((parsed.readSectors - previous.readSectors) * 512) / seconds),
      writeBytesPerSec: Math.max(0, ((parsed.writeSectors - previous.writeSectors) * 512) / seconds),
      note: existsSync('/.dockerenv')
        ? 'Leitura e gravação dos discos visíveis para o contêiner. Não separa só os arquivos do Atomix.'
        : 'Leitura e gravação dos discos deste computador. Não separa só os arquivos do Atomix.',
    };
  }

  private async memory() {
    const cgroup = await readCgroupMemory();
    return resolveMemory({
      hostTotal: os.totalmem(),
      hostFree: os.freemem(),
      cgroupLimit: cgroup.limit,
      cgroupUsed: cgroup.used,
    });
  }

  private async temperature() {
    try {
      const zones = await readdir('/sys/class/thermal');
      const zone = zones.find((name) => name.startsWith('thermal_zone'));
      if (!zone) {
        return { celsius: null, note: 'Este ambiente não expõe um sensor de temperatura.' };
      }
      const text = await readFile(`/sys/class/thermal/${zone}/temp`, 'utf8');
      const celsius = parseThermalCelsius(text);
      if (celsius == null) {
        return { celsius: null, note: 'O sensor de temperatura não devolveu uma leitura utilizável.' };
      }
      return { celsius, note: 'Leitura do sensor térmico visível para a API.' };
    } catch {
      return { celsius: null, note: 'Este ambiente não expõe um sensor de temperatura.' };
    }
  }

  private async readVolumes() {
    const libraries = await this.store.list();
    const readings: VolumeReading[] = [];
    for (const library of libraries) {
      if (!library.rootPath) {
        continue;
      }
      const disk = await diskOf(library.rootPath);
      if (!disk) {
        continue;
      }
      let dev = library.rootPath;
      try {
        dev = String((await stat(library.rootPath)).dev);
      } catch {
        dev = library.rootPath;
      }
      readings.push({
        dev,
        libraryName: library.name,
        totalBytes: disk.totalBytes,
        usedBytes: disk.usedBytes,
        freeBytes: disk.freeBytes,
        usedPercent: disk.usedPercent,
      });
    }
    return dedupeVolumes(readings);
  }
}

async function readCgroupMemory() {
  const current = await readNumber('/sys/fs/cgroup/memory.current');
  const max = await readCgroupLimit('/sys/fs/cgroup/memory.max');
  if (current != null || max != null) {
    return { used: current, limit: max };
  }
  return {
    used: await readNumber('/sys/fs/cgroup/memory/memory.usage_in_bytes'),
    limit: await readCgroupLimit('/sys/fs/cgroup/memory/memory.limit_in_bytes'),
  };
}

async function readCgroupLimit(file: string) {
  try {
    const text = (await readFile(file, 'utf8')).trim();
    if (text === 'max') {
      return null;
    }
    const value = Number(text);
    if (!Number.isFinite(value) || value <= 0 || value > 1e15) {
      return null;
    }
    return value;
  } catch {
    return null;
  }
}

async function readNumber(file: string) {
  try {
    const value = Number((await readFile(file, 'utf8')).trim());
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}
