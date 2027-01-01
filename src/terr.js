// Vente de territoires entre pays : prix fixe, enchères de 24 h, ou offres que le chef accepte quand il veut.
// L'argent d'un acheteur est retiré chez lui quand il s'engage, gardé ici, puis versé au vendeur ou rendu.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const HOUR = 3600000, AUC = 24 * HOUR, OFF = 72 * HOUR, MIN = 1000, MAX = 1e9, OPEN = 3, OFFERS = 5;
export const TERR = ['/api/x/terrsell', '/api/x/terrstop', '/api/x/terrbuy', '/api/x/terrbid', '/api/x/terroffer', '/api/x/terrans', '/api/x/terrback', '/api/x/terrbox'];

let ready = null;
export function tables(db) {
  if (!ready) ready = (async () => {
    // st : 0 en vente, 1 vendu, 2 arrêté
    await db.prepare('CREATE TABLE IF NOT EXISTS psale (id INTEGER PRIMARY KEY AUTOINCREMENT, z INTEGER, uid TEXT, mode TEXT, price INTEGER, fin INTEGER, top INTEGER DEFAULT 0, topuid TEXT, n INTEGER DEFAULT 0, st INTEGER DEFAULT 0, t INTEGER)').run();
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS psale_z ON psale (z) WHERE st=0').run();
    // st : 0 en attente, 1 acceptée, 2 rendue
    await db.prepare('CREATE TABLE IF NOT EXISTS poffer (id INTEGER PRIMARY KEY AUTOINCREMENT, z INTEGER, uid TEXT, dst TEXT, amt INTEGER, st INTEGER DEFAULT 0, t INTEGER)').run();
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS poffer_z ON poffer (z, uid) WHERE st=0').run();
    await db.prepare('CREATE TABLE IF NOT EXISTS ptbox (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT, k TEXT, amt INTEGER, z INTEGER, t INTEGER)').run();
    await db.prepare('CREATE INDEX IF NOT EXISTS ptbox_u ON ptbox (uid)').run();
  })().catch(e => { ready = null; throw e; });
  return ready;
}
export const did = w => !!(w.meta && w.meta.changes);
export const all = async q => (await q.all()).results || [];
// boîte : vente (argent), sol (soldats rentrés), achat (région reçue), et les remboursements enc / ref / fin / ann
export const box = (db, uid, k, amt, z) => db.prepare('INSERT INTO ptbox (uid,k,amt,z,t) VALUES (?,?,?,?,?)').bind(uid, k, amt, z, Date.now()).run();

