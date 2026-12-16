"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { apiFetch } from "@/lib/http";
import { formatClock, languageLabel } from "@/lib/playback-controls";

export type TechnicalVideo = {
  index: number;
  width: number | null;
  height: number | null;
  resolutionClass: string | null;
  codec: string | null;
  profile: string | null;
  level: string | null;
  frameRate: number | null;
  bitrate: number | null;
  aspectRatio: string | null;
  bitDepth: number | null;
  hdr: string | null;
  pixelFormat: string | null;
};

export type TechnicalAudio = {
  index: number;
  codec: string | null;
  language: string | null;
  channels: number | null;
  channelLayout: string | null;
  sampleRate: number | null;
  bitrate: number | null;
  title: string | null;
  isDefault: boolean;
};

export type TechnicalSubtitle = {
  index: number;
  codec: string | null;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isForced: boolean;
  source: "embedded" | "external";
};

export type TechnicalInfo = {
  fileName: string;
  path: string;
  container: string | null;
  sizeBytes: number | null;
  modifiedAt: string | null;
  durationSeconds: number | null;
  bitrate: number | null;
  videoCount: number;
  audioCount: number;
  subtitleCount: number;
  videos: TechnicalVideo[];
  audios: TechnicalAudio[];
  subtitles: TechnicalSubtitle[];
  playbackHint: string | null;
};

type TechnicalStatus = "idle" | "analyzing" | "ready" | "error";

export type TechnicalView = {
  status: TechnicalStatus;
  info: TechnicalInfo | null;
  message: string | null;
};

const idleView: TechnicalView = { status: "idle", info: null, message: null };

export function useTechnicalInfo(itemId: string | null) {
  const [tracked, setTracked] = useState(itemId);
  const [nonce, setNonce] = useState(0);
  const [view, setView] = useState<TechnicalView>(idleView);
  const refreshMode = useRef(false);
  if (tracked !== itemId) {
    setTracked(itemId);
    setView(idleView);
  }

  useEffect(() => {
    if (!itemId) {
      return;
    }
    const refresh = refreshMode.current;
    refreshMode.current = false;
    let cancelled = false;
    let timer = 0;
    const load = (force: boolean) => {
      const query = `/libraries/technical${force ? "/refresh" : ""}?item=${encodeURIComponent(itemId)}`;
      void apiFetch(query, force ? { method: "POST" } : undefined)
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as
            | (TechnicalView & { status: "analyzing" | "ready" | "error" })
            | { message?: string }
            | null;
          if (cancelled) {
            return;
          }
          if (!response.ok || !body || !("status" in body)) {
            setView({
              status: "error",
              info: null,
              message:
                body && "message" in body && body.message
                  ? body.message
                  : "Não foi possível analisar o arquivo.",
            });
            return;
          }
          setView({
            status: body.status,
            info: "info" in body ? body.info : null,
            message: "message" in body ? body.message : null,
          });
          if (body.status === "analyzing") {
            timer = window.setTimeout(() => load(false), 1500);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setView({
              status: "error",
              info: null,
              message: "Não foi possível analisar o arquivo.",
            });
          }
        });
    };
    load(refresh);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [itemId, nonce]);

  return {
    view: tracked === itemId ? view : idleView,
    refresh() {
      refreshMode.current = true;
      setNonce((value) => value + 1);
    },
  };
}

