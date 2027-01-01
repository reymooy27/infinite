import { createConnection, createServer, type Socket } from "node:net";

export function isPreviewPortListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    const finish = (listening: boolean) => {
      socket.destroy();
      resolve(listening);
    };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(1000, () => finish(false));
  });
}

export function createPreviewPort(targetPort: number, isActive: () => boolean) {
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    if (!isActive()) {
      client.destroy();
      return;
    }

    const upstream = createConnection({ host: "127.0.0.1", port: targetPort });
    sockets.add(client);
    client.on("error", () => upstream.destroy());
    client.on("close", () => {
      sockets.delete(client);
      upstream.destroy();
    });
    upstream.on("error", () => client.destroy());
    upstream.on("close", () => client.destroy());
    upstream.once("connect", () => {
      client.pipe(upstream).pipe(client);
    });
  });

  return {
    server,
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
