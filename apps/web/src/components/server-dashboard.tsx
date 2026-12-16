"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ClockIcon,
  CpuIcon,
  DiskIcon,
  MemoryIcon,
  ReceiveIcon,
  SendIcon,
  ThermometerIcon,
  UsersIcon,
} from "@/components/icons";
import { sessionToken } from "@/lib/auth-session";
import { apiWsBase } from "@/lib/http";

type HistoryPoint = { at: string; percent: number | null };
type RatePoint = { at: string; receive: number | null; transmit: number | null };

type HostSnapshot = {
  sampledAt: string;
  cpu: {
    percent: number | null;
    cores: number;
    speedGhz: number | null;
    history: HistoryPoint[];
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    percent: number | null;
    scope: "container" | "host";
    note: string;
    history: HistoryPoint[];
  };
  network: {
    receiveBytesPerSec: number;
    transmitBytesPerSec: number;
    note: string;
    history: RatePoint[];
  } | null;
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
  alerts: Array<{ level: "attention" | "critical"; message: string }>;
};

type LiveState = "connecting" | "live" | "retry";

export function ServerDashboard() {
  const [host, setHost] = useState<HostSnapshot | null>(null);
  const [live, setLive] = useState<LiveState>("connecting");
  const [windowSeconds, setWindowSeconds] = useState<60 | 180>(60);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let stopped = false;
    let retry: number | undefined;

    function connect() {
      if (stopped) {
        return;
      }
      const token = sessionToken();
      if (!token) {
        setLive("retry");
        retry = window.setTimeout(connect, 2000);
        return;
      }
      setLive((current) => (current === "live" ? current : "connecting"));
      const url = `${apiWsBase()}/server/live`;
      socket = new WebSocket(url);
      socket.addEventListener("open", () => {
        socket?.send(JSON.stringify({ type: "auth", token }));
      });
      socket.addEventListener("message", (event) => {
        let payload: { type?: string; host?: HostSnapshot };
        try {
          payload = JSON.parse(String(event.data)) as { type?: string; host?: HostSnapshot };
        } catch {
          return;
        }
        if (payload.type === "ready") {
          setLive("live");
        }
        if (payload.type === "host" && payload.host) {
          setHost(payload.host);
          setLive("live");
        }
      });
      socket.addEventListener("close", () => {
        if (stopped) {
          return;
        }
        setLive("retry");
        retry = window.setTimeout(connect, 1500);
      });
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, []);

  const cpu = host?.cpu;
  const memory = host?.memory;
  const network = host?.network;

  return (
    <div className="monitor">
      {live !== "live" ? (
        <p className="monitor-link" role="status">
          {live === "connecting" ? "Conectando ao monitoramento…" : "Conexão interrompida. Tentando de novo."}
        </p>
      ) : null}

      <section className="monitor-section" aria-label="Dashboard">
        <h2>Dashboard</h2>
        <div className="monitor-grid">
          <ResourceCard
            icon={<CpuIcon />}
            tone="cpu"
            name="CPU"
            value={cpu?.percent ?? null}
            unit="%"
            detail={cpuDetail(cpu)}
            percent={cpu?.percent ?? null}
            note="Utilização dos processadores visíveis para a API."
          />
          <ResourceCard
            icon={<MemoryIcon />}
            tone="memory"
            name="Memória RAM"
            value={memory?.percent ?? null}
            unit="%"
            detail={memory ? `${formatBytes(memory.usedBytes)} utilizados de ${formatBytes(memory.totalBytes)}` : "Aguardando leitura"}
            percent={memory?.percent ?? null}
            note={memory?.note}
          />
          <article className="monitor-card">
            <header>
              <span className="monitor-icon is-users"><UsersIcon /></span>
              <strong>Usuários</strong>
            </header>
            <p className="monitor-value">{host ? host.connectedUsers : "—"}</p>
            <p className="monitor-detail">Contas com atividade nos últimos 90 segundos.</p>
          </article>
          <article className="monitor-card">
            <header>
              <span className="monitor-icon is-network"><ReceiveIcon /></span>
              <strong>Rede</strong>
            </header>
            {network ? (
              <div className="monitor-rates">
                <p><ReceiveIcon /> {formatRate(network.receiveBytesPerSec)}</p>
                <p><SendIcon /> {formatRate(network.transmitBytesPerSec)}</p>
              </div>
            ) : (
              <p className="monitor-value">—</p>
            )}
            <p className="monitor-detail">{network?.note ?? "A taxa de rede não está visível neste ambiente."}</p>
          </article>
        </div>
      </section>

      <section className="monitor-section" aria-label="Desempenho">
        <div className="monitor-section-head">
          <h2>Desempenho</h2>
          <div className="monitor-window" role="group" aria-label="Período do histórico">
            <button type="button" className={windowSeconds === 60 ? "is-selected" : undefined} onClick={() => setWindowSeconds(60)}>1 min</button>
            <button type="button" className={windowSeconds === 180 ? "is-selected" : undefined} onClick={() => setWindowSeconds(180)}>3 min</button>
          </div>
        </div>
        <div className="monitor-grid monitor-grid-wide">
          <ChartCard title="CPU" tone="cpu" points={sliceHistory(cpu?.history ?? [], windowSeconds)} empty="O histórico da CPU aparece depois das primeiras leituras." />
          <ChartCard title="Memória" tone="memory" points={sliceHistory(memory?.history ?? [], windowSeconds)} empty="O histórico da memória aparece depois das primeiras leituras." />
          <NetworkChart history={sliceRates(network?.history ?? [], windowSeconds)} />
          <article className="monitor-card">
            <header>
              <span className="monitor-icon is-neutral"><ClockIcon /></span>
              <strong>Tempo de atividade</strong>
            </header>
            <p className="monitor-copy">{uptimeCopy(host?.uptime)}</p>
            {host?.uptime.inContainer && host.uptime.systemSeconds > host.uptime.processSeconds + 120 ? (
              <p className="monitor-detail">O computador hospedeiro está ligado há {formatDuration(host.uptime.systemSeconds)}.</p>
            ) : null}
          </article>
          <article className="monitor-card">
            <header>
              <span className="monitor-icon is-warm"><ThermometerIcon /></span>
              <strong>Temperatura</strong>
            </header>
            <p className="monitor-value">
              {host?.temperatureCelsius != null ? host.temperatureCelsius.toLocaleString("pt-BR") : "—"}
              {host?.temperatureCelsius != null ? <small> °C</small> : null}
            </p>
            <p className="monitor-detail">{host?.temperatureNote ?? "Aguardando leitura do sensor."}</p>
          </article>
          <article className="monitor-card">
            <header>
              <span className="monitor-icon is-neutral"><DiskIcon /></span>
              <strong>Atividade do disco</strong>
            </header>
            {host?.diskActivity ? (
              <div className="monitor-rates">
                <p>Leitura {formatRate(host.diskActivity.readBytesPerSec)}</p>
                <p>Gravação {formatRate(host.diskActivity.writeBytesPerSec)}</p>
              </div>
            ) : (
              <p className="monitor-value">—</p>
            )}
            <p className="monitor-detail">{host?.diskActivity?.note ?? "A atividade de disco não está visível neste ambiente."}</p>
          </article>
        </div>
      </section>

      <section className="monitor-section" aria-label="Saúde do sistema">
        <h2>Saúde</h2>
        {host && host.alerts.length > 0 ? (
          <ul className="monitor-alerts">
            {host.alerts.map((alert) => (
              <li key={alert.message} className={alert.level === "critical" ? "is-critical" : "is-attention"}>{alert.message}</li>
            ))}
          </ul>
        ) : (
          <p className="monitor-detail">Nenhum alerta de utilização no momento.</p>
        )}
        <ul className="monitor-health">
          <li>CPU {cpu?.percent == null ? "em coleta" : "disponível"}</li>
          <li>Memória {memory ? "disponível" : "em coleta"}</li>
          <li>Rede {network ? "disponível" : "não visível"}</li>
          <li>Temperatura {host?.temperatureCelsius != null ? "disponível" : "não disponível"}</li>
          <li>Disco {host?.diskActivity ? "disponível" : "não visível"}</li>
        </ul>
      </section>
    </div>
  );
}

