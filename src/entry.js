// Point de départ du serveur : les petits ajouts d'abord, puis le serveur principal pour tout le reste.
import main from './worker.js';
import { extra } from './extra.js';
export * from './worker.js';

export default {
  ...main,
  fetch(req, env, ctx) {
    const core = r => main.fetch(r, env, ctx);
    const p = new URL(req.url).pathname;
    return p === '/api/press' || p === '/api/press/article' || p === '/api/market/list' || (p === '/api/chat' && (req.method === 'POST' || req.method === 'GET')) || p.startsWith('/api/x/') ? extra(req, env, core) : core(req);
  },
};
