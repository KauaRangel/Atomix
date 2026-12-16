"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { CloseIcon, LockIcon, UsersIcon } from "@/components/icons";
import { usePlayback } from "@/components/playback-provider";
import { readSession, sessionToken } from "@/lib/auth-session";
import { apiFetch, apiWsBase, mediaSrc } from "@/lib/http";
import { setPartyRole, type PartyRole } from "@/lib/party-session";

type PartyContent = { itemId: string; type: "movie" | "series"; title: string };
type PartyMember = { profileId: string; name: string; avatarUrl: string | null; host: boolean };
type PartyRoom = {
  id: string;
  name: string;
  hostName: string;
  hostAvatarUrl: string | null;
  hostProfileId: string;
  content: PartyContent | null;
  playback: { status: "idle" | "playing" | "paused"; position: number; seq: number };
  members: PartyMember[];
  memberCount: number;
  statusLabel: string;
  youAreHost: boolean;
};

type PartyApi = {
  rooms: PartyRoom[];
  room: PartyRoom | null;
  status: string | null;
  error: string | null;
  busy: boolean;
  connected: boolean;
  enabled: boolean;
  createRoom: (name: string, password: string) => Promise<boolean>;
  joinRoom: (id: string, password?: string) => Promise<void>;
  leaveRoom: () => Promise<void>;
};

const PartyContext = createContext<PartyApi | null>(null);
const ROOM_KEY = "atomix.party";

function describeRoom(next: PartyRoom) {
  if (!next.content) {
    return next.youAreHost
      ? "Escolha um título e dê play."
      : "Aguardando o anfitrião escolher um filme.";
  }
  if (next.playback.status === "paused") {
    return "Pausado pelo anfitrião.";
  }
  if (next.playback.status === "playing") {
    return next.youAreHost ? "Você está conduzindo a sala." : "Reproduzindo com a sala.";
  }
  return "O host selecionou um conteúdo.";
}

