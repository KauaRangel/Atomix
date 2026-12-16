import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';

const routes = new Map<string, WebSocketServer>();
const attached = new WeakSet<HttpServer>();

/** Um único listener de upgrade, para vários caminhos conviverem no mesmo servidor HTTP. */
export function mountWebSocket(httpServer: HttpServer, path: string) {
  const current = routes.get(path);
  if (current) {
    return current;
  }
  const sockets = new WebSocketServer({ noServer: true });
  routes.set(path, sockets);
  if (!attached.has(httpServer)) {
    attached.add(httpServer);
    httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const pathname = (request.url ?? '').split('?')[0];
      const target = routes.get(pathname);
      if (!target) {
        socket.destroy();
        return;
      }
      target.handleUpgrade(request, socket, head, (client) => {
        target.emit('connection', client, request);
      });
    });
  }
  return sockets;
}
