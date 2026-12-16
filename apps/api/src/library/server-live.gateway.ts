import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import { mountWebSocket } from '../http/websocket-mount.js';
import { AuthService } from '../auth/auth.service.js';
import { notePresence } from '../auth/presence.js';
import { verifySession } from '../auth/session-token.js';
import { LibraryService } from './library.service.js';

type Client = WebSocket & { accountId?: string };

@Injectable()
export class ServerLiveGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private server?: WebSocketServer;
  private readonly clients = new Set<Client>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly libraries: LibraryService,
  ) {}

  onApplicationBootstrap() {
    const httpServer = this.adapter.httpAdapter.getHttpServer();
    this.server = mountWebSocket(httpServer, '/server/live');
    this.server.on('connection', (socket: Client, request) => this.connect(socket, request));
    this.timer = setInterval(() => {
      void this.publish();
    }, 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.server?.close();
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
        socket.close(4001, 'sessão inválida');
      });
    });
    socket.on('close', () => {
      this.clients.delete(socket);
    });
  }

  private async onMessage(socket: Client, raw: string) {
    if (raw.length > 4_000) {
      socket.close(4001, 'mensagem grande demais');
      return;
    }
    const message = JSON.parse(raw) as { type?: string; token?: string };
    if (message.type !== 'auth' || socket.accountId) {
      return;
    }
    const secret =
      this.config.get<string>('JWT_SECRET')?.trim() ||
      this.config.get<string>('ATOMIX_JWT_SECRET')?.trim() ||
      'atomix-dev-jwt-secret';
    const payload = verifySession(message.token ?? '', secret);
    if (!payload?.sub) {
      socket.close(4001, 'sessão inválida');
      return;
    }
    await this.auth.requireAdmin(payload.sub);
    socket.accountId = payload.sub;
    notePresence(payload.sub);
    this.clients.add(socket);
    socket.send(JSON.stringify({ type: 'ready' }));
  }

  private async publish() {
    if (this.clients.size === 0) {
      return;
    }
    const snapshot = await this.libraries.hostSnapshot();
    const payload = JSON.stringify({ type: 'host', host: snapshot });
    for (const socket of this.clients) {
      if (socket.readyState === socket.OPEN) {
        socket.send(payload);
      }
    }
  }
}
