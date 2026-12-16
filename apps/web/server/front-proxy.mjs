import http from "node:http";
import { Transform } from "node:stream";
import httpProxy from "http-proxy";
import next from "next";
import { apiInternalUrl, isApiPath, isLiveSocket } from "./api-routes.mjs";

const hostname = "0.0.0.0";
const port = Number(process.env.PORT || 3000);
const apiTarget = apiInternalUrl();
const dev = process.env.NODE_ENV !== "production";

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();
const proxy = httpProxy.createProxyServer({
  target: apiTarget,
  changeOrigin: true,
  xfwd: true,
  proxyTimeout: 0,
  timeout: 0,
});

proxy.on("error", (_error, _request, response) => {
  if (response && typeof response.writeHead === "function" && !response.headersSent) {
    response.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
    response.end(
      JSON.stringify({
        status: "error",
        message: "A API do Atomix não respondeu.",
      }),
    );
    return;
  }
  if (response && typeof response.destroy === "function") {
    response.destroy();
  }
});

await app.prepare();

const server = http.createServer((request, response) => {
  const pathname = (request.url ?? "/").split("?")[0];
  if (isApiPath(pathname)) {
    proxy.web(request, response, { target: apiTarget });
    return;
  }
  handle(request, response);
});

const addListener = server.on.bind(server);
server.on = function on(event, listener) {
  if (event !== "upgrade") {
    return addListener(event, listener);
  }
  return addListener(event, (request, socket, head) => {
    const pathname = (request.url ?? "/").split("?")[0];
    if (isLiveSocket(pathname)) {
      return;
    }
    return listener(request, socket, head);
  });
};

addListener("upgrade", (request, socket, head) => {
  const pathname = (request.url ?? "/").split("?")[0];
  if (!isLiveSocket(pathname)) {
    socket.destroy();
    return;
  }
  proxyUpgrade(request, socket, head);
});

function proxyUpgrade(request, socket, head) {
  const target = new URL(request.url ?? "/", apiTarget);
  const headers = { ...request.headers, host: target.host };
  const upstream = http.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port,
    method: "GET",
    path: `${target.pathname}${target.search}`,
    headers,
  });

  upstream.on("upgrade", (proxyResponse, proxySocket, proxyHead) => {
    const lines = [
      `HTTP/1.1 ${proxyResponse.statusCode ?? 101} ${proxyResponse.statusMessage ?? "Switching Protocols"}`,
    ];
    for (const [key, value] of Object.entries(proxyResponse.headers)) {
      if (value === undefined) {
        continue;
      }
      const items = Array.isArray(value) ? value : [value];
      for (const item of items) {
        lines.push(`${key}: ${item}`);
      }
    }
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) {
      proxySocket.write(head);
    }
    relaySocket(socket, proxySocket, proxyHead);
  });

  upstream.on("response", (response) => {
    response.resume();
    if (!socket.destroyed) {
      socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    }
  });
  upstream.on("error", () => socket.destroy());
  upstream.end();
}

function relaySocket(client, upstream, head) {
  const filter = stripLeadingHttpResponse();
  if (head?.length) {
    filter.write(head);
  }
  upstream.pipe(filter).pipe(client);
  client.pipe(upstream);
  upstream.on("error", () => client.destroy());
  client.on("error", () => upstream.destroy());
  filter.on("error", () => client.destroy());
}

function stripLeadingHttpResponse() {
  let buffered = Buffer.alloc(0);
  let decided = false;
  return new Transform({
    transform(chunk, _encoding, callback) {
      if (decided) {
        callback(null, chunk);
        return;
      }
      buffered = buffered.length ? Buffer.concat([buffered, chunk]) : chunk;
      if (buffered.subarray(0, 5).toString() !== "HTTP/") {
        decided = true;
        const rest = buffered;
        buffered = Buffer.alloc(0);
        callback(null, rest);
        return;
      }
      const end = buffered.indexOf("\r\n\r\n");
      if (end === -1) {
        callback();
        return;
      }
      decided = true;
      const rest = buffered.subarray(end + 4);
      buffered = Buffer.alloc(0);
      callback(null, rest.length ? rest : null);
    },
  });
}

server.requestTimeout = 0;
server.timeout = 0;

server.listen(port, hostname, () => {
  console.log(
    `Atomix web em http://${hostname}:${port}, encaminhando a API para ${apiTarget}`,
  );
});
