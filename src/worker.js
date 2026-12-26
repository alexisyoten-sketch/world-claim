// World Claim — serveur (Cloudflare Worker + D1)
// Connexion Google, sauvegarde des parties, limite de 2 comptes par adresse IP.
const GOOGLE_CLIENT_ID = '813955860771-m5hhbr62n6smbl6qsjbsnaucjmakho72.apps.googleusercontent.com';
const MAX_ACCOUNTS_PER_IP = 2;
const MAX_SAVE_BYTES = 2_000_000;
const WORLD_EPOCH = 11; // augmenter pour remettre le monde à zéro
const ADMIN_EMAILS = ['alexisyoten@gmail.com'];
const MAX_IMG = 400_000;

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
    db.prepare(`CREATE TABLE IF NOT EXISTS world_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS zones (z INTEGER PRIMARY KEY, uid TEXT NOT NULL, g INTEGER NOT NULL DEFAULT 0, t INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS players (uid TEXT PRIMARY KEY, name TEXT, fac TEXT, color TEXT, lvl INTEGER, home INTEGER,
      img TEXT, flag TEXT, seen INTEGER, joined INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS noel (uid TEXT, k TEXT, r TEXT, t INTEGER, PRIMARY KEY (uid, k))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS chatrep (id INTEGER, uid TEXT, t INTEGER, PRIMARY KEY (id, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS chatdel (id INTEGER PRIMARY KEY, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, name TEXT, ch TEXT, txt TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS dms (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, b TEXT, txt TEXT, t INTEGER)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS dms_a ON dms (a, id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS dms_b ON dms (b, id)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS media (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, kind TEXT, data TEXT, status TEXT, t INTEGER, by TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS mods (email TEXT PRIMARY KEY, added INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS members (uid TEXT PRIMARY KEY, chief TEXT NOT NULL, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ministers (chief TEXT NOT NULL, post TEXT NOT NULL, uid TEXT NOT NULL, t INTEGER, PRIMARY KEY (chief, post))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cands (id INTEGER PRIMARY KEY AUTOINCREMENT, chief TEXT, post TEXT, uid TEXT, t0 INTEGER, t1 INTEGER, status TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS refcodes (code TEXT PRIMARY KEY, uid TEXT UNIQUE NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS referrals (uid TEXT PRIMARY KEY, parrain TEXT NOT NULL, t INTEGER, cl TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS alliances (a TEXT NOT NULL, b TEXT NOT NULL, status TEXT NOT NULL, t INTEGER, PRIMARY KEY (a, b))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS moves (uid TEXT PRIMARY KEY, data TEXT NOT NULL, until INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sbattles (uid TEXT PRIMARY KEY, data TEXT NOT NULL, until INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS papers (uid TEXT PRIMARY KEY, name TEXT, motto TEXT, color TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, paper TEXT, cat TEXT, title TEXT, body TEXT, img TEXT, imgok INTEGER DEFAULT 0, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS avotes (aid INTEGER, uid TEXT, v INTEGER, PRIMARY KEY (aid, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS acoms (id INTEGER PRIMARY KEY AUTOINCREMENT, aid INTEGER, uid TEXT, txt TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS psubs (uid TEXT, paper TEXT, PRIMARY KEY (uid, paper))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS forced (uid TEXT PRIMARY KEY, name TEXT, fac TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS wardecl (id INTEGER PRIMARY KEY AUTOINCREMENT, by TEXT, target TEXT, t INTEGER, sup TEXT, opened INTEGER, until INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS govs (z INTEGER PRIMARY KEY, chief TEXT, uid TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS gorders (id INTEGER PRIMARY KEY AUTOINCREMENT, chief TEXT, z INTEGER, k TEXT, q INTEGER, by TEXT, t0 INTEGER, t1 INTEGER, done INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS parties (id INTEGER PRIMARY KEY AUTOINCREMENT, chief TEXT, name TEXT, color TEXT, founder TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS pmembers (uid TEXT PRIMARY KEY, pid INTEGER, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS vassals (v TEXT PRIMARY KEY, lord TEXT, st TEXT, by TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS swaps (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, b TEXT, gk TEXT, gn INTEGER, wk TEXT, wn INTEGER, st TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS deliv (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, k TEXT, q INTEGER, src TEXT, t INTEGER, done INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS nations (chief TEXT PRIMARY KEY, regime TEXT, title TEXT, discord TEXT, rt INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS logincodes (code TEXT PRIMARY KEY, uid TEXT, exp INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, title TEXT, txt TEXT, cat TEXT, st TEXT DEFAULT 'new', rep TEXT, t INTEGER, hid INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ivotes (id INTEGER, uid TEXT, PRIMARY KEY (id, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS vapid (id INTEGER PRIMARY KEY, jwk TEXT, pub TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS pushsubs (ep TEXT PRIMARY KEY, uid TEXT, p256dh TEXT, auth TEXT, t INTEGER, lg INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rankbase (m TEXT, uid TEXT, money INTEGER, pts INTEGER, t INTEGER, PRIMARY KEY (m, uid))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ranklast (m TEXT PRIMARY KEY, data TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS annex (z INTEGER PRIMARY KEY, uid TEXT, chief TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS strikes (id INTEGER PRIMARY KEY AUTOINCREMENT, z INTEGER, nuke INTEGER, by TEXT, target TEXT, t INTEGER, applied INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS modlog (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, kind TEXT, txt TEXT, t INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER, kind TEXT, uid TEXT, other TEXT, z INTEGER, info TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cvotes (cid INTEGER, uid TEXT, yes INTEGER, PRIMARY KEY (cid, uid))`),
  ]);
  try { await db.prepare(`ALTER TABLE players ADD COLUMN fill INTEGER DEFAULT 0`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE players ADD COLUMN eco TEXT`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE members ADD COLUMN st TEXT DEFAULT 'cit'`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE members ADD COLUMN tc INTEGER`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE players ADD COLUMN taxr INTEGER DEFAULT 10`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE players ADD COLUMN pv INTEGER DEFAULT 0`).run(); } catch (e) {}
  try { await db.prepare(`CREATE TABLE IF NOT EXISTS bhelp (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, bid INTEGER, z INTEGER, side TEXT, uid TEXT, s INTEGER, t INTEGER, applied INTEGER DEFAULT 0)`).run(); } catch (e) {}
  try { await db.prepare(`CREATE TABLE IF NOT EXISTS market (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, k TEXT, q INTEGER, p INTEGER, t INTEGER)`).run(); await db.prepare(`CREATE TABLE IF NOT EXISTS mktrades (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT, q INTEGER, p INTEGER, t INTEGER)`).run(); await db.prepare(`CREATE TABLE IF NOT EXISTS mkpay (uid TEXT PRIMARY KEY, amt REAL NOT NULL DEFAULT 0, sold TEXT)`).run(); } catch (e) {}
  try { await db.prepare(`CREATE TABLE IF NOT EXISTS bdone (uid TEXT, id INTEGER, z INTEGER, win INTEGER, t INTEGER, PRIMARY KEY (uid, id))`).run(); } catch (e) {}
  try { await db.prepare(`CREATE TABLE IF NOT EXISTS taxpool (chief TEXT PRIMARY KEY, amt REAL NOT NULL DEFAULT 0)`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE zones ADD COLUMN bld TEXT`).run(); } catch (e) {}
  try { await db.prepare(`ALTER TABLE wardecl ADD COLUMN z INTEGER`).run(); } catch (e) {}
  // bouclier de 3 jours après la création d'un territoire ; à l'ajout de la colonne, les créations récentes en profitent (sauf ceux qui ont déjà attaqué)
  try {
    await db.prepare(`ALTER TABLE players ADD COLUMN shield INTEGER DEFAULT 0`).run();
    await db.prepare(`UPDATE players SET shield = COALESCE((SELECT MAX(e.t) FROM events e WHERE e.uid = players.uid AND e.kind = 'settle'), 0) + ${SHIELD_MS} WHERE uid IN (SELECT uid FROM events WHERE kind = 'settle') AND uid NOT IN (SELECT by FROM wardecl) AND uid NOT IN (SELECT uid FROM events WHERE kind = 'capture' AND other IS NOT NULL AND uid IS NOT NULL)`).run();
    await db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`).run();
  } catch (e) {}
  const ep = await db.prepare(`SELECT v FROM world_meta WHERE k = 'epoch'`).first();
  if (!ep || ep.v < WORLD_EPOCH) {
    await db.batch([
      db.prepare(`DELETE FROM zones`), db.prepare(`DELETE FROM chat`), db.prepare(`DELETE FROM members`),
      db.prepare(`DELETE FROM ministers`), db.prepare(`DELETE FROM cands`), db.prepare(`DELETE FROM cvotes`), db.prepare(`DELETE FROM alliances`), db.prepare(`DELETE FROM moves`), db.prepare(`DELETE FROM sbattles`), db.prepare(`DELETE FROM strikes`),
      db.prepare(`UPDATE players SET fac = '', home = NULL, lvl = 1`), db.prepare(`UPDATE users SET save = NULL, save_at = NULL`),
      db.prepare(`INSERT INTO world_meta (k, v) VALUES ('epoch', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`).bind(WORLD_EPOCH),
      db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`),
    ]);
  }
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

// Fait avancer côté serveur les batailles dont l'attaquant n'est plus connecté (même règle de combat que le jeu).
// ---------- Modération automatique : insultes et mots interdits ----------
const BAD_EXACT = new Set(('con cons conne connes pd pds fdp ntm tg tgl nique niquer niques bite bites chatte pute putes salope salopes salaud salauds batard batards bâtard ' +
  'merde merdes merdeux encule encules enculee connard connards connasse connasses couille couilles branleur branleuse abruti abrutis abrutie debile debiles cretin cretins cretine ' +
  'mongol mongols mongole attarde attardes attardee gogol gogols pouffiasse petasse petasses garce garces tapette tapettes tafiole tarlouze pede pedes negro negros negre negres negresse ' +
  'bougnoule bougnoules youpin youpins bicot bicots chinetoque niakoue enfoire enfoires trouduc emmerdeur emmerdeuse ' +
  'fuck fucking fucker fuckers shit bitch bitches asshole assholes cunt cunts dick dicks motherfucker nigger niggers nigga niggas faggot faggots fag fags retard retards whore whores slut sluts bastard bastards').split(' '));