function ResourceCard({
  icon,
  tone,
  name,
  value,
  unit,
  detail,
  percent,
  note,
}: {
  icon: ReactNode;
  tone: "cpu" | "memory";
  name: string;
  value: number | null;
  unit: string;
  detail: string;
  percent: number | null;
  note?: string;
}) {
  return (
    <article className="monitor-card">
      <header>
        <span className={`monitor-icon is-${tone}`}>{icon}</span>
        <strong>{name}</strong>
      </header>
      <p className="monitor-value">
        {value == null ? "—" : value.toLocaleString("pt-BR")}
        {value != null ? <small> {unit}</small> : null}
      </p>
      <UsageBar percent={percent} tone={tone} />
      <p className="monitor-detail">{detail}</p>
      {note ? <p className="monitor-note">{note}</p> : null}
    </article>
  );
}

function UsageBar({ percent, tone }: { percent: number | null; tone: "cpu" | "memory" }) {
  const level = percent == null ? "idle" : percent >= 90 ? "critical" : percent >= 75 ? "high" : "normal";
  return (
    <span className={`monitor-bar is-${tone} is-${level}`} aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }} />
    </span>
  );
}

function ChartCard({
  title,
  tone,
  points,
  empty,
}: {
  title: string;
  tone: "cpu" | "memory";
  points: HistoryPoint[];
  empty: string;
}) {
  return (
    <article className="monitor-card monitor-chart-card">
      <header>
        <strong>{title}</strong>
      </header>
      <Sparkline points={points.map((point) => point.percent)} color={tone === "cpu" ? "#6ea8ff" : "#b79cff"} empty={empty} />
    </article>
  );
}