export function WatchPartyProvider({ children }: { children: ReactNode }) {
  const playback = usePlayback();
  const playbackRef = useRef(playback);
  const [rooms, setRooms] = useState<PartyRoom[]>([]);
  const [room, setRoom] = useState<PartyRoom | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const roomRef = useRef<PartyRoom | null>(null);
  const seqRef = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const openedRef = useRef<string | null>(null);
  const remoteOpen = useRef(false);
  const applyRoomRef = useRef<(next: PartyRoom) => void>(() => undefined);

  useEffect(() => {
    playbackRef.current = playback;
  }, [playback]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    applyRoomRef.current = (next: PartyRoom) => {
      if (!next.content || next.youAreHost) {
        return;
      }
      const position = next.playback.position;
      const playing = next.playback.status === "playing";
      const player = playbackRef.current;
      const unseen = openedRef.current !== next.content.itemId;
      if (unseen) {
        openedRef.current = next.content.itemId;
        remoteOpen.current = true;
        try {
          player.watch(
            {
              itemId: next.content.itemId,
              title: next.content.title,
              startSeconds: position,
            },
            { fullscreen: false },
          );
        } finally {
          remoteOpen.current = false;
        }
        player.follow(position, playing, false);
        return;
      }
      if (player.active) {
        player.follow(position, playing, true);
      }
    };
  }, []);

  useEffect(() => {
    const role: PartyRole = room ? (room.youAreHost ? "host" : "guest") : null;
    setPartyRole(role);
    if (room) {
      sessionStorage.setItem(ROOM_KEY, room.id);
    }
  }, [room]);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let stopped = false;
    let delay = 1000;
    const connect = () => {
      if (stopped || !sessionToken()) {
        return;
      }
      const url = `${apiWsBase()}/watch-party/live`;
      socket = new WebSocket(url);
      socketRef.current = socket;
      socket.addEventListener("open", () => {
        delay = 1000;
        setConnected(true);
        socket?.send(JSON.stringify({ type: "auth", token: sessionToken() }));
      });
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data)) as {
          type?: string;
          enabled?: boolean;
          rooms?: PartyRoom[];
          room?: PartyRoom;
          roomId?: string;
          message?: string;
        };
        if (message.type === "ready") {
          socket?.send(JSON.stringify({ type: "lobby" }));
          const saved = sessionStorage.getItem(ROOM_KEY);
          if (saved) {
            socket?.send(JSON.stringify({ type: "watch", roomId: saved }));
          }
        }
        if (message.type === "rooms") {
          const nextEnabled = message.enabled !== false;
          setEnabled(nextEnabled);
          setRooms(message.rooms ?? []);
          if (!nextEnabled) {
            roomRef.current = null;
            openedRef.current = null;
            setRoom(null);
            sessionStorage.removeItem(ROOM_KEY);
          }
        }
        if (message.type === "room" && message.room) {
          const next = message.room;
          if (next.playback.seq < seqRef.current) {
            return;
          }
          seqRef.current = next.playback.seq;
          roomRef.current = next;
          setRoom(next);
          setStatus(describeRoom(next));
          setError(null);
          applyRoomRef.current(next);
        }
        if (message.type === "ended") {
          roomRef.current = null;
          setRoom(null);
          setStatus("A sala foi encerrada.");
          sessionStorage.removeItem(ROOM_KEY);
          seqRef.current = 0;
          openedRef.current = null;
        }
        if (message.type === "error" && message.message) {
          setError(message.message);
        }
      });
      socket.addEventListener("close", () => {
        setConnected(false);
        if (roomRef.current) {
          setStatus("Reconectando à sala.");
        }
        if (!stopped) {
          window.setTimeout(connect, delay);
          delay = Math.min(delay * 2, 15000);
        }
      });
    };
    connect();
    return () => {
      stopped = true;
      socket?.close();
    };
  }, []);

  useEffect(() => {
    let timer = 0;
    let pending = false;
    function onCatchup() {
      if (pending) {
        return;
      }
      pending = true;
      timer = window.setTimeout(() => {
        pending = false;
        const current = roomRef.current;
        if (!current || current.youAreHost) {
          return;
        }
        void partyRequest<PartyRoom>(`/watch-party/${encodeURIComponent(current.id)}`, {
          method: "GET",
        })
          .then((next) => {
            if (next.playback.seq < seqRef.current) {
              return;
            }
            seqRef.current = next.playback.seq;
            setRoom(next);
            setStatus(describeRoom(next));
            applyRoomRef.current(next);
          })
          .catch((reason: unknown) => {
            setError(
              reason instanceof Error
                ? reason.message
                : "Não foi possível sincronizar a reprodução.",
            );
          });
      }, 500);
    }
    window.addEventListener("atomix-party-catchup", onCatchup);
    return () => {
      pending = false;
      window.clearTimeout(timer);
      window.removeEventListener("atomix-party-catchup", onCatchup);
    };
  }, []);

  useEffect(() => {
    function onWatch(event: Event) {
      const current = roomRef.current;
      if (!current?.youAreHost || remoteOpen.current) {
        return;
      }
      const request = (event as CustomEvent<{ itemId: string; title?: string; startSeconds?: number }>).detail;
      void sendPlayback(current.id, {
        status: "playing",
        position: request.startSeconds ?? 0,
        itemId: request.itemId,
        title: request.title?.slice(0, 180),
        type: "movie",
      }).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Não foi possível abrir o filme para a sala.");
      });
    }
    function onTransport(event: Event) {
      const current = roomRef.current;
      if (!current?.youAreHost) {
        return;
      }
      const detail = (event as CustomEvent<{ type: string; position: number; itemId: string }>).detail;
      void sendPlayback(current.id, {
        status: detail.type === "pause" ? "paused" : "playing",
        position: detail.position,
        itemId: detail.itemId,
      }).catch((reason: unknown) => {
        setError(
          reason instanceof Error ? reason.message : "Não foi possível sincronizar a reprodução.",
        );
      });
    }
    window.addEventListener("atomix-watch", onWatch);
    window.addEventListener("atomix-party-transport", onTransport);
    return () => {
      window.removeEventListener("atomix-watch", onWatch);
      window.removeEventListener("atomix-party-transport", onTransport);
    };
  }, []);

  function sendSocket(payload: unknown) {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    socket.send(JSON.stringify(payload));
  }

  async function createRoom(name: string, password: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await partyRequest<PartyRoom>("/watch-party", {
        method: "POST",
        body: JSON.stringify({ name, password }),
      });
      seqRef.current = next.playback.seq;
      roomRef.current = next;
      setRoom(next);
      sessionStorage.setItem(ROOM_KEY, next.id);
      sendSocket({ type: "watch", roomId: next.id });
      setStatus("Sala criada. Escolha um título e dê play.");
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Não foi possível criar a sala.";
      setError(message);
      throw new Error(message);
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom(id: string, password?: string) {
    setBusy(true);
    setError(null);
    try {
      const next = await partyRequest<PartyRoom>(`/watch-party/${encodeURIComponent(id)}/join`, {
        method: "POST",
        body: JSON.stringify({ password: password || undefined }),
      });
      seqRef.current = next.playback.seq;
      roomRef.current = next;
      setRoom(next);
      sessionStorage.setItem(ROOM_KEY, next.id);
      sendSocket({ type: "watch", roomId: next.id });
      applyRoomRef.current(next);
      setStatus(describeRoom(next));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível entrar na sala.");
      throw reason;
    } finally {
      setBusy(false);
    }
  }

  async function leaveRoom() {
    const current = roomRef.current;
    if (!current) {
      return;
    }
    setBusy(true);
    try {
      await partyRequest(`/watch-party/${encodeURIComponent(current.id)}/leave`, { method: "POST" });
    } catch {
      setError("Não foi possível sair da sala.");
    } finally {
      sessionStorage.removeItem(ROOM_KEY);
      openedRef.current = null;
      roomRef.current = null;
      setRoom(null);
      setStatus(null);
      setBusy(false);
    }
  }

  const api = useMemo<PartyApi>(
    () => ({
      rooms,
      room,
      status,
      error,
      busy,
      connected,
      enabled,
      createRoom,
      joinRoom,
      leaveRoom,
    }),
    [rooms, room, status, error, busy, connected, enabled],
  );

  return <PartyContext.Provider value={api}>{children}</PartyContext.Provider>;
}