export async function chief(db, uid) { // seul le chef d'un pays peut acheter ou vendre
  if (await db.prepare('SELECT uid FROM members WHERE uid=?').bind(uid).first()) return false;
  const p = await db.prepare('SELECT fac FROM players WHERE uid=?').bind(uid).first(); return !!(p && p.fac);
}
// région en guerre ou attaquée : on ne vend pas pour échapper à un combat
export async function busy(db, z) {
  const now = Date.now();
  if (await db.prepare('SELECT id FROM wardecl WHERE z=? AND (opened IS NULL OR until>?)').bind(z, now).first()) return true;
  for (const x of await all(db.prepare('SELECT data FROM sbattles WHERE until>?').bind(now))) { try { if (JSON.parse(x.data).some(b => b.z === z && b.r1 > now)) return true; } catch (e) {} }
  for (const x of await all(db.prepare('SELECT data FROM moves WHERE until>?').bind(now))) { try { if (JSON.parse(x.data).some(m => m.to === z && (m.kind === 'attack' || m.kind === 'missile') && m.r1 > now)) return true; } catch (e) {} }
  return false;
}
// raison qui empêche définitivement de céder la région
export async function noSell(db, uid, z) {
  const r = await db.prepare('SELECT uid FROM zones WHERE z=?').bind(z).first();
  if (!r || String(r.uid) !== uid) return 'Cette région n’est pas à toi.';
  if (!await chief(db, uid)) return 'Seul le chef du pays peut céder une région.';
  const p = await db.prepare('SELECT home FROM players WHERE uid=?').bind(uid).first();
  if (p && p.home === z) return 'Tu ne peux pas céder ta ville principale.';
  if ((await db.prepare('SELECT COUNT(*) c FROM zones WHERE uid=?').bind(uid).first()).c < 2) return 'C’est ta seule région.';
  if (await db.prepare('SELECT z FROM annex WHERE z=?').bind(z).first().catch(() => null)) return 'Cette région a été apportée par un citoyen : elle est à lui.';
  return '';
}
// la région change de pays, bâtiments intacts ; les soldats rentrent chez le vendeur
async function hand(db, z, from, to, amt) {
  const r = await db.prepare('SELECT g, bld FROM zones WHERE z=? AND uid=?').bind(z, from).first(); if (!r) return false;
  let b = {}; try { b = JSON.parse(r.bld || '{}') || {}; } catch (e) {} b._ok = 1; b._buy = 1;
  if (!did(await db.prepare('UPDATE zones SET uid=?, g=1, t=?, bld=? WHERE z=? AND uid=?').bind(to, Date.now(), JSON.stringify(b), z, from).run())) return false;
  await db.prepare("UPDATE world_meta SET v=v+1 WHERE k='v'").run();
  await box(db, from, 'vente', amt, z); if (r.g > 0) await box(db, from, 'sol', r.g, z); await box(db, to, 'achat', amt, z);
  await db.prepare('DELETE FROM govs WHERE z=?').bind(z).run().catch(() => {});
  await closeSale(db, z);
  return true;
}
// la région est partie : sa vente s'arrête et les offres sont rendues
export async function closeSale(db, z) {
  await db.prepare('UPDATE psale SET st=2 WHERE z=? AND st=0').bind(z).run();
  for (const o of await all(db.prepare('SELECT * FROM poffer WHERE z=? AND st=0').bind(z))) await back(db, o, 'fin');
}
const back = async (db, o, k) => { if (!did(await db.prepare('UPDATE poffer SET st=2 WHERE id=? AND st=0').bind(o.id).run())) return false; await box(db, o.uid, k, o.amt, o.z); return true; };
async function stop(db, s) { if (!did(await db.prepare('UPDATE psale SET st=2 WHERE id=? AND st=0 AND top=?').bind(s.id, s.top | 0).run())) return false; if (s.topuid) await box(db, s.topuid, 'ann', s.top, s.z); return true; }

// enchères finies, régions perdues, offres trop vieilles
let sweepT = 0;
async function sweep(db) {
  const now = Date.now(); if (now - sweepT < 4000) return; sweepT = now;
  for (const s of await all(db.prepare('SELECT s.* FROM psale s LEFT JOIN zones z ON z.z=s.z WHERE s.st=0 AND (z.uid IS NULL OR z.uid<>s.uid)'))) await stop(db, s);
  for (const s of await all(db.prepare("SELECT * FROM psale WHERE st=0 AND mode='enc' AND fin<=?").bind(now))) {
    if (!s.topuid || await noSell(db, s.uid, s.z) || !await chief(db, s.topuid)) { await stop(db, s); continue; }
    if (await busy(db, s.z)) continue; // on attend la fin du combat
    if (!did(await db.prepare('UPDATE psale SET st=1 WHERE id=? AND st=0').bind(s.id).run())) continue;
    if (!await hand(db, s.z, s.uid, s.topuid, s.top)) await box(db, s.topuid, 'ann', s.top, s.z);
  }
  for (const o of await all(db.prepare('SELECT o.* FROM poffer o LEFT JOIN zones z ON z.z=o.z WHERE o.st=0 AND (o.t<? OR z.uid IS NULL OR z.uid<>o.dst)').bind(now - OFF))) await back(db, o, 'fin');
}

