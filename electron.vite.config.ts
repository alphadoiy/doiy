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
