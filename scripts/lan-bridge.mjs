// For phone development when Docker publishes only on 127.0.0.1.
// Bind the public API and playback cache to the selected private LAN address.
import { createServer, connect, isIPv4 } from "node:net";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export async function localAddress() {
  const route = createSocket("udp4");
  try {
    // Ask the OS for the interface of its default route without sending data.
    route.connect(9, "192.0.2.1");
    await once(route, "connect");
    return route.address().address;
  } finally {
    route.close();
  }
}

export async function startLanBridge(host) {
  if (!isIPv4(host) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
    throw new Error("A private LAN IPv4 address is needed for the phone connection.");
  }
  const clients = new Set();
  const servers = [3001, 8080].map((port) => {
    const server = createServer((client) => {
      const upstream = connect(port, "127.0.0.1");
      clients.add(client);
      const close = () => { client.destroy(); upstream.destroy(); clients.delete(client); };
      client.on("error", close).on("close", close);
      upstream.on("error", close).on("close", close);
      client.pipe(upstream).pipe(client);
    });
    return { port, server };
  });
  const stop = () => {
    for (const { server } of servers) server.close();
    for (const client of clients) client.destroy();
  };
  try {
    await Promise.all(servers.map(async ({ port, server }) => {
      const listening = once(server, "listening");
      server.listen(port, host);
      await listening;
      console.log(`Wi-Fi ${host}:${port} → localhost:${port}`);
    }));
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

async function watchLanBridge() {
  let boundHost;
  let stopBridge;
  let lastError;
  while (true) {
    try {
      const host = await localAddress();
      if (host !== boundHost) {
        stopBridge?.();
        stopBridge = undefined;
        boundHost = undefined;
        stopBridge = await startLanBridge(host);
        boundHost = host;
      }
      lastError = undefined;
    } catch (error) {
      stopBridge?.();
      stopBridge = undefined;
      boundHost = undefined;
      if (error.message !== lastError) {
        console.error(`MyanFlix Wi-Fi bridge waiting: ${error.message}`);
        lastError = error.message;
      }
    }
    await delay(5000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--watch") await watchLanBridge();
  else await startLanBridge(process.argv[2] || await localAddress());
}
