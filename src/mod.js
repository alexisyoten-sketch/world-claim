// Modération du chat : joueurs rendus muets pour un temps, anti-spam, et sanction automatique des insultes répétées.
// Les insultes elles-mêmes sont masquées par le serveur principal ; ici on compte les abus.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const MUTES = [10, 60, 1440, 10080]; // minutes : 10 min, 1 h, 24 h, 7 jours
let ready = null;
function tables(db) {
  if (!ready) ready = (async () => {
    await db.prepare('CREATE TABLE IF NOT EXISTS pmute (uid TEXT PRIMARY KEY, until INTEGER, why TEXT, by TEXT, t INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pstrike (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, k TEXT, t INTEGER)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS pstrike_u ON pstrike (uid, t)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}
const left = ms => { const m = Math.ceil(ms / MINUTE); return m < 60 ? m + ' min' : m < 1440 ? Math.ceil(m / 60) + ' h' : Math.ceil(m / 1440) + ' jours'; };
const muteOf = (db, uid) => db.prepare('SELECT until, why FROM pmute WHERE uid=? AND until>?').bind(uid, Date.now()).first();
const setMute = (db, uid, min, why, by) => db.prepare('INSERT INTO pmute (uid,until,why,by,t) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(uid) DO UPDATE SET until=?2, why=?3, by=?4, t=?5').bind(uid, Date.now() + min * MINUTE, why, by, Date.now()).run();
const muted = m => json({ error: `Tu ne peux pas écrire dans le chat pendant encore ${left(m.until - Date.now())} (${m.why}).`, mute: { left: m.until - Date.now(), why: m.why } }, 403);

const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const LINK = /(?:https?:\/\/|www\.)\S+|\b(?:discord(?:app)?\.(?:gg|com)|t\.me|wa\.me|bit\.ly)\/\S+|\b[a-z0-9-]{2,}\.(?:com|fr|net|org|io|gg|xyz|ru|shop|site|online|app|me|tv|ly|co|info|link|store|club|top|biz)\b(?:\/\S*)?/gi;
const OURS = /^(?:https?:\/\/)?(?:www\.)?(?:world-claim\.app(?:[\/?#]|$)|discord\.gg\/FWGPmQspaW$)/i;
const HATE = /\b(?:kys|kill yourself|(?:va|allez) (?:te|vous) (?:pendre|tuer|suicider)|va crever|creve sale)\b/;
const MILD = new Set(['con', 'conne', 'cons', 'merde', 'merdes', 'putain', 'ptn', 'tg', 'fuck', 'shit', 'chier', 'chiant', 'bordel', 'cul', 'mdr']);
// tout en majuscules → minuscules ; « aaaaaaa » → « aaa »
export function calm(t) {
  t = t.replace(/(\p{L}|[!?.])\1{4,}/gu, '$1$1$1'); const L = t.match(/\p{L}/gu) || [], up = L.filter(c => c !== c.toLowerCase()).length;
  if (L.length >= 12 && up / L.length > .7) { t = t.toLowerCase(); t = t.replace(/\p{L}/u, c => c.toUpperCase()); }
  return t;
}
// accents empilés, caractères invisibles et sens d'écriture inversé : ils cassent l'affichage du chat
export const clean = t => t.replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/[\u0000-\u001f\u007f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g, ' ');
export const badLink = t => (t.match(LINK) || []).some(x => !OURS.test(x));

// une faute de plus : à la 3e en une heure, muet 10 min, puis 1 h, puis 24 h si ça recommence dans la semaine
async function strike(db, uid, k) {
  const now = Date.now(); await db.prepare('INSERT INTO pstrike (uid,k,t) VALUES (?,?,?)').bind(uid, k, now).run();
  await db.prepare('DELETE FROM pstrike WHERE t<?').bind(now - 7 * DAY).run();
  const n = (await db.prepare("SELECT COUNT(*) c FROM pstrike WHERE uid=? AND k<>'auto' AND t>? AND t>IFNULL((SELECT MAX(t) FROM pstrike WHERE uid=? AND k='auto'),0)").bind(uid, now - HOUR, uid).first()).c;
  if (n < 3) return null;
  const a = (await db.prepare("SELECT COUNT(*) c FROM pstrike WHERE uid=? AND k='auto'").bind(uid).first()).c;
  await db.prepare("INSERT INTO pstrike (uid,k,t) VALUES (?,'auto',?)").bind(uid, now + 1).run();
  const why = k === 'insulte' ? 'insultes répétées' : k === 'lien' ? 'publicité' : 'spam'; await setMute(db, uid, MUTES[Math.min(a, 2)], why, 'auto');
  return muteOf(db, uid);
}

// groupes privés : mêmes règles de respect que le chat (muet, menaces, messages trop rapides)
export async function groupCheck(db, me, txt, recent) {
  await tables(db); const m = await muteOf(db, me.uid); if (m) return { error: muted(m) }; if (me.mod) return {};
  const no = async (k, e) => { const x = await strike(db, me.uid, k); return { error: x ? muted(x) : json({ error: e }, 400) }; };
  if (HATE.test(norm(txt))) return no('insulte', 'Message refusé : reste correct avec les autres.');
  return recent >= 4 ? no('spam', 'Tu écris trop vite. Attends un peu.') : {};
}

export async function chatPost(req, env, core, who) {
  const raw = await req.text(); let b = null; try { b = JSON.parse(raw); } catch (e) {}
  const pass = body => { const h = new Headers(req.headers); h.delete('content-length'); return core(new Request(req.url, { method: 'POST', headers: h, body })); };
  if (!b || typeof b.txt !== 'string') return pass(raw);
  let me = null; try { me = await who(req, core); } catch (e) {} if (!me) return pass(raw);
  const db = env.DB; let txt = b.txt = clean(b.txt);
  try {
    await tables(db); const m = await muteOf(db, me.uid); if (m) return muted(m);
    if (!me.mod) {
      txt = calm(txt.trim()); const n = norm(txt), world = b.ch !== 'fac' && b.ch !== 'par', now = Date.now();
      const no = async (k, e) => { const x = await strike(db, me.uid, k); return x ? muted(x) : json({ error: e }, 400); };
      if (HATE.test(n)) return no('insulte', 'Message refusé : reste correct avec les autres.');
      if (world && badLink(txt)) return no('lien', 'Les liens sont interdits dans le chat mondial.');
      const last = (await db.prepare('SELECT txt, t FROM chat WHERE uid=? AND t>? ORDER BY id DESC LIMIT 8').bind(me.uid, now - 2 * MINUTE).all()).results || [];
      if (last.filter(x => x.t > now - 10000).length >= 4) return no('spam', 'Tu écris trop vite. Attends un peu.');
      if (world && last.filter(x => norm(x.txt) === n).length >= 2) return no('spam', 'Tu as déjà envoyé ce message.');
    }
  } catch (e) { txt = b.txt; } // en cas de souci, le chat marche comme avant
  const r = await pass(JSON.stringify({ ...b, txt })); if (!r.ok || me.mod) return r;
  try { // insulte masquée par le serveur : on la compte, sauf les petits gros mots
    const s = await db.prepare('SELECT txt FROM chat WHERE uid=? ORDER BY id DESC LIMIT 1').bind(me.uid).first();
    if (s && s.txt.includes('***') || s && /\p{L}\*{2,}/u.test(s.txt)) {
      const A = txt.trim().split(/\s+/), B = s.txt.trim().split(/\s+/), hard = A.length !== B.length || A.some((w, i) => w !== B[i] && B[i].includes('**') && !MILD.has(norm(w)));
      if (hard && !txt.includes('**')) await strike(db, me.uid, 'insulte');
    }
  } catch (e) {}
  return r;
}

export async function muteGet(env, me) {
  await tables(env.DB); const now = Date.now(), m = await muteOf(env.DB, me.uid), o = { me: m ? { left: m.until - now, why: m.why } : null };
  if (me.mod) o.list = ((await env.DB.prepare('SELECT uid, until, why, by, t FROM pmute WHERE until>? ORDER BY t DESC LIMIT 200').bind(now).all()).results || []).map(x => ({ uid: x.uid, left: x.until - now, why: x.why, by: x.by }));
  return json(o);
}
// body : { uid, min, why, wipe } ; min = 0 rend la parole
export async function mutePost(req, env, core, me, b) {
  if (!me.mod) return json({ error: 'Réservé à la modération.' }, 403);
  await tables(env.DB); const db = env.DB, uid = String(b.uid || ''), min = Number(b.min), why = String(b.why || '').trim().slice(0, 60) || 'non-respect des règles';
  if (min === 0) { await db.prepare('DELETE FROM pmute WHERE uid=?').bind(uid).run(); return json({ ok: true }); }
  if (!Number.isInteger(min) || min < 1 || min > 43200) return json({ error: 'Choisis une durée entre 1 minute et 30 jours.' }, 400);
  if (uid === me.uid) return json({ error: 'Tu ne peux pas te rendre muet toi-même.' }, 400);
  if (!await db.prepare('SELECT id FROM users WHERE id=?').bind(uid).first()) return json({ error: 'Joueur introuvable.' }, 404);
  const h = new Headers(); for (const k of ['authorization', 'cookie', 'cf-connecting-ip', 'user-agent']) { const v = req.headers.get(k); if (v) h.set(k, v); }
  const r = await core(new Request(new URL('/api/mod', req.url), { headers: h })), d = r.ok ? await r.json().catch(() => null) : null; if (!d) return json({ error: 'Réservé à la modération.' }, 403);
  const x = (d.recent || []).find(u => String(u.uid) === uid); if (x && x.admin) return json({ error: 'Impossible sur un administrateur.' }, 403);
  if (d.role !== 'admin' && await db.prepare('SELECT m.email FROM mods m JOIN users u ON LOWER(u.email)=LOWER(m.email) WHERE u.id=?').bind(uid).first()) return json({ error: 'Seul l’admin peut rendre muet un modérateur.' }, 403);
  await setMute(db, uid, min, why, me.uid); let n = 0;
  if (b.wipe) { // ses messages de la dernière heure, supprimés comme à la main pour disparaître chez tout le monde
    h.set('content-type', 'application/json');
    for (const c of (await db.prepare("SELECT id FROM chat WHERE uid=? AND ch='monde' AND t>? ORDER BY id DESC LIMIT 25").bind(uid, Date.now() - HOUR).all()).results || []) if ((await core(new Request(new URL('/api/mod/chatdel', req.url), { method: 'POST', headers: h, body: JSON.stringify({ id: c.id }) }))).ok) n++;
  }
  return json({ ok: true, wiped: n });
}

// remise à zéro du chat mondial : les messages d'avant le repère ne sont plus montrés, mais restent dans la base
let CUT = null;
const lastId = db => db.prepare("SELECT IFNULL(MAX(id),0) i FROM chat").first();
async function cut(db) {
  if (CUT && Date.now() - CUT.t < 15000) return CUT.i;
  await db.prepare('CREATE TABLE IF NOT EXISTS pchat0 (k INTEGER PRIMARY KEY, i INTEGER, t INTEGER)').run();
  let x = await db.prepare('SELECT i FROM pchat0 WHERE k=1').first();
  if (!x) { await db.prepare('INSERT OR IGNORE INTO pchat0 (k,i,t) VALUES (1,?,?)').bind((await lastId(db)).i, Date.now()).run(); x = await db.prepare('SELECT i FROM pchat0 WHERE k=1').first(); }
  CUT = { i: x.i, t: Date.now() }; return x.i;
}
export async function chatGet(req, env, core) {
  const r = await core(req); if (!r.ok) return r; const copy = r.clone();
  try { const d = await r.json(), c = await cut(env.DB); d.msgs = (d.msgs || []).filter(m => m.ch === 'fac' || m.ch === 'par' || m.id > c); d.cut = c; return json(d); } catch (e) { return copy; }
}
export async function chatReset(req, env, core, me) {
  if (!me.mod) return json({ error: 'Réservé à l’admin.' }, 403);
  const h = new Headers(); for (const k of ['authorization', 'cookie', 'cf-connecting-ip', 'user-agent']) { const v = req.headers.get(k); if (v) h.set(k, v); }
  const r = await core(new Request(new URL('/api/mod', req.url), { headers: h })), d = r.ok ? await r.json().catch(() => null) : null; if (!d || d.role !== 'admin') return json({ error: 'Réservé à l’admin.' }, 403);
  await cut(env.DB); const i = (await lastId(env.DB)).i; await env.DB.prepare('UPDATE pchat0 SET i=?, t=? WHERE k=1').bind(i, Date.now()).run(); CUT = { i, t: Date.now() };
  return json({ ok: true });
}
