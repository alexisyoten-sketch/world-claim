// World Claim — serveur (Cloudflare Worker + D1)
// Connexion Google, sauvegarde des parties, limite de 2 comptes par adresse IP.
const GOOGLE_CLIENT_ID = '813955860771-m5hhbr62n6smbl6qsjbsnaucjmakho72.apps.googleusercontent.com';
const MAX_ACCOUNTS_PER_IP = 2;
const MAX_SAVE_BYTES = 2_000_000;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT, name TEXT, created INTEGER NOT NULL,
      banned INTEGER NOT NULL DEFAULT 0, ban_reason TEXT, ban_at INTEGER,
      save TEXT, save_at INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS user_ips (
      user_id TEXT NOT NULL, ip TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL,
      PRIMARY KEY (user_id, ip))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_user_ips_ip ON user_ips(ip)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL)`),
  ]);
  schemaReady = true;
}

async function verifyGoogle(credential, fetchImpl = fetch) {
  if (!credential || typeof credential !== 'string') return null;
  const r = await fetchImpl('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
  if (!r.ok) return null;
  const p = await r.json();
  if (p.aud !== GOOGLE_CLIENT_ID) return null;
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(p.iss)) return null;
  if (Number(p.exp) * 1000 < Date.now()) return null;
  if (!p.sub) return null;
  return { sub: String(p.sub), email: p.email || '', name: p.name || p.given_name || '' };
}

const ipOf = req => req.headers.get('CF-Connecting-IP') || req.headers.get('x-real-ip') || 'inconnue';

async function userFromToken(db, req) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  return db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).bind(token).first();
}

const publicUser = u => ({ id: u.id, name: u.name, email: u.email, banned: !!u.banned, ban_reason: u.ban_reason || null });

// Règle anti-multicompte : au maximum 2 comptes par adresse IP.
// Un 3e compte différent qui se connecte depuis la même IP est banni. Les 2 premiers restent.
async function checkIp(db, user, ip, now) {
  await db.prepare(`INSERT INTO user_ips (user_id, ip, first, last) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, ip) DO UPDATE SET last = excluded.last`).bind(user.id, ip, now, now).run();
  if (user.banned) return user;
  const rows = await db.prepare(`SELECT ui.user_id, ui.first FROM user_ips ui JOIN users u ON u.id = ui.user_id
    WHERE ui.ip = ? AND u.banned = 0 ORDER BY ui.first ASC, ui.user_id ASC`).bind(ip).all();
  const order = (rows.results || []).map(r => r.user_id);
  const rank = order.indexOf(user.id);
  if (rank >= MAX_ACCOUNTS_PER_IP) {
    const reason = `Plus de ${MAX_ACCOUNTS_PER_IP} comptes depuis la même connexion : ce compte est banni (règle anti-multicompte).`;
    await db.prepare(`UPDATE users SET banned = 1, ban_reason = ?, ban_at = ? WHERE id = ?`).bind(reason, now, user.id).run();
    return { ...user, banned: 1, ban_reason: reason };
  }
  return user;
}

async function handleApi(req, env, url, deps = {}) {
  const db = env.DB;
  await ensureSchema(db);
  const now = Date.now();
  const path = url.pathname;

  if (path === '/api/login' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    const g = await verifyGoogle(body.credential, deps.fetch);
    if (!g) return json({ error: 'Connexion Google invalide. Réessaie.' }, 401);
    let user = await db.prepare(`SELECT * FROM users WHERE id = ?`).bind(g.sub).first();
    if (!user) {
      await db.prepare(`INSERT INTO users (id, email, name, created) VALUES (?, ?, ?, ?)`).bind(g.sub, g.email, g.name, now).run();
      user = await db.prepare(`SELECT * FROM users WHERE id = ?`).bind(g.sub).first();
    } else {
      await db.prepare(`UPDATE users SET email = ?, name = ? WHERE id = ?`).bind(g.email, g.name, g.sub).run();
    }
    user = await checkIp(db, user, ipOf(req), now);
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '');
    await db.prepare(`INSERT INTO sessions (token, user_id, created) VALUES (?, ?, ?)`).bind(token, user.id, now).run();
    return json({ token, user: publicUser(user), save: user.save || null, save_at: user.save_at || null });
  }

  const user = await userFromToken(db, req);
  if (!user) return json({ error: 'Session expirée. Reconnecte-toi.' }, 401);

  if (path === '/api/me' && req.method === 'GET') {
    const u = await checkIp(db, user, ipOf(req), now);
    if (u.banned) return json({ user: publicUser(u) }, 403);
    return json({ user: publicUser(u), save: u.save || null, save_at: u.save_at || null });
  }

  if (path === '/api/save' && req.method === 'POST') {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const text = await req.text();
    if (text.length > MAX_SAVE_BYTES) return json({ error: 'Sauvegarde trop grosse.' }, 413);
    try { JSON.parse(text); } catch { return json({ error: 'Sauvegarde invalide.' }, 400); }
    await db.prepare(`UPDATE users SET save = ?, save_at = ? WHERE id = ?`).bind(text, now, user.id).run();
    return json({ ok: true, save_at: now });
  }

  if (path === '/api/logout' && req.method === 'POST') {
    const token = (req.headers.get('authorization') || '').slice(7);
    await db.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run();
    return json({ ok: true });
  }

  return json({ error: 'Introuvable' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await handleApi(req, env, url); }
      catch (e) { return json({ error: 'Erreur du serveur. Réessaie dans un instant.' }, 500); }
    }
    return env.ASSETS.fetch(req);
  }
};
export { handleApi, verifyGoogle, checkIp, ensureSchema };
