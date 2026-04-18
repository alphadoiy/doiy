import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ["@mariozechner/pi-ai", "@mariozechner/pi-agent-core"],
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    build: {
      outDir: "out/main",
      rollupOptions: {
        input: {
          index: path.resolve(__dirname, "src/main/index.ts"),
          "workers/agent-worker": path.resolve(__dirname, "src/main/workers/agent-worker.ts"),
          "workers/ingest-worker": path.resolve(__dirname, "src/main/workers/ingest-worker.ts"),
        },
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "chunks/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  },
  preload: {
    plugins: [
      externalizeDepsPlugin({
        exclude: ["@mariozechner/pi-ai", "@mariozechner/pi-agent-core"],
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    build: {
      outDir: "out/preload",
    },
  },
  renderer: {
    root: "src/renderer",
    publicDir: "../../public",
    plugins: [tailwindcss() as any, react()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    build: {
      outDir: "../../out/renderer",
      rollupOptions: {
        input: "./src/renderer/index.html",
      },
    },
  },
});
