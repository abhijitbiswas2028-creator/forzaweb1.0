import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const useSingleFile = process.env.SINGLE_FILE === "1";

// Separate cacheable assets by default so GLBs/textures stream on demand instead of inlining into a 27MB HTML file.
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(useSingleFile ? [viteSingleFile()] : [])],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    assetsInlineLimit: 4096,
    target: "es2022",
    rollupOptions: useSingleFile
      ? undefined
      : {
          output: {
            manualChunks: {
              three: ["three"],
              rapier: ["@dimforge/rapier3d-compat"],
              react: ["react", "react-dom"],
            },
          },
        },
  },
  optimizeDeps: {
    exclude: ["@dimforge/rapier3d-compat"],
  },
});
