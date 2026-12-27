import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://teekaart.ee",
  integrations: [sitemap()],
  output: "static",
  redirects: {
    "/kubertaseme-teekaart": "/kuberturbe-teekaart/"
  }
});