export async function terrGet(db, me) {
  await tables(db); await sweep(db); const now = Date.now();
  const list = await all(db.prepare('SELECT s.id, s.z, s.uid, s.mode, s.price, s.fin, s.top, s.topuid, s.n, z.bld FROM psale s JOIN zones z ON z.z=s.z WHERE s.st=0 ORDER BY s.id DESC LIMIT 200'));
  for (const s of list) { try { s.b = JSON.parse(s.bld || '{}') || {}; delete s.b._ok; delete s.b._buy; } catch (e) { s.b = {}; } delete s.bld; if (s.fin) s.left = Math.max(0, s.fin - now); delete s.fin; s.me = s.topuid === me.uid ? 1 : 0; if (s.uid !== me.uid) delete s.topuid; }
  const f = o => ({ id: o.id, z: o.z, uid: o.uid, dst: o.dst, amt: o.amt, left: Math.max(0, o.t + OFF - now) });
  const inn = (await all(db.prepare('SELECT * FROM poffer WHERE dst=? AND st=0 ORDER BY amt DESC').bind(me.uid))).map(f), out = (await all(db.prepare('SELECT * FROM poffer WHERE uid=? AND st=0 ORDER BY id DESC').bind(me.uid))).map(f);
  return json({ list, inn, out, box: (await db.prepare('SELECT COUNT(*) c FROM ptbox WHERE uid=?').bind(me.uid).first()).c });
}