export function useWatchParty() {
  const api = useContext(PartyContext);
  if (!api) {
    throw new Error("A Watch Party precisa ficar dentro do reprodutor.");
  }
  return api;
}

export function WatchPartyMenu() {
  const party = useWatchParty();
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [joinTarget, setJoinTarget] = useState<PartyRoom | null>(null);
  const [joinPassword, setJoinPassword] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const session = readSession();
  const profileName = session?.profiles.find((item) => item.id === session.activeProfileId)?.name;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!party.enabled) {
    return null;
  }

  function closePanel() {
    setOpen(false);
  }

  function resetCreate() {
    setCreating(false);
    setName("");
    setPassword("");
    setFormError(null);
  }

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setFormError("Informe o nome da sala.");
      return;
    }
    if (!password.trim()) {
      setFormError("Defina uma senha para a sala.");
      return;
    }
    setFormError(null);
    try {
      const created = await party.createRoom(name.trim(), password);
      if (created) {
        resetCreate();
      }
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Não foi possível criar a sala.");
    }
  }

  async function onJoin(event: FormEvent) {
    event.preventDefault();
    if (!joinTarget) {
      return;
    }
    if (!joinPassword.trim()) {
      setJoinError("Informe a senha da sala.");
      return;
    }
    setJoinError(null);
    try {
      await party.joinRoom(joinTarget.id, joinPassword);
      setJoinTarget(null);
      setJoinPassword("");
    } catch (reason) {
      setJoinError(reason instanceof Error ? reason.message : "Não foi possível entrar na sala.");
    }
  }

  return (
    <div className="header-tools watch-party" ref={rootRef}>
      <button
        type="button"
        className="icon-button"
        aria-label="Assistir Junto"
        title="Assistir Junto"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
      >
        <UsersIcon />
      </button>
      {open ? (
        <div className="party-panel" role="dialog" aria-label="Assistir Junto">
          <header className="party-panel-head">
            <h2>Assistir Junto</h2>
            <button type="button" className="party-close" aria-label="Fechar" onClick={closePanel}>
              <CloseIcon />
            </button>
          </header>
          {party.room ? (
            <PartyRoomCard room={party.room} status={party.status} onLeave={() => void party.leaveRoom()} />
          ) : creating ? (
            <form className="party-form" onSubmit={(event) => void onCreate(event)}>
              <label>
                Nome da sala
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  autoComplete="off"
                />
              </label>
              <label>
                Senha da sala
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  maxLength={80}
                  autoComplete="new-password"
                />
              </label>
              {formError ? <p className="party-error" role="alert">{formError}</p> : null}
              <div className="party-actions">
                <button type="button" className="button button-secondary" onClick={resetCreate}>
                  Cancelar
                </button>
                <button type="submit" className="button button-primary" disabled={party.busy}>
                  {party.busy ? "Criando…" : "Criar sala"}
                </button>
              </div>
            </form>
          ) : joinTarget ? (
            <form className="party-form" onSubmit={(event) => void onJoin(event)}>
              <p className="party-note">
                A sala <strong>{joinTarget.name}</strong> pede senha.
              </p>
              <label>
                Senha da sala
                <input
                  type="password"
                  value={joinPassword}
                  onChange={(event) => setJoinPassword(event.target.value)}
                  maxLength={80}
                  autoComplete="current-password"
                  autoFocus
                />
              </label>
              {joinError ? <p className="party-error" role="alert">{joinError}</p> : null}
              <div className="party-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setJoinTarget(null);
                    setJoinPassword("");
                    setJoinError(null);
                  }}
                >
                  Cancelar
                </button>
                <button type="submit" className="button button-primary" disabled={party.busy}>
                  {party.busy ? "Entrando…" : "Entrar"}
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                type="button"
                className="button button-primary party-create"
                onClick={() => {
                  setFormError(null);
                  setCreating(true);
                }}
              >
                Criar sala
              </button>
              {party.rooms.length === 0 ? (
                <p className="party-note">
                  {party.connected ? "Nenhuma sala aberta agora." : "Conectando às salas…"}
                </p>
              ) : (
                <ul className="party-list">
                  {party.rooms.map((room) => (
                    <li key={room.id}>
                      <button
                        type="button"
                        className="party-card"
                        onClick={() => {
                          setJoinError(null);
                          setJoinPassword("");
                          setJoinTarget(room);
                        }}
                        disabled={party.busy}
                      >
                        <span className="party-card-title">
                          <strong>{room.name}</strong>
                          <LockIcon className="party-lock" />
                        </span>
                        <span className="party-card-host">
                          <PartyFace name={room.hostName} avatarUrl={room.hostAvatarUrl} />
                          <span>{room.hostName}</span>
                        </span>
                        <span className="party-card-meta">
                          <span>
                            {room.memberCount} {room.memberCount === 1 ? "pessoa" : "pessoas"}
                          </span>
                          <span className={`party-state is-${room.playback.status}`}>{room.statusLabel}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <p className="party-connection">
            {party.connected ? "Conectado" : "Reconectando…"}
            {profileName ? ` · ${profileName}` : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PartyFace({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const src = avatarUrl ? mediaSrc(avatarUrl) : null;
  return src ? (
    <img className="party-face" src={src} alt="" />
  ) : (
    <span className="party-face" aria-hidden="true">{name.trim().slice(0, 1).toUpperCase() || "?"}</span>
  );
}

function PartyRoomCard({
  room,
  status,
  onLeave,
}: {
  room: PartyRoom;
  status: string | null;
  onLeave: () => void;
}) {
  return (
    <section className="party-room">
      <div className="party-room-title">
        <strong>{room.name}</strong>
        <LockIcon className="party-lock" />
      </div>
      <div className="party-host">
        <PartyFace name={room.hostName} avatarUrl={room.hostAvatarUrl} />
        <div>
          <span>{room.youAreHost ? "Você" : room.hostName}</span>
          <p>{room.youAreHost ? "Você conduz esta sala." : "Anfitrião da sala."}</p>
        </div>
      </div>
      <div className="party-now">
        <p>{room.content?.title ?? "Nenhum filme ou episódio selecionado."}</p>
        <span className={`party-state is-${room.playback.status}`}>{status || room.statusLabel}</span>
      </div>
      <ul>
        {room.members.map((member) => (
          <li key={member.profileId}>
            <PartyFace name={member.name} avatarUrl={member.avatarUrl} />
            <span>{member.name}</span>
            {member.host ? <em>Anfitrião</em> : null}
          </li>
        ))}
      </ul>
      <button type="button" className="button button-secondary" onClick={onLeave}>
        Sair da sala
      </button>
    </section>
  );
}

async function partyRequest<T>(path: string, init: RequestInit): Promise<T> {
  const response = await apiFetch(path, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  const payload = (await response.json().catch(() => null)) as { message?: string } | T | null;
  if (!response.ok) {
    throw new Error(
      payload && typeof payload === "object" && payload && "message" in payload
        ? String(payload.message)
        : "Não foi possível concluir a ação.",
    );
  }
  return payload as T;
}

async function sendPlayback(
  roomId: string,
  body: {
    status: "playing" | "paused";
    position: number;
    itemId?: string;
    title?: string;
    type?: "movie" | "series";
  },
) {
  await partyRequest(`/watch-party/${encodeURIComponent(roomId)}/playback`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}