const BAD_PREFIX = ['encul', 'connard', 'connass', 'salop', 'putain', 'fuck', 'nigg', 'fagg', 'motherf', 'bougnoul', 'pouffias', 'enfoir', 'pedale', 'negr', 'youpin', 'tarlouz'];
const BAD_PHRASE = ['fils de pute', 'ta gueule', 'ta mere la', 'nique ta mere', 'ntm', 'va te faire', 'sale noir', 'sale arabe', 'sale juif', 'sale race', 'suce ma', 'kill yourself', 'suicide toi', 'tue toi'];
function normTxt(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[0]/g, 'o').replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/[4@]/g, 'a').replace(/[5$]/g, 's').replace(/7/g, 't')
    .replace(/(.)\1{2,}/g, '$1$1');
}
function isBadTok(w) { if (!w) return false; const d = w.replace(/(.)\1+/g, '$1'); return BAD_EXACT.has(w) || BAD_EXACT.has(d) || BAD_PREFIX.some(p => w.startsWith(p) || d.startsWith(p)); }
// renvoie { bad: nombre de mots interdits, clean: texte masqué }
function filterText(s) {
  const src = String(s || ''); let bad = 0;
  const n = normTxt(src).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  for (const ph of BAD_PHRASE) if ((' ' + n + ' ').includes(' ' + ph + ' ')) bad++;
  // lettres isolées collées (p u t e)
  const singles = n.split(' ').reduce((acc, w) => { if (w.length === 1) acc.cur += w; else { if (acc.cur.length > 2) acc.out.push(acc.cur); acc.cur = ''; } return acc; }, { cur: '', out: [] });
  if (singles.cur.length > 2) singles.out.push(singles.cur);
  for (const w of singles.out) if (isBadTok(w)) bad++;
  const clean = src.replace(/[^\s.,;:!?()"«»'’\-]+/g, tok => { const w = normTxt(tok).replace(/[^a-z]/g, ''); if (isBadTok(w)) { bad++; return tok[0] + '*'.repeat(Math.max(2, tok.length - 1)); } return tok; });
  return { bad, clean: bad && clean === src ? '*** message masqué par la modération automatique ***' : clean };
}
async function autoLog(db, uid, kind, txt, now) { try { await db.prepare(`INSERT INTO modlog (uid, kind, txt, t) VALUES (?, ?, ?, ?)`).bind(uid, kind, String(txt).slice(0, 300), now).run(); } catch (e) {} }

const SHIELD_MS = 3 * 86400000;
const WAR_SUP = 3; // soutiens nécessaires pour ouvrir une guerre, déclarant compris
// vrai si uid est protégé par son bouclier de débutant face à « by » (une guerre déjà ouverte entre eux passe outre)
async function shielded(db, uid, by, now) {
  if (!uid || uid === by) return false;
  const p = await db.prepare(`SELECT shield FROM players WHERE uid = ?`).bind(uid).first();
  if (!p || !(p.shield > now)) return false;
  return !(await db.prepare(`SELECT 1 FROM wardecl WHERE until > ? AND ((by = ? AND target = ?) OR (by = ? AND target = ?))`).bind(now, by, uid, uid, by).first());
}
// un résident accepté comme citoyen apporte son territoire au pays ; ses champs, puits, mines et usines de la ville où il vit restent à lui
const ECO_B = ['champ', 'puits', 'usine', 'mine', 'synth'];
const bldOf = (t) => { try { return JSON.parse(t || '{}') || {}; } catch (e) { return {}; } };
async function giveLand(db, uid, chief, now) {
  const zs = (await db.prepare(`SELECT z, bld FROM zones WHERE uid = ?`).bind(uid).all()).results || [];
  const home = ((await db.prepare(`SELECT home FROM players WHERE uid = ?`).bind(uid).first()) || {}).home;
  const st = [];
  for (const { z, bld } of zs) {
    const L = bldOf(bld); if (z === home) for (const k of ECO_B) delete L[k];
    L._ok = 1;
    st.push(db.prepare(`UPDATE zones SET uid = ?, bld = ? WHERE z = ? AND uid = ?`).bind(chief, JSON.stringify(L), z, uid));
    st.push(db.prepare(`INSERT INTO annex (z, uid, chief, t) VALUES (?, ?, ?, ?) ON CONFLICT(z) DO UPDATE SET uid = excluded.uid, chief = excluded.chief, t = excluded.t`).bind(z, uid, chief, now));
    st.push(db.prepare(`INSERT INTO events (t, kind, uid, other, z) VALUES (?, 'annex', ?, ?, ?)`).bind(now, chief, uid, z));
    st.push(db.prepare(`UPDATE wardecl SET until = ?, opened = COALESCE(opened, ?) WHERE z = ? AND target = ? AND by = ?`).bind(now, now, z, uid, chief));
    st.push(db.prepare(`UPDATE wardecl SET target = ? WHERE z = ? AND target = ? AND by != ?`).bind(chief, z, uid, chief));
  }
  if (st.length) { st.push(db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`)); await db.batch(st); }
  return zs.length;
}
// expulsé ou pays dissous : il récupère les régions qu'il avait apportées, si le pays les tient encore
async function giveBack(db, uid, chief, now) {
  const zs = (await db.prepare(`SELECT a.z, z.bld FROM annex a JOIN zones z ON z.z = a.z WHERE a.uid = ? AND a.chief = ? AND z.uid = ?`).bind(uid, chief, chief).all()).results || [];
  const st = zs.map(({ z, bld }) => db.prepare(`UPDATE zones SET uid = ?, bld = ? WHERE z = ? AND uid = ?`).bind(uid, JSON.stringify({ ...bldOf(bld), _ok: 1 }), z, chief));
  for (const { z } of zs) st.push(db.prepare(`INSERT INTO events (t, kind, uid, other, z) VALUES (?, 'giveback', ?, ?, ?)`).bind(now, uid, chief, z));
  st.push(db.prepare(`DELETE FROM annex WHERE uid = ?`).bind(uid));
  if (zs.length) st.push(db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`));
  await db.batch(st);
  return zs.length;
}
// ---------- classement réel : mêmes chiffres pour tous ----------
const RANK_RW = [[20000, 50], [10000, 30], [5000, 15]];
const monthKey = (now) => new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 7);
async function rankNow(db) {
  const all = async (q) => (await db.prepare(q).all()).results || [];
  const P = await all(`SELECT p.uid, p.name, p.fac, p.eco FROM players p JOIN users u ON u.id = p.uid WHERE COALESCE(u.banned, 0) = 0`);
  const Zn = Object.fromEntries((await all(`SELECT uid, COUNT(*) n FROM zones GROUP BY uid`)).map(x => [x.uid, x.n]));
  const M = Object.fromEntries((await all(`SELECT chief, COUNT(*) n FROM members WHERE COALESCE(st, 'cit') = 'cit' GROUP BY chief`)).map(x => [x.chief, x.n]));
  return P.map(p => { let e = {}; try { e = JSON.parse(p.eco || '{}') || {}; } catch (x) {} const z = Zn[p.uid] || 0, mem = p.fac ? 1 + (M[p.uid] || 0) : 0; return { uid: p.uid, n: p.name || 'Joueur', fac: p.fac || '', eco: !!p.eco, money: Math.max(0, Math.round((+e.money || 0) + (+e.bank || 0))), z, mem, pts: p.fac && z ? 100 * z + 5 * mem : 0 }; });
}
async function rankAll(db, now) {
  const m = monthKey(now), L = await rankNow(db);
  const prev = await db.prepare(`SELECT m FROM rankbase WHERE m < ? ORDER BY m DESC LIMIT 1`).bind(m).first();
  if (prev) { // nouveau mois : podium et récompenses, une seule fois
    const done = await db.prepare(`INSERT OR IGNORE INTO ranklast (m, data, t) VALUES (?, '{}', ?) RETURNING m`).bind(prev.m, now).first();
    if (done) {
      const B = Object.fromEntries(((await db.prepare(`SELECT uid, money, pts FROM rankbase WHERE m = ?`).bind(prev.m).all()).results || []).map(x => [x.uid, x]));
      const top = (k) => L.filter(x => B[x.uid] && x[k] - B[x.uid][k] > 0).sort((a, b) => (b[k] - B[b.uid][k]) - (a[k] - B[a.uid][k])).slice(0, 3);
      const tp = top('money'), tf = top('pts').filter(x => x.fac), st = [], give = (uid, k, q, src) => st.push(db.prepare(`INSERT INTO deliv (uid, k, q, src, t) VALUES (?, ?, ?, ?, ?)`).bind(uid, k, q, src, now));
      tp.forEach((x, i) => { const s = `Classement du mois : ${i + 1}${i ? 'e' : 'er'} joueur`; give(x.uid, 'argent', RANK_RW[i][0], s); give(x.uid, 'or', RANK_RW[i][1], s); });
      for (let i = 0; i < tf.length; i++) { const mb = ((await db.prepare(`SELECT uid FROM members WHERE chief = ? AND COALESCE(st, 'cit') = 'cit'`).bind(tf[i].uid).all()).results || []).map(x => x.uid); for (const u of [tf[i].uid, ...mb].slice(0, 100)) { const s = `Classement du mois : ta faction ${i + 1}${i ? 'e' : 're'}`; give(u, 'argent', RANK_RW[i][0] / 2, s); give(u, 'or', Math.round(RANK_RW[i][1] / 2), s); } }
      st.push(db.prepare(`UPDATE ranklast SET data = ? WHERE m = ?`).bind(JSON.stringify({ f: tf.map(x => x.fac), p: tp.map(x => x.n) }), prev.m), db.prepare(`DELETE FROM rankbase WHERE m < ?`).bind(m));
      await db.batch(st);
    }
  }
  const base = Object.fromEntries(((await db.prepare(`SELECT uid, money, pts, t FROM rankbase WHERE m = ?`).bind(m).all()).results || []).map(x => [x.uid, x]));
  const neu = L.filter(x => !base[x.uid] && x.eco);
  for (let i = 0; i < neu.length; i += 50) await db.batch(neu.slice(i, i + 50).map(x => db.prepare(`INSERT OR IGNORE INTO rankbase (m, uid, money, pts, t) VALUES (?, ?, ?, ?, ?)`).bind(m, x.uid, x.money, x.pts, now)));
  const last = await db.prepare(`SELECT data FROM ranklast ORDER BY m DESC LIMIT 1`).first();
  const since = Object.values(base).reduce((a, x) => Math.min(a, x.t), now);
  return { m, since, last: last ? JSON.parse(last.data) : null, list: L.map(({ eco, ...x }) => ({ ...x, dm: base[x.uid] ? x.money - base[x.uid].money : 0, dp: base[x.uid] ? x.pts - base[x.uid].pts : 0 })) };
}
let RANKC = null;
async function advanceMoves(db, now) {
  // troupes arrivées pendant que l'attaquant est hors ligne : le serveur lance la bataille
  const STALE = 30000, BDUR = 2.5 * 3600000;
  const rows = (await db.prepare(`SELECT m.uid, m.data, p.seen FROM moves m LEFT JOIN players p ON p.uid = m.uid WHERE m.until <= ? AND m.until > ?`).bind(now, now - 86400000).all()).results || [];
  for (const r of rows) {
    if (now - (r.seen || 0) < STALE) continue;
    let list; try { list = JSON.parse(r.data); } catch (e) { continue; }
    let changed = false; const nb = [];
    for (const m of list) {
      if (m.kind !== 'attack' || m.cv || m.r1 > now) continue;
      const zr = await db.prepare(`SELECT uid, g FROM zones WHERE z = ?`).bind(m.to | 0).first();
      if (zr && await shielded(db, zr.uid, r.uid, now)) continue; // le jeu de l'attaquant fera rentrer ses troupes
      m.cv = 1; changed = true;
      if (zr && zr.uid === r.uid) continue;
      const sd = zr ? Math.max(1, zr.g | 0) : Math.max(5, m.df | 0 || 20);
      nb.push({ id: -1 - (Math.abs(m.id | 0) % 1000000000), z: m.to | 0, d0: zr ? zr.uid : null, sa: m.s | 0, sd, A: Math.max(1, +m.pw || m.s), D: zr ? sd * 1.5 : Math.max(5, +m.df || sd), r0: m.r1, r1: m.r1 + BDUR, at: m.r1, srv: 1 });
    }
    if (!changed) continue;
    await db.prepare(`UPDATE moves SET data = ? WHERE uid = ?`).bind(JSON.stringify(list), r.uid).run();
    if (nb.length) {
      const ex = await db.prepare(`SELECT data FROM sbattles WHERE uid = ?`).bind(r.uid).first();
      let L = []; try { L = ex ? JSON.parse(ex.data) : []; } catch (e) {}
      L = L.concat(nb);
      await db.prepare(`INSERT INTO sbattles (uid, data, until) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET data = excluded.data, until = excluded.until`).bind(r.uid, JSON.stringify(L), Math.max(...L.map(x => x.r1))).run();
    }
  }
}
async function advanceBattles(db, now) {
  const STALE = 20000, STEP = 450000; // une étape de combat = 7,5 min réelles (temps divisé par 2)
  const rows = (await db.prepare(`SELECT uid, data FROM sbattles`).all()).results || [];
  for (const r of rows) {
    let list; try { list = JSON.parse(r.data); } catch (e) { continue; }
    let changed = false; const keep = [];
    for (const x of list) {
      if (now - (x.at || now) < STALE) { keep.push(x); continue; }
      try { const hs = (await db.prepare(`SELECT id, side, s FROM bhelp WHERE owner = ? AND bid = ? AND applied = 0`).bind(r.uid, x.id | 0).all()).results || []; for (const h of hs) { if (h.side === 'att') { x.A += h.s * (x.A / Math.max(x.sa, 1)); x.sa += h.s; } else { x.D += h.s * (x.D / Math.max(x.sd, 1)); x.sd += h.s; } await db.prepare(`UPDATE bhelp SET applied = 1 WHERE id = ?`).bind(h.id).run(); changed = true; } } catch (e) {}
      const until = Math.min(now, x.r1);
      let n = Math.floor((until - x.at) / STEP), ended = false;
      while (n-- > 0) {
        const A = x.A, D = x.D;
        const fa = Math.min(.45, .35 * D / Math.max(A, 1) * .25), fd = Math.min(.45, .35 * A / Math.max(D, 1) * .25);
        x.A *= 1 - fa; x.sa *= 1 - fa; x.D *= 1 - fd; x.sd *= 1 - fd; x.at += STEP; changed = true;
        if (x.sa < .5 || x.sd < .5) { ended = true; break; }
      }
      if (!ended && now >= x.r1) ended = true;
      if (!ended) { keep.push(x); continue; }
      changed = true;
      const win = (x.sd < .5 || x.A > x.D * 1.0001) && x.sa >= .5;
      try { await db.prepare(`INSERT OR REPLACE INTO bdone (uid, id, z, win, t) VALUES (?, ?, ?, ?, ?)`).bind(r.uid, x.id | 0, x.z | 0, win ? 1 : 0, now).run(); } catch (e) {}
      if (win) {
        const row = await db.prepare(`SELECT uid FROM zones WHERE z = ?`).bind(x.z).first();
        if ((!row || row.uid === x.d0 || (!x.d0)) && !(row && await shielded(db, row.uid, r.uid, now))) {
          await db.prepare(`INSERT INTO zones (z, uid, g, t) VALUES (?, ?, ?, ?) ON CONFLICT(z) DO UPDATE SET uid = excluded.uid, g = excluded.g, t = excluded.t`).bind(x.z, r.uid, Math.max(1, Math.round(x.sa)), now).run();
          try { await db.prepare(`INSERT INTO events (t, kind, uid, other, z) VALUES (?, 'capture', ?, ?, ?)`).bind(now, r.uid, x.d0 || null, x.z).run(); } catch (e) {}
        }
      } else if (x.d0) {
        await db.prepare(`UPDATE zones SET g = ? WHERE z = ? AND uid = ?`).bind(Math.max(1, Math.round(x.sd)), x.z, x.d0).run();
      }
      await db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`).run();
    }
    if (!changed) continue;
    if (keep.length) await db.prepare(`UPDATE sbattles SET data = ?, until = ? WHERE uid = ?`).bind(JSON.stringify(keep), Math.max(...keep.map(x => x.r1)), r.uid).run();
    else await db.prepare(`DELETE FROM sbattles WHERE uid = ?`).bind(r.uid).run();
  }
}

// ---------- notifications sur l'appareil (Web Push, RFC 8291 et 8292) ----------
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (t) => Uint8Array.from(atob(String(t).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const enc = (t) => new TextEncoder().encode(t);
const PUSH_HOST = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const pushOk = (ep) => { try { const u = new URL(ep); return u.protocol === 'https:' && !u.port && PUSH_HOST.test(u.hostname); } catch (e) { return false; } };
async function vapid(db) {
  let k = await db.prepare(`SELECT jwk, pub FROM vapid WHERE id = 1`).first();
  if (!k) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    await db.prepare(`INSERT OR IGNORE INTO vapid (id, jwk, pub) VALUES (1, ?, ?)`).bind(JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey)), b64u(await crypto.subtle.exportKey('raw', kp.publicKey))).run();
    k = await db.prepare(`SELECT jwk, pub FROM vapid WHERE id = 1`).first();
  }
  return k;
}
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function pushCrypt(sub, text) {
  const ua = unb64(sub.p256dh), kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), uk = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uk }, kp.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), sh, cat(enc('WebPush: info\0'), ua, as), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, as.length]), as, ct);
}
async function pushTo(db, subs, msg, send) {
  if (!subs.length) return;
  const v = await vapid(db), jwk = JSON.parse(v.jwk), sk = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  await Promise.all(subs.map(async (s) => {
    try {
      const head = b64u(enc('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(enc(JSON.stringify({ aud: new URL(s.ep).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://world-claim.app' })));
      const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sk, enc(head)));
      const r = await send(s.ep, { method: 'POST', headers: { ttl: '86400', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', authorization: `vapid t=${head}.${sig}, k=${v.pub}` }, body: await pushCrypt(s, JSON.stringify(msg)) });
      if (r.status === 404 || r.status === 410) await db.prepare(`DELETE FROM pushsubs WHERE ep = ?`).bind(s.ep).run();
    } catch (e) {}
  }));
}
async function handleApi(req, env, url, deps = {}) {
  const later = (p) => { const q = p.catch(() => {}); return deps.wait ? deps.wait(q) : q; };
  const pushSend = deps.push || ((u, o) => fetch(u, o));
  const db = env.DB;
  await ensureSchema(db);
  const now = Date.now();
  const path = url.pathname;

  // liste publique des idées, sans aucun nom de joueur (sert à l'analyse quotidienne)
  if (path === '/api/ideas/export' && req.method === 'GET') {
    const h = Math.max(1, Math.min(720, Number(url.searchParams.get('h')) || 720));
    const L = (await db.prepare(`SELECT i.id, i.title, i.txt, i.cat, i.st, i.t, (SELECT COUNT(*) FROM ivotes v WHERE v.id = i.id) n FROM ideas i WHERE i.hid = 0 AND i.t > ? ORDER BY i.id DESC LIMIT 100`).bind(now - h * 3600000).all()).results || [];
    return json({ total: L.length, idees: L.map(x => ({ id: x.id, sujet: x.cat, titre: x.title, texte: x.txt, votes: x.n, statut: x.st, date: new Date(x.t).toISOString() })) });
  }
  if (path === '/api/login' && req.method === 'POST') {
    const body = await req.json().catch(() => ({}));
    // code à usage unique créé depuis une session déjà connectée (appli installée sur iPhone)
    let viaCode = null;
    if (body.code) {
      const code = String(body.code).toUpperCase().replace(/[^A-Z0-9]/g, '');
      const c = code.length === 8 ? await db.prepare(`DELETE FROM logincodes WHERE code = ? AND exp > ? RETURNING uid`).bind(code, now).first() : null;
      viaCode = c && await db.prepare(`SELECT * FROM users WHERE id = ?`).bind(c.uid).first();
      if (!viaCode) return json({ error: 'Code invalide ou expiré. Crée un nouveau code sur le site.' }, 401);
    }
    const g = viaCode ? { sub: viaCode.id } : await verifyGoogle(body.credential, deps.fetch);
    if (!g) return json({ error: 'Connexion Google invalide. Réessaie.' }, 401);
    let user = viaCode || await db.prepare(`SELECT * FROM users WHERE id = ?`).bind(g.sub).first();
    if (viaCode) { /* compte existant, rien à mettre à jour */ } else if (!user) {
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

  if (path === '/api/push/key' && req.method === 'GET') return json({ key: (await vapid(db)).pub });
  if (path === '/api/push/sub' && req.method === 'POST') {
    if (user.banned) return json({ error: 'Compte banni.' }, 403);
    const b = await req.json().catch(() => ({})), k = b.keys || {}, ep = String(b.endpoint || '');
    if (ep.length > 1000 || !pushOk(ep) || !/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(k.p256dh || '') || !/^[A-Za-z0-9_-]{16,40}={0,2}$/.test(k.auth || '')) return json({ error: 'Appareil non reconnu.' }, 400);
    await db.prepare(`INSERT INTO pushsubs (ep, uid, p256dh, auth, t) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ep) DO UPDATE SET uid = excluded.uid, p256dh = excluded.p256dh, auth = excluded.auth, t = excluded.t`).bind(ep, user.id, k.p256dh, k.auth, now).run();
    await db.prepare(`DELETE FROM pushsubs WHERE uid = ? AND ep NOT IN (SELECT ep FROM pushsubs WHERE uid = ? ORDER BY t DESC LIMIT 6)`).bind(user.id, user.id).run();
    return json({ ok: true });
  }
  if (path === '/api/push/unsub' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    await db.prepare(`DELETE FROM pushsubs WHERE ep = ? AND uid = ?`).bind(String(b.endpoint || ''), user.id).run();
    return json({ ok: true });
  }

  if (path === '/api/appcode' && req.method === 'POST') {
    if (user.banned) return json({ error: 'Compte banni.' }, 403);
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', rnd = crypto.getRandomValues(new Uint8Array(8)); let code = ''; for (const x of rnd) code += A[x % 32];
    await db.prepare(`DELETE FROM logincodes WHERE uid = ? OR exp < ?`).bind(user.id, now).run();
    await db.prepare(`INSERT INTO logincodes (code, uid, exp) VALUES (?, ?, ?)`).bind(code, user.id, now + 600000).run();
    return json({ code });
  }

  if (path === '/api/logout' && req.method === 'POST') {
    const token = (req.headers.get('authorization') || '').slice(7);
    await db.prepare(`DELETE FROM sessions WHERE token = ?`).bind(token).run();
    return json({ ok: true });
  }

  const isAdmin = ADMIN_EMAILS.includes((user.email || '').toLowerCase());
  const isMod = isAdmin || !!(await db.prepare(`SELECT 1 FROM mods WHERE email = ?`).bind((user.email || '').toLowerCase()).first());
  const bump = () => db.prepare(`INSERT INTO world_meta (k, v) VALUES ('v', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1`).run();
  const ver = async () => ((await db.prepare(`SELECT v FROM world_meta WHERE k = 'v'`).first()) || { v: 0 }).v;
  if (path.startsWith('/api/ally') && req.method === 'POST') {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const b = await req.json().catch(() => ({}));
    const other = String(b.uid || '');
    const isChief = async (u) => { const r = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(u).first(); return !!(r && r.fac); };
    if (!other || other === user.id) return json({ error: 'Joueur invalide.' }, 400);
    const row = await db.prepare(`SELECT * FROM alliances WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)`).bind(user.id, other, other, user.id).first();
    if (path === '/api/ally/propose') {
      if (!(await isChief(user.id))) return json({ error: 'Seul un chef de faction peut proposer une alliance.' }, 400);
      if (!(await isChief(other))) return json({ error: 'Ce joueur n’est pas chef d’une faction.' }, 400);
      if (row && row.status === 'ok') return json({ error: 'Vous êtes déjà alliés.' }, 400);
      if (row && row.a === other && row.status === 'pending') { await db.prepare(`UPDATE alliances SET status = 'ok', t = ? WHERE a = ? AND b = ?`).bind(now, other, user.id).run(); return json({ ok: true, accepted: true }); }
      if (row && (row.status === 'pass' || row.status === 'ppend')) { await db.prepare(`DELETE FROM alliances WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)`).bind(user.id, other, other, user.id).run(); }
      else if (row) return json({ error: 'Proposition déjà envoyée : en attente de réponse.' }, 400);
      await db.prepare(`INSERT INTO alliances (a, b, status, t) VALUES (?, ?, 'pending', ?)`).bind(user.id, other, now).run();
      return json({ ok: true });
    }
    if (path === '/api/ally/pass') {
      if (!(await isChief(user.id))) return json({ error: 'Seul un chef de faction peut demander un passage.' }, 400);
      if (!(await isChief(other))) return json({ error: 'Ce joueur n’est pas chef d’une faction.' }, 400);
      if (row && (row.status === 'ok' || row.status === 'pass')) return json({ error: 'Vos troupes peuvent déjà passer.' }, 400);
      if (row && row.status === 'ppend' && row.a === other) { await db.prepare(`UPDATE alliances SET status = 'pass', t = ? WHERE a = ? AND b = ?`).bind(now, other, user.id).run(); return json({ ok: true, accepted: true }); }
      if (row) return json({ error: 'Demande déjà en attente.' }, 400);
      await db.prepare(`INSERT INTO alliances (a, b, status, t) VALUES (?, ?, 'ppend', ?)`).bind(user.id, other, now).run();
      return json({ ok: true });
    }
    if (path === '/api/ally/passanswer') {
      if (!row || row.status !== 'ppend' || row.b !== user.id) return json({ error: 'Aucune demande en attente.' }, 404);
      if (b.ok) await db.prepare(`UPDATE alliances SET status = 'pass', t = ? WHERE a = ? AND b = ?`).bind(now, other, user.id).run();
      else await db.prepare(`DELETE FROM alliances WHERE a = ? AND b = ?`).bind(other, user.id).run();
      return json({ ok: true });
    }
    if (path === '/api/ally/answer') {
      if (!row || row.status !== 'pending' || row.b !== user.id) return json({ error: 'Aucune proposition en attente.' }, 404);
      if (b.ok) await db.prepare(`UPDATE alliances SET status = 'ok', t = ? WHERE a = ? AND b = ?`).bind(now, other, user.id).run();
      else await db.prepare(`DELETE FROM alliances WHERE a = ? AND b = ?`).bind(other, user.id).run();
      return json({ ok: true });
    }
    if (path === '/api/ally/break') {
      if (await db.prepare(`SELECT 1 FROM vassals WHERE st = 'ok' AND ((v = ? AND lord = ?) OR (v = ? AND lord = ?))`).bind(user.id, other, other, user.id).first()) return json({ error: 'Vous êtes liés par un traité de vassalité : romps-le d’abord dans Organisation.' }, 400);
      await db.prepare(`DELETE FROM alliances WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)`).bind(user.id, other, other, user.id).run();
      return json({ ok: true });
    }
  }

  if (path.startsWith('/api/press')) {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const isModP = ADMIN_EMAILS.includes((user.email || '').toLowerCase()) || !!(await db.prepare(`SELECT 1 FROM mods WHERE email = ?`).bind((user.email || '').toLowerCase()).first());
    if (path === '/api/press' && req.method === 'GET') {
      const papers = (await db.prepare(`SELECT p.uid, p.name, p.motto, p.color, (SELECT COUNT(*) FROM psubs s WHERE s.paper = p.uid) subs, (SELECT COUNT(*) FROM articles a WHERE a.paper = p.uid) arts, (SELECT 1 FROM psubs s WHERE s.paper = p.uid AND s.uid = ?) mine FROM papers p ORDER BY subs DESC, p.t`).bind(user.id).all()).results || [];
      const arts = (await db.prepare(`SELECT a.id, a.uid, a.paper, a.cat, a.title, a.body, CASE WHEN a.imgok = 1 OR a.uid = ? THEN a.img ELSE NULL END img, a.imgok, a.t, pl.name, (SELECT COUNT(*) FROM avotes v WHERE v.aid = a.id AND v.v = 1) likes, (SELECT COUNT(*) FROM avotes v WHERE v.aid = a.id AND v.v = -1) dis, (SELECT v FROM avotes v WHERE v.aid = a.id AND v.uid = ?) my FROM articles a LEFT JOIN players pl ON pl.uid = a.uid ORDER BY a.id DESC LIMIT 80`).bind(user.id, user.id).all()).results || [];
      const ids = arts.map(a => a.id);
      const coms = ids.length ? ((await db.prepare(`SELECT c.id, c.aid, c.uid, c.txt, c.t, pl.name FROM acoms c LEFT JOIN players pl ON pl.uid = c.uid WHERE c.aid >= ? ORDER BY c.id`).bind(Math.min(...ids)).all()).results || []) : [];
      return json({ me: user.id, mod: isModP, papers, articles: arts, coms });
    }
    if (req.method !== 'POST') return json({ error: 'Méthode' }, 405);
    const b = await req.json().catch(() => ({}));
    if (path === '/api/press/paper') {
      const name = String(b.name || '').trim().slice(0, 40); if (!name) return json({ error: 'Nom manquant.' }, 400);
      if (filterText(name).bad || filterText(b.motto || '').bad) { await autoLog(db, user.id, 'journal', name + ' / ' + (b.motto || ''), now); return json({ error: 'Nom ou devise refusé : langage interdit.' }, 400); }
      const color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#3f5f8a';
      await db.prepare(`INSERT INTO papers (uid, name, motto, color, t) VALUES (?, ?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET name = excluded.name, motto = excluded.motto, color = excluded.color`).bind(user.id, name, String(b.motto || '').slice(0, 80), color, now).run();
      return json({ ok: true });
    }
    if (path === '/api/press/article') {
      let title = String(b.title || '').trim().slice(0, 90), body = String(b.body || '').trim().slice(0, 3000);
      { const ft = filterText(title), fb = filterText(body); if (ft.bad || fb.bad) { await autoLog(db, user.id, 'article', title + ' — ' + body.slice(0, 200), now); if (ft.bad + fb.bad >= 4) return json({ error: 'Article refusé : trop de langage interdit.' }, 400); title = ft.clean; body = fb.clean; } }
      if (!title || !body) return json({ error: 'Titre et texte obligatoires.' }, 400);
      const last = await db.prepare(`SELECT t FROM articles WHERE uid = ? ORDER BY id DESC LIMIT 1`).bind(user.id).first();
      if (last && now - last.t < 60000) return json({ error: 'Attends une minute entre deux articles.' }, 429);
      const hasP = await db.prepare(`SELECT 1 FROM papers WHERE uid = ?`).bind(user.id).first();
      let img = String(b.img || ''); if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(img) || img.length > MAX_IMG) img = '';
      await db.prepare(`INSERT INTO articles (uid, paper, cat, title, body, img, imgok, t) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`).bind(user.id, hasP ? user.id : '', String(b.cat || 'Politique').slice(0, 30), title, body, img || null, now).run();
      if (img) { const a = await db.prepare(`SELECT MAX(id) id FROM articles WHERE uid = ?`).bind(user.id).first(); await db.prepare(`INSERT INTO media (uid, kind, data, status, t) VALUES (?, ?, ?, 'pending', ?)`).bind(user.id, 'art:' + a.id, img, now).run(); }
      return json({ ok: true });
    }
    if (path === '/api/press/vote') {
      const v = b.v === 'up' ? 1 : b.v === 'dn' ? -1 : 0;
      if (!v) await db.prepare(`DELETE FROM avotes WHERE aid = ? AND uid = ?`).bind(b.id | 0, user.id).run();
      else await db.prepare(`INSERT INTO avotes (aid, uid, v) VALUES (?, ?, ?) ON CONFLICT(aid, uid) DO UPDATE SET v = excluded.v`).bind(b.id | 0, user.id, v).run();
      return json({ ok: true });
    }
    if (path === '/api/press/com') {
      let txt = String(b.txt || '').trim().slice(0, 280); if (!txt) return json({ error: 'Commentaire vide.' }, 400);
      { const f = filterText(txt); if (f.bad) { await autoLog(db, user.id, 'commentaire', txt, now); if (f.bad >= 3) return json({ error: 'Commentaire bloqué : langage interdit.' }, 400); txt = f.clean; } }
      await db.prepare(`INSERT INTO acoms (aid, uid, txt, t) VALUES (?, ?, ?, ?)`).bind(b.id | 0, user.id, txt, now).run();
      return json({ ok: true });
    }
    if (path === '/api/press/sub') {
      const pp = String(b.paper || '');
      if (b.on) await db.prepare(`INSERT OR IGNORE INTO psubs (uid, paper) VALUES (?, ?)`).bind(user.id, pp).run();
      else await db.prepare(`DELETE FROM psubs WHERE uid = ? AND paper = ?`).bind(user.id, pp).run();
      return json({ ok: true });
    }
    if (path === '/api/press/del') {
      const a = await db.prepare(`SELECT uid FROM articles WHERE id = ?`).bind(b.id | 0).first();
      if (!a) return json({ error: 'Introuvable.' }, 404);
      if (a.uid !== user.id && !isModP) return json({ error: 'Interdit.' }, 403);
      await db.batch([db.prepare(`DELETE FROM articles WHERE id = ?`).bind(b.id | 0), db.prepare(`DELETE FROM acoms WHERE aid = ?`).bind(b.id | 0), db.prepare(`DELETE FROM avotes WHERE aid = ?`).bind(b.id | 0)]);
      return json({ ok: true });
    }
  }

  if (path.startsWith('/api/ref')) {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const RW = { join: 0, l5: 5, l10: 10 };
    const getCode = async () => {
      const r = await db.prepare(`SELECT code FROM refcodes WHERE uid = ?`).bind(user.id).first();
      if (r) return r.code;
      const pl = await db.prepare(`SELECT name FROM players WHERE uid = ?`).bind(user.id).first();
      const base = (String((pl && pl.name && !/^Joueur/.test(pl.name)) ? pl.name : 'WORLD').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 5)) || 'WORLD';
      for (let k = 0; k < 30; k++) {
        const code = base + (100 + Math.floor(Math.random() * 900));
        if (!(await db.prepare(`SELECT 1 FROM refcodes WHERE code = ?`).bind(code).first())) { await db.prepare(`INSERT INTO refcodes (code, uid) VALUES (?, ?)`).bind(code, user.id).run(); return code; }
      }
      return null;
    };
    if (path === '/api/ref' && req.method === 'GET') {
      const code = await getCode();
      const fs = (await db.prepare(`SELECT r.uid, r.t, r.cl, p.name, p.lvl FROM referrals r LEFT JOIN players p ON p.uid = r.uid WHERE r.parrain = ? ORDER BY r.t`).bind(user.id).all()).results || [];
      const used = await db.prepare(`SELECT c.code FROM referrals r LEFT JOIN refcodes c ON c.uid = r.parrain WHERE r.uid = ?`).bind(user.id).first();
      return json({ code, used: used ? used.code || 'OK' : null, filleuls: fs.map(f => ({ uid: f.uid, name: f.name || 'Joueur', lvl: f.lvl || 1, cl: JSON.parse(f.cl || '{}') })) });
    }
    if (path === '/api/ref/use' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const code = String(b.code || '').trim().toUpperCase();
      if (await db.prepare(`SELECT 1 FROM referrals WHERE uid = ?`).bind(user.id).first()) return json({ error: 'Tu as déjà utilisé un code de parrainage.' }, 400);
      const c = await db.prepare(`SELECT uid FROM refcodes WHERE code = ?`).bind(code).first();
      if (!c) return json({ error: 'Ce code n’existe pas.' }, 404);
      if (c.uid === user.id) return json({ error: 'Tu ne peux pas utiliser ton propre code.' }, 400);
      if (now - (user.created || now) > 7 * 86400000) return json({ error: 'Le code de parrainage s’utilise dans les 7 jours après l’inscription.' }, 400);
      const same = await db.prepare(`SELECT 1 FROM user_ips a JOIN user_ips b ON a.ip = b.ip WHERE a.user_id = ? AND b.user_id = ?`).bind(user.id, c.uid).first();
      if (same) return json({ error: 'Ton parrain et toi utilisez la même connexion : parrainage refusé.' }, 400);
      await db.prepare(`INSERT INTO referrals (uid, parrain, t, cl) VALUES (?, ?, ?, '{}')`).bind(user.id, c.uid, now).run();
      return json({ ok: true });
    }
    if (path === '/api/ref/claim' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const k = String(b.k || '');
      if (!(k in RW)) return json({ error: 'Récompense inconnue.' }, 400);
      const r = await db.prepare(`SELECT r.cl, p.lvl FROM referrals r LEFT JOIN players p ON p.uid = r.uid WHERE r.uid = ? AND r.parrain = ?`).bind(String(b.uid || ''), user.id).first();
      if (!r) return json({ error: 'Filleul introuvable.' }, 404);
      const cl = JSON.parse(r.cl || '{}');
      if (cl[k]) return json({ error: 'Déjà récupéré.' }, 400);
      if ((r.lvl || 1) < RW[k]) return json({ error: 'Ton filleul n’a pas encore atteint ce niveau.' }, 400);
      cl[k] = 1;
      await db.prepare(`UPDATE referrals SET cl = ? WHERE uid = ?`).bind(JSON.stringify(cl), String(b.uid)).run();
      return json({ ok: true });
    }
  }

  if (path.startsWith('/api/fac')) {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    const POSTS = ['eco', 'def', 'int', 'ext'];
    const TERM = 15 * 86400000, VOTE = 24 * 3600000, STAY = 3 * 86400000;
    const leftTxt = (ms) => { const h = ms / 3600000; return h >= 24 ? Math.ceil(h / 24) + ' j' : h >= 1 ? Math.ceil(h) + ' h' : Math.max(1, Math.ceil(ms / 60000)) + ' min'; };
    const lockedStay = async () => { const m = await db.prepare(`SELECT st, tc, t FROM members WHERE uid = ?`).bind(user.id).first(); if (m && (m.st || 'cit') === 'cit') { const since = m.tc || m.t || 0; if (now - since < STAY) return STAY - (now - since); } return 0; };
    const pName = async (uid) => ((await db.prepare(`SELECT name FROM players WHERE uid = ?`).bind(uid).first()) || {}).name || 'Joueur';
    const myFac = async () => {
      const me = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(user.id).first();
      if (me && me.fac) return { chief: user.id, role: 'chef' };
      const m = await db.prepare(`SELECT chief FROM members WHERE uid = ?`).bind(user.id).first();
      if (m) { const c = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(m.chief).first(); if (c && c.fac) return { chief: m.chief, role: 'membre' }; }
      return null;
    };
    const resolve = async (chief) => {
      await db.prepare(`DELETE FROM ministers WHERE chief = ? AND t < ?`).bind(chief, now - TERM).run();
      await db.prepare(`DELETE FROM ministers WHERE chief = ? AND uid NOT IN (SELECT uid FROM members WHERE chief = ?)`).bind(chief, chief).run();
      const due = (await db.prepare(`SELECT * FROM cands WHERE chief = ? AND status = 'open' AND t1 <= ? ORDER BY t1`).bind(chief, now).all()).results || [];
      for (const c of due) {
        const v = await db.prepare(`SELECT SUM(yes) y, SUM(1 - yes) n FROM cvotes WHERE cid = ?`).bind(c.id).first();
        const y = (v && v.y) || 0, n = (v && v.n) || 0;
        const taken = await db.prepare(`SELECT 1 FROM ministers WHERE chief = ? AND post = ?`).bind(chief, c.post).first();
        const stillMember = await db.prepare(`SELECT 1 FROM members WHERE uid = ? AND chief = ?`).bind(c.uid, chief).first();
        const won = y > n && !taken && stillMember;
        if (won) await db.prepare(`INSERT INTO ministers (chief, post, uid, t) VALUES (?, ?, ?, ?)`).bind(chief, c.post, c.uid, now).run();
        await db.prepare(`UPDATE cands SET status = ? WHERE id = ?`).bind(won ? 'won' : 'lost', c.id).run();
      }
    };
    if (path === '/api/fac/info' && req.method === 'GET') {
      const chief = String(url.searchParams.get('chief') || '');
      const c = await db.prepare(`SELECT name, fac FROM players WHERE uid = ?`).bind(chief).first();
      if (!c || !c.fac) return json({ fac: null });
      await resolve(chief);
      const n = ((await db.prepare(`SELECT COUNT(*) n FROM members WHERE chief = ?`).bind(chief).first()) || {}).n || 0;
      const mins = (await db.prepare(`SELECT m.post, p.name FROM ministers m LEFT JOIN players p ON p.uid = m.uid WHERE m.chief = ?`).bind(chief).all()).results || [];
      const ministers = {}; for (const m of mins) ministers[m.post] = m.name || 'Joueur';
      const nat = await db.prepare(`SELECT regime, title, discord FROM nations WHERE chief = ?`).bind(chief).first() || {};
      const lord = await db.prepare(`SELECT p.fac FROM vassals v JOIN players p ON p.uid = v.lord WHERE v.v = ? AND v.st = 'ok'`).bind(chief).first();
      const gz = {}; for (const g of ((await db.prepare(`SELECT g.z, p.name FROM govs g JOIN zones z ON z.z = g.z AND z.uid = g.chief JOIN members m ON m.uid = g.uid AND m.chief = g.chief LEFT JOIN players p ON p.uid = g.uid WHERE g.chief = ?`).bind(chief).all()).results || [])) gz[g.z] = g.name || 'Joueur';
      const pays = async (q, ...a) => { const seen = new Set(), out = []; for (const x of ((await db.prepare(q).bind(...a).all()).results || [])) if (x.fac && !seen.has(x.uid)) { seen.add(x.uid); out.push({ uid: x.uid, n: x.fac }); } return out; };
      const allies = await pays(`SELECT p.uid, p.fac FROM alliances a JOIN players p ON p.uid = CASE WHEN a.a = ? THEN a.b ELSE a.a END WHERE a.status = 'ok' AND (a.a = ? OR a.b = ?) ORDER BY p.fac`, chief, chief, chief);
      const enemies = await pays(`SELECT p.uid, p.fac FROM wardecl w JOIN players p ON p.uid = CASE WHEN w.by = ? THEN w.target ELSE w.by END WHERE w.opened IS NOT NULL AND w.until > ? AND (w.by = ? OR w.target = ?) ORDER BY p.fac`, chief, Date.now(), chief, chief);
      return json({ allies, enemies, fac: c.fac, chiefName: c.name, members: n + 1, ministers, regime: nat.regime || null, title: nat.title || null, discord: nat.discord || null, lord: lord ? lord.fac : null, govs: gz });
    }
    if (path === '/api/fac' && req.method === 'GET') {
      const F = await myFac();
      if (!F) return json({ fac: null });
      await resolve(F.chief);
      const chief = await db.prepare(`SELECT name, fac, color, taxr FROM players WHERE uid = ?`).bind(F.chief).first();
      let collected = 0;
      if (F.role === 'chef') { const tp = await db.prepare(`SELECT amt FROM taxpool WHERE chief = ?`).bind(F.chief).first(); if (tp && tp.amt > 0) { collected = tp.amt; await db.prepare(`UPDATE taxpool SET amt = 0 WHERE chief = ?`).bind(F.chief).run(); } }
      const mem = (await db.prepare(`SELECT m.uid, m.st, m.tc, m.t, p.name FROM members m LEFT JOIN players p ON p.uid = m.uid WHERE m.chief = ? ORDER BY m.t`).bind(F.chief).all()).results || [];
      const mins = (await db.prepare(`SELECT m.post, m.uid, m.t, p.name FROM ministers m LEFT JOIN players p ON p.uid = m.uid WHERE m.chief = ?`).bind(F.chief).all()).results || [];
      const cs = (await db.prepare(`SELECT c.id, c.post, c.uid, c.t1, p.name, (SELECT COALESCE(SUM(yes),0) FROM cvotes WHERE cid = c.id) y, (SELECT COALESCE(SUM(1-yes),0) FROM cvotes WHERE cid = c.id) n, (SELECT yes FROM cvotes WHERE cid = c.id AND uid = ?) mine FROM cands c LEFT JOIN players p ON p.uid = c.uid WHERE c.chief = ? AND c.status = 'open' ORDER BY c.t1`).bind(user.id, F.chief).all()).results || [];
      const ministers = {}; for (const m of mins) ministers[m.post] = { uid: m.uid, name: m.name || 'Joueur', end: m.t + TERM, me: m.uid === user.id };
      return json({ fac: chief.fac, color: chief.color, chief: F.chief, chiefName: chief.name, role: F.role, me: user.id, tax: chief.taxr == null ? 10 : chief.taxr, collected, voters: mem.filter(m => (m.st || 'cit') === 'cit').length + 1,
        members: mem.map(m => ({ uid: m.uid, name: m.name || 'Joueur', me: m.uid === user.id, st: m.st || 'cit', tc: m.tc || m.t, t: m.t })), ministers, stay: STAY,
        cands: cs.map(c => ({ id: c.id, post: c.post, name: c.name || 'Joueur', me: c.uid === user.id, end: c.t1, yes: c.y, no: c.n, mine: c.mine })) });
    }
    if (path === '/api/fac/join' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const chief = String(b.chief || '');
      if (chief === user.id) return json({ error: 'C’est ta propre faction.' }, 400);
      const c = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(chief).first();
      if (!c || !c.fac) return json({ error: 'Cette faction n’existe plus.' }, 404);
      const me0 = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(user.id).first();
      if (me0 && me0.fac) return json({ error: 'Tu es chef d’une faction : quitte-la d’abord.' }, 400);
      const cur = await db.prepare(`SELECT chief FROM members WHERE uid = ?`).bind(user.id).first();
      if (cur && cur.chief === chief) return json({ ok: true });
      { const l = await lockedStay(); if (l) return json({ error: `Tu es citoyen depuis moins de 3 jours : tu pourras partir dans ${leftTxt(l)}, sauf si ton chef t’expulse.` }, 403); }
      await db.prepare(`DELETE FROM ministers WHERE uid = ?`).bind(user.id).run();
      await db.prepare(`UPDATE cands SET status = 'lost' WHERE uid = ? AND status = 'open'`).bind(user.id).run();
      await db.prepare(`DELETE FROM annex WHERE uid = ?`).bind(user.id).run();
      await db.prepare(`INSERT INTO members (uid, chief, t, st, tc) VALUES (?, ?, ?, 'res', NULL) ON CONFLICT(uid) DO UPDATE SET chief = excluded.chief, t = excluded.t, st = 'res', tc = NULL`).bind(user.id, chief, now).run();
      return json({ ok: true });
    }
    if (path === '/api/fac/leave' && req.method === 'POST') {
      { const l = await lockedStay(); if (l) return json({ error: `Tu es citoyen depuis moins de 3 jours : tu pourras partir dans ${leftTxt(l)}, sauf si ton chef t’expulse.` }, 403); }
      await db.prepare(`DELETE FROM members WHERE uid = ?`).bind(user.id).run();
      await db.prepare(`DELETE FROM annex WHERE uid = ?`).bind(user.id).run();
      await db.prepare(`DELETE FROM ministers WHERE uid = ?`).bind(user.id).run();
      await db.prepare(`UPDATE cands SET status = 'lost' WHERE uid = ? AND status = 'open'`).bind(user.id).run();
      return json({ ok: true });
    }
    if (path === '/api/fac/settax' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const F = await myFac();
      if (!F || F.role !== 'chef') return json({ error: 'Seul le chef fixe les impôts.' }, 403);
      const r = Math.max(0, Math.min(60, Math.round(Number(b.r) || 0)));
      await db.prepare(`UPDATE players SET taxr = ? WHERE uid = ?`).bind(r, user.id).run();
      return json({ ok: true, tax: r });
    }
    if (path === '/api/fac/pay' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const F = await myFac();
      const vs = F && F.role === 'chef' ? await db.prepare(`SELECT lord FROM vassals WHERE v = ? AND st = 'ok'`).bind(user.id).first() : null;
      if (vs) F.chief = vs.lord; else if (!F || F.role !== 'membre') return json({ ok: true });
      const amt = Math.max(0, Math.min(1000000, Number(b.amt) || 0));
      if (amt > 0) await db.prepare(`INSERT INTO taxpool (chief, amt) VALUES (?, ?) ON CONFLICT(chief) DO UPDATE SET amt = amt + excluded.amt`).bind(F.chief, amt).run();
      return json({ ok: true });
    }
    if ((path === '/api/fac/accept' || path === '/api/fac/kick') && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const uid = String(b.uid || '');
      const F = await myFac();
      if (!F) return json({ error: 'Tu n’as pas de faction.' }, 400);
      const isMin = !!(await db.prepare(`SELECT 1 FROM ministers WHERE chief = ? AND uid = ?`).bind(F.chief, user.id).first());
      const m = await db.prepare(`SELECT st FROM members WHERE uid = ? AND chief = ?`).bind(uid, F.chief).first();
      if (!m) return json({ error: 'Ce joueur n’est pas dans ta faction.' }, 404);
      const st = m.st || 'cit';
      if (path === '/api/fac/accept') {
        if (F.role !== 'chef' && !isMin) return json({ error: 'Seuls le chef et les ministres peuvent accorder la citoyenneté.' }, 403);
        if (st === 'cit') return json({ ok: true });
        const his = new Set(((await db.prepare(`SELECT z FROM zones WHERE uid = ?`).bind(uid).all()).results || []).map(r => r.z));
        if (his.size) for (const r of ((await db.prepare(`SELECT data FROM sbattles WHERE until > ?`).bind(now).all()).results || [])) { let L = []; try { L = JSON.parse(r.data); } catch (e) {} if (L.some(x => x.r1 > now && his.has(x.z))) return json({ error: 'Une bataille est en cours sur son territoire : attends la fin pour l’accepter.' }, 409); }
        await db.prepare(`UPDATE members SET st = 'cit', tc = ? WHERE uid = ?`).bind(now, uid).run();
        return json({ ok: true, land: await giveLand(db, uid, F.chief, now) });
      }
      if (uid === user.id) return json({ error: 'Tu ne peux pas t’expulser toi-même.' }, 400);
      if (F.role !== 'chef' && !(isMin && st === 'res')) return json({ error: 'Seul le chef peut expulser un citoyen. Les ministres peuvent refuser un résident.' }, 403);
      await db.prepare(`DELETE FROM members WHERE uid = ?`).bind(uid).run();
      await giveBack(db, uid, F.chief, now);
      await db.prepare(`DELETE FROM ministers WHERE uid = ?`).bind(uid).run();
      await db.prepare(`UPDATE cands SET status = 'lost' WHERE uid = ? AND status = 'open'`).bind(uid).run();
      return json({ ok: true });
    }
    if (path === '/api/fac/candidate' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const post = String(b.post || '');
      if (!POSTS.includes(post)) return json({ error: 'Poste inconnu.' }, 400);
      const F = await myFac();
      if (!F) return json({ error: 'Rejoins d’abord une faction.' }, 400);
      if (F.role === 'chef') return json({ error: 'Le chef ne peut pas être ministre.' }, 400);
      { const mm = await db.prepare(`SELECT st FROM members WHERE uid = ?`).bind(user.id).first(); if (mm && (mm.st || 'cit') !== 'cit') return json({ error: 'Tu dois d’abord devenir citoyen pour te présenter.' }, 403); }
      await resolve(F.chief);
      if (await db.prepare(`SELECT 1 FROM ministers WHERE chief = ? AND post = ?`).bind(F.chief, post).first()) return json({ error: 'Ce poste est déjà occupé.' }, 400);
      if (await db.prepare(`SELECT 1 FROM ministers WHERE chief = ? AND uid = ?`).bind(F.chief, user.id).first()) return json({ error: 'Tu es déjà ministre.' }, 400);
      if (await db.prepare(`SELECT 1 FROM cands WHERE uid = ? AND status = 'open'`).bind(user.id).first()) return json({ error: 'Tu es déjà candidat à un poste.' }, 400);
      const r = await db.prepare(`INSERT INTO cands (chief, post, uid, t0, t1, status) VALUES (?, ?, ?, ?, ?, 'open')`).bind(F.chief, post, user.id, now, now + VOTE).run();
      return json({ ok: true });
    }
    if (path === '/api/fac/vote' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const F = await myFac();
      if (!F) return json({ error: 'Rejoins d’abord une faction.' }, 400);
      const c = await db.prepare(`SELECT * FROM cands WHERE id = ? AND chief = ? AND status = 'open'`).bind(b.id | 0, F.chief).first();
      if (!c || c.t1 <= now) return json({ error: 'Ce vote est terminé.' }, 400);
      if (F.role !== 'chef') { const mm = await db.prepare(`SELECT st FROM members WHERE uid = ?`).bind(user.id).first(); if (mm && (mm.st || 'cit') !== 'cit') return json({ error: 'Seuls les citoyens peuvent voter.' }, 403); }
      await db.prepare(`INSERT INTO cvotes (cid, uid, yes) VALUES (?, ?, ?) ON CONFLICT(cid, uid) DO UPDATE SET yes = excluded.yes`).bind(c.id, user.id, b.yes ? 1 : 0).run();
      return json({ ok: true });
    }
  }

  if (path.startsWith('/api/world') || path.startsWith('/api/chat') || path.startsWith('/api/battle') || path.startsWith('/api/spy') || path.startsWith('/api/market') || path.startsWith('/api/nat') || path.startsWith('/api/idea') || path.startsWith('/api/dm') || path.startsWith('/api/media') || path.startsWith('/api/mod')) {
    if (user.banned) return json({ user: publicUser(user) }, 403);
    await db.prepare(`INSERT INTO players (uid, name, seen, joined) VALUES (?, ?, ?, ?) ON CONFLICT(uid) DO UPDATE SET seen = excluded.seen`).bind(user.id, 'Joueur-' + String(user.id).slice(-4), now, now).run();
  }

  if (path === '/api/world' && req.method === 'GET') {
    const v = await ver();
    const since = Number(url.searchParams.get('v') || -1);
    const role = isAdmin ? 'admin' : isMod ? 'mod' : 'player';
    const al = (await db.prepare(`SELECT a, b, status FROM alliances WHERE a = ? OR b = ?`).bind(user.id, user.id).all()).results || [];
    const ally = { ok: [], inc: [], out: [], pass: [], pinc: [], pout: [] };
    for (const r of al) { const o = r.a === user.id ? r.b : r.a; if (r.status === 'ok') ally.ok.push(o); else if (r.status === 'pass') ally.pass.push(o); else if (r.status === 'ppend') (r.b === user.id ? ally.pinc : ally.pout).push(o); else if (r.b === user.id) ally.inc.push(o); else ally.out.push(o); }
    const mvr = (await db.prepare(`SELECT uid, data FROM moves WHERE until > ? AND uid != ?`).bind(now - 8000, user.id).all()).results || [];
    const mv = mvr.map(r => ({ uid: r.uid, list: JSON.parse(r.data).filter(m => m.kind !== 'scout' && (m.r1 > now || ((m.kind === 'missile' || m.kind === 'attack') && m.r1 > now - 8000))) })).filter(e => e.list.length);
    try { await advanceMoves(db, now); } catch (e) {}
    await advanceBattles(db, now);
    const btr = (await db.prepare(`SELECT uid, data FROM sbattles WHERE until > ? AND uid != ?`).bind(now, user.id).all()).results || [];
    const bt = btr.map(r => ({ uid: r.uid, list: JSON.parse(r.data).filter(x => x.r1 > now) })).filter(e => e.list.length);
    let mybt = []; try { const mr = await db.prepare(`SELECT data FROM sbattles WHERE uid = ?`).bind(user.id).first(); if (mr) mybt = JSON.parse(mr.data).filter(x => x.srv && x.r1 > now); } catch (e) {}
    const sk = ((await db.prepare(`SELECT id, z, nuke, by, target FROM strikes WHERE t > ? ORDER BY id DESC LIMIT 30`).bind(now - 90000).all()).results || []).map(s => ({ ...s, nuke: !!s.nuke }));
    const mysk = ((await db.prepare(`SELECT id, z, nuke, by FROM strikes WHERE target = ? AND applied = 0 ORDER BY id LIMIT 20`).bind(user.id).all()).results || []).map(s => ({ ...s, nuke: !!s.nuke }));
    let wd = []; try {
      // déclarations qui avaient déjà assez de soutiens quand le seuil est passé de 5 à 3
      for (const w of ((await db.prepare(`SELECT id, sup FROM wardecl WHERE opened IS NULL AND t > ?`).bind(now - 172800000).all()).results || [])) if (JSON.parse(w.sup || '[]').length >= WAR_SUP) await db.prepare(`UPDATE wardecl SET opened = ?, until = ? WHERE id = ? AND opened IS NULL`).bind(now, now + 54000000, w.id).run();
      wd = ((await db.prepare(`SELECT id, by, target, z, sup, opened, until FROM wardecl WHERE (opened IS NULL AND t > ?) OR until > ?`).bind(now - 172800000, now).all()).results || []).map(w => ({ id: w.id, by: w.by, target: w.target, z: w.z, sup: JSON.parse(w.sup || '[]'), open: !!w.opened, left: w.opened ? w.until - now : null })); } catch (e) {}
    const pend = isMod ? (((await db.prepare(`SELECT COUNT(*) n FROM media WHERE status = 'pending'`).first()) || {}).n || 0) : 0;
    if (since === v) return json({ v, same: true, me: user.id, role, pend, ally, mv, bt, mybt, sk, mysk, wd });
    const zs = (await db.prepare(`SELECT z, uid, g, bld FROM zones`).all()).results || [];
    const ps = (await db.prepare(`SELECT uid, name, fac, color, lvl, home, img, flag, seen, fill, shield FROM players`).all()).results || [];
    return json({ v, me: user.id, role, pend, ally, mv, bt, mybt, sk, mysk, wd, zones: zs.map(r => r.uid === user.id && r.bld && r.bld !== '{}' ? [r.z, r.uid, r.g, r.bld] : [r.z, r.uid, r.g]), players: ps.map(({ shield, ...p }) => shield > now ? { ...p, sh: shield - now } : p) });
  }

  if (path === '/api/world/sync' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    let changed = false;
    const p = b.prof || {};
    const cur = await db.prepare(`SELECT name, fac, color, lvl, home, fill, pv FROM players WHERE uid = ?`).bind(user.id).first();
    let profBack = null;
    if (cur && (Number(p.pv) || 0) < (cur.pv || 0)) { profBack = { name: cur.name, fac: cur.fac, color: cur.color, home: cur.home, fill: cur.fill | 0, pv: cur.pv }; p.name = cur.name; p.fac = cur.fac; p.color = cur.color; p.home = cur.home; p.fill = cur.fill; }
    let fo = await db.prepare(`SELECT name, fac FROM forced WHERE uid = ?`).bind(user.id).first();
    const nv = { name: String(p.name || '').slice(0, 24), fac: String(p.fac || '').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#8e9aad', lvl: Math.max(1, Math.min(999, p.lvl | 0)), home: Number.isInteger(p.home) ? p.home : null };
    if (nv.name && filterText(nv.name).bad) { await autoLog(db, user.id, 'pseudo', nv.name, now); nv.name = 'Joueur-' + String(user.id).slice(-4); await db.prepare(`INSERT INTO forced (uid, name, fac) VALUES (?, ?, NULL) ON CONFLICT(uid) DO UPDATE SET name = excluded.name`).bind(user.id, nv.name).run(); }
    if (nv.fac && filterText(nv.fac).bad) { await autoLog(db, user.id, 'faction', nv.fac, now); nv.fac = 'Faction-' + String(user.id).slice(-4); await db.prepare(`INSERT INTO forced (uid, name, fac) VALUES (?, NULL, ?) ON CONFLICT(uid) DO UPDATE SET fac = excluded.fac`).bind(user.id, nv.fac).run(); }
    const fo2 = await db.prepare(`SELECT name, fac FROM forced WHERE uid = ?`).bind(user.id).first();
    if (fo2 && !fo) { fo = fo2; }
    if (fo) { if (fo.name) { if (nv.name === fo.name) fo.okn = 1; nv.name = fo.name; } else fo.okn = 1; if (fo.fac) { if (!nv.fac || nv.fac === fo.fac) fo.okf = 1; if (nv.fac) nv.fac = fo.fac; } else fo.okf = 1; if (fo.okn && fo.okf) await db.prepare(`DELETE FROM forced WHERE uid = ?`).bind(user.id).run(); }
    if (cur && nv.fac && cur.fac !== nv.fac) { try { await db.prepare(`INSERT INTO events (t, kind, uid, info) VALUES (?, ?, ?, ?)`).bind(now, cur.fac ? 'facrename' : 'faction', user.id, nv.fac).run(); } catch (e) {} }
    if (!cur || cur.name !== nv.name || cur.fac !== nv.fac || cur.color !== nv.color || cur.home !== nv.home) changed = true;
    const fill = p.fill ? 1 : 0;
    if (cur && cur.fac && !nv.fac) { for (const m of ((await db.prepare(`SELECT uid FROM members WHERE chief = ?`).bind(user.id).all()).results || [])) await giveBack(db, m.uid, user.id, now); await db.prepare(`DELETE FROM members WHERE chief = ?`).bind(user.id).run(); await db.prepare(`DELETE FROM ministers WHERE chief = ?`).bind(user.id).run(); await db.batch([db.prepare(`DELETE FROM vassals WHERE v = ? OR lord = ?`).bind(user.id, user.id), db.prepare(`DELETE FROM govs WHERE chief = ?`).bind(user.id), db.prepare(`DELETE FROM pmembers WHERE pid IN (SELECT id FROM parties WHERE chief = ?)`).bind(user.id), db.prepare(`DELETE FROM parties WHERE chief = ?`).bind(user.id), db.prepare(`DELETE FROM nations WHERE chief = ?`).bind(user.id)]); changed = true; }
    if (p.eco && typeof p.eco === 'object') { const e = {}; for (const k of ['money', 'gold', 'wheat', 'iron', 'oil', 'sol', 'gar', 'tank', 'bateau', 'avion', 'missile', 'nuke', 'spy', 'bank']) e[k] = Math.round(+p.eco[k] || 0); await db.prepare(`UPDATE players SET eco = ? WHERE uid = ?`).bind(JSON.stringify(e), user.id).run(); }
    if (cur && (cur.fill | 0) !== fill) changed = true;
    await db.prepare(`UPDATE players SET name = ?, fac = ?, color = ?, lvl = ?, home = ?, fill = ?, pv = MAX(COALESCE(pv, 0), ?) WHERE uid = ?`).bind(nv.name || 'Joueur-' + String(user.id).slice(-4), nv.fac, nv.color, nv.lvl, nv.home, fill, profBack ? 0 : (Number(p.pv) || 0), user.id).run();
    let mvconv = [];
    if (Array.isArray(b.mv)) {
      try { const old = await db.prepare(`SELECT data FROM moves WHERE uid = ?`).bind(user.id).first(); if (old) mvconv = JSON.parse(old.data).filter(m => m.cv).map(m => m.id | 0); } catch (e) {}
      const list = b.mv.filter(m => m && !mvconv.includes(m.id | 0)).filter(m => m && m.kind !== 'scout').slice(0, 100).map(m => ({ id: m.id | 0, from: m.from | 0, to: m.to | 0, w: Array.isArray(m.w) && m.w.length < 120 ? m.w.map(i => i | 0) : undefined, mode: ['pied', 'tank', 'bateau', 'avion', 'missile'].includes(m.mode) ? m.mode : 'pied', kind: ['attack', 'move', 'scout', 'retreat', 'missile'].includes(m.kind) ? m.kind : 'move', s: Math.max(0, Math.min(1e7, m.s | 0)), tk: Math.max(0, m.tk | 0), av: Math.max(0, m.av | 0), pw: Math.max(0, +m.pw || 0), df: Math.max(0, +m.df || 0), r0: +m.r0 || now, r1: +m.r1 || now })).filter(m => m.r1 > now && m.r1 - now < 30 * 86400000);
      if (list.length) await db.prepare(`INSERT INTO moves (uid, data, until) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET data = excluded.data, until = excluded.until`).bind(user.id, JSON.stringify(list), Math.max(...list.map(m => m.r1))).run();
      else await db.prepare(`DELETE FROM moves WHERE uid = ?`).bind(user.id).run();
    }
    if (Array.isArray(b.ack) && b.ack.length) { for (const id of b.ack.slice(0, 50)) await db.prepare(`UPDATE strikes SET applied = 1 WHERE id = ? AND target = ?`).bind(id | 0, user.id).run(); }
    let btdone = [];
    try { btdone = (await db.prepare(`SELECT id, z, win, t FROM bdone WHERE uid = ? AND t > ?`).bind(user.id, now - 6 * 3600000).all()).results || []; await db.prepare(`DELETE FROM bdone WHERE t < ?`).bind(now - 6 * 3600000).run(); } catch (e) {}
    const isDone = x => btdone.some(d => d.id === (x.id | 0) && d.z === (x.z | 0) && d.t >= (+x.r0 || 0) - 60000);
    const dropped = [];
    if (Array.isArray(b.bt)) {
      const list = b.bt.slice(0, 50).filter(x => { if (isDone(x)) { dropped.push(x.id | 0); return false; } return true; }).map(x => ({ id: x.id | 0, z: x.z | 0, d0: x.d0 ? String(x.d0).slice(0, 80) : null, sa: Math.max(0, x.sa | 0), sd: Math.max(0, x.sd | 0), A: Math.max(0, +x.A || 0), D: Math.max(0, +x.D || 0), r0: +x.r0 || now, r1: +x.r1 || now, at: now })).filter(x => x.r1 > now && x.r1 - now < 7 * 86400000);
      try { const ex = await db.prepare(`SELECT data FROM sbattles WHERE uid = ?`).bind(user.id).first(); if (ex) for (const x of JSON.parse(ex.data)) if (x.srv && x.r1 > now && !list.some(y => y.id === x.id)) list.push(x); } catch (e) {}
      if (list.length) await db.prepare(`INSERT INTO sbattles (uid, data, until) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET data = excluded.data, until = excluded.until`).bind(user.id, JSON.stringify(list), Math.max(...list.map(x => x.r1))).run();
      else await db.prepare(`DELETE FROM sbattles WHERE uid = ?`).bind(user.id).run();
    }
    const claims = Array.isArray(b.claims) ? b.claims.slice(0, 200) : [];
    const conflicts = [], loot = {};
    const had = claims.length ? ((await db.prepare(`SELECT COUNT(*) n FROM zones WHERE uid = ?`).bind(user.id).first()) || { n: 0 }).n : 0;
    for (const c of claims) {
      const z = c.z | 0; const g = Math.max(0, Math.min(1e7, c.g | 0));
      const row = await db.prepare(`SELECT uid, bld FROM zones WHERE z = ?`).bind(z).first();
      if (row && row.uid !== user.id && (c.how === 'settle' || await shielded(db, row.uid, user.id, now))) { conflicts.push(z); continue; }
      if (!row && c.how === 'settle') { // une région attaquée, ou visée par une attaque en route, ne peut pas être choisie
        let hot = false;
        for (const t of ['moves', 'sbattles']) for (const q of ((await db.prepare(`SELECT data FROM ${t} WHERE until > ? AND uid != ?`).bind(now, user.id).all()).results || [])) { try { if (JSON.parse(q.data).some(x => x.r1 > now && (t === 'moves' ? x.kind === 'attack' && x.to === z : x.z === z))) hot = true; } catch (e) {} }
        if (hot) { conflicts.push(z); continue; }
      }
      if (!row && !had && c.how === 'settle') { await db.prepare(`UPDATE players SET shield = ? WHERE uid = ?`).bind(now + SHIELD_MS, user.id).run(); await db.prepare(`UPDATE wardecl SET until = ?, opened = COALESCE(opened, ?) WHERE (by = ? OR target = ?) AND (opened IS NULL OR until > ?)`).bind(now, now, user.id, user.id, now).run(); }
      if (row && row.uid !== user.id && await db.prepare(`SELECT 1 FROM annex WHERE z = ? AND ((uid = ? AND chief = ?) OR (uid = ? AND chief = ?))`).bind(z, user.id, row.uid, row.uid, user.id).first()) { conflicts.push(z); continue; } // région confiée au pays
      if (row && row.uid !== user.id && btdone.some(x => x.z === z && !x.win && now - x.t < 600000)) { conflicts.push(z); continue; }
      try { await db.prepare(`INSERT INTO events (t, kind, uid, other, z, info) VALUES (?, ?, ?, ?, ?, ?)`).bind(now, row ? 'capture' : (c.how === 'settle' ? 'settle' : 'claim'), user.id, row ? row.uid : null, z, nv.fac || null).run(); } catch (e) {}
      if (row && row.uid !== user.id && row.bld) { try { const L = JSON.parse(row.bld); if (L) delete L._ok; if (L && Object.keys(L).length) loot[z] = L; } catch (e) {} }
      await db.prepare(`INSERT INTO zones (z, uid, g, t) VALUES (?, ?, ?, ?) ON CONFLICT(z) DO UPDATE SET uid = excluded.uid, g = excluded.g, t = excluded.t`).bind(z, user.id, g, now).run();
      changed = true;
    }
    const rel = Array.isArray(b.release) ? b.release.slice(0, 200) : [];
    for (const z of rel) { const r = await db.prepare(`DELETE FROM zones WHERE z = ? AND uid = ?`).bind(z | 0, user.id).run(); changed = true; }
    const gar = b.gar && typeof b.gar === 'object' ? b.gar : {};
    let stmts = Object.entries(gar).slice(0, 500).map(([z, g]) => db.prepare(`UPDATE zones SET g = ? WHERE z = ? AND uid = ?`).bind(Math.max(0, Math.min(1e7, g | 0)), z | 0, user.id));
    if (b.bl && typeof b.bl === 'object') for (const [z, L] of Object.entries(b.bl).slice(0, 500)) { if (loot[z]) continue; const clean = {}; if (L && typeof L === 'object') for (const [k, v] of Object.entries(L)) if (/^[a-z]{2,10}$/.test(k)) clean[k] = Math.max(0, Math.min(20, v | 0)); stmts.push(db.prepare(`UPDATE zones SET bld = ? WHERE z = ? AND uid = ?`).bind(JSON.stringify(clean), z | 0, user.id)); }
    if (stmts.length) await db.batch(stmts);
    if (changed) await bump();
    let helps = []; try { helps = (await db.prepare(`SELECT h.id, h.bid, h.side, h.uid, h.s, p.name FROM bhelp h LEFT JOIN players p ON p.uid = h.uid WHERE h.owner = ? AND h.applied = 0`).bind(user.id).all()).results || []; if (helps.length) await db.prepare(`UPDATE bhelp SET applied = 1 WHERE owner = ? AND applied = 0`).bind(user.id).run(); await db.prepare(`DELETE FROM bhelp WHERE t < ?`).bind(now - 86400000).run(); } catch (e) {}
    let deliv = [], works = [];
    try {
      deliv = (await db.prepare(`SELECT id, k, q, src FROM deliv WHERE uid = ? AND done = 0 ORDER BY id LIMIT 50`).bind(user.id).all()).results || [];
      if (deliv.length) await db.batch(deliv.map(d => db.prepare(`UPDATE deliv SET done = 1 WHERE id = ?`).bind(d.id)));
      if (nv.fac) { works = (await db.prepare(`SELECT o.id, o.z, o.k, o.q, p.name FROM gorders o LEFT JOIN players p ON p.uid = o.by WHERE o.chief = ? AND o.done = 0 AND o.t1 <= ? ORDER BY o.id LIMIT 50`).bind(user.id, now).all()).results || []; if (works.length) await db.batch(works.map(w => db.prepare(`UPDATE gorders SET done = 1 WHERE id = ?`).bind(w.id))); }
    } catch (e) {}
    return json({ ok: true, deliv, works, conflicts, profBack, helps, btdone: dropped, mvconv, v: await ver(), forced: fo ? { name: fo.name, fac: fo.fac } : null, loot });
  }

  if (path === '/api/war/declare' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    // une guerre vise une seule région, pas tout le pays
    const z = Number.isInteger(b.z) ? b.z : -1;
    const zr = await db.prepare(`SELECT uid FROM zones WHERE z = ?`).bind(z).first();
    if (!zr) return json({ error: 'Recharge la page, puis choisis la région à attaquer.' }, 400);
    const tg = zr.uid;
    if (!tg || tg === user.id) return json({ error: 'Cible invalide.' }, 400);
    if (await db.prepare(`SELECT 1 FROM vassals WHERE st = 'ok' AND ((v = ? AND lord = ?) OR (v = ? AND lord = ?))`).bind(user.id, tg, tg, user.id).first()) return json({ error: 'Impossible d’attaquer ton vassal ou ton suzerain : romps d’abord le lien dans Organisation.' }, 403);
    if (!(await db.prepare(`SELECT 1 FROM players WHERE uid = ?`).bind(tg).first())) return json({ error: 'Pays introuvable.' }, 404);
    if (await shielded(db, tg, user.id, now)) return json({ error: 'Ce pays vient d’être créé : il est protégé par son bouclier.' }, 403);
    const ex = await db.prepare(`SELECT id FROM wardecl WHERE ((by = ? AND target = ?) OR (by = ? AND target = ?)) AND (z = ? OR (z IS NULL AND until > ?)) AND ((opened IS NULL AND t > ?) OR until > ?)`).bind(user.id, tg, tg, user.id, z, now, now - 172800000, now).first();
    if (ex) return json({ error: 'Une déclaration de guerre existe déjà pour cette région.' }, 409);
    const n = await db.prepare(`SELECT COUNT(*) n FROM wardecl WHERE by = ? AND opened IS NULL AND t > ?`).bind(user.id, now - 172800000).first();
    if (n && n.n >= 3) return json({ error: 'Tu as déjà 3 déclarations en attente de soutiens.' }, 429);
    await db.prepare(`INSERT INTO wardecl (by, target, t, sup, z) VALUES (?, ?, ?, ?, ?)`).bind(user.id, tg, now, JSON.stringify([user.id]), z).run();
    { const r = await db.prepare(`UPDATE players SET shield = 0 WHERE uid = ? AND shield > ?`).bind(user.id, now).run(); if (r) await bump(); }
    return json({ ok: true });
  }
  if (path === '/api/war/support' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const w = await db.prepare(`SELECT * FROM wardecl WHERE id = ?`).bind(b.id | 0).first();
    if (!w || w.opened || w.t < now - 172800000) return json({ error: 'Cette déclaration n’est plus active.' }, 404);
    if (w.target === user.id) return json({ error: 'Tu ne peux pas soutenir une guerre contre toi.' }, 400);
    if (w.z != null) { const zo = await db.prepare(`SELECT uid FROM zones WHERE z = ?`).bind(w.z).first(); if (!zo || zo.uid !== w.target) return json({ error: 'Cette région a changé de propriétaire.' }, 409); }
    if (await shielded(db, w.target, w.by, now)) return json({ error: 'Ce pays est protégé par son bouclier.' }, 403);
    const sup = JSON.parse(w.sup || '[]');
    if (sup.includes(user.id)) return json({ error: 'Tu soutiens déjà cette guerre.' }, 409);
    sup.push(user.id);
    if (sup.length >= WAR_SUP) await db.prepare(`UPDATE wardecl SET sup = ?, opened = ?, until = ? WHERE id = ?`).bind(JSON.stringify(sup), now, now + 54000000, w.id).run();
    else await db.prepare(`UPDATE wardecl SET sup = ? WHERE id = ?`).bind(JSON.stringify(sup), w.id).run();
    return json({ ok: true, open: sup.length >= WAR_SUP });
  }
  if (path === '/api/world/strike' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const z = b.z | 0;
    const row = await db.prepare(`SELECT uid FROM zones WHERE z = ?`).bind(z).first();
    if (!row || row.uid === user.id) return json({ ok: true });
    if (await shielded(db, row.uid, user.id, now)) return json({ error: 'Ce pays est protégé par son bouclier.' }, 403);
    const last = await db.prepare(`SELECT t FROM strikes WHERE by = ? ORDER BY id DESC LIMIT 1`).bind(user.id).first();
    if (last && now - last.t < 3000) return json({ error: 'Trop rapide.' }, 429);
    await db.prepare(`INSERT INTO strikes (z, nuke, by, target, t) VALUES (?, ?, ?, ?, ?)`).bind(z, b.nuke ? 1 : 0, user.id, row.uid, now).run();
    try {
      const tp = await db.prepare(`SELECT seen FROM players WHERE uid = ?`).bind(row.uid).first();
      if (!tp || now - (tp.seen || 0) > 60000) {
        const zr = await db.prepare(`SELECT g, bld FROM zones WHERE z = ? AND uid = ?`).bind(z, row.uid).first();
        if (zr) {
          let bl = {}; try { bl = JSON.parse(zr.bld || '{}') || {}; } catch (e) {}
          let g = zr.g | 0;
          if (b.nuke) { bl = {}; g = Math.round(g * .1); }
          else { const ks = Object.keys(bl).filter(k => bl[k] > 0); if (ks.length) { const k = ks[Math.floor(Math.random() * ks.length)]; bl[k] = Math.max(0, bl[k] - 1); } else g = Math.round(g * .6); }
          await db.prepare(`UPDATE zones SET g = ?, bld = ? WHERE z = ? AND uid = ?`).bind(g, JSON.stringify(bl), z, row.uid).run();
          await bump();
        }
      }
    } catch (e) {}
    await db.prepare(`DELETE FROM strikes WHERE t < ? AND applied = 1`).bind(now - 86400000).run();
    return json({ ok: true });
  }
  const myParty = async () => { const fc = await facChief(); return fc ? db.prepare(`SELECT m.pid FROM pmembers m JOIN parties p ON p.id = m.pid WHERE m.uid = ? AND p.chief = ?`).bind(user.id, fc).first() : null; };
  const facChief = async () => { const p = await db.prepare(`SELECT fac FROM players WHERE uid = ?`).bind(user.id).first(); if (p && p.fac) return user.id; const m = await db.prepare(`SELECT chief FROM members WHERE uid = ?`).bind(user.id).first(); return m ? m.chief : null; };
  if (path === '/api/chat' && req.method === 'GET') {
    const after = Number(url.searchParams.get('after') || 0);
    const fc = await facChief();
    const pm = await myParty();
    const rows = (await db.prepare(`SELECT id, uid, name, ch, txt, t FROM chat WHERE id > ? AND (ch = 'monde' OR ch = ? OR ch = ?) ORDER BY id DESC LIMIT 120`).bind(after, fc ? 'fac:' + fc : 'monde', pm ? 'par:' + pm.pid : 'monde').all()).results || [];
    for (const r of rows) if (r.ch && r.ch.startsWith('fac:')) r.ch = 'fac'; else if (r.ch && r.ch.startsWith('par:')) r.ch = 'par';
    let del = []; try { del = ((await db.prepare(`SELECT id FROM chatdel WHERE t > ?`).bind(now - 86400000).all()).results || []).map(r => r.id); } catch (e) {}
    return json({ msgs: rows.reverse(), del });
  }
  // Noël 2026 : un gros cadeau le 24, un le 25, et ceux que le traîneau lâche sur la carte (heure de Paris)
  if (path === '/api/noel') {
    const D24 = Date.parse('2026-12-23T23:00:00Z'), D25 = Date.parse('2026-12-24T23:00:00Z'), END = Date.parse('2026-12-25T23:00:00Z'), GAP = 8 * 60000, MAX = 20;
    const rows = (await db.prepare(`SELECT k, r, t FROM noel WHERE uid = ? ORDER BY t`).bind(user.id).all()).results || [];
    const minis = rows.filter(x => x.k[0] === 'm'), last = minis.length ? minis[minis.length - 1].t : 0;
    const view = (rs) => ({ got: rs.map(x => ({ k: x.k, r: JSON.parse(x.r) })), max: MAX });
    if (req.method !== 'POST') return json({ ...view(rows), next: Math.max(0, last + GAP - now) });
    const b = await req.json().catch(() => ({}));
    if (now < D24 || now >= END) return json({ error: 'L’événement de Noël est terminé.' }, 400);
    let k = null, rw = null;
    if (b.k === 'j24') { k = 'j24'; rw = { money: 3000, wheat: 500, iron: 60, s: 15, gold: 10 }; }
    else if (b.k === 'j25') { if (now < D25) return json({ error: 'Ce cadeau s’ouvre le 25 décembre.' }, 400); k = 'j25'; rw = { money: 6000, wheat: 800, iron: 100, s: 30, gold: 20, tank: 1 }; }
    else if (b.k === 'm') {
      if (minis.length >= MAX) return json({ error: 'Tu as déjà attrapé tous les cadeaux du traîneau.' }, 400);
      if (now < last + GAP - 5000) return json({ error: 'Le traîneau n’est pas encore repassé.' }, 429);
      k = 'm' + (minis.length + 1); const T = [{ money: 300 }, { wheat: 120 }, { iron: 25 }, { s: 4 }, { gold: 2 }, { armes: 8 }]; rw = T[Math.floor(Math.random() * T.length)];
    } else return json({ error: 'Cadeau inconnu.' }, 400);
    if (rows.some(x => x.k === k)) return json({ error: 'Tu as déjà ouvert ce cadeau.' }, 409);
    // la clé (joueur, cadeau) est unique : deux clics en même temps ne donnent qu'un cadeau
    try { await db.prepare(`INSERT INTO noel (uid, k, r, t) VALUES (?, ?, ?, ?)`).bind(user.id, k, JSON.stringify(rw), now).run(); } catch (e) { return json({ error: 'Tu as déjà ouvert ce cadeau.' }, 409); }
    return json({ ok: true, k, r: rw });
  }
  if (path === '/api/chat/report' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const m = await db.prepare(`SELECT id, uid, ch FROM chat WHERE id = ?`).bind(b.id | 0).first();
    const fc = await facChief();
    if (!m || (m.ch !== 'monde' && m.ch !== 'fac:' + fc)) return json({ error: 'Ce message n’existe plus.' }, 404);
    if (m.uid === user.id) return json({ error: 'C’est ton message.' }, 400);
    const n = await db.prepare(`SELECT COUNT(*) n FROM chatrep WHERE uid = ? AND t > ?`).bind(user.id, now - 3600000).first();
    if (n && n.n >= 20) return json({ error: 'Trop de signalements, réessaie plus tard.' }, 429);
    await db.prepare(`INSERT OR IGNORE INTO chatrep (id, uid, t) VALUES (?, ?, ?)`).bind(m.id, user.id, now).run();
    return json({ ok: true });
  }
  if (path === '/api/chat' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    let txt = String(b.txt || '').trim().slice(0, 300);
    if (!txt) return json({ error: 'Message vide' }, 400);
    { const f = filterText(txt); if (f.bad) { await autoLog(db, user.id, 'chat', txt, now); if (f.bad >= 3) return json({ error: 'Message bloqué : langage interdit.' }, 400); txt = f.clean; } }
    const last = await db.prepare(`SELECT t FROM chat WHERE uid = ? ORDER BY id DESC LIMIT 1`).bind(user.id).first();
    if (last && now - last.t < 1500) return json({ error: 'Doucement : un message par seconde.' }, 429);
    const pl = await db.prepare(`SELECT name FROM players WHERE uid = ?`).bind(user.id).first();
    let ch = 'monde';
    if (b.ch === 'fac') { const fc = await facChief(); if (!fc) return json({ error: 'Rejoins d’abord une faction.' }, 400); ch = 'fac:' + fc; }
    if (b.ch === 'par') { const pm = await myParty(); if (!pm) return json({ error: 'Rejoins d’abord un parti.' }, 400); ch = 'par:' + pm.pid; }
    await db.prepare(`INSERT INTO chat (uid, name, ch, txt, t) VALUES (?, ?, ?, ?, ?)`).bind(user.id, (pl && pl.name) || 'Joueur', ch, txt, now).run();
    await db.prepare(`DELETE FROM chat WHERE id < (SELECT MAX(id) - 2000 FROM chat)`).run();
    // faction et parti : une notification au plus toutes les 5 minutes par appareil
    if (ch !== 'monde') await later((async () => {
      const id = ch.slice(4), fac = ch.startsWith('fac:');
      const L = (await db.prepare(fac ? `SELECT ep, p256dh, auth FROM pushsubs WHERE uid != ? AND lg < ? AND (uid = ? OR uid IN (SELECT uid FROM members WHERE chief = ?)) LIMIT 30` : `SELECT ep, p256dh, auth FROM pushsubs WHERE uid != ? AND lg < ? AND uid IN (SELECT uid FROM pmembers WHERE pid = ?) LIMIT 30`).bind(...(fac ? [user.id, now - 300000, id, id] : [user.id, now - 300000, id])).all()).results || [];
      if (!L.length) return;
      await db.batch(L.map(x => db.prepare(`UPDATE pushsubs SET lg = ? WHERE ep = ?`).bind(now, x.ep)));
      await pushTo(db, L, { title: ((pl && pl.name) || 'Joueur') + (fac ? ' · Faction' : ' · Parti'), body: txt.slice(0, 160), tag: fac ? 'fac' : 'par', go: fac ? 'fac' : 'par' }, pushSend);
    })());
    return json({ ok: true });
  }

  if (path === '/api/world/rank' && req.method === 'GET') {
    if (!RANKC || now - RANKC.t > 60000) RANKC = { t: now, d: await rankAll(db, now) };
    const D = RANKC.d, mem = await db.prepare(`SELECT chief FROM members WHERE uid = ? AND COALESCE(st, 'cit') = 'cit'`).bind(user.id).first();
    const top = (L, f, me) => { const S = L.slice().sort((a, b) => f(b) - f(a) || (a.n < b.n ? -1 : 1)); const i = S.findIndex(x => x.uid === me); return { top: S.slice(0, 20), me: i >= 20 ? { ...S[i], pos: i + 1 } : null, n: S.length }; };
    const F = D.list.filter(x => x.fac && x.z > 0), mf = mem ? mem.chief : user.id;
    return json({ me: user.id, mf, since: D.since, last: D.last, fa: top(F, x => x.pts, mf), fm: top(F, x => x.dp, mf), pa: top(D.list, x => x.money, user.id), pm: top(D.list, x => x.dm, user.id) });
  }

  // ---------- boîte à idées ----------
  if (path === '/api/idea') {
    if (req.method === 'GET') {
      const L = (await db.prepare(`SELECT i.id, i.uid, i.title, i.txt, i.cat, i.st, i.rep, i.t, p.name, (SELECT COUNT(*) FROM ivotes v WHERE v.id = i.id) n, (SELECT COUNT(*) FROM ivotes v WHERE v.id = i.id AND v.uid = ?) v FROM ideas i LEFT JOIN players p ON p.uid = i.uid WHERE i.hid = 0 ORDER BY i.id DESC LIMIT 300`).bind(user.id).all()).results || [];
      return json({ adm: isAdmin, mod: isMod, list: L.map(({ uid, ...x }) => ({ ...x, mine: uid === user.id })) });
    }
    const b = await req.json().catch(() => ({}));
    if (b.a === 'new') {
      const title = String(b.title || '').trim().slice(0, 80), txt = String(b.txt || '').trim().slice(0, 700), cat = ['combat', 'eco', 'pol', 'map', 'ui', 'autre'].includes(b.cat) ? b.cat : 'autre';
      if (title.length < 6 || txt.length < 15) return json({ error: 'Explique un peu plus ton idée.' }, 400);
      if (filterText(title).bad || filterText(txt).bad) return json({ error: 'Ton idée contient des mots interdits.' }, 400);
      if (((await db.prepare(`SELECT COUNT(*) n FROM ideas WHERE uid = ? AND t > ?`).bind(user.id, now - 86400000).first()) || {}).n >= 3) return json({ error: 'Tu peux proposer 3 idées par jour. Reviens demain !' }, 429);
      if (await db.prepare(`SELECT 1 FROM ideas WHERE hid = 0 AND lower(title) = lower(?)`).bind(title).first()) return json({ error: 'Cette idée existe déjà : vote pour elle.' }, 409);
      await db.prepare(`INSERT INTO ideas (uid, title, txt, cat, t) VALUES (?, ?, ?, ?, ?)`).bind(user.id, title, txt, cat, now).run();
      return json({ ok: true });
    }
    const x = await db.prepare(`SELECT id, uid, st FROM ideas WHERE id = ? AND hid = 0`).bind(b.id | 0).first(); if (!x) return json({ error: 'Cette idée n’existe plus.' }, 404);
    if (b.a === 'vote') {
      if (x.uid === user.id) return json({ error: 'Tu ne peux pas voter pour ta propre idée.' }, 400);
      if (await db.prepare(`SELECT 1 FROM ivotes WHERE id = ? AND uid = ?`).bind(x.id, user.id).first()) await db.prepare(`DELETE FROM ivotes WHERE id = ? AND uid = ?`).bind(x.id, user.id).run();
      else await db.prepare(`INSERT OR IGNORE INTO ivotes (id, uid) VALUES (?, ?)`).bind(x.id, user.id).run();
      return json({ ok: true });
    }
    if (b.a === 'del') {
      if (!isMod && !(x.uid === user.id && x.st === 'new')) return json({ error: 'Action réservée à la modération.' }, 403);
      await db.prepare(`UPDATE ideas SET hid = 1 WHERE id = ?`).bind(x.id).run(); return json({ ok: true });
    }
    if (b.a === 'st') {
      if (!isAdmin) return json({ error: 'Réservé à l’administrateur.' }, 403);
      if (!['new', 'etude', 'ok', 'fait', 'non'].includes(b.st)) return json({ error: 'Statut inconnu.' }, 400);
      await db.prepare(`UPDATE ideas SET st = ?, rep = ? WHERE id = ?`).bind(b.st, String(b.rep || '').trim().slice(0, 300) || null, x.id).run(); return json({ ok: true });
    }
    return json({ error: 'Action inconnue.' }, 400);
  }

  // ---------- organisation du pays : régime, Discord, gouverneurs, partis, vassaux, échanges ----------
  if (path.startsWith('/api/nat')) {
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const bad = (m, c = 400) => json({ error: m }, c);
    const one = (q, ...a) => db.prepare(q).bind(...a).first();
    const all = async (q, ...a) => (await db.prepare(q).bind(...a).all()).results || [];
    const run = (q, ...a) => db.prepare(q).bind(...a).run();
    const give = (uid, k, q, src) => run(`INSERT INTO deliv (uid, k, q, src, t) VALUES (?, ?, ?, ?, ?)`, uid, k, q, src, now);
    const me = await one(`SELECT name, fac, lvl FROM players WHERE uid = ?`, user.id) || {};
    const mem = me.fac ? null : await one(`SELECT m.chief, m.st FROM members m JOIN players p ON p.uid = m.chief WHERE m.uid = ? AND p.fac != ''`, user.id);
    const chief = me.fac ? user.id : mem ? mem.chief : null;
    const isChief = !!me.fac, cit = isChief || (mem && (mem.st || 'cit') === 'cit');
    const facOf = async (uid) => { const p = await one(`SELECT fac FROM players WHERE uid = ?`, uid); return p && p.fac ? p.fac : null; };
    const posts = chief && !isChief ? (await all(`SELECT post FROM ministers WHERE chief = ? AND uid = ?`, chief, user.id)).map(r => r.post) : [];
    const RES = ['argent', 'ble', 'petrole', 'fer', 'armes'], ECOK = ['champ', 'puits', 'usine', 'mine', 'synth', 'route', 'rail'], MILK = ['fort', 'port', 'aero', 'base', 'silo', 'anti'];
    const REG = ['dem', 'rep', 'mon', 'emp', 'dic'];
    // rend les offres sans réponse après 48 h
    for (const x of await all(`SELECT * FROM swaps WHERE st = 'open' AND t < ? AND (a = ? OR b = ?)`, now - 172800000, user.id, user.id)) { const u = await run(`UPDATE swaps SET st = 'old' WHERE id = ? AND st = 'open'`, x.id); if (u.meta ? u.meta.changes : u.changes) await give(x.a, x.gk, x.gn, 'Échange expiré'); }
    if (path === '/api/nat' && req.method === 'GET') {
      const out = { me: user.id, chief, isChief, cit: !!cit, posts, swaps: (await all(`SELECT s.id, s.a, s.b, s.gk, s.gn, s.wk, s.wn, s.t, pa.name an, pb.name bn FROM swaps s LEFT JOIN players pa ON pa.uid = s.a LEFT JOIN players pb ON pb.uid = s.b WHERE s.st = 'open' AND (s.a = ? OR s.b = ?) ORDER BY s.id DESC LIMIT 40`, user.id, user.id)) };
      if (!chief) return json(out);
      await db.batch([
        db.prepare(`DELETE FROM govs WHERE chief = ? AND (uid NOT IN (SELECT uid FROM members WHERE chief = ? AND COALESCE(st, 'cit') = 'cit') OR z NOT IN (SELECT z FROM zones WHERE uid = ?))`).bind(chief, chief, chief),
        db.prepare(`DELETE FROM pmembers WHERE pid IN (SELECT id FROM parties WHERE chief = ?) AND uid != ? AND uid NOT IN (SELECT uid FROM members WHERE chief = ? AND COALESCE(st, 'cit') = 'cit')`).bind(chief, chief, chief),
        db.prepare(`DELETE FROM parties WHERE chief = ? AND id NOT IN (SELECT pid FROM pmembers)`).bind(chief)]);
      const n = await one(`SELECT regime, title, discord, rt FROM nations WHERE chief = ?`, chief) || {};
      out.regime = n.regime || null; out.title = n.title || null; out.discord = n.discord || null; out.rt = n.rt || 0; out.fac = await facOf(chief);
      out.govs = await all(`SELECT g.z, g.uid, p.name FROM govs g LEFT JOIN players p ON p.uid = g.uid WHERE g.chief = ? ORDER BY g.z`, chief);
      out.members = await all(`SELECT m.uid, p.name FROM members m LEFT JOIN players p ON p.uid = m.uid WHERE m.chief = ? AND COALESCE(m.st, 'cit') = 'cit' ORDER BY p.name`, chief);
      const pm = await all(`SELECT m.pid, m.uid, p.name FROM pmembers m JOIN parties q ON q.id = m.pid LEFT JOIN players p ON p.uid = m.uid WHERE q.chief = ? ORDER BY m.t`, chief);
      out.parties = (await all(`SELECT id, name, color, founder FROM parties WHERE chief = ? ORDER BY id`, chief)).map(p => ({ ...p, mem: pm.filter(m => m.pid === p.id).map(m => ({ uid: m.uid, name: m.name || 'Joueur' })) }));
      const my = pm.find(m => m.uid === user.id); out.party = my ? my.pid : null;
      out.vas = await all(`SELECT v.v, v.lord, v.st, v.by, v.t, a.fac vn, l.fac ln FROM vassals v LEFT JOIN players a ON a.uid = v.v LEFT JOIN players l ON l.uid = v.lord WHERE v.v = ? OR v.lord = ? ORDER BY v.t`, chief, chief);
      out.orders = await all(`SELECT o.z, o.k, o.t0, o.t1, p.name FROM gorders o LEFT JOIN players p ON p.uid = o.by WHERE o.chief = ? AND o.done = 0 AND o.k != 'gar' ORDER BY o.t1`, chief);
      out.bld = {};
      if (!isChief) { const mine = new Set(out.govs.filter(g => g.uid === user.id).map(g => g.z)), any = posts.includes('eco') || posts.includes('def'); for (const z of await all(`SELECT z, g, bld FROM zones WHERE uid = ?`, chief)) if (any || mine.has(z.z)) { const L = bldOf(z.bld); delete L._ok; out.bld[z.z] = { g: z.g, b: L }; } }
      return json(out);
    }
    if (req.method !== 'POST') return bad('Introuvable', 404);
    if (path === '/api/nat/set') {
      if (!isChief) return bad('Seul le chef peut changer ça.', 403);
      const n = await one(`SELECT regime, title, discord, rt FROM nations WHERE chief = ?`, user.id) || {};
      let { regime, title, discord, rt } = n;
      if (b.regime !== undefined && b.regime !== regime) { if (!REG.includes(b.regime)) return bad('Régime inconnu.'); if (regime && now - (rt || 0) < 3 * 86400000) return bad('Le régime ne peut changer que tous les 3 jours.'); regime = b.regime; rt = now; }
      if (b.title !== undefined) { title = String(b.title || '').trim().slice(0, 24) || null; if (title && filterText(title).bad) return bad('Titre refusé.'); }
      if (b.discord !== undefined) { discord = String(b.discord || '').trim(); if (discord && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]{2,40}$/.test(discord)) return bad('Colle un lien d’invitation Discord, du type https://discord.gg/xxxx'); discord = discord || null; }
      await run(`INSERT INTO nations (chief, regime, title, discord, rt) VALUES (?, ?, ?, ?, ?) ON CONFLICT(chief) DO UPDATE SET regime = excluded.regime, title = excluded.title, discord = excluded.discord, rt = excluded.rt`, user.id, regime || null, title || null, discord || null, rt || 0);
      return json({ ok: true });
    }
    if (path === '/api/nat/gov') {
      if (!isChief && !posts.includes('int')) return bad('Seuls le chef et le ministre de l’Intérieur nomment les gouverneurs.', 403);
      const z = b.z | 0; if (!(await one(`SELECT 1 FROM zones WHERE z = ? AND uid = ?`, z, chief))) return bad('Cette région n’est pas à ton pays.');
      if (!b.uid) { await run(`DELETE FROM govs WHERE z = ?`, z); return json({ ok: true }); }
      if (!(await one(`SELECT 1 FROM members WHERE uid = ? AND chief = ? AND COALESCE(st, 'cit') = 'cit'`, String(b.uid), chief))) return bad('Il faut choisir un citoyen de ton pays.');
      await run(`INSERT INTO govs (z, chief, uid, t) VALUES (?, ?, ?, ?) ON CONFLICT(z) DO UPDATE SET chief = excluded.chief, uid = excluded.uid, t = excluded.t`, z, chief, String(b.uid), now);
      return json({ ok: true });
    }
    if (path === '/api/nat/build' || path === '/api/nat/gar') {
      if (!chief || isChief || !cit) return bad('Réservé aux gouverneurs et aux ministres.', 403);
      const z = b.z | 0, zr = await one(`SELECT g, bld FROM zones WHERE z = ? AND uid = ?`, z, chief); if (!zr) return bad('Cette région n’est plus à ton pays.');
      const gov = !!(await one(`SELECT 1 FROM govs WHERE z = ? AND uid = ? AND chief = ?`, z, user.id, chief));
      if (path === '/api/nat/gar') {
        if (!gov && !posts.includes('def')) return bad('Réservé au gouverneur de la région et au ministre de la Défense.', 403);
        const q = Math.max(1, Math.min(100000, b.q | 0));
        await run(`INSERT INTO gorders (chief, z, k, q, by, t0, t1) VALUES (?, ?, 'gar', ?, ?, ?, ?)`, chief, z, q, user.id, now, now);
        return json({ ok: true });
      }
      const k = String(b.k || ''); if (!ECOK.includes(k) && !MILK.includes(k)) return bad('Bâtiment inconnu.');
      if (!gov && !(posts.includes('eco') && ECOK.includes(k)) && !(posts.includes('def') && MILK.includes(k))) return bad('Tu n’as pas ce pouvoir dans cette région.', 403);
      if (await one(`SELECT 1 FROM gorders WHERE z = ? AND done = 0 AND k != 'gar'`, z)) return bad('Un chantier est déjà en cours dans cette région.');
      if ((bldOf(zr.bld)[k] | 0) >= 10) return bad('Niveau maximum atteint.');
      const ms = Math.max(60000, Math.min(172800000, Number(b.ms) || 3600000));
      await run(`INSERT INTO gorders (chief, z, k, q, by, t0, t1) VALUES (?, ?, ?, 1, ?, ?, ?)`, chief, z, k, user.id, now, now + ms);
      return json({ ok: true });
    }
    if (path === '/api/nat/party') {
      if (!chief || !cit) return bad('Il faut être citoyen d’un pays.', 403);
      if (b.a === 'leave') { await run(`DELETE FROM pmembers WHERE uid = ?`, user.id); return json({ ok: true }); }
      let pid = b.id | 0;
      if (b.a === 'new') {
        const name = String(b.name || '').trim().slice(0, 32); if (name.length < 3) return bad('Donne un nom à ton parti (3 lettres minimum).'); if (filterText(name).bad) return bad('Nom refusé.');
        if ((await all(`SELECT id FROM parties WHERE chief = ?`, chief)).length >= 8) return bad('Ton pays a déjà 8 partis.');
        if (await one(`SELECT 1 FROM parties WHERE chief = ? AND lower(name) = lower(?)`, chief, name)) return bad('Ce parti existe déjà.');
        await run(`INSERT INTO parties (chief, name, color, founder, t) VALUES (?, ?, ?, ?, ?)`, chief, name, /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#3a86ff', user.id, now);
        pid = (await one(`SELECT id FROM parties WHERE chief = ? AND name = ?`, chief, name)).id;
      } else if (!(await one(`SELECT 1 FROM parties WHERE id = ? AND chief = ?`, pid, chief))) return bad('Ce parti n’existe plus.', 404);
      await run(`INSERT INTO pmembers (uid, pid, t) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET pid = excluded.pid, t = excluded.t`, user.id, pid, now);
      return json({ ok: true });
    }
    if (path === '/api/nat/vassal') {
      if (!isChief) return bad('Seul le chef d’un pays peut faire ça.', 403);
      const o = String(b.uid || '');
      if (b.a === 'ask' || b.a === 'offer') { // ask : je veux devenir vassal de o · offer : je propose à o de devenir mon vassal
        if (o === user.id || !(await facOf(o))) return bad('Choisis un pays.');
        const v = b.a === 'ask' ? user.id : o, lord = b.a === 'ask' ? o : user.id;
        if (await one(`SELECT 1 FROM vassals WHERE v = ? AND st = 'ok'`, v)) return bad('Ce pays est déjà vassal.');
        if (await one(`SELECT 1 FROM vassals WHERE v = ? AND st = 'ok'`, lord)) return bad('Un pays vassal ne peut pas avoir de vassaux.');
        if (await one(`SELECT 1 FROM vassals WHERE lord = ? AND st = 'ok'`, v)) return bad('Un pays qui a des vassaux ne peut pas devenir vassal.');
        await run(`INSERT INTO vassals (v, lord, st, by, t) VALUES (?, ?, 'pend', ?, ?) ON CONFLICT(v) DO UPDATE SET lord = excluded.lord, st = 'pend', by = excluded.by, t = excluded.t`, v, lord, user.id, now);
        return json({ ok: true });
      }
      const w = await one(`SELECT * FROM vassals WHERE (v = ? AND lord = ?) OR (v = ? AND lord = ?)`, user.id, o, o, user.id); if (!w) return bad('Aucun traité avec ce pays.', 404);
      if (b.a === 'yes') {
        if (w.st !== 'pend' || w.by === user.id) return bad('Aucune demande en attente.');
        if (await one(`SELECT 1 FROM vassals WHERE st = 'ok' AND (v = ? OR lord = ?)`, w.lord, w.v)) return bad('Ce lien n’est plus possible : l’un des deux pays a déjà un autre traité.');
        await db.batch([db.prepare(`UPDATE vassals SET st = 'ok', t = ? WHERE v = ?`).bind(now, w.v), db.prepare(`DELETE FROM alliances WHERE (a = ? AND b = ?) OR (a = ? AND b = ?)`).bind(w.v, w.lord, w.lord, w.v), db.prepare(`INSERT INTO alliances (a, b, status, t) VALUES (?, ?, 'ok', ?)`).bind(w.v, w.lord, now),
          db.prepare(`UPDATE wardecl SET until = ?, opened = COALESCE(opened, ?) WHERE (opened IS NULL OR until > ?) AND ((by = ? AND target = ?) OR (by = ? AND target = ?))`).bind(now, now, now, w.v, w.lord, w.lord, w.v)]);
        return json({ ok: true });
      }
      if (b.a === 'end') {
        if (w.st === 'ok' && w.v === user.id && now - w.t < 3 * 86400000) return bad('Tu peux reprendre ton indépendance 3 jours après le traité.');
        await run(`DELETE FROM vassals WHERE v = ?`, w.v); return json({ ok: true });
      }
      return bad('Action inconnue.');
    }
    if (path === '/api/nat/swap') {
      if (b.a === 'new') {
        const to = String(b.to || ''), gn = Math.floor(Number(b.gn) || 0), wn = Math.floor(Number(b.wn) || 0);
        if (to === user.id || !(await one(`SELECT 1 FROM players WHERE uid = ?`, to))) return bad('Choisis un joueur.');
        if (!RES.includes(b.gk) || gn < 1 || gn > 1e6 || (wn > 0 && (!RES.includes(b.wk) || b.wk === b.gk)) || wn < 0 || wn > 1e6) return bad('Échange invalide.');
        const tc = (await facOf(to)) ? to : ((await one(`SELECT chief FROM members WHERE uid = ?`, to)) || {}).chief;
        if ((me.lvl | 0) < 5 && !(chief && tc === chief)) return bad('Les échanges avec un autre pays s’ouvrent au niveau 5. Dans ton pays, c’est libre.');
        if (!wn) { await give(to, b.gk, gn, me.name || 'Un joueur'); return json({ ok: true, sent: true }); }
        if ((await all(`SELECT id FROM swaps WHERE a = ? AND st = 'open'`, user.id)).length >= 10) return bad('Tu as déjà 10 propositions en attente.');
        await run(`INSERT INTO swaps (a, b, gk, gn, wk, wn, st, t) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`, user.id, to, b.gk, gn, b.wk, wn, now);
        return json({ ok: true });
      }
      const x = await one(`SELECT * FROM swaps WHERE id = ? AND st = 'open'`, b.id | 0); if (!x || (x.a !== user.id && x.b !== user.id)) return bad('Cette proposition n’existe plus.', 404);
      const ok = b.a === 'yes'; if (ok && x.b !== user.id) return bad('Tu ne peux pas accepter ta propre offre.');
      const u = await run(`UPDATE swaps SET st = ? WHERE id = ? AND st = 'open'`, ok ? 'ok' : 'no', x.id); if (!(u.meta ? u.meta.changes : u.changes)) return bad('Cette proposition n’existe plus.', 404);
      if (ok) { await give(x.a, x.wk, x.wn, (me.name || 'Un joueur') + ' accepte ton échange'); await give(x.b, x.gk, x.gn, 'Échange conclu'); }
      else await give(x.a, x.gk, x.gn, x.a === user.id ? 'Offre annulée' : (me.name || 'Le joueur') + ' refuse ton échange');
      return json({ ok: true, wk: x.wk, wn: ok ? x.wn : 0 });
    }
    return bad('Introuvable', 404);
  }

  const MKK = ['petrole', 'fer', 'armes', 'tank', 'bateau', 'avion', 'missile', 'nuke', 'decon'];
  if (path === '/api/market' && req.method === 'GET') {
    const rows = (await db.prepare(`SELECT m.id, m.uid, m.k, m.q, m.p, m.t, p.name FROM market m LEFT JOIN players p ON p.uid = m.uid WHERE m.q > 0 ORDER BY m.p ASC LIMIT 400`).all()).results || [];
    let pay = 0, sold = [];
    const mp = await db.prepare(`SELECT amt, sold FROM mkpay WHERE uid = ?`).bind(user.id).first();
    if (mp && mp.amt > 0) { pay = mp.amt; try { sold = JSON.parse(mp.sold || '[]'); } catch (e) {} await db.prepare(`UPDATE mkpay SET amt = 0, sold = '[]' WHERE uid = ?`).bind(user.id).run(); }
    const tr = (await db.prepare(`SELECT k, q, p, t FROM mktrades ORDER BY id DESC LIMIT 600`).all()).results || [];
    const hist = {}, ref = {};
    for (const k of MKK) {
      const T = tr.filter(x => x.k === k).reverse();
      hist[k] = T.slice(-48).map(x => x.p);
      const last = T.slice(-15); const O = rows.filter(r => r.k === k);
      if (last.length) { let a = 0, n = 0; for (const x of last) { a += x.p * x.q; n += x.q; } ref[k] = Math.round(a / n); }
      if (O.length) { const lo = O[0].p; ref[k] = ref[k] ? Math.round(ref[k] * .7 + Math.min(lo, ref[k] * 1.5) * .3) : lo; }
    }
    return json({ list: rows.map(r => ({ id: r.id, uid: r.uid, name: r.name || 'Joueur', k: r.k, q: r.q, p: r.p, mine: r.uid === user.id })), pay, sold, ref, hist });
  }
  if (path === '/api/market/list' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const k = String(b.k || ''); const q = Math.floor(Number(b.q) || 0); const p = Math.floor(Number(b.p) || 0);
    if (!MKK.includes(k)) return json({ error: 'Objet inconnu.' }, 400);
    if (q < 1 || q > 1000000) return json({ error: 'Quantité invalide.' }, 400);
    if (p < 1 || p > 100000000) return json({ error: 'Prix invalide (1 $ minimum).' }, 400);
    const n = await db.prepare(`SELECT COUNT(*) n FROM market WHERE uid = ?`).bind(user.id).first();
    if (n && n.n >= 20) return json({ error: 'Maximum 20 offres en même temps.' }, 400);
    const ex = await db.prepare(`SELECT id FROM market WHERE uid = ? AND k = ? AND p = ?`).bind(user.id, k, p).first();
    if (ex) await db.prepare(`UPDATE market SET q = q + ? WHERE id = ?`).bind(q, ex.id).run();
    else await db.prepare(`INSERT INTO market (uid, k, q, p, t) VALUES (?, ?, ?, ?, ?)`).bind(user.id, k, q, p, now).run();
    return json({ ok: true });
  }
  if (path === '/api/market/buy' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const l = await db.prepare(`SELECT * FROM market WHERE id = ?`).bind(b.id | 0).first();
    if (!l || l.q < 1) return json({ error: 'Cette offre n’existe plus.' }, 404);
    if (l.uid === user.id) return json({ error: 'C’est ta propre offre.' }, 400);
    const q = Math.max(1, Math.min(l.q, Math.floor(Number(b.q) || 1)));
    if (b.p != null && (b.p | 0) !== l.p) return json({ error: 'Le prix a changé, regarde à nouveau.' }, 409);
    const r = await db.prepare(`UPDATE market SET q = q - ? WHERE id = ? AND q >= ?`).bind(q, l.id, q).run();
    if (r.meta && r.meta.changes === 0) return json({ error: 'Quelqu’un a été plus rapide. Réessaie.' }, 409);
    await db.prepare(`DELETE FROM market WHERE q <= 0`).run();
    const cost = q * l.p;
    await db.prepare(`INSERT INTO mktrades (k, q, p, t) VALUES (?, ?, ?, ?)`).bind(l.k, q, l.p, now).run();
    await db.prepare(`DELETE FROM mktrades WHERE id < (SELECT MAX(id) - 3000 FROM mktrades)`).run();
    const old = await db.prepare(`SELECT sold FROM mkpay WHERE uid = ?`).bind(l.uid).first();
    let sold = []; try { sold = JSON.parse((old && old.sold) || '[]'); } catch (e) {}
    const buyer = await db.prepare(`SELECT name FROM players WHERE uid = ?`).bind(user.id).first();
    sold.push({ k: l.k, q, p: l.p, by: (buyer && buyer.name) || 'Un joueur', uid: user.id }); sold = sold.slice(-30);
    await db.prepare(`INSERT INTO mkpay (uid, amt, sold) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET amt = amt + excluded.amt, sold = excluded.sold`).bind(l.uid, cost, JSON.stringify(sold)).run();
    return json({ ok: true, k: l.k, q, cost });
  }
  if (path === '/api/market/cancel' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const l = await db.prepare(`SELECT * FROM market WHERE id = ? AND uid = ?`).bind(b.id | 0, user.id).first();
    if (!l) return json({ error: 'Offre introuvable.' }, 404);
    await db.prepare(`DELETE FROM market WHERE id = ?`).bind(l.id).run();
    return json({ ok: true, k: l.k, q: l.q });
  }
  if (path === '/api/battle/help' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const owner = String(b.owner || ''), bid = b.bid | 0, side = b.side === 'att' ? 'att' : 'def', sN = Math.max(1, Math.min(1000000, b.s | 0));
    if (!owner || owner === user.id) return json({ error: 'Bataille invalide.' }, 400);
    const row = await db.prepare(`SELECT data FROM sbattles WHERE uid = ? AND until > ?`).bind(owner, now).first();
    let x = null; try { x = row ? JSON.parse(row.data).find(q => (q.id | 0) === bid && q.r1 > now) : null; } catch (e) {}
    if (!x) return json({ error: 'La bataille est terminée.' }, 404);
    await db.prepare(`INSERT INTO bhelp (owner, bid, z, side, uid, s, t) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(owner, bid, x.z | 0, side, user.id, sN, now).run();
    return json({ ok: true });
  }
  if (path === '/api/spy' && req.method === 'GET') {
    const z = Number(url.searchParams.get('z')) | 0;
    const r = await db.prepare(`SELECT z, uid, g, bld FROM zones WHERE z = ?`).bind(z).first();
    if (!r) return json({ z, uid: null, g: 0, bld: {} });
    let bld = {}; try { bld = JSON.parse(r.bld || '{}') || {}; } catch (e) {}
    return json({ z, uid: r.uid, g: r.g | 0, bld });
  }
  if (path === '/api/dm' && req.method === 'GET') {
    const after = Number(url.searchParams.get('after') || 0);
    const rows = (await db.prepare(`SELECT id, a, b, txt, t FROM dms WHERE (a = ? OR b = ?) AND id > ? ORDER BY id DESC LIMIT 300`).bind(user.id, user.id, after).all()).results || [];
    return json({ msgs: rows.reverse() });
  }
  if (path === '/api/dm' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const to = String(b.to || '');
    let txt = String(b.txt || '').trim().slice(0, 300);
    if (!txt) return json({ error: 'Message vide' }, 400);
    if (!to || to === user.id) return json({ error: 'Destinataire invalide.' }, 400);
    const dest = await db.prepare(`SELECT uid FROM players WHERE uid = ?`).bind(to).first();
    if (!dest) return json({ error: 'Ce joueur n’existe pas.' }, 404);
    { const f = filterText(txt); if (f.bad) { await autoLog(db, user.id, 'dm', txt, now); if (f.bad >= 3) return json({ error: 'Message bloqué : langage interdit.' }, 400); txt = f.clean; } }
    const last = await db.prepare(`SELECT t FROM dms WHERE a = ? ORDER BY id DESC LIMIT 1`).bind(user.id).first();
    if (last && now - last.t < 1000) return json({ error: 'Doucement : un message par seconde.' }, 429);
    const r = await db.prepare(`INSERT INTO dms (a, b, txt, t) VALUES (?, ?, ?, ?)`).bind(user.id, to, txt, now).run();
    await db.prepare(`DELETE FROM dms WHERE t < ?`).bind(now - 30 * 86400000).run();
    await later((async () => {
      const L = (await db.prepare(`SELECT ep, p256dh, auth FROM pushsubs WHERE uid = ?`).bind(to).all()).results || []; if (!L.length) return;
      const me = await db.prepare(`SELECT name FROM players WHERE uid = ?`).bind(user.id).first();
      await pushTo(db, L, { title: (me && me.name) || 'Joueur', body: txt.slice(0, 160), tag: 'dm:' + user.id, go: 'dm:' + user.id }, pushSend);
    })());
    return json({ ok: true, id: r.meta && r.meta.last_row_id });
  }

  if (path === '/api/media' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const kind = b.kind === 'flag' ? 'flag' : 'avatar';
    const data = String(b.data || '');
    if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(data) || data.length > MAX_IMG) return json({ error: 'Image invalide ou trop lourde.' }, 400);
    await db.prepare(`UPDATE media SET status = 'replaced' WHERE uid = ? AND kind = ? AND status = 'pending'`).bind(user.id, kind).run();
    await db.prepare(`INSERT INTO media (uid, kind, data, status, t) VALUES (?, ?, ?, 'pending', ?)`).bind(user.id, kind, data, now).run();
    return json({ ok: true, status: 'pending' });
  }
  if (path === '/api/media/mine' && req.method === 'GET') {
    const rows = (await db.prepare(`SELECT kind, status, t FROM media WHERE uid = ? AND status IN ('pending','approved','rejected') ORDER BY id DESC LIMIT 6`).bind(user.id).all()).results || [];
    return json({ items: rows });
  }

  if (path.startsWith('/api/mod')) {
    if (!isMod) return json({ error: 'Réservé à la modération.' }, 403);
    if (path === '/api/mod' && req.method === 'GET') {
      const pend = (await db.prepare(`SELECT m.id, m.uid, m.kind, m.data, m.t, p.name, p.fac FROM media m LEFT JOIN players p ON p.uid = m.uid WHERE m.status = 'pending' ORDER BY m.id ASC LIMIT 50`).all()).results || [];
      const day = 86400000;
      const one = async (sql, ...a) => ((await db.prepare(sql).bind(...a).first()) || { n: 0 }).n;
      const stats = {
        total: await one(`SELECT COUNT(*) n FROM users`),
        banned: await one(`SELECT COUNT(*) n FROM users WHERE banned = 1`),
        online: await one(`SELECT COUNT(*) n FROM players WHERE seen > ?`, now - 5 * 60000),
        today: await one(`SELECT COUNT(*) n FROM players WHERE seen > ?`, now - day),
        new24: await one(`SELECT COUNT(*) n FROM users WHERE created > ?`, now - day),
        new7: await one(`SELECT COUNT(*) n FROM users WHERE created > ?`, now - 7 * day),
        zones: await one(`SELECT COUNT(*) n FROM zones`),
        msgs24: await one(`SELECT COUNT(*) n FROM chat WHERE t > ?`, now - day),
      };
      const recent = (await db.prepare(`SELECT u.id uid, u.name gname, p.name, p.eco, u.email, u.created, u.banned, u.ban_reason, p.seen, p.lvl, p.fac, (SELECT COUNT(*) FROM zones z WHERE z.uid = u.id) zones, (SELECT COUNT(DISTINCT b.user_id) FROM user_ips a JOIN user_ips b ON a.ip = b.ip WHERE a.user_id = u.id AND b.user_id != u.id) shared, (SELECT COUNT(*) FROM chat c WHERE c.uid = u.id) msgs FROM users u LEFT JOIN players p ON p.uid = u.id ORDER BY COALESCE(p.seen, u.created) DESC LIMIT 300`).all()).results || [];
      const mods = isAdmin ? ((await db.prepare(`SELECT email, added FROM mods ORDER BY added`).all()).results || []) : null;
      const lastChat = (await db.prepare(`SELECT id, uid, name, txt, t FROM chat ORDER BY id DESC LIMIT 30`).all()).results || [];
      const autolog = (await db.prepare(`SELECT m.id, m.kind, m.txt, m.t, p.name FROM modlog m LEFT JOIN players p ON p.uid = m.uid ORDER BY m.id DESC LIMIT 30`).all()).results || [];
      const lastArts = (await db.prepare(`SELECT a.id, a.title, a.body, a.t, a.img IS NOT NULL hasimg, p.name FROM articles a LEFT JOIN players p ON p.uid = a.uid ORDER BY a.id DESC LIMIT 25`).all()).results || [];
      const reps = (await db.prepare(`SELECT c.id, c.uid, c.name, c.txt, c.t, COUNT(*) n FROM chatrep r JOIN chat c ON c.id = r.id GROUP BY c.id ORDER BY n DESC, c.id DESC LIMIT 60`).all()).results || [];
      return json({ reps, role: isAdmin ? 'admin' : 'mod', pending: pend, stats, recent: recent.map(r => ({ ...r, eco: isAdmin && r.eco ? JSON.parse(r.eco) : null, email: isAdmin ? r.email : undefined, gname: isAdmin ? r.gname : undefined, admin: ADMIN_EMAILS.includes(String(r.email || '').toLowerCase()) })), mods, chat: lastChat, arts: lastArts, autolog });
    }
    if (path === '/api/mod/decide' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const m = await db.prepare(`SELECT * FROM media WHERE id = ? AND status = 'pending'`).bind(b.id | 0).first();
      if (!m) return json({ error: 'Déjà traité.' }, 404);
      if (b.ok) {
        await db.prepare(`UPDATE media SET status = 'approved', by = ? WHERE id = ?`).bind(user.email, m.id).run();
        if (String(m.kind).startsWith('art:')) await db.prepare(`UPDATE articles SET imgok = 1 WHERE id = ?`).bind(+String(m.kind).slice(4)).run();
        else await db.prepare(`UPDATE players SET ${m.kind === 'flag' ? 'flag' : 'img'} = ? WHERE uid = ?`).bind(m.data, m.uid).run();
        await bump();
      } else {
        await db.prepare(`UPDATE media SET status = 'rejected', by = ? WHERE id = ?`).bind(user.email, m.id).run();
      }
      return json({ ok: true });
    }

    if (path === '/api/mod/history' && req.method === 'GET') {
      if (!isAdmin) return json({ error: 'Réservé à l’administrateur.' }, 403);
      const zones = (await db.prepare(`SELECT z, uid, g, t FROM zones ORDER BY t`).all()).results || [];
      const players = (await db.prepare(`SELECT p.uid, p.name, p.fac, p.color, p.home, p.lvl, p.joined, p.seen, u.created FROM players p LEFT JOIN users u ON u.id = p.uid`).all()).results || [];
      const events = (await db.prepare(`SELECT * FROM events ORDER BY id`).all()).results || [];
      const arts = (await db.prepare(`SELECT a.title, a.t, p.name FROM articles a LEFT JOIN players p ON p.uid = a.uid ORDER BY a.id`).all()).results || [];
      const al = (await db.prepare(`SELECT * FROM alliances`).all()).results || [];
      const sk = (await db.prepare(`SELECT z, nuke, by, target, t FROM strikes ORDER BY id`).all()).results || [];
      const chat = (await db.prepare(`SELECT name, txt, t FROM chat ORDER BY id`).all()).results || [];
      const members = (await db.prepare(`SELECT * FROM members`).all()).results || [];
      return json({ now, zones, players, events, arts, alliances: al, strikes: sk, chat, members });
    }
    if (path === '/api/mod/rename' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const uid = String(b.uid || '');
      const pl = await db.prepare(`SELECT name, fac FROM players WHERE uid = ?`).bind(uid).first();
      if (!pl) return json({ error: 'Joueur introuvable.' }, 404);
      const name = b.name != null ? String(b.name).trim().slice(0, 24) : null, fac = b.fac != null ? String(b.fac).trim().slice(0, 40) : null;
      if (name === '' || (fac === '' && pl.fac)) return json({ error: 'Nom vide.' }, 400);
      const cur = await db.prepare(`SELECT name, fac FROM forced WHERE uid = ?`).bind(uid).first();
      await db.prepare(`INSERT INTO forced (uid, name, fac) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET name = excluded.name, fac = excluded.fac`).bind(uid, name ?? (cur && cur.name) ?? null, fac ?? (cur && cur.fac) ?? null).run();
      if (name) await db.prepare(`UPDATE players SET name = ? WHERE uid = ?`).bind(name, uid).run();
      if (fac) await db.prepare(`UPDATE players SET fac = ? WHERE uid = ?`).bind(fac, uid).run();
      await bump();
      return json({ ok: true });
    }
    if (path === '/api/mod/ban' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const uid = String(b.uid || '');
      const u = await db.prepare(`SELECT email FROM users WHERE id = ?`).bind(uid).first();
      if (!u) return json({ error: 'Joueur introuvable.' }, 404);
      if (ADMIN_EMAILS.includes(String(u.email || '').toLowerCase())) return json({ error: 'Impossible de bannir l’administrateur.' }, 400);
      if (!isAdmin && (await db.prepare(`SELECT 1 FROM mods WHERE email = ?`).bind(String(u.email || '').toLowerCase()).first())) return json({ error: 'Seul l’administrateur peut bannir un modérateur.' }, 403);
      if (b.on) {
        const reason = String(b.reason || 'Banni par la modération.').slice(0, 200);
        await db.batch([
          db.prepare(`UPDATE users SET banned = 1, ban_reason = ?, ban_at = ? WHERE id = ?`).bind(reason, now, uid),
          db.prepare(`DELETE FROM zones WHERE uid = ?`).bind(uid),
          db.prepare(`DELETE FROM moves WHERE uid = ?`).bind(uid),
          db.prepare(`DELETE FROM sbattles WHERE uid = ?`).bind(uid),
          db.prepare(`DELETE FROM members WHERE uid = ? OR chief = ?`).bind(uid, uid),
          db.prepare(`DELETE FROM alliances WHERE a = ? OR b = ?`).bind(uid, uid),
          db.prepare(`UPDATE players SET fac = '', home = NULL WHERE uid = ?`).bind(uid),
        ]);
        if (b.wipe) await db.prepare(`DELETE FROM chat WHERE uid = ?`).bind(uid).run();
      } else {
        await db.prepare(`UPDATE users SET banned = 0, ban_reason = NULL, ban_at = NULL WHERE id = ?`).bind(uid).run();
      }
      await bump();
      return json({ ok: true });
    }
    if (path === '/api/mod/repok' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      await db.prepare(`DELETE FROM chatrep WHERE id = ?`).bind(b.id | 0).run();
      return json({ ok: true });
    }
    if (path === '/api/mod/chatdel' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      await db.prepare(`DELETE FROM chat WHERE id = ?`).bind(b.id | 0).run();
      await db.prepare(`DELETE FROM chatrep WHERE id = ?`).bind(b.id | 0).run();
      try { await db.prepare(`INSERT OR REPLACE INTO chatdel (id, t) VALUES (?, ?)`).bind(b.id | 0, now).run(); await db.prepare(`DELETE FROM chatdel WHERE t < ?`).bind(now - 86400000).run(); } catch (e) {}
      return json({ ok: true });
    }
    if (path === '/api/mod/mods' && req.method === 'POST') {
      if (!isAdmin) return json({ error: 'Réservé à l’administrateur.' }, 403);
      const b = await req.json().catch(() => ({}));
      const email = String(b.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Adresse invalide.' }, 400);
      if (b.add) await db.prepare(`INSERT OR IGNORE INTO mods (email, added) VALUES (?, ?)`).bind(email, now).run();
      else await db.prepare(`DELETE FROM mods WHERE email = ?`).bind(email).run();
      return json({ ok: true });
    }
  }

  return json({ error: 'Introuvable' }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await handleApi(req, env, url, { wait: p => ctx.waitUntil(p) }); }
      catch (e) { return json({ error: 'Erreur du serveur. Réessaie dans un instant.' }, 500); }
    }
    return env.ASSETS.fetch(req);
  }
};
export { handleApi, verifyGoogle, checkIp, ensureSchema };
