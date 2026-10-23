import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [react(), tailwindcss()],
  build: {
    minify: true,
    outDir: "dist/client",
    emptyOutDir: false,
    lib: {
      entry: "src/consumer.tsx",
      formats: ["es"],
      fileName: () => "assets/consumer.js",
      cssFileName: "assets/consumer",
    },
  },
});
