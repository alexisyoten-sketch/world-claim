// Petits ajouts au serveur : votes et réponses sur les commentaires de la presse, journaux payants, bio des joueurs.
// Le reste du jeu passe, sans changement, par le serveur principal (reçu ici sous le nom « core »).
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const BIO_MAX = 160, BIO_WAIT = 4000, DAY = 86400000;
const LOGO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/, LOGO_MAX = 40000;
const PRICES = [0, 100, 250, 500, 1000, 2000], ACCESS = 7 * DAY; // un abonnement payé = 7 jours de lecture

let ready = null;
function tables(db) {
  if (!ready) ready = (async () => {
    await db.prepare('CREATE TABLE IF NOT EXISTS pcvotes (cid INTEGER, uid TEXT, v INTEGER, PRIMARY KEY (cid, uid))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pbios (uid TEXT PRIMARY KEY, bio TEXT, t INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pcreply (cid INTEGER PRIMARY KEY, parent INTEGER)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS pcreply_p ON pcreply (parent)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pjprice (uid TEXT PRIMARY KEY, price INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pjaccess (uid TEXT, paper TEXT, until INTEGER, PRIMARY KEY (uid, paper))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pjlogo (uid TEXT PRIMARY KEY, img TEXT, k TEXT, ok INTEGER, t INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pjcash (uid TEXT PRIMARY KEY, amt INTEGER, n INTEGER)').run();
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
  return d && d.me ? { uid: String(d.me), mod: !!d.mod, papers: new Set((d.papers || []).map(x => String(x.uid))) } : null;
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
      const by = {}, re = {};
      for (let i = 0; i < ids.length; i += 80) {
        const part = ids.slice(i, i + 80);
        const q = await env.DB.prepare(`SELECT cid, SUM(v=1) up, SUM(v=-1) dn, MAX(CASE WHEN uid=? THEN v END) my FROM pcvotes WHERE cid IN (${part.map(() => '?').join(',')}) GROUP BY cid`).bind(String(d.me || ''), ...part).all();
        for (const x of q.results || []) by[x.cid] = x;
        const w = await env.DB.prepare(`SELECT cid, parent FROM pcreply WHERE cid IN (${part.map(() => '?').join(',')})`).bind(...part).all();
        for (const x of w.results || []) re[x.cid] = x.parent;
      }
      for (const c of d.coms) { const x = by[c.id]; c.up = x ? x.up | 0 : 0; c.dn = x ? x.dn | 0 : 0; c.my = x ? x.my | 0 : 0; if (re[c.id]) c.re = re[c.id]; }
    }
    // journaux payants : sans abonnement, on ne reçoit que le début de l'article
    await tables(env.DB);
    const me = String(d.me || ''), now = Date.now();
    // logos : visibles par tous une fois validés, avant ça par le patron et les modérateurs
    const lg = {}; for (const x of (await env.DB.prepare('SELECT uid, k, ok FROM pjlogo').all()).results || []) lg[x.uid] = x;
    for (const x of d.papers || []) { const l = lg[String(x.uid)]; if (l && (l.ok || d.mod || String(x.uid) === me)) { x.logo = '/api/x/logo?k=' + l.k; if (!l.ok) x.logop = 1; } }
    const pr = {}; for (const x of (await env.DB.prepare('SELECT uid, price FROM pjprice WHERE price>0').all()).results || []) pr[x.uid] = x.price;
    if (Object.keys(pr).length) {
      const ac = {}; for (const x of (await env.DB.prepare('SELECT paper, until FROM pjaccess WHERE uid=? AND until>?').bind(me, now).all()).results || []) ac[x.paper] = x.until;
      for (const x of d.papers || []) { const u = String(x.uid); if (pr[u]) x.price = pr[u]; if (ac[u]) x.until = ac[u]; }
      for (const a of d.articles || []) {
        const u = a.paper ? String(a.paper) : ''; if (!u || !pr[u]) continue;
        a.paid = 1; if (u === me || String(a.uid) === me || d.mod || ac[u]) continue;
        const t = String(a.body || ''); a.lock = pr[u]; a.body = t.slice(0, 180) + (t.length > 180 ? '…' : '');
      }
    }
    return json(d);
  } catch (e) { return copy; } // en cas de souci, la presse s'affiche comme avant
}

