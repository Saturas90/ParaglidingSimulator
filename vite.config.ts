import { defineConfig } from "vitest/config";
export default defineConfig(({ mode }) => ({
  base:
    mode === "desktop"
      ? "./"
      : process.env.VITE_BASE || "/ParaglidingSimulator/",
  test: { include: ["tests/**/*.test.ts", "desktop/**/*.test.mjs"] },
  build: {
    outDir: mode === "desktop" ? "dist-desktop" : "dist",
    chunkSizeWarningLimit: 800,
  },
}));
