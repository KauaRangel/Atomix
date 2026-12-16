import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import { mountWebSocket } from '../http/websocket-mount.js';
import { verifySession } from '../auth/session-token.js';
import { PartyService } from './party.service.js';

type Client = WebSocket & {
  profileId?: string;
  roomId?: string;
  lobby?: boolean;
};

@Injectable()
export class PartyGateway implements OnApplicationBootstrap {
  private server?: WebSocketServer;

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly config: ConfigService,
    private readonly parties: PartyService,
  ) {}

  onApplicationBootstrap() {
    const httpServer = this.adapter.httpAdapter.getHttpServer();
    this.server = mountWebSocket(httpServer, '/watch-party/live');
    this.server.on('connection', (socket: Client, request) => this.connect(socket, request));
    this.parties.events.on('room', (roomId: string) => this.pushRoom(roomId));
    this.parties.events.on('rooms', () => this.pushLobby());
  }

  private connect(socket: Client, request: IncomingMessage) {
    const origin = request.headers.origin;
    const allowed = (this.config.get<string>('CORS_ORIGIN') ?? 'http://localhost:3000')
      .split(',')
      .map((item) => item.trim());
    if (origin && !allowed.includes(origin)) {
      socket.close(4003, 'origem recusada');
      return;
    }
    socket.on('message', (raw) => {
      void this.onMessage(socket, raw.toString()).catch(() => {
        this.send(socket, { type: 'error', message: 'Não foi possível atualizar a sala.' });
      });
    });
    socket.on('close', () => {
      if (socket.roomId && socket.profileId) {
        this.parties.noteSocket(socket.roomId, socket.profileId, -1);
      }
    });
  }

  private async onMessage(socket: Client, raw: string) {
    if (raw.length > 8_000) {
      socket.close(4001, 'mensagem grande demais');
      return;
    }
    const message = JSON.parse(raw) as { type?: string; token?: string; roomId?: string };
    if (message.type === 'auth') {
      const secret =
        this.config.get<string>('JWT_SECRET') ||
        this.config.get<string>('ATOMIX_JWT_SECRET') ||
        'atomix-dev-jwt-secret';
      const payload = verifySession(message.token ?? '', secret);
      if (!payload?.profileId) {
        this.send(socket, { type: 'error', message: 'Sessão inválida.' });
        socket.close(4001, 'sessão inválida');
        return;
      }
      socket.profileId = payload.profileId;
      this.send(socket, { type: 'ready' });
      return;
    }
    if (!socket.profileId) {
      this.send(socket, { type: 'error', message: 'Autentique a conexão antes de continuar.' });
      return;
    }
    if (message.type === 'lobby') {
      socket.lobby = true;
      await this.pushLobby();
      return;
    }
    if (message.type === 'watch' && message.roomId) {
      if (!(await this.parties.isEnabled())) {
        this.send(socket, { type: 'ended', roomId: message.roomId });
        return;
      }
      if (socket.roomId && socket.roomId !== message.roomId) {
        this.parties.noteSocket(socket.roomId, socket.profileId, -1);
      }
      socket.roomId = message.roomId;
      this.parties.noteSocket(message.roomId, socket.profileId, 1);
      this.pushRoom(message.roomId);
    }
  }

  private pushRoom(roomId: string) {
    for (const socket of this.clients()) {
      if (socket.roomId !== roomId || !socket.profileId) {
        continue;
      }
      try {
        const view = this.parties.viewById(roomId, socket.profileId);
        this.send(socket, { type: 'room', room: view });
      } catch {
        this.send(socket, { type: 'ended', roomId });
      }
    }
  }

  private async pushLobby() {
    const enabled = await this.parties.isEnabled();
    const rooms = enabled ? await this.parties.listRooms() : [];
    if (!enabled) {
      this.parties.closeAll();
    }
    for (const socket of this.clients()) {
      if (socket.lobby) {
        this.send(socket, { type: 'rooms', enabled, rooms });
      }
    }
  }

  private clients() {
    return [...(this.server?.clients ?? [])] as Client[];
  }

  private send(socket: WebSocket, payload: unknown) {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }
}