export async function extra(req, env, core) {
  const url = new URL(req.url), p = url.pathname;
  if (p === '/api/press' && req.method === 'GET') return pressWithVotes(req, env, core);
  if (!p.startsWith('/api/x/')) return core(req);
  try {
    if (p === '/api/x/logo' && req.method === 'GET') {
      await tables(env.DB);
      const x = await env.DB.prepare('SELECT img FROM pjlogo WHERE k=?').bind(url.searchParams.get('k') || '-').first(), m = x && LOGO.exec(x.img);
      if (!m) return new Response('Introuvable', { status: 404 });
      return new Response(Uint8Array.from(atob(m[2]), c => c.charCodeAt(0)), { headers: { 'content-type': 'image/' + m[1], 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" } });
    }
    if (p === '/api/x/bio' && req.method === 'GET') {
      const uid = url.searchParams.get('u') || '';
      if (!uid || uid.length > 80) return json({ error: 'Joueur introuvable.' }, 400);
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB);
      const x = await env.DB.prepare('SELECT bio FROM pbios WHERE uid=?').bind(uid).first();
      return json({ bio: (x && x.bio) || '', mod: me.mod });
    }
    // les réponses reçues à mes commentaires (3 derniers jours)
    if (p === '/api/x/replies' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB);
      const q = await env.DB.prepare('SELECT c.id, c.aid, c.txt, c.uid, p.name FROM acoms m JOIN pcreply r ON r.parent=m.id JOIN acoms c ON c.id=r.cid LEFT JOIN players p ON p.uid=c.uid WHERE m.uid=? AND c.uid<>? AND c.t>? ORDER BY c.id DESC LIMIT 20').bind(me.uid, me.uid, Date.now() - 3 * 86400000).all();
      const c = await env.DB.prepare('SELECT amt, n FROM pjcash WHERE uid=? AND amt>0').bind(me.uid).first();
      return json({ list: q.results || [], cash: c ? c.amt : 0, n: c ? c.n : 0 });
    }
    if (req.method !== 'POST') return json({ error: 'Introuvable' }, 404);
    if (!['/api/x/comvote', '/api/x/reply', '/api/x/bio', '/api/x/biodel', '/api/x/paperprice', '/api/x/papersub', '/api/x/papercash', '/api/x/paperlogo', '/api/x/logomod'].includes(p)) return json({ error: 'Introuvable' }, 404);
    const raw = await req.text(); if (raw.length > (p === '/api/x/paperlogo' ? LOGO_MAX + 200 : 2000)) return json({ error: 'Trop long.' }, 413);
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
    if (p === '/api/x/reply') {
      const to = Number(b.to), par = Number.isInteger(to) ? await env.DB.prepare('SELECT id, aid FROM acoms WHERE id=?').bind(to).first() : null;
      if (!par) return json({ error: 'Ce commentaire a été supprimé.' }, 404);
      const last = async () => ((await env.DB.prepare('SELECT MAX(id) m FROM acoms WHERE uid=? AND aid=?').bind(me.uid, par.aid).first()) || {}).m || 0;
      const before = await last();
      // la réponse est un commentaire normal : mêmes règles et même filtre que les autres
      const h = new Headers(req.headers); h.delete('content-length');
      const r = await core(new Request(new URL('/api/press/com', req.url), { method: 'POST', headers: h, body: JSON.stringify({ id: par.aid, txt: String(b.txt || '') }) }));
      if (!r.ok) return r;
      const id = await last();
      if (id > before) await env.DB.prepare('INSERT OR REPLACE INTO pcreply (cid,parent) VALUES (?,?)').bind(id, par.id).run();
      return json({ ok: true, id });
    }
    if (p === '/api/x/bio') {
      const bio = String(b.bio || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, BIO_MAX), now = Date.now();
      const x = await env.DB.prepare('SELECT t FROM pbios WHERE uid=?').bind(me.uid).first();
      if (x && now - x.t < BIO_WAIT) return json({ error: 'Attends quelques secondes.' }, 429);
      await env.DB.prepare('INSERT INTO pbios (uid,bio,t) VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET bio=excluded.bio,t=excluded.t').bind(me.uid, bio, now).run();
      return json({ ok: true });
    }
    // le patron du journal choisit son prix
    if (p === '/api/x/paperprice') {
      const v = Number(b.price); if (!PRICES.includes(v)) return json({ error: 'Prix non autorisé.' }, 400);
      if (!me.papers.has(me.uid)) return json({ error: 'Fonde d’abord ton journal.' }, 403);
      await env.DB.prepare('INSERT INTO pjprice (uid,price) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET price=excluded.price').bind(me.uid, v).run();
      return json({ ok: true });
    }
    // logo du journal (vide = on l'enlève)
    if (p === '/api/x/paperlogo') {
      if (!me.papers.has(me.uid)) return json({ error: 'Fonde d’abord ton journal.' }, 403);
      const img = String(b.img || '');
      if (!img) { await env.DB.prepare('DELETE FROM pjlogo WHERE uid=?').bind(me.uid).run(); return json({ ok: true }); }
      if (img.length > LOGO_MAX || !LOGO.test(img)) return json({ error: 'Image non valide.' }, 400);
      const o = await env.DB.prepare('SELECT t FROM pjlogo WHERE uid=?').bind(me.uid).first(), now = Date.now();
      if (o && now - o.t < BIO_WAIT) return json({ error: 'Attends quelques secondes.' }, 429);
      await env.DB.prepare('INSERT INTO pjlogo (uid,img,k,ok,t) VALUES (?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET img=excluded.img,k=excluded.k,ok=excluded.ok,t=excluded.t').bind(me.uid, img, crypto.randomUUID(), me.mod ? 1 : 0, now).run();
      return json({ ok: true, pending: !me.mod });
    }
    // modération : valider ou refuser un logo (k = l'image précise que le modérateur a vue)
    if (p === '/api/x/logomod') {
      if (!me.mod) return json({ error: 'Réservé à la modération.' }, 403);
      const k = String(b.k || '');
      await env.DB.prepare(b.ok ? 'UPDATE pjlogo SET ok=1 WHERE k=?' : 'DELETE FROM pjlogo WHERE k=?').bind(k).run();
      return json({ ok: true });
    }
    // un lecteur s'abonne : 7 jours d'accès, l'argent va au patron du journal
    if (p === '/api/x/papersub') {
      const paper = String(b.paper || ''), now = Date.now();
      if (!me.papers.has(paper)) return json({ error: 'Journal introuvable.' }, 404);
      if (paper === me.uid) return json({ error: 'C’est ton journal.' }, 400);
      const x = await env.DB.prepare('SELECT price FROM pjprice WHERE uid=?').bind(paper).first(), price = x ? x.price : 0;
      if (!price) return json({ error: 'Ce journal est gratuit.' }, 400);
      if (Number(b.price) !== price) return json({ error: 'Le prix vient de changer.', price }, 409);
      const w = await env.DB.prepare('INSERT INTO pjaccess (uid,paper,until) VALUES (?1,?2,?3+?4) ON CONFLICT(uid,paper) DO UPDATE SET until=MAX(until,?3)+?4 WHERE until<?3+?5').bind(me.uid, paper, now, ACCESS, DAY).run();
      if (!(w.meta && w.meta.changes)) return json({ error: 'Tu es déjà abonné.' }, 409);
      await env.DB.prepare('INSERT INTO pjcash (uid,amt,n) VALUES (?,?,1) ON CONFLICT(uid) DO UPDATE SET amt=amt+excluded.amt,n=n+1').bind(paper, price).run();
      return json({ ok: true, cost: price });
    }
    if (p === '/api/x/papercash') {
      const c = await env.DB.prepare('SELECT amt, n FROM pjcash WHERE uid=? AND amt>0').bind(me.uid).first(); if (!c) return json({ amt: 0, n: 0 });
      const w = await env.DB.prepare('UPDATE pjcash SET amt=0, n=0 WHERE uid=? AND amt=?').bind(me.uid, c.amt).run();
      return json(w.meta && w.meta.changes ? { amt: c.amt, n: c.n } : { amt: 0, n: 0 });
    }
    // modération : effacer une bio
    if (!me.mod) return json({ error: 'Réservé à la modération.' }, 403);
    await env.DB.prepare("UPDATE pbios SET bio='' WHERE uid=?").bind(String(b.uid || '')).run();
    return json({ ok: true });
  } catch (e) { return json({ error: 'Erreur du serveur.' }, 500); }
}
