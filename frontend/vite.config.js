import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Bibliotecas grandes e estáveis em chunks próprios: mudam pouco entre deploys, então o
// navegador mantém em cache mesmo quando o código das páginas muda.
const CHUNKS_VENDOR = {
  react: ["react", "react-dom", "react-router-dom"],
  recharts: ["recharts"],
};

function chunkVendor(id) {
  if (!id.includes("node_modules")) return undefined;
  for (const [chunk, pacotes] of Object.entries(CHUNKS_VENDOR)) {
    if (pacotes.some((pacote) => id.includes(`/node_modules/${pacote}/`))) return chunk;
  }
  return undefined;
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3001",
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: chunkVendor,
      },
    },
  },
});
