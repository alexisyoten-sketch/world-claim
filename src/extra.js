// Petits ajouts au serveur : votes et réponses sur les commentaires de la presse, journaux payants, bio des joueurs, missions du pays, grades.
// Le reste du jeu passe, sans changement, par le serveur principal (reçu ici sous le nom « core »).
import { adminGet, bioReport, touch } from './admin.js';
import { chatPost, chatGet, chatReset, muteGet, mutePost } from './mod.js';
import { TERR, terrGet, terrPost } from './terr.js';
import { DIP, dipGet, dipPost } from './dip.js';
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const BIO_MAX = 160, BIO_WAIT = 4000, DAY = 86400000;
const LOGO = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/, LOGO_MAX = 40000;
const PRICES = [0, 100, 250, 500, 1000, 2000], ACCESS = 7 * DAY; // un abonnement payé = 7 jours de lecture
const MKIND = ['ble', 'petrole', 'fer', 'armes', 'soldats'], MLIFE = 3 * DAY, MOPEN = 3; // missions : 3 jours, 3 à la fois

// marché : un prix ne peut pas descendre sous 70 % du prix normal, ni dépasser 2 fois ce prix
const PRIX = { petrole: 9, fer: 50, armes: 260, tank: 2200, bateau: 3500, avion: 4200, missile: 11000, nuke: 160000, decon: 3000 };
const artMin = 100; // caractères utiles (sans les espaces) dans un article
function artBad(t) {
  const x = String(t || ''), w = x.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (w.join('').length < artMin) return `Ton article est trop court : il faut au moins ${artMin} caractères.`;
  return new Set(w).size < 10 ? 'Écris de vraies phrases : ton article répète toujours la même chose.' : '';
}

