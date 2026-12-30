import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';

export default defineConfig({
  /*
   * Fixed, not derived from the request.
   *
   * Canonical URLs and sitemap entries must name the real site whatever host
   * served the response — a canonical pointing at a workers.dev preview or at
   * localhost tells Google to index that instead.
   */
  site: 'https://locastar.se',
  output: 'server',
  adapter: cloudflare(),
  /*
   * A name for this build, so the Worker's page cache starts empty after every
   * deploy (src/middleware.ts). Place pages are kept for twelve hours, and a
   * fix had to wait that long to reach visitors who are not logged in.
   */
  vite: { define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) } },
});
