import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // 개발 서버가 중계 서버까지 함께 실행한다. 테스트는 필요한 것만 직접 띄운다.
  plugins: [react(), tailwindcss(), !process.env.VITEST && cloudflare()],
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1") } },
  test: { environment: "jsdom" },
});
