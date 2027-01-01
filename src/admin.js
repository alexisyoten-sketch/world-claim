// Outils de l'admin : courbes d'activité, base des joueurs, et signalement des biographies.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const HOUR = 3600000, DAY = 24 * HOUR;
let ready = null;
function tables(db) {
  if (!ready) ready = (async () => {
    await db.prepare('CREATE TABLE IF NOT EXISTS pact (h INTEGER, uid TEXT, PRIMARY KEY (h, uid))').run();       // joueur présent pendant cette heure
    await db.prepare('CREATE TABLE IF NOT EXISTS pday (d INTEGER, k TEXT, p INTEGER, n INTEGER, PRIMARY KEY (d, k))').run(); // bilan de chaque jour
    await db.prepare('CREATE TABLE IF NOT EXISTS pbrep (uid TEXT, by TEXT, why TEXT, t INTEGER, PRIMARY KEY (uid, by))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pbios (uid TEXT PRIMARY KEY, bio TEXT, t INTEGER)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}
const all = async q => (await q.all()).results || [];

// chaque chose mesurée : [table, colonne du joueur, colonne de la date]
const SRC = {
  act: [['pact', 'uid', 'h*3600000'], ['chat', 'uid', 't'], ['dms', 'a', 't'], ['events', 'uid', 't'], ['articles', 'uid', 't'], ['acoms', 'uid', 't'], ['bdone', 'uid', 't'], ['sessions', 'user_id', 'created'], ['noel', 'uid', 't'], ['user_ips', 'user_id', 'first'], ['user_ips', 'user_id', 'last']],
  neuf: [['users', 'id', 'created']],
  chat: [['chat', 'uid', 't']],
  dm: [['dms', 'a', 't']],
  guerre: [['bdone', 'uid', 't'], ['bhelp', 'uid', 't'], ['wardecl', '"by"', 't'], ['strikes', '"by"', 't']],
  eco: [['market', 'uid', 't'], ['swaps', 'a', 't'], ['psale', 'uid', 't'], ['poffer', 'uid', 't']],
  presse: [['articles', 'uid', 't'], ['acoms', 'uid', 't']],
  pol: [['members', 'uid', 't'], ['parties', 'founder', 't'], ['cands', 'uid', 't0']],
};
const offset = () => { try { const m = /GMT([+-])(\d+):?(\d*)/.exec(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' }).format(new Date())); return (m[1] === '-' ? -1 : 1) * (m[2] * HOUR + (m[3] || 0) * 60000); } catch (e) { return HOUR; } };
async function measure(db, B, from) { // B : taille d'une case (heure ou jour)
  const have = new Set((await all(db.prepare("SELECT name FROM sqlite_master WHERE type='table'"))).map(x => x.name)), off = offset(), out = {};
  for (const k in SRC) {
    const S = SRC[k].filter(s => have.has(s[0])); out[k] = [];
    if (S.length) out[k] = await all(db.prepare(`SELECT CAST((t+${off})/${B} AS INTEGER) b, COUNT(DISTINCT u) p, COUNT(*) n FROM (${S.map(([t, u, c]) => `SELECT ${u} u, ${c} t FROM ${t} WHERE ${c}>=${Math.floor(from)}`).join(' UNION ALL ')}) WHERE u IS NOT NULL GROUP BY b`));
  }
  return out;
}
// certains messages sont effacés avec le temps : on garde le plus haut chiffre vu pour chaque jour
async function roll(db, days) {
  const M = await measure(db, DAY, Math.floor((Date.now() + offset()) / DAY - days) * DAY - offset());
  for (const k in M) for (const x of M[k]) await db.prepare('INSERT INTO pday (d,k,p,n) VALUES (?1,?2,?3,?4) ON CONFLICT(d,k) DO UPDATE SET p=MAX(p,?3), n=MAX(n,?4)').bind(x.b, k, x.p, x.n).run();
}
const seen = new Map(); let rollT = 0;
export async function touch(db, uid) {
  try {
    const h = Math.floor(Date.now() / HOUR); if (seen.get(uid) === h) return; if (seen.size > 5000) seen.clear();
    await tables(db); await db.prepare('INSERT OR IGNORE INTO pact (h,uid) VALUES (?,?)').bind(h, uid).run(); seen.set(uid, h);
    if (Date.now() - rollT > 3 * HOUR) { rollT = Date.now(); await roll(db, 1); await db.prepare('DELETE FROM pact WHERE h<?').bind(h - 24 * 100).run(); }
  } catch (e) {}
}

// le rôle vient du serveur principal : seul l'admin voit les chiffres et la base
async function role(req, core) {
  const h = new Headers(); for (const k of ['authorization', 'cookie', 'cf-connecting-ip', 'user-agent']) { const v = req.headers.get(k); if (v) h.set(k, v); }
  const r = await core(new Request(new URL('/api/mod', req.url), { headers: h })); if (!r.ok) return null; return r.json().catch(() => null);
}

export async function adminGet(req, env, core, p, url) {
  const db = env.DB; await tables(db); const d = await role(req, core); if (!d) return json({ error: 'Réservé à la modération.' }, 403);
  if (p === '/api/x/bioreps') {
    const L = await all(db.prepare("SELECT r.uid, COUNT(*) n, MAX(r.t) t, GROUP_CONCAT(r.why, '|') why, b.bio, p.name, p.fac FROM pbrep r JOIN pbios b ON b.uid=r.uid LEFT JOIN players p ON p.uid=r.uid WHERE b.bio<>'' GROUP BY r.uid ORDER BY n DESC, t DESC LIMIT 200"));
    return json({ list: L.map(x => ({ ...x, why: [...new Set(String(x.why || '').split('|').filter(Boolean))] })) });
  }
  if (d.role !== 'admin') return json({ error: 'Réservé à l’admin.' }, 403);
  const now = Date.now();
  if (p === '/api/x/pstats') {
    const r = url.searchParams.get('r'), hr = r === '24h', N = hr ? 24 : r === '30' ? 30 : r === '90' ? 90 : 7, B = hr ? HOUR : DAY, off = offset(), last = Math.floor((now + off) / B), first = last - 2 * N + 1;
    if (!hr) await roll(db, 2 * N);
    const M = hr ? await measure(db, B, first * B - off) : {}, S = {};
    if (!hr) for (const x of await all(db.prepare('SELECT d b, k, p, n FROM pday WHERE d>=?').bind(first))) (M[x.k] = M[x.k] || []).push(x);
    for (const k in SRC) { const p = Array(2 * N).fill(0), n = Array(2 * N).fill(0); for (const x of M[k] || []) { const i = x.b - first; if (i >= 0 && i < 2 * N) { p[i] = x.p; n[i] = x.n; } } S[k] = { p, n }; }
    const f = await db.prepare('SELECT MIN(h) h FROM pact').first(), c = await db.prepare('SELECT MIN(created) t FROM users').first();
    return json({ N, B, t: Array.from({ length: 2 * N }, (_, i) => (first + i) * B - off), S, exact: f && f.h ? f.h * HOUR : now, born: c && c.t || now });
  }
  if (p === '/api/x/pdb') {
    const cnt = async (sql) => Object.fromEntries((await all(db.prepare(sql)).catch(() => [])).map(x => [x.u, x.c]));
    const [Zn, Msg, Art, Rep, Bio, Ref, Act] = await Promise.all([cnt('SELECT uid u, COUNT(*) c FROM zones GROUP BY uid'), cnt('SELECT uid u, COUNT(*) c FROM chat GROUP BY uid'), cnt('SELECT uid u, COUNT(*) c FROM articles GROUP BY uid'), cnt('SELECT uid u, COUNT(*) c FROM pbrep GROUP BY uid'), cnt('SELECT uid u, bio c FROM pbios'), cnt('SELECT parrain u, COUNT(*) c FROM referrals GROUP BY parrain'), cnt('SELECT uid u, COUNT(DISTINCT h/24) c FROM pact GROUP BY uid')]);
    const L = await all(db.prepare('SELECT u.id uid, u.email, u.created, u.banned, u.ban_reason, p.name, p.fac, p.lvl, p.home, p.seen, p.eco, m.chief, m.st, c.fac cfac, g.pts FROM users u LEFT JOIN players p ON p.uid=u.id LEFT JOIN members m ON m.uid=u.id LEFT JOIN players c ON c.uid=m.chief LEFT JOIN pgrade g ON g.uid=u.id ORDER BY u.created DESC LIMIT 5000'));
    return json({ list: L.map(x => { let e = {}; try { e = JSON.parse(x.eco || '{}') || {}; } catch (_) {} return { uid: x.uid, email: x.email, name: x.name, fac: x.fac, cfac: x.st === 'cit' ? x.cfac : null, chief: !!x.fac && !x.chief, lvl: x.lvl || 0, home: x.home, seen: x.seen || 0, created: x.created, banned: x.banned ? 1 : 0, why: x.ban_reason, money: Math.round(e.money || 0), gold: Math.round(e.gold || 0), sol: Math.round((e.sol || 0) + (e.gar || 0)), zones: Zn[x.uid] || 0, msgs: Msg[x.uid] || 0, arts: Art[x.uid] || 0, reps: Rep[x.uid] || 0, bio: Bio[x.uid] || '', ref: Ref[x.uid] || 0, days: Act[x.uid] || 0, pts: x.pts || 0 }; }) });
  }
  return json({ error: 'Introuvable' }, 404);
}

export const BIOWHY = ['Insultes', 'Contenu choquant', 'Publicité', 'Infos personnelles', 'Autre'];
export async function bioReport(db, me, p, b) {
  await tables(db); const uid = String(b.uid || ''), now = Date.now();
  if (p === '/api/x/biorepok') { if (!me.mod) return json({ error: 'Réservé à la modération.' }, 403); await db.prepare('DELETE FROM pbrep WHERE uid=?').bind(uid).run(); return json({ ok: true }); }
  if (uid === me.uid) return json({ error: 'C’est ta propre biographie.' }, 400);
  if (!BIOWHY.includes(b.why)) return json({ error: 'Choisis une raison.' }, 400);
  const x = await db.prepare('SELECT bio FROM pbios WHERE uid=?').bind(uid).first(); if (!x || !x.bio) return json({ error: 'Cette biographie est vide.' }, 404);
  if ((await db.prepare('SELECT COUNT(*) c FROM pbrep WHERE "by"=? AND t>?').bind(me.uid, now - DAY).first()).c >= 20) return json({ error: 'Trop de signalements aujourd’hui.' }, 429);
  const w = await db.prepare('INSERT OR IGNORE INTO pbrep (uid,"by",why,t) VALUES (?,?,?,?)').bind(uid, me.uid, b.why, now).run();
  return w.meta && w.meta.changes ? json({ ok: true }) : json({ error: 'Tu as déjà signalé cette biographie.' }, 409);
}
