// Entre joueurs : don et échange de régions, pactes de non-agression, grands titres d'un empire, groupes de discussion privés.
import { all, box, busy, chief, closeSale, did, noSell, tables as terrTables } from './terr.js';
import { calm, clean, groupCheck } from './mod.js';
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const HOUR = 3600000, DAY = 24 * HOUR;
const OFFER = 3 * DAY, GIFTS = 3, OUT = 5; // une offre tient 3 jours, 3 dons par jour, 5 offres à la fois
const LEAVE = DAY, REB = 3 * DAY; // quitter un pacte prend 24 h ; le trahir en démocratie coûte 3 jours de révolte
const TOP = 20; // régions d'un Roi
const GMAX = 20, GOWN = 5, GKEEP = 300; // membres d'un groupe, groupes créés par joueur, messages gardés
export const DIP = ['/api/x/swpnew', '/api/x/swpans', '/api/x/swpback', '/api/x/pactask', '/api/x/pactans', '/api/x/pactend', '/api/x/gov', '/api/x/side', '/api/x/grpnew', '/api/x/grpinv', '/api/x/grpans', '/api/x/grpkick', '/api/x/grpsend'];

let ready = null;
function tables(db) {
  if (!ready) ready = (async () => {
    await terrTables(db);
    // want : région demandée en échange (vide = don). st : 0 en attente, 1 faite, 2 refusée ou annulée
    await db.prepare('CREATE TABLE IF NOT EXISTS pswap (id INTEGER PRIMARY KEY AUTOINCREMENT, z INTEGER, uid TEXT, dst TEXT, want INTEGER, st INTEGER DEFAULT 0, t INTEGER)').run();
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS pswap_z ON pswap (z) WHERE st=0').run();
    // st : 0 proposé (par « by »), 1 en vigueur, 2 fini, 3 trahi (par « by »)
    await db.prepare('CREATE TABLE IF NOT EXISTS ppact (a TEXT, b TEXT, by TEXT, st INTEGER, t INTEGER, fin INTEGER, PRIMARY KEY (a, b))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS preb (uid TEXT PRIMARY KEY, until INTEGER, foe TEXT)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pside (uid TEXT, m INTEGER, z INTEGER, s TEXT, t INTEGER, PRIMARY KEY (uid, m))').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pgrp (id INTEGER PRIMARY KEY AUTOINCREMENT, own TEXT, n TEXT, t INTEGER)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pgrpm (gid INTEGER, uid TEXT, st INTEGER, t INTEGER, PRIMARY KEY (gid, uid))').run(); // st : 0 invité, 1 membre
    await db.prepare('CREATE INDEX IF NOT EXISTS pgrpm_u ON pgrpm (uid)').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS pgmsg (id INTEGER PRIMARY KEY AUTOINCREMENT, gid INTEGER, uid TEXT, txt TEXT, t INTEGER)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS pgmsg_g ON pgmsg (gid, id)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}
const pair = (x, y) => x < y ? [x, y] : [y, x];
const pactOf = (db, x, y) => db.prepare('SELECT * FROM ppact WHERE a=? AND b=?').bind(...pair(x, y)).first();
const atWar = (db, x, y) => db.prepare('SELECT id FROM wardecl WHERE ((by=?1 AND target=?2) OR (by=?2 AND target=?1)) AND (opened IS NULL OR until>?3)').bind(x, y, Date.now()).first();

// un pacte tombe dès que l'un des deux déclare la guerre à l'autre ; si c'est une démocratie, son peuple se révolte
let sweepT = 0;
async function sweep(db) {
  const now = Date.now(); if (now - sweepT < 15000) return; sweepT = now;
  await db.prepare('UPDATE ppact SET st=2 WHERE st=1 AND fin IS NOT NULL AND fin<=?').bind(now).run();
  for (const x of await all(db.prepare('SELECT p.a, p.b, w.by, w.target FROM ppact p JOIN wardecl w ON ((w.by=p.a AND w.target=p.b) OR (w.by=p.b AND w.target=p.a)) WHERE p.st=1 AND w.t>=p.t ORDER BY w.t'))) {
    if (!did(await db.prepare('UPDATE ppact SET st=3, by=?, fin=? WHERE a=? AND b=? AND st=1').bind(x.by, now, x.a, x.b).run())) continue;
    const n = await db.prepare('SELECT regime FROM nations WHERE chief=?').bind(x.by).first();
    if (n && n.regime === 'dem') await db.prepare('INSERT INTO preb (uid,until,foe) VALUES (?1,?2,?3) ON CONFLICT(uid) DO UPDATE SET until=?2, foe=?3').bind(x.by, now + REB, x.target).run();
  }
  await db.prepare('UPDATE pswap SET st=2 WHERE st=0 AND (t<? OR NOT EXISTS (SELECT 1 FROM zones z WHERE z.z=pswap.z AND z.uid=pswap.uid) OR (want IS NOT NULL AND NOT EXISTS (SELECT 1 FROM zones z WHERE z.z=pswap.want AND z.uid=pswap.dst)))').bind(now - OFFER).run();
  await db.prepare('DELETE FROM pside WHERE t<?').bind(now - 3 * DAY).run();
}

async function groups(db, me, after) {
  const gs = await all(db.prepare('SELECT g.id, g.own, g.n, m.st, m.t FROM pgrpm m JOIN pgrp g ON g.id=m.gid WHERE m.uid=?').bind(me.uid));
  if (!gs.length) return { groups: [], msgs: [] };
  for (const x of await all(db.prepare('SELECT m.gid, m.uid, m.st FROM pgrpm m WHERE m.gid IN (SELECT gid FROM pgrpm WHERE uid=?) ORDER BY m.t').bind(me.uid))) { const g = gs.find(g => g.id === x.gid); if (g) (g.mem = g.mem || []).push([x.uid, x.st]); }
  // on ne lit que ce qui s'est dit depuis son arrivée
  const msgs = await all(db.prepare('SELECT x.id, x.gid, x.uid, x.txt, x.t FROM pgmsg x JOIN pgrpm m ON m.gid=x.gid AND m.uid=?1 AND m.st=1 WHERE x.id>?2 AND x.t>=m.t ORDER BY x.id DESC LIMIT 200').bind(me.uid, after));
  return { groups: gs, msgs: msgs.reverse() };
}

export async function dipGet(db, me, url) {
  await tables(db); const now = Date.now(), after = Math.max(0, Number(url.searchParams.get('after')) | 0);
  const su = url.searchParams.get('side');
  if (su) { const x = await db.prepare('SELECT s FROM pside WHERE uid=? AND m=? AND z=?').bind(su, Number(url.searchParams.get('m')) | 0, Number(url.searchParams.get('z')) | 0).first(); return json({ s: x ? x.s : null }); }
  const g = await groups(db, me, after); if (url.searchParams.get('o') === 'g') return json(g);
  await sweep(db);
  const pacts = (await all(db.prepare('SELECT * FROM ppact WHERE (a=?1 OR b=?1) AND (st<2 OR (st=3 AND fin>?2))').bind(me.uid, now - 2 * DAY))).map(p => ({ u: p.a === me.uid ? p.b : p.a, st: p.st, my: p.by === me.uid ? 1 : 0, t: p.t, left: p.st === 1 && p.fin ? p.fin - now : 0 }));
  const r = await db.prepare('SELECT until, foe FROM preb WHERE uid=? AND until>?').bind(me.uid, now).first();
  const sw = (await all(db.prepare('SELECT * FROM pswap WHERE st=0 AND (uid=?1 OR dst=?1) ORDER BY id DESC').bind(me.uid))).map(s => ({ id: s.id, z: s.z, uid: s.uid, dst: s.dst, want: s.want, left: s.t + OFFER - now }));
  return json({ pacts, reb: r ? { left: r.until - now, foe: r.foe } : null, sw, ...g });
}

// la région change de pays en une seule fois ; pour un échange, les deux partent ensemble ou aucune ne part
async function move(db, s) {
  const A = await db.prepare('SELECT g, bld FROM zones WHERE z=? AND uid=?').bind(s.z, s.uid).first(), W = s.want == null ? null : await db.prepare('SELECT g, bld FROM zones WHERE z=? AND uid=?').bind(s.want, s.dst).first();
  if (!A || (s.want != null && !W)) return false;
  const bl = r => { let b = {}; try { b = JSON.parse(r.bld || '{}') || {}; } catch (e) {} b._ok = 1; b._buy = 1; return JSON.stringify(b); }, now = Date.now();
  const w = s.want == null
    ? await db.prepare('UPDATE zones SET uid=?, g=1, t=?, bld=? WHERE z=? AND uid=?').bind(s.dst, now, bl(A), s.z, s.uid).run()
    : await db.prepare('UPDATE zones SET uid=CASE z WHEN ?1 THEN ?4 ELSE ?2 END, g=1, t=?5, bld=CASE z WHEN ?1 THEN ?6 ELSE ?7 END WHERE z IN (?1,?3) AND (SELECT COUNT(*) FROM zones q WHERE (q.z=?1 AND q.uid=?2) OR (q.z=?3 AND q.uid=?4))=2').bind(s.z, s.uid, s.want, s.dst, now, bl(A), bl(W)).run();
  if (!did(w)) return false;
  await db.prepare("UPDATE world_meta SET v=v+1 WHERE k='v'").run();
  for (const [z, from, to, r] of [[s.z, s.uid, s.dst, A], ...(W ? [[s.want, s.dst, s.uid, W]] : [])]) {
    await box(db, from, 'don', 0, z); if (r.g > 0) await box(db, from, 'sol', r.g, z); await box(db, to, 'recu', 0, z);
    await db.prepare('DELETE FROM govs WHERE z=?').bind(z).run().catch(() => {});
    await closeSale(db, z); await db.prepare('UPDATE pswap SET st=2 WHERE st=0 AND (z=?1 OR want=?1)').bind(z).run();
  }
  return true;
}
const bid = (db, z) => db.prepare('SELECT id FROM psale WHERE z=? AND st=0 AND topuid IS NOT NULL').bind(z).first();

export async function dipPost(db, me, p, b) {
  await tables(db); const now = Date.now(), err = (e, s = 409) => json({ error: e }, s), id = Number(b.id) | 0, z = Number(b.z), u = typeof b.uid === 'string' ? b.uid : '';

  /* dans quel camp partent mes soldats : pour ne pas annoncer un renfort comme une attaque */
  if (p === '/api/x/side') {
    if (!Number.isInteger(b.m) || !Number.isInteger(z) || !['att', 'def'].includes(b.s)) return err('Demande invalide.', 400);
    await db.prepare('INSERT INTO pside (uid,m,z,s,t) VALUES (?1,?2,?3,?4,?5) ON CONFLICT(uid,m) DO UPDATE SET z=?3, s=?4, t=?5').bind(me.uid, b.m, z, b.s, now).run(); return json({ ok: true });
  }

  /* dons et échanges */
  if (p === '/api/x/swpnew') {
    const want = b.want == null ? null : Number(b.want);
    if (!Number.isInteger(z) || !u || u === me.uid || (want !== null && !Number.isInteger(want))) return err('Demande invalide.', 400);
    const w = await noSell(db, me.uid, z); if (w) return err(w);
    if (!await chief(db, u)) return err('Ce joueur ne dirige pas de pays.');
    if (want !== null) { const r = await db.prepare('SELECT z.uid, p.home FROM zones z LEFT JOIN players p ON p.uid=z.uid WHERE z.z=?').bind(want).first(); if (!r || String(r.uid) !== u) return err('La région demandée n’est plus à lui.'); if (r.home === want) return err('C’est sa ville principale : elle ne s’échange pas.'); }
    if (await busy(db, z)) return err('Cette région est en guerre : attends la fin.');
    if (await bid(db, z)) return err('Une enchère est en cours sur cette région.');
    if (want === null && (await db.prepare('SELECT COUNT(*) c FROM pswap WHERE uid=? AND want IS NULL AND st=1 AND t>?').bind(me.uid, now - DAY).first()).c >= GIFTS) return err(`Tu as déjà donné ${GIFTS} régions en 24 h.`);
    try { if (!did(await db.prepare('INSERT INTO pswap (z,uid,dst,want,t) SELECT ?1,?2,?3,?4,?5 WHERE (SELECT COUNT(*) FROM pswap WHERE uid=?2 AND st=0)<?6').bind(z, me.uid, u, want, now, OUT).run())) return err(`Tu as déjà ${OUT} propositions en attente.`); } catch (e) { return err('Cette région est déjà proposée.'); }
    return json({ ok: true });
  }
  if (p === '/api/x/swpback') return did(await db.prepare('UPDATE pswap SET st=2 WHERE id=? AND uid=? AND st=0').bind(id, me.uid).run()) ? json({ ok: true }) : err('Cette proposition est terminée.');
  if (p === '/api/x/swpans') {
    const s = await db.prepare('SELECT * FROM pswap WHERE id=? AND dst=? AND st=0').bind(id, me.uid).first(); if (!s) return err('Cette proposition n’existe plus.');
    if (!b.ok) { await db.prepare('UPDATE pswap SET st=2 WHERE id=? AND st=0').bind(id).run(); return json({ ok: true }); }
    if (!await chief(db, me.uid)) return err('Il faut diriger un pays pour recevoir une région.', 403);
    if (await noSell(db, s.uid, s.z)) { await db.prepare('UPDATE pswap SET st=2 WHERE id=? AND st=0').bind(id).run(); return err('L’autre pays ne peut plus céder cette région.'); }
    if (s.want != null) { const w = await noSell(db, me.uid, s.want); if (w) return err(w); }
    for (const q of [s.z, s.want]) if (q != null) { if (await busy(db, q)) return err('Une des régions est en guerre : attends la fin.'); if (await bid(db, q)) return err('Une enchère est en cours sur une des régions.'); }
    if (s.want == null && (await db.prepare('SELECT COUNT(*) c FROM pswap WHERE uid=? AND want IS NULL AND st=1 AND t>?').bind(s.uid, now - DAY).first()).c >= GIFTS) return err(`Ce pays a déjà donné ${GIFTS} régions en 24 h. Réessaie demain.`);
    if (!did(await db.prepare('UPDATE pswap SET st=1, t=? WHERE id=? AND st=0').bind(now, id).run())) return err('Cette proposition n’existe plus.');
    if (!await move(db, s)) { await db.prepare('UPDATE pswap SET st=2 WHERE id=?').bind(id).run(); return err('La région a changé de main entre-temps.'); }
    return json({ ok: true });
  }

  /* pactes de non-agression */
  if (p === '/api/x/pactask') {
    if (!u || u === me.uid) return err('Demande invalide.', 400);
    if (!await chief(db, me.uid)) return err('Il faut diriger un pays pour signer un pacte.', 403); if (!await chief(db, u)) return err('Ce joueur ne dirige pas de pays.');
    if (await atWar(db, me.uid, u)) return err('Vous êtes en guerre.');
    await sweep(db); const x = await pactOf(db, me.uid, u);
    if (x && x.st === 1) return err('Vous avez déjà un pacte.');
    if (x && x.st === 0) { if (x.by === me.uid) return err('Ta proposition attend déjà sa réponse.'); await db.prepare('UPDATE ppact SET st=1, t=?, fin=NULL WHERE a=? AND b=? AND st=0').bind(now, x.a, x.b).run(); return json({ ok: true, done: true }); }
    await db.prepare('INSERT INTO ppact (a,b,by,st,t) VALUES (?1,?2,?3,0,?4) ON CONFLICT(a,b) DO UPDATE SET by=?3, st=0, t=?4, fin=NULL').bind(...pair(me.uid, u), me.uid, now).run();
    return json({ ok: true });
  }
  if (p === '/api/x/pactans') {
    const x = u ? await pactOf(db, me.uid, u) : null; if (!x || x.st !== 0) return err('Cette proposition n’existe plus.');
    if (x.by === me.uid && b.ok) return err('C’est à l’autre pays de répondre.');
    if (!b.ok) { await db.prepare('UPDATE ppact SET st=2 WHERE a=? AND b=? AND st=0').bind(x.a, x.b).run(); return json({ ok: true }); }
    if (!await chief(db, me.uid)) return err('Il faut diriger un pays pour signer un pacte.', 403); if (await atWar(db, me.uid, u)) return err('Vous êtes en guerre.');
    await db.prepare('UPDATE ppact SET st=1, t=?, fin=NULL WHERE a=? AND b=? AND st=0').bind(now, x.a, x.b).run(); return json({ ok: true });
  }
  if (p === '/api/x/pactend') {
    return u && did(await db.prepare('UPDATE ppact SET fin=? WHERE a=? AND b=? AND st=1 AND fin IS NULL').bind(now + LEAVE, ...pair(me.uid, u)).run()) ? json({ ok: true }) : err('Ce pacte se termine déjà.');
  }

  /* Archiduc et Roi : au-delà de 5 régions, seulement dans un empire, et seulement par l'Empereur */
  if (p === '/api/x/gov') {
    if (!Number.isInteger(z) || !u) return err('Demande invalide.', 400);
    const n = await db.prepare('SELECT regime FROM nations WHERE chief=?').bind(me.uid).first(); if (!n || n.regime !== 'emp') return err('Il faut être à la tête d’un empire.', 403);
    const m = await db.prepare('SELECT chief, st FROM members WHERE uid=?').bind(u).first(); if (!m || String(m.chief) !== me.uid || m.st === 'res') return err('Ce joueur n’est pas citoyen de ton empire.');
    const r = await db.prepare('SELECT uid FROM zones WHERE z=?').bind(z).first(); if (!r || String(r.uid) !== me.uid) return err('Cette région n’est pas à toi.');
    const c = (await db.prepare('SELECT COUNT(*) c FROM govs WHERE chief=? AND uid=? AND z<>?').bind(me.uid, u, z).first()).c; if (c >= TOP) return err(`${TOP} régions au maximum.`);
    await db.prepare('INSERT INTO govs (z,chief,uid,t) VALUES (?1,?2,?3,?4) ON CONFLICT(z) DO UPDATE SET chief=?2, uid=?3, t=?4').bind(z, me.uid, u, now).run();
    return json({ ok: true });
  }

  /* groupes de discussion */
  const list = [...new Set((Array.isArray(b.uids) ? b.uids : []).filter(x => typeof x === 'string' && x && x !== me.uid))].slice(0, GMAX);
  const invite = async gid => {
    let n = 0; for (const x of list) {
      if (!await db.prepare('SELECT uid FROM players WHERE uid=?').bind(x).first()) continue;
      if (did(await db.prepare('INSERT OR IGNORE INTO pgrpm (gid,uid,st,t) SELECT ?1,?2,0,?3 WHERE (SELECT COUNT(*) FROM pgrpm WHERE gid=?1)<?4').bind(gid, x, now, GMAX).run())) n++;
    } return n;
  };
  if (p === '/api/x/grpnew') {
    const c = await groupCheck(db, me, '', 0); if (c.error) return c.error;
    const n = clean(String(b.n || '')).replace(/\s+/g, ' ').trim().slice(0, 30); if (n.length < 2) return err('Donne un nom au groupe.', 400); if (!list.length) return err('Invite au moins un joueur.', 400);
    if (!did(await db.prepare('INSERT INTO pgrp (own,n,t) SELECT ?1,?2,?3 WHERE (SELECT COUNT(*) FROM pgrp WHERE own=?1)<?4').bind(me.uid, n, now, GOWN).run())) return err(`Tu as déjà créé ${GOWN} groupes.`);
    const g = await db.prepare('SELECT MAX(id) i FROM pgrp WHERE own=?').bind(me.uid).first();
    await db.prepare('INSERT INTO pgrpm (gid,uid,st,t) VALUES (?,?,1,?)').bind(g.i, me.uid, now).run(); await invite(g.i);
    return json({ ok: true, id: g.i });
  }
  const g = await db.prepare('SELECT g.id, g.own, m.st FROM pgrp g JOIN pgrpm m ON m.gid=g.id AND m.uid=? WHERE g.id=?').bind(me.uid, id).first(); if (!g) return err('Ce groupe n’existe plus.', 404);
  const leave = async who => {
    await db.prepare('DELETE FROM pgrpm WHERE gid=? AND uid=?').bind(id, who).run();
    if (who !== g.own) return;
    const nx = await db.prepare('SELECT uid FROM pgrpm WHERE gid=? AND st=1 ORDER BY t LIMIT 1').bind(id).first();
    if (nx) await db.prepare('UPDATE pgrp SET own=? WHERE id=?').bind(nx.uid, id).run();
    else for (const t of ['pgmsg WHERE gid', 'pgrpm WHERE gid', 'pgrp WHERE id']) await db.prepare(`DELETE FROM ${t}=?`).bind(id).run();
  };
  if (p === '/api/x/grpans') { if (b.ok) await db.prepare('UPDATE pgrpm SET st=1, t=? WHERE gid=? AND uid=? AND st=0').bind(now, id, me.uid).run(); else await leave(me.uid); return json({ ok: true }); }
  if (g.st !== 1) return err('Accepte d’abord l’invitation.', 403);
  if (p === '/api/x/grpinv') { if (g.own !== me.uid) return err('Seul le créateur du groupe peut inviter.', 403); return await invite(id) ? json({ ok: true }) : err(`Déjà invité, ou groupe plein (${GMAX} au maximum).`); }
  if (p === '/api/x/grpkick') { if (g.own !== me.uid || !u || u === me.uid) return err('Seul le créateur du groupe peut retirer quelqu’un.', 403); await leave(u); return json({ ok: true }); }
  if (p === '/api/x/grpsend') {
    const txt = calm(clean(String(b.txt || '')).trim()).slice(0, 300); if (!txt) return err('Message vide.', 400);
    const rec = (await db.prepare('SELECT COUNT(*) c FROM pgmsg WHERE uid=? AND t>?').bind(me.uid, now - 10000).first()).c, c = await groupCheck(db, me, txt, rec); if (c.error) return c.error;
    await db.prepare('INSERT INTO pgmsg (gid,uid,txt,t) VALUES (?,?,?,?)').bind(id, me.uid, txt, now).run();
    await db.prepare('DELETE FROM pgmsg WHERE gid=?1 AND id<=(SELECT id FROM pgmsg WHERE gid=?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)').bind(id, GKEEP).run();
    return json({ ok: true });
  }
  return err('Introuvable', 404);
}
