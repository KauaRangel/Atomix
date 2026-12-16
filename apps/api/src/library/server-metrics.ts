import { readFile } from 'node:fs/promises';
import { statfs } from 'node:fs/promises';
import os from 'node:os';

export function cpuPercent(previous: os.CpuInfo[], current: os.CpuInfo[]): number | null {
  const count = Math.min(previous.length, current.length);
  if (count === 0) {
    return null;
  }
  let idle = 0;
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    const before = previous[index]?.times;
    const after = current[index]?.times;
    if (!before || !after) {
      continue;
    }
    idle += after.idle - before.idle;
    total += cpuTotal(after) - cpuTotal(before);
  }
  if (total <= 0) {
    return null;
  }
  return Math.round((1 - idle / total) * 1000) / 10;
}

export async function readNetBytes(): Promise<{ rx: number; tx: number } | null> {
  try {
    const text = await readFile('/proc/net/dev', 'utf8');
    let rx = 0;
    let tx = 0;
    let found = false;
    for (const line of text.split('\n').slice(2)) {
      const split = line.split(':');
      if (split.length < 2) {
        continue;
      }
      const name = split[0]?.trim();
      if (!name || name === 'lo') {
        continue;
      }
      const parts = split.slice(1).join(':').trim().split(/\s+/);
      const received = Number(parts[0]);
      const sent = Number(parts[8]);
      if (!Number.isFinite(received) || !Number.isFinite(sent)) {
        continue;
      }
      rx += received;
      tx += sent;
      found = true;
    }
    return found ? { rx, tx } : null;
  } catch {
    return null;
  }
}

export async function diskOf(targetPath: string) {
  try {
    const stats = await statfs(targetPath);
    const block = Number(stats.bsize);
    const blocks = Number(stats.blocks);
    const available = Number(stats.bavail);
    if (!Number.isFinite(block) || !Number.isFinite(blocks) || block <= 0 || blocks <= 0) {
      return null;
    }
    const totalBytes = blocks * block;
    const freeBytes = Number.isFinite(available) ? Math.max(0, available * block) : 0;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    return {
      path: targetPath,
      totalBytes,
      freeBytes,
      usedBytes,
      usedPercent: Math.round((usedBytes / totalBytes) * 1000) / 10,
    };
  } catch {
    return null;
  }
}

export function parseCpuMhz(text: string) {
  const match = /cpu MHz\s*:\s*([0-9]+(?:\.[0-9]+)?)/.exec(text);
  if (!match) {
    return null;
  }
  const mhz = Number(match[1]);
  return Number.isFinite(mhz) && mhz > 0 ? mhz : null;
}

export function cpuSpeedGhz(speedMhz: number | undefined | null) {
  if (!speedMhz || speedMhz <= 0) {
    return null;
  }
  return Math.round((speedMhz / 1000) * 10) / 10;
}

export function parseThermalCelsius(text: string) {
  const value = Number(text.trim());
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const celsius = value > 200 ? value / 1000 : value;
  if (celsius < 1 || celsius > 125) {
    return null;
  }
  return Math.round(celsius * 10) / 10;
}

export function parseDiskstats(text: string) {
  let readSectors = 0;
  let writeSectors = 0;
  let found = false;
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 14) {
      continue;
    }
    const name = parts[2] ?? '';
    if (!name || /^(loop|ram|fd|sr)/.test(name)) {
      continue;
    }
    const read = Number(parts[5]);
    const write = Number(parts[9]);
    if (!Number.isFinite(read) || !Number.isFinite(write)) {
      continue;
    }
    readSectors += read;
    writeSectors += write;
    found = true;
  }
  return found ? { readSectors, writeSectors } : null;
}

export function resolveMemory(input: {
  hostTotal: number;
  hostFree: number;
  cgroupLimit: number | null;
  cgroupUsed: number | null;
}) {
  const hostTotal = input.hostTotal > 0 ? input.hostTotal : 0;
  const hostUsed = Math.max(0, hostTotal - Math.max(0, input.hostFree));
  const limited =
    input.cgroupLimit != null &&
    input.cgroupLimit > 0 &&
    hostTotal > 0 &&
    input.cgroupLimit < hostTotal * 0.98 &&
    input.cgroupUsed != null &&
    input.cgroupUsed >= 0;
  if (limited && input.cgroupLimit && input.cgroupUsed != null) {
    const totalBytes = input.cgroupLimit;
    const usedBytes = Math.min(totalBytes, input.cgroupUsed);
    return {
      scope: 'container' as const,
      totalBytes,
      usedBytes,
      freeBytes: Math.max(0, totalBytes - usedBytes),
      percent: totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : null,
      note: 'Memória do contêiner da API, pelo limite definido no Docker. Não é a memória livre do computador.',
    };
  }
  return {
    scope: 'host' as const,
    totalBytes: hostTotal,
    usedBytes: hostUsed,
    freeBytes: Math.max(0, input.hostFree),
    percent: hostTotal > 0 ? Math.round((hostUsed / hostTotal) * 1000) / 10 : null,
    note: 'O contêiner não tem um limite próprio de memória. A leitura é a do computador visível para a API, não só o processo dela.',
  };
}

export type VolumeReading = {
  dev: string;
  libraryName: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
};

export function dedupeVolumes(entries: VolumeReading[]) {
  const grouped = new Map<string, {
    id: string;
    names: string[];
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usedPercent: number;
  }>();
  for (const entry of entries) {
    const current = grouped.get(entry.dev);
    if (!current) {
      grouped.set(entry.dev, {
        id: entry.dev,
        names: [entry.libraryName],
        totalBytes: entry.totalBytes,
        usedBytes: entry.usedBytes,
        freeBytes: entry.freeBytes,
        usedPercent: entry.usedPercent,
      });
      continue;
    }
    if (!current.names.includes(entry.libraryName)) {
      current.names.push(entry.libraryName);
    }
  }
  return [...grouped.values()];
}

export type HostAlert = { level: 'attention' | 'critical'; message: string };

export function hostAlerts(input: {
  cpu: number | null;
  memory: number | null;
  temperature: number | null;
  disks: Array<{ usedPercent: number; name: string }>;
}) {
  const alerts: HostAlert[] = [];
  pushUsage(alerts, 'CPU', input.cpu);
  pushUsage(alerts, 'Memória', input.memory);
  if (input.temperature != null && input.temperature >= 80) {
    alerts.push({
      level: input.temperature >= 90 ? 'critical' : 'attention',
      message: `Temperatura do processador em ${input.temperature} °C.`,
    });
  }
  for (const disk of input.disks) {
    if (disk.usedPercent >= 85) {
      alerts.push({
        level: disk.usedPercent >= 95 ? 'critical' : 'attention',
        message: `${disk.name} está com ${disk.usedPercent}% do espaço usado.`,
      });
    }
  }
  return alerts;
}

function pushUsage(alerts: HostAlert[], label: string, percent: number | null) {
  if (percent == null || percent < 75) {
    return;
  }
  alerts.push({
    level: percent >= 90 ? 'critical' : 'attention',
    message: `${label} em ${percent}% de utilização.`,
  });
}

function cpuTotal(times: os.CpuInfo['times']) {
  return times.user + times.nice + times.sys + times.idle + times.irq;
}
