import net from "node:net";
import { spawn } from "node:child_process";

const PORT = 3000;

function canBind(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, "0.0.0.0");
  });
}

const free = await canBind(PORT);
if (!free) {
  console.error(
    `[Atomix] A porta ${PORT} já está em uso.\n` +
      `A porta oficial do painel é http://localhost:${PORT}.\n` +
      `Se o contêiner atomix-web estiver ativo, use-o ou execute: docker compose stop web\n` +
      `Não inicie o frontend em 3010 nem em outra porta alternativa.`,
  );
  process.exit(1);
}

const child = spawn(
  process.platform === "win32" ? "npx.cmd" : "npx",
  ["next", "dev", "--port", String(PORT)],
  { stdio: "inherit", shell: false },
);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