export async function terrPost(db, me, p, b) {
  await tables(db); const now = Date.now(), err = (e, s = 409) => json({ error: e }, s), id = Number(b.id), z = Number(b.z), amt = Number(b.amt);
  if (p === '/api/x/terrbox') {
    const got = [];
    for (const x of await all(db.prepare('SELECT id, k, amt, z FROM ptbox WHERE uid=? ORDER BY id LIMIT 50').bind(me.uid))) if (did(await db.prepare('DELETE FROM ptbox WHERE id=?').bind(x.id).run())) got.push({ k: x.k, amt: x.amt, z: x.z });
    return json({ got });
  }
  if (p === '/api/x/terrstop') {
    const s = await db.prepare('SELECT * FROM psale WHERE id=? AND uid=? AND st=0').bind(id, me.uid).first(); if (!s) return err('Cette vente est terminée.');
    if (s.topuid) return err('Une enchère est déjà posée : la vente va jusqu’au bout.');
    return await stop(db, s) ? json({ ok: true }) : err('Une enchère vient d’arriver.');
  }
  if (p === '/api/x/terrback') {
    const o = await db.prepare('SELECT * FROM poffer WHERE id=? AND uid=? AND st=0').bind(id, me.uid).first();
    return o && await back(db, o, 'ann') ? json({ ok: true }) : err('Cette offre est terminée.');
  }
  if (p === '/api/x/terrans') { // le propriétaire répond à une offre
    const o = await db.prepare('SELECT * FROM poffer WHERE id=? AND dst=? AND st=0').bind(id, me.uid).first(); if (!o) return err('Cette offre n’existe plus.');
    if (!b.ok) return await back(db, o, 'ref') ? json({ ok: true }) : err('Cette offre n’existe plus.');
    const w = await noSell(db, me.uid, o.z); if (w) return err(w);
    const s = await db.prepare('SELECT * FROM psale WHERE z=? AND st=0').bind(o.z).first(); if (s && s.topuid) return err('Une enchère est en cours sur cette région.');
    if (await busy(db, o.z)) return err('Cette région est en guerre : attends la fin.');
    if (!await chief(db, o.uid)) { await back(db, o, 'ann'); return err('Cet acheteur ne dirige plus de pays : son offre est annulée.'); }
    if (s && !did(await db.prepare('UPDATE psale SET st=2 WHERE id=? AND st=0 AND top=0').bind(s.id).run())) return err('Une enchère vient d’arriver.');
    if (!did(await db.prepare('UPDATE poffer SET st=1 WHERE id=? AND st=0').bind(o.id).run())) return err('Cette offre n’existe plus.');
    if (!await hand(db, o.z, me.uid, o.uid, o.amt)) { await box(db, o.uid, 'ann', o.amt, o.z); return err('La vente n’a pas pu se faire.'); }
    return json({ ok: true });
  }
  if (!await chief(db, me.uid)) return err('Il faut diriger un pays pour acheter ou vendre une région.', 403);
  if (p === '/api/x/terrsell') {
    const pr = b.mode === 'off' ? 0 : Number(b.price);
    if (!Number.isInteger(z) || !['fix', 'enc', 'off'].includes(b.mode)) return err('Demande invalide.', 400);
    if (b.mode !== 'off' && (!Number.isInteger(pr) || pr < MIN || pr > MAX)) return err(`Le prix doit être d’au moins ${MIN} $.`, 400);
    const w = await noSell(db, me.uid, z); if (w) return err(w); if (await busy(db, z)) return err('Cette région est en guerre : attends la fin.');
    try {
      if (!did(await db.prepare('INSERT INTO psale (z,uid,mode,price,fin,t) SELECT ?1,?2,?3,?4,?5,?6 WHERE (SELECT COUNT(*) FROM psale WHERE uid=?2 AND st=0)<?7').bind(z, me.uid, b.mode, pr, b.mode === 'enc' ? now + AUC : null, now, OPEN).run())) return err(`Tu as déjà ${OPEN} régions en vente.`);
    } catch (e) { return err('Cette région est déjà en vente.'); }
    return json({ ok: true });
  }
  if (!Number.isInteger(amt) || amt < MIN || amt > MAX) return err(`Il faut au moins ${MIN} $.`, 400);
  if (p === '/api/x/terroffer') {
    const r = Number.isInteger(z) ? await db.prepare('SELECT uid FROM zones WHERE z=?').bind(z).first() : null; if (!r) return err('Cette région est libre : attaque-la.');
    if (String(r.uid) === me.uid) return err('Cette région est déjà à toi.');
    const h = await db.prepare('SELECT home FROM players WHERE uid=?').bind(String(r.uid)).first(); if (h && h.home === z) return err('C’est la ville principale d’un pays : elle n’est pas à vendre.');
    const s = await db.prepare('SELECT mode FROM psale WHERE z=? AND st=0').bind(z).first(); if (s && s.mode === 'enc') return err('Cette région est aux enchères : enchéris.');
    try {
      if (!did(await db.prepare('INSERT INTO poffer (z,uid,dst,amt,t) SELECT ?1,?2,?3,?4,?5 WHERE (SELECT COUNT(*) FROM poffer WHERE uid=?2 AND st=0)<?6').bind(z, me.uid, String(r.uid), amt, now, OFFERS).run())) return err(`Tu as déjà ${OFFERS} offres en attente.`);
    } catch (e) { return err('Tu as déjà fait une offre pour cette région.'); }
    return json({ ok: true });
  }
  const s = await db.prepare('SELECT * FROM psale WHERE id=? AND st=0').bind(id).first(); if (!s) return err('Cette vente est terminée.');
  if (s.uid === me.uid) return err('C’est ta propre vente.');
  if (p === '/api/x/terrbuy') {
    if (s.mode !== 'fix' || amt !== s.price) return err('Le prix a changé.');
    if (await noSell(db, s.uid, s.z)) { await stop(db, s); return err('Cette région n’est plus à vendre.'); }
    if (await busy(db, s.z)) return err('Cette région est en guerre : attends la fin.');
    if (!did(await db.prepare('UPDATE psale SET st=1 WHERE id=? AND st=0').bind(s.id).run())) return err('Un autre pays vient de l’acheter.');
    return await hand(db, s.z, s.uid, me.uid, amt) ? json({ ok: true }) : err('La vente n’a pas pu se faire.');
  }
  if (p === '/api/x/terrbid') {
    if (s.mode !== 'enc' || s.fin <= now) return err('Cette enchère est terminée.');
    if (s.topuid === me.uid) return err('Tu as déjà la meilleure enchère.');
    const lo = s.topuid ? Math.ceil(s.top * 1.05) : s.price; if (amt < lo) return err(`Il faut au moins ${lo} $.`);
    if (!did(await db.prepare('UPDATE psale SET top=?, topuid=?, n=n+1 WHERE id=? AND st=0 AND top=? AND fin>?').bind(amt, me.uid, s.id, s.top | 0, now).run())) return err('Quelqu’un vient d’enchérir. Réessaie.');
    if (s.topuid) await box(db, s.topuid, 'enc', s.top, s.z);
    return json({ ok: true });
  }
  return err('Introuvable', 404);
}
