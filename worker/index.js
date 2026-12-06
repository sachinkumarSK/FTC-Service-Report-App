// Cloudflare Workers entry. The web app (dist/) is served by Workers Static Assets;
// only /api/* requests reach this code (see "run_worker_first" in wrangler.jsonc).
import { createApp } from '../api/app.js';

const app = createApp();

export default {
  fetch: (request, env, ctx) => app.fetch(request, env, ctx),
};