function NetworkChart({ history }: { history: RatePoint[] }) {
  const values = history.flatMap((point) => [point.receive, point.transmit]).filter((value): value is number => value != null);
  const ready = history.filter((point) => point.receive != null).length >= 2;
  return (
    <article className="monitor-card monitor-chart-card">
      <header>
        <strong>Rede</strong>
        <span className="monitor-legend"><i className="is-receive" /> Entrada <i className="is-send" /> Saída</span>
      </header>
      {ready ? (
        <DualLine
          receive={history.map((point) => point.receive)}
          transmit={history.map((point) => point.transmit)}
          max={Math.max(1, ...values)}
        />
      ) : (
        <p className="monitor-empty">O histórico da rede aparece depois das primeiras leituras.</p>
      )}
    </article>
  );
}

function Sparkline({ points, color, empty }: { points: Array<number | null>; color: string; empty: string }) {
  const known = points.filter((value): value is number => value != null);
  if (known.length < 2) {
    return <p className="monitor-empty">{empty}</p>;
  }
  return <LineChart values={points} max={Math.max(100, ...known)} color={color} />;
}

function LineChart({ values, max, color }: { values: Array<number | null>; max: number; color: string }) {
  return (
    <svg className="monitor-chart" viewBox="0 0 320 92" role="img" aria-label="Histórico">
      <path d={linePath(values, max)} fill="none" stroke={color} strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function DualLine({ receive, transmit, max }: { receive: Array<number | null>; transmit: Array<number | null>; max: number }) {
  return (
    <svg className="monitor-chart" viewBox="0 0 320 92" role="img" aria-label="Histórico de rede">
      <path d={linePath(receive, max)} fill="none" stroke="#3dae78" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
      <path d={linePath(transmit, max)} fill="none" stroke="#6ea8ff" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function linePath(values: Array<number | null>, max: number) {
  const width = 320;
  const height = 92;
  const step = width / Math.max(values.length - 1, 1);
  let started = false;
  return values.map((value, index) => {
    if (value == null) {
      started = false;
      return "";
    }
    const command = started ? "L" : "M";
    started = true;
    const y = height - 8 - (value / max) * (height - 16);
    return `${command}${(index * step).toFixed(1)} ${y.toFixed(1)}`;
  }).join(" ");
}

function sliceHistory(points: HistoryPoint[], seconds: number) {
  return points.slice(-seconds);
}

function sliceRates(points: RatePoint[], seconds: number) {
  return points.slice(-seconds);
}

function cpuDetail(cpu: HostSnapshot["cpu"] | undefined) {
  if (!cpu) {
    return "Aguardando leitura";
  }
  const cores = cpu.cores === 1 ? "1 núcleo" : `${cpu.cores} núcleos`;
  return cpu.speedGhz != null ? `${cores} · ${cpu.speedGhz.toLocaleString("pt-BR")} GHz` : cores;
}

function uptimeCopy(uptime: HostSnapshot["uptime"] | undefined) {
  if (!uptime) {
    return "Aguardando leitura.";
  }
  const label = uptime.inContainer ? "API ativa há" : "Servidor ativo há";
  return `${label} ${formatDuration(uptime.processSeconds)}.`;
}

function formatDuration(totalSeconds: number) {
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) {
    return `${days} ${days === 1 ? "dia" : "dias"} e ${hours} ${hours === 1 ? "hora" : "horas"}`;
  }
  if (hours > 0) {
    return `${hours} ${hours === 1 ? "hora" : "horas"} e ${minutes} min`;
  }
  return `${Math.max(1, minutes)} min`;
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
  }
  return `${(bytes / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MB`;
}

function formatRate(bytesPerSec: number) {
  if (bytesPerSec >= 1024 ** 2) {
    return `${(bytesPerSec / 1024 ** 2).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB/s`;
  }
  if (bytesPerSec >= 1024) {
    return `${(bytesPerSec / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB/s`;
  }
  return `${Math.round(bytesPerSec).toLocaleString("pt-BR")} B/s`;
}
