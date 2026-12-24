import { defineConfig, exports } from "cf/config";
import * as entrypoint from "./relay/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "graft",
    compatibilityDate: "2026-12-01",
    entrypoint,
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/parties/*"] },
    exports: { Room: exports.durableObject({ storage: "sqlite" }) },
  },
});