export function TechnicalInfoButton({
  files,
}: {
  files: Array<{ itemId: string; label: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(files[0]?.itemId ?? null);
  const current = files.some((file) => file.itemId === selected)
    ? selected
    : (files[0]?.itemId ?? null);
  if (current !== selected) {
    setSelected(current);
  }
  const technical = useTechnicalInfo(open ? current : null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!open) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (!current) {
    return null;
  }

  const modal =
    open && mounted
      ? createPortal(
          <div className="technical-modal" role="presentation">
            <button
              type="button"
              className="technical-modal-backdrop"
              aria-label="Fechar informações técnicas"
              onClick={() => setOpen(false)}
            />
            <section
              className="technical-modal-card"
              role="dialog"
              aria-modal="true"
              aria-label="Informações técnicas"
            >
              <div className="technical-heading">
                <h2>Informações técnicas</h2>
                <div className="technical-actions">
                  {files.length > 1 ? (
                    <label>
                      Arquivo
                      <select
                        value={current}
                        onChange={(event) => setSelected(event.target.value)}
                      >
                        {files.map((file) => (
                          <option key={file.itemId} value={file.itemId}>
                            {file.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <button type="button" onClick={technical.refresh}>
                    Analisar novamente
                  </button>
                  <button type="button" onClick={() => setOpen(false)} aria-label="Fechar">
                    Fechar
                  </button>
                </div>
              </div>
              <TechnicalFacts view={technical.view} onRefresh={technical.refresh} />
            </section>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        type="button"
        className="technical-launcher"
        aria-label="Informações técnicas"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        i
      </button>
      {modal}
    </>
  );
}

export function TechnicalFacts({
  view,
  onRefresh,
  compact = false,
}: {
  view: TechnicalView;
  onRefresh?: () => void;
  compact?: boolean;
}) {
  if (view.status === "idle" || view.status === "analyzing") {
    return <p className="technical-note">Analisando o arquivo…</p>;
  }
  if (view.status === "error" || !view.info) {
    return (
      <div className="technical-note">
        <p>{view.message || "As informações técnicas estão indisponíveis."}</p>
        {onRefresh ? (
          <button type="button" className="watch-tech-refresh" onClick={onRefresh}>
            Analisar novamente
          </button>
        ) : null}
      </div>
    );
  }
  const info = view.info;
  return (
    <div className={compact ? "technical-groups is-compact" : "technical-groups"}>
      <Group title="Informações gerais">
        <Row label="Contêiner" value={info.container} />
        <Row
          label="Duração"
          value={info.durationSeconds ? formatClock(info.durationSeconds) : null}
        />
        <Row label="Bitrate" value={formatBitrate(info.bitrate)} />
        <Row label="Vídeo" value={countLabel(info.videoCount, "faixa", "faixas")} />
        <Row label="Áudio" value={countLabel(info.audioCount, "faixa", "faixas")} />
        <Row label="Legendas" value={countLabel(info.subtitleCount, "faixa", "faixas")} />
        <Row label="Compatibilidade" value={info.playbackHint} />
      </Group>
      <Group title="Vídeo">
        {info.videos.length === 0 ? (
          <p>Nenhuma faixa de vídeo identificada.</p>
        ) : (
          info.videos.map((track, index) => (
            <div key={track.index} className="technical-track">
              {info.videos.length > 1 ? <strong>Faixa {index + 1}</strong> : null}
              <Row label="Resolução do arquivo" value={resolutionText(track.width, track.height, track.resolutionClass)} />
              <Row label="Codec de vídeo" value={track.codec} />
              <Row label="Perfil" value={track.profile} />
              <Row label="Nível" value={track.level} />
              <Row label="Taxa de quadros" value={formatFps(track.frameRate)} />
              <Row label="Bitrate" value={formatBitrate(track.bitrate)} />
              <Row label="Proporção" value={track.aspectRatio} />
              <Row label="Profundidade de cor" value={track.bitDepth ? `${track.bitDepth} bits` : null} />
              <Row label="HDR" value={track.hdr} />
            </div>
          ))
        )}
      </Group>
      <Group title="Áudio">
        {info.audios.length === 0 ? (
          <p>Nenhuma faixa de áudio identificada.</p>
        ) : (
          info.audios.map((track, index) => (
            <div key={track.index} className="technical-track">
              <strong>{track.title || `Faixa ${index + 1}`}</strong>
              <Row label="Idioma" value={track.language ? languageLabel(track.language) : null} />
              <Row label="Codec" value={track.codec} />
              <Row label="Canais" value={channelText(track)} />
              <Row label="Amostragem" value={formatSampleRate(track.sampleRate)} />
              <Row label="Bitrate" value={formatBitrate(track.bitrate)} />
              <Row label="Padrão" value={track.isDefault ? "Sim" : "Não"} />
            </div>
          ))
        )}
      </Group>
      <Group title="Legendas">
        {info.subtitles.length === 0 ? (
          <p>Nenhuma faixa de legenda identificada.</p>
        ) : (
          info.subtitles.map((track, index) => (
            <div key={`${track.source}-${track.index}`} className="technical-track">
              <strong>{track.title || `Faixa ${index + 1}`}</strong>
              <Row label="Idioma" value={track.language ? languageLabel(track.language) : null} />
              <Row label="Formato" value={track.codec} />
              <Row label="Origem" value={track.source === "external" ? "Externa" : "Incorporada"} />
              <Row label="Padrão" value={track.isDefault ? "Sim" : "Não"} />
              <Row label="Forçada" value={track.isForced ? "Sim" : "Não"} />
            </div>
          ))
        )}
      </Group>
      <Group title="Arquivo">
        <Row label="Nome" value={info.fileName} />
        <Row label="Caminho" value={info.path} />
        <Row label="Tamanho" value={formatBytes(info.sizeBytes)} />
        <Row label="Modificado" value={formatModified(info.modifiedAt)} />
      </Group>
      {compact && onRefresh ? (
        <button type="button" className="watch-tech-refresh" onClick={onRefresh}>
          Analisar novamente
        </button>
      ) : null}
    </div>
  );
}

export function resolutionText(
  width: number | null | undefined,
  height: number | null | undefined,
  resolutionClass: string | null | undefined,
) {
  if (!width || !height) {
    return null;
  }
  const label = resolutionClass === "2160p" ? "2160p (4K)" : resolutionClass;
  return label ? `${width} × ${height} (${label})` : `${width} × ${height}`;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="technical-group">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <p className="technical-row">
      <span>{label}</span>
      <strong>{value?.trim() ? value : "Indisponível"}</strong>
    </p>
  );
}

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function channelText(track: TechnicalAudio) {
  if (track.channelLayout) {
    return track.channels ? `${track.channelLayout} (${track.channels})` : track.channelLayout;
  }
  if (!track.channels) {
    return null;
  }
  return track.channels === 1 ? "1 canal" : `${track.channels} canais`;
}

function formatBitrate(bits: number | null) {
  if (!bits) {
    return null;
  }
  if (bits >= 1_000_000) {
    return `${(bits / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} Mb/s`;
  }
  if (bits >= 1000) {
    return `${Math.round(bits / 1000).toLocaleString("pt-BR")} kb/s`;
  }
  return `${Math.round(bits)} b/s`;
}

function formatBytes(size: number | null) {
  if (size === null || size < 0) {
    return null;
  }
  if (size === 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

function formatFps(fps: number | null) {
  if (!fps) {
    return null;
  }
  return `${fps.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} FPS`;
}

function formatSampleRate(rate: number | null) {
  if (!rate) {
    return null;
  }
  if (rate >= 1000) {
    return `${(rate / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kHz`;
  }
  return `${rate} Hz`;
}

function formatModified(value: string | null) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleString("pt-BR");
}
