// Petits ajouts au serveur : votes sur les commentaires de la presse et bio des joueurs.
// Le reste du jeu passe, sans changement, par le serveur principal (reçu ici sous le nom « core »).
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const BIO_MAX = 160, BIO_WAIT = 4000;

let ready = null;
function tables(db) {
  if (!ready) ready = (async () => {
    await db.prepare('CREATE TABLE IF NOT EXISTS pcvotes (cid INTEGER, uid TEXT, v INTEGER, PRIMARY KEY (cid, uid))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pbios (uid TEXT PRIMARY KEY, bio TEXT, t INTEGER)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

// Qui parle ? On le demande au serveur principal, avec la même connexion que le joueur.
async function who(req, core) {
  const h = new Headers();
  for (const k of ['authorization', 'cookie', 'cf-connecting-ip', 'user-agent']) { const v = req.headers.get(k); if (v) h.set(k, v); }
  const r = await core(new Request(new URL('/api/press', req.url), { headers: h }));
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  return d && d.me ? { uid: String(d.me), mod: !!d.mod } : null;
}

async function pressWithVotes(req, env, core) {
  const r = await core(req);
  if (!r.ok) return r;
  const copy = r.clone();
  try {
    const d = await r.json();
    const ids = (d.coms || []).map(c => Number(c.id)).filter(Number.isInteger);
    if (ids.length) {
      await tables(env.DB);
      const by = {};
      for (let i = 0; i < ids.length; i += 80) {
        const part = ids.slice(i, i + 80);
        const q = await env.DB.prepare(`SELECT cid, SUM(v=1) up, SUM(v=-1) dn, MAX(CASE WHEN uid=? THEN v END) my FROM pcvotes WHERE cid IN (${part.map(() => '?').join(',')}) GROUP BY cid`).bind(String(d.me || ''), ...part).all();
        for (const x of q.results || []) by[x.cid] = x;
      }
      for (const c of d.coms) { const x = by[c.id]; c.up = x ? x.up | 0 : 0; c.dn = x ? x.dn | 0 : 0; c.my = x ? x.my | 0 : 0; }
    }
    return json(d);
  } catch (e) { return copy; } // en cas de souci, la presse s'affiche comme avant
}

export async function extra(req, env, core) {
  const url = new URL(req.url), p = url.pathname;
  if (p === '/api/press' && req.method === 'GET') return pressWithVotes(req, env, core);
  if (!p.startsWith('/api/x/')) return core(req);
  try {
    if (p === '/api/x/bio' && req.method === 'GET') {
      const uid = url.searchParams.get('u') || '';
      if (!uid || uid.length > 80) return json({ error: 'Joueur introuvable.' }, 400);
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB);
      const x = await env.DB.prepare('SELECT bio FROM pbios WHERE uid=?').bind(uid).first();
      return json({ bio: (x && x.bio) || '', mod: me.mod });
    }
    if (req.method !== 'POST') return json({ error: 'Introuvable' }, 404);
    if (!['/api/x/comvote', '/api/x/bio', '/api/x/biodel'].includes(p)) return json({ error: 'Introuvable' }, 404);
    const raw = await req.text(); if (raw.length > 2000) return json({ error: 'Trop long.' }, 413);
    let b; try { b = JSON.parse(raw); } catch (e) { b = null; }
    if (!b || typeof b !== 'object') return json({ error: 'Demande invalide.' }, 400);
    const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
    const u = await env.DB.prepare('SELECT banned FROM users WHERE id=?').bind(me.uid).first();
    if (!u || u.banned) return json({ error: 'Action impossible.' }, 403);
    await tables(env.DB);

    if (p === '/api/x/comvote') {
      const id = Number(b.id); if (!Number.isInteger(id)) return json({ error: 'Commentaire introuvable.' }, 400);
      if (!await env.DB.prepare('SELECT id FROM acoms WHERE id=?').bind(id).first()) return json({ error: 'Commentaire introuvable.' }, 404);
      if (b.v === 'up' || b.v === 'dn') await env.DB.prepare('INSERT INTO pcvotes (cid,uid,v) VALUES (?,?,?) ON CONFLICT(cid,uid) DO UPDATE SET v=excluded.v').bind(id, me.uid, b.v === 'up' ? 1 : -1).run();
      else await env.DB.prepare('DELETE FROM pcvotes WHERE cid=? AND uid=?').bind(id, me.uid).run();
      return json({ ok: true });
    }
    if (p === '/api/x/bio') {
      const bio = String(b.bio || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, BIO_MAX), now = Date.now();
      const x = await env.DB.prepare('SELECT t FROM pbios WHERE uid=?').bind(me.uid).first();
      if (x && now - x.t < BIO_WAIT) return json({ error: 'Attends quelques secondes.' }, 429);
      await env.DB.prepare('INSERT INTO pbios (uid,bio,t) VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET bio=excluded.bio,t=excluded.t').bind(me.uid, bio, now).run();
      return json({ ok: true });
    }
    // modération : effacer une bio
    if (!me.mod) return json({ error: 'Réservé à la modération.' }, 403);
    await env.DB.prepare("UPDATE pbios SET bio='' WHERE uid=?").bind(String(b.uid || '')).run();
    return json({ ok: true });
  } catch (e) { return json({ error: 'Erreur du serveur.' }, 500); }
}
