import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: true,            // écoute sur 0.0.0.0 (accès réseau local / tunnel)
    allowedHosts: true,     // autorise tous les Host (tunnels trycloudflare.com, loca.lt, etc.)
    proxy: {
      // le websocket Colyseus passe par le même tunnel que la page : wss://<host>/ws
      "/ws": { target: "ws://localhost:2567", ws: true },
    },
  },
});