const PATS = ['ray', 'pts', 'dam', 'che', 'vag', 'los', 'bri', 'eca', 'cro', 'eto', 'ecl', 'lys', 'cou',
  'hor', 'ver', 'gri', 'pet', 'plu', 'ann', 'tri', 'pav', 'hex', 'tar', 'spi', 'cam', 'lab', 'fle', 'coe', 'lun', 'tre', 'pat', 'anc', 'neg', 'sol', 'feu', 'epe', 'bou', 'ato', 'cra', 'dia',
  'bar', 'cib', 'bal', 'gra', 'tig', 'num', 'csq', 'gre', 'obu', 'pch', 'med', 'mne', 'tnk', 'nav', 'sub', 'hel', 'jet', 'fus', 'mis', 'nuc'];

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
    await db.prepare('CREATE TABLE IF NOT EXISTS pmiss (id INTEGER PRIMARY KEY AUTOINCREMENT, chief TEXT, k TEXT, n INTEGER, got INTEGER DEFAULT 0, pay INTEGER, t INTEGER, fin INTEGER, st INTEGER DEFAULT 0)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS pmiss_c ON pmiss (chief, st)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pmgive (mid INTEGER, uid TEXT, n INTEGER, PRIMARY KEY (mid, uid))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pmbox (uid TEXT, k TEXT, amt INTEGER, PRIMARY KEY (uid, k))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pedit (aid INTEGER PRIMARY KEY, t INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS ppat (uid TEXT PRIMARY KEY, pat TEXT)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS ppat2 (uid TEXT PRIMARY KEY, c TEXT)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pcap (uid TEXT PRIMARY KEY, z INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pgrade (uid TEXT PRIMARY KEY, pts INTEGER)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

// Qui parle ? On le demande au serveur principal, avec la même connexion que le joueur.
// pour les simples lectures, on retient une minute qui est connecté : sinon chaque demande relit toute la presse
const WHO = new Map();
async function who(req, core) {
  const h = new Headers(); let key = '';
  for (const k of ['authorization', 'cookie', 'cf-connecting-ip', 'user-agent']) { const v = req.headers.get(k); if (v) h.set(k, v); key += (v || '') + '\n'; }
  const get = req.method === 'GET', c = get && WHO.get(key); if (c && Date.now() - c.t < 60000) return c.me;
  const me = await who0(req, core, h); if (get && me) { if (WHO.size > 3000) WHO.clear(); WHO.set(key, { t: Date.now(), me }); }
  return me;
}
async function who0(req, core, h) {
  const r = await core(new Request(new URL('/api/press', req.url), { headers: h }));
  if (!r.ok) return null;
  const d = await r.json().catch(() => null);
  return d && d.me ? { uid: String(d.me), mod: !!d.mod, papers: new Set((d.papers || []).map(x => String(x.uid))) } : null;
}

// missions du pays : l'argent du chef est mis de côté à la création, et payé au fur et à mesure des livraisons
const mPaid = (m, got) => Math.floor(m.pay * got / m.n);
const boxAdd = (db, uid, k, amt) => db.prepare('INSERT INTO pmbox (uid,k,amt) VALUES (?,?,?) ON CONFLICT(uid,k) DO UPDATE SET amt=amt+excluded.amt').bind(uid, k, amt).run();
// on ferme une mission une seule fois, et le chef récupère ce qui n'a pas été gagné
async function mClose(db, m) {
  const w = await db.prepare('UPDATE pmiss SET st=2 WHERE id=? AND st=0 AND got=?').bind(m.id, m.got).run();
  if (!(w.meta && w.meta.changes)) return false;
  const back = m.pay - mPaid(m, m.got); if (back > 0) await boxAdd(db, m.chief, 'argent', back);
  return true;
}
const country = (db, uid) => db.prepare('SELECT chief, st FROM members WHERE uid=?').bind(uid).first();

// Nouvel An 2027 : un cadeau par joueur, jusqu'au 3 janvier à minuit (heure de Paris)
const AN = { t0: Date.parse('2026-12-31T23:00:00Z'), t1: Date.parse('2027-01-03T23:00:00Z'), r: { money: 5000, wheat: 600, iron: 80, s: 27, gold: 27 } };
let anReady = null;
const anTable = db => anReady || (anReady = db.prepare('CREATE TABLE IF NOT EXISTS pan27 (uid TEXT PRIMARY KEY, t INTEGER)').run().catch(e => { anReady = null; throw e; }));
async function newYear(db, me, post) {
  await anTable(db); const now = Date.now();
  if (!post) return json({ got: !!await db.prepare('SELECT uid FROM pan27 WHERE uid=?').bind(me.uid).first(), r: AN.r });
  if (now < AN.t0 || now >= AN.t1) return json({ error: 'Le cadeau du Nouvel An est terminé.' }, 400);
  const w = await db.prepare('INSERT OR IGNORE INTO pan27 (uid,t) VALUES (?,?)').bind(me.uid, now).run();
  return w.meta && w.meta.changes ? json({ r: AN.r }) : json({ error: 'Tu as déjà ouvert ton cadeau.' }, 409);
}

// une déclaration de guerre sans assez de soutiens s'annule au bout de 24 h
let warT = 0;
async function warSweep(db) {
  const now = Date.now(); if (now - warT < 300000) return; warT = now;
  try { await db.prepare('DELETE FROM wardecl WHERE opened IS NULL AND t<?').bind(now - DAY).run(); } catch (e) {}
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
    { const e = {}; await tables(env.DB); for (const x of (await env.DB.prepare('SELECT aid, t FROM pedit ORDER BY t DESC LIMIT 300').all()).results || []) e[x.aid] = x.t; for (const a of d.articles || []) if (e[a.id]) a.ed = e[a.id]; }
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
  if (p === '/api/chat' && req.method === 'GET') return chatGet(req, env, core);
  if (p === '/api/chat' && req.method === 'POST') return chatPost(req, env, core, who);
  if (req.method === 'POST' && (p === '/api/market/list' || p === '/api/press/article')) {
    const raw = await req.text(); let b = null; try { b = JSON.parse(raw); } catch (e) {}
    if (b && p === '/api/press/article') { const e = artBad(b.body); if (e) return json({ error: e }, 400); }
    if (b && p === '/api/market/list' && Object.hasOwn(PRIX, b.k)) {
      const v = Number(b.p); // prix libre, en dollars entiers
      if (!Number.isSafeInteger(v) || v < 1) return json({ error: 'Le prix doit être d’au moins 1 $.' }, 400);
    }
    const h = new Headers(req.headers); h.delete('content-length');
    return core(new Request(req.url, { method: 'POST', headers: h, body: raw }));
  }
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
      const g = await env.DB.prepare('SELECT pts FROM pgrade WHERE uid=?').bind(uid).first();
      return json({ bio: (x && x.bio) || '', mod: me.mod, g: g ? g.pts : 0 });
    }
    if (req.method === 'GET' && ['/api/x/pstats', '/api/x/pdb', '/api/x/bioreps'].includes(p)) return await adminGet(req, env, core, p, url);
    if (p === '/api/x/an' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      return await newYear(env.DB, me, false);
    }
    if (p === '/api/x/mute' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      return await muteGet(env, me);
    }
    if (p === '/api/x/terr' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await touch(env.DB, me.uid);
      return await terrGet(env.DB, me);
    }
    if (p === '/api/x/dip' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      return await dipGet(env.DB, me, url);
    }
    // aéroports et ports du pays, utilisables par ses citoyens
    if (p === '/api/x/natb' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      const c = await country(env.DB, me.uid), b = {};
      if (c && c.st === 'cit') for (const x of (await env.DB.prepare('SELECT z, bld FROM zones WHERE uid=?').bind(c.chief).all()).results || []) {
        let d = {}; try { d = JSON.parse(x.bld || '{}') || {}; } catch (e) {}
        const o = {}; for (const k of ['aero', 'port']) if ((d[k] | 0) > 0) o[k] = d[k] | 0;
        if (Object.keys(o).length) b[x.z] = o;
      }
      return json({ b });
    }
    // motifs choisis par les chefs pour leur territoire
    if (p === '/api/x/pats' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB); const o = {};
      for (const x of (await env.DB.prepare("SELECT uid, pat FROM ppat WHERE pat<>'' LIMIT 2000").all()).results || []) o[x.uid] = x.pat;
      const caps = {}; // capitales encore tenues par leur pays
      for (const x of (await env.DB.prepare('SELECT c.uid, c.z FROM pcap c JOIN zones z ON z.z=c.z AND z.uid=c.uid LIMIT 2000').all()).results || []) caps[x.uid] = x.z;
      const cols = {}; for (const x of (await env.DB.prepare("SELECT uid, c FROM ppat2 WHERE c<>'' LIMIT 2000").all()).results || []) cols[x.uid] = x.c;
      return json({ pats: o, caps, cols });
    }
    if (p === '/api/x/miss' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB);
      await warSweep(env.DB);
      const now = Date.now(), c = await country(env.DB, me.uid), chief = c ? String(c.chief) : me.uid;
      for (const m of (await env.DB.prepare('SELECT * FROM pmiss WHERE chief=? AND st=0 AND fin<=?').bind(chief, now).all()).results || []) await mClose(env.DB, m);
      const list = (await env.DB.prepare('SELECT id, k, n, got, pay, fin, st FROM pmiss WHERE chief=? AND (st=0 OR (st=1 AND t>?)) ORDER BY st, id DESC LIMIT 8').bind(chief, now - MLIFE).all()).results || [];
      for (const m of list) { m.by = (await env.DB.prepare('SELECT g.uid, g.n, p.name FROM pmgive g LEFT JOIN players p ON p.uid=g.uid WHERE g.mid=? ORDER BY g.n DESC LIMIT 3').bind(m.id).all()).results || []; m.left = m.fin - now; delete m.fin; }
      const gr = {}; for (const x of (await env.DB.prepare('SELECT uid, pts FROM pgrade WHERE uid=?1 OR uid IN (SELECT uid FROM members WHERE chief=?1)').bind(chief).all()).results || []) gr[x.uid] = x.pts;
      const box = await env.DB.prepare('SELECT COUNT(*) c FROM pmbox WHERE uid=? AND amt>0').bind(me.uid).first();
      return json({ chief, mine: !c, cit: !!c && c.st !== 'res', list, gr, box: box ? box.c : 0 });
    }
    // les réponses reçues à mes commentaires (3 derniers jours)
    if (p === '/api/x/replies' && req.method === 'GET') {
      const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
      await tables(env.DB); await warSweep(env.DB);
      const q = await env.DB.prepare('SELECT c.id, c.aid, c.txt, c.uid, p.name FROM acoms m JOIN pcreply r ON r.parent=m.id JOIN acoms c ON c.id=r.cid LEFT JOIN players p ON p.uid=c.uid WHERE m.uid=? AND c.uid<>? AND c.t>? ORDER BY c.id DESC LIMIT 20').bind(me.uid, me.uid, Date.now() - 3 * 86400000).all();
      const c = await env.DB.prepare('SELECT amt, n FROM pjcash WHERE uid=? AND amt>0').bind(me.uid).first();
      return json({ list: q.results || [], cash: c ? c.amt : 0, n: c ? c.n : 0 });
    }
    if (req.method !== 'POST') return json({ error: 'Introuvable' }, 404);
    if (!['/api/x/comvote', '/api/x/reply', '/api/x/bio', '/api/x/biodel', '/api/x/paperprice', '/api/x/papersub', '/api/x/papercash', '/api/x/paperlogo', '/api/x/logomod', '/api/x/missnew', '/api/x/missgive', '/api/x/missend', '/api/x/missbox', '/api/x/grade', '/api/x/artedit', '/api/x/pat', '/api/x/cap', '/api/x/mute', '/api/x/chatreset', '/api/x/an', '/api/x/biorep', '/api/x/biorepok', ...TERR, ...DIP].includes(p)) return json({ error: 'Introuvable' }, 404);
    const raw = await req.text(); if (raw.length > (p === '/api/x/paperlogo' ? LOGO_MAX + 200 : p === '/api/x/artedit' ? 9000 : 2000)) return json({ error: 'Trop long.' }, 413);
    let b; try { b = JSON.parse(raw); } catch (e) { b = null; }
    if (!b || typeof b !== 'object') return json({ error: 'Demande invalide.' }, 400);
    const me = await who(req, core); if (!me) return json({ error: 'Connecte-toi.' }, 401);
    const u = await env.DB.prepare('SELECT banned FROM users WHERE id=?').bind(me.uid).first();
    if (!u || u.banned) return json({ error: 'Action impossible.' }, 403);
    await tables(env.DB);

    if (p === '/api/x/biorep' || p === '/api/x/biorepok') return await bioReport(env.DB, me, p, b);
    if (p === '/api/x/an') return await newYear(env.DB, me, true);
    if (p === '/api/x/chatreset') return await chatReset(req, env, core, me);
    if (p === '/api/x/mute') return await mutePost(req, env, core, me, b);
    if (DIP.includes(p)) return await dipPost(env.DB, me, p, b);
    if (TERR.includes(p)) return await terrPost(env.DB, me, p, b);
    if (p === '/api/x/missnew') {
      const n = Number(b.n), pay = Number(b.pay), now = Date.now();
      if (!MKIND.includes(b.k) || !Number.isInteger(n) || n < 1 || n > 1000000) return json({ error: 'Quantité non valide.' }, 400);
      if (!Number.isInteger(pay) || pay < 100 || pay > 10000000) return json({ error: 'La récompense doit être d’au moins 100 $.' }, 400);
      if (await country(env.DB, me.uid)) return json({ error: 'Seul le chef du pays peut créer une mission.' }, 403);
      const w = await env.DB.prepare('INSERT INTO pmiss (chief,k,n,pay,t,fin) SELECT ?1,?2,?3,?4,?5,?6 WHERE (SELECT COUNT(*) FROM pmiss WHERE chief=?1 AND st=0 AND fin>?5)<?7').bind(me.uid, b.k, n, pay, now, now + MLIFE, MOPEN).run();
      if (!(w.meta && w.meta.changes)) return json({ error: `Tu as déjà ${MOPEN} missions en cours.` }, 409);
      return json({ ok: true });
    }
    if (p === '/api/x/missgive') {
      const id = Number(b.id), n = Number(b.n), now = Date.now();
      if (!Number.isInteger(id) || !Number.isInteger(n) || n < 1) return json({ error: 'Quantité non valide.' }, 400);
      const c = await country(env.DB, me.uid);
      const m = c && c.st !== 'res' ? await env.DB.prepare('SELECT * FROM pmiss WHERE id=? AND chief=?').bind(id, String(c.chief)).first() : null;
      if (!m) return json({ error: c && c.st === 'res' ? 'Tu dois d’abord être accepté comme citoyen.' : 'Mission introuvable.' }, 403);
      if (m.st || m.fin <= now) return json({ error: 'Cette mission est terminée.' }, 409);
      const got = m.got + n; if (got > m.n) return json({ error: `Il ne manque plus que ${m.n - m.got}.` }, 409);
      const w = await env.DB.prepare('UPDATE pmiss SET got=?, st=? WHERE id=? AND st=0 AND got=?').bind(got, got === m.n ? 1 : 0, id, m.got).run();
      if (!(w.meta && w.meta.changes)) return json({ error: 'Un autre joueur vient de livrer. Réessaie.' }, 409);
      await boxAdd(env.DB, m.chief, m.k, n);
      await env.DB.prepare('INSERT INTO pmgive (mid,uid,n) VALUES (?,?,?) ON CONFLICT(mid,uid) DO UPDATE SET n=n+excluded.n').bind(id, me.uid, n).run();
      return json({ ok: true, pay: mPaid(m, got) - mPaid(m, m.got), done: got === m.n });
    }
    if (p === '/api/x/missend') {
      const m = await env.DB.prepare('SELECT * FROM pmiss WHERE id=? AND chief=? AND st=0').bind(Number(b.id) | 0, me.uid).first();
      if (!m) return json({ error: 'Cette mission est terminée.' }, 409);
      return await mClose(env.DB, m) ? json({ ok: true }) : json({ error: 'Un joueur vient de livrer. Réessaie.' }, 409);
    }
    // le chef récupère ce qui a été livré (et l'argent non dépensé)
    if (p === '/api/x/missbox') {
      const got = {};
      for (const x of (await env.DB.prepare('SELECT k, amt FROM pmbox WHERE uid=? AND amt>0').bind(me.uid).all()).results || []) {
        const w = await env.DB.prepare('UPDATE pmbox SET amt=amt-?1 WHERE uid=?2 AND k=?3 AND amt>=?1').bind(x.amt, me.uid, x.k).run();
        if (w.meta && w.meta.changes) got[x.k] = x.amt;
      }
      return json({ got });
    }
    if (p === '/api/x/cap') {
      const z = Number(b.z), r = Number.isInteger(z) ? await env.DB.prepare('SELECT uid FROM zones WHERE z=?').bind(z).first() : null;
      if (!r || String(r.uid) !== me.uid) return json({ error: 'Cette région n’est pas à toi.' }, 400);
      await env.DB.prepare('INSERT INTO pcap (uid,z) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET z=excluded.z').bind(me.uid, z).run();
      return json({ ok: true });
    }
    if (p === '/api/x/pat') {
      const v = String(b.pat || ''); if (v && !PATS.includes(v)) return json({ error: 'Motif inconnu.' }, 400);
      if (b.c2 != null) { const c = String(b.c2); if (c && !/^#[0-9a-f]{6}$/i.test(c)) return json({ error: 'Couleur inconnue.' }, 400); await env.DB.prepare('INSERT INTO ppat2 (uid,c) VALUES (?1,?2) ON CONFLICT(uid) DO UPDATE SET c=?2').bind(me.uid, c).run(); }
      await env.DB.prepare('INSERT INTO ppat (uid,pat) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET pat=excluded.pat').bind(me.uid, v).run();
      return json({ ok: true });
    }
    if (p === '/api/x/grade') {
      const v = Number(b.pts); if (!Number.isInteger(v) || v < 0 || v > 100000) return json({ error: 'Demande invalide.' }, 400);
      await env.DB.prepare('INSERT INTO pgrade (uid,pts) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET pts=MAX(pts,excluded.pts)').bind(me.uid, v).run();
      return json({ ok: true });
    }
    if (p === '/api/x/comvote') {
      const id = Number(b.id); if (!Number.isInteger(id)) return json({ error: 'Commentaire introuvable.' }, 400);
      if (!await env.DB.prepare('SELECT id FROM acoms WHERE id=?').bind(id).first()) return json({ error: 'Commentaire introuvable.' }, 404);
      if (b.v === 'up' || b.v === 'dn') await env.DB.prepare('INSERT INTO pcvotes (cid,uid,v) VALUES (?,?,?) ON CONFLICT(cid,uid) DO UPDATE SET v=excluded.v').bind(id, me.uid, b.v === 'up' ? 1 : -1).run();
      else await env.DB.prepare('DELETE FROM pcvotes WHERE cid=? AND uid=?').bind(id, me.uid).run();
      return json({ ok: true });
    }
    // corriger son article : le texte repasse par les mêmes règles et le même filtre qu'un nouvel article
    if (p === '/api/x/artedit') {
      const id = Number(b.id), now = Date.now(), bad = artBad(b.body); if (bad) return json({ error: bad }, 400);
      const a = Number.isInteger(id) ? await env.DB.prepare('SELECT id, uid FROM articles WHERE id=?').bind(id).first() : null;
      if (!a || String(a.uid) !== me.uid) return json({ error: 'Ce n’est pas ton article.' }, 403);
      const e = await env.DB.prepare('SELECT t FROM pedit WHERE aid=?').bind(id).first(); if (e && now - e.t < 15000) return json({ error: 'Attends quelques secondes.' }, 429);
      const last = await env.DB.prepare('SELECT id, t FROM articles WHERE uid=? ORDER BY t DESC LIMIT 1').bind(me.uid).first(), fresh = last && now - last.t < 120000;
      if (fresh) await env.DB.prepare('UPDATE articles SET t=? WHERE id=?').bind(now - 120000, last.id).run();
      let r;
      try {
        const h = new Headers(req.headers); h.delete('content-length');
        r = await core(new Request(new URL('/api/press/article', req.url), { method: 'POST', headers: h, body: JSON.stringify({ title: String(b.title || ''), body: String(b.body || ''), cat: String(b.cat || 'Politique'), img: '' }) }));
        if (r.ok) {
          const n = await env.DB.prepare('SELECT id, title, body, cat FROM articles WHERE uid=? AND t>=? ORDER BY id DESC LIMIT 1').bind(me.uid, now - 5000).first();
          if (n && n.id > id) {
            await env.DB.prepare('DELETE FROM articles WHERE id=?').bind(n.id).run();
            await env.DB.prepare('UPDATE articles SET title=?, body=?, cat=? WHERE id=? AND uid=?').bind(n.title, n.body, n.cat, id, me.uid).run();
            await env.DB.prepare('INSERT INTO pedit (aid,t) VALUES (?,?) ON CONFLICT(aid) DO UPDATE SET t=excluded.t').bind(id, now).run();
          } else return json({ error: 'Modification impossible.' }, 500);
        }
      } finally { if (fresh) await env.DB.prepare('UPDATE articles SET t=? WHERE id=?').bind(last.t, last.id).run(); }
      return r.ok ? json({ ok: true }) : r;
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
    await env.DB.prepare("UPDATE pbios SET bio='' WHERE uid=?").bind(String(b.uid || '')).run(); await env.DB.prepare('DELETE FROM pbrep WHERE uid=?').bind(String(b.uid || '')).run().catch(() => {});
    return json({ ok: true });
  } catch (e) { return json({ error: 'Erreur du serveur.' }, 500); }
}
