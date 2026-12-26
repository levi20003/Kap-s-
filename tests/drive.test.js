// Drive backup with two phones: the real page (index.html) and the real DriveSync.java against an in-memory Google Drive.
// Nothing leaves 127.0.0.1, no account is used. Needs a JDK (17+), see java.js. Run: cd tests && node drive.test.js
const { chromium } = require('playwright');
const { compile } = require('./java');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), ASSETS = path.join(ROOT, 'app/src/main/assets'), WEB = 17841, DRV = 17842;
const H = `http://127.0.0.1:${DRV}`, TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kapas-drive-'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function harness() {
  const src = path.join(TMP, 'src'); fs.mkdirSync(src);
  const real = fs.readFileSync(path.join(ROOT, 'app/src/main/java/hu/fogasnaplo/app/DriveSync.java'), 'utf8');
  const local = real.replaceAll('"https://www.googleapis.com/drive', `"${H}/drive`).replaceAll('"https://www.googleapis.com/upload', `"${H}/upload`);
  if ((local.match(new RegExp(H, 'g')) || []).length !== 2) throw new Error('a DriveSync API-címei megváltoztak, a teszt a valódi Drive-ot hívná');
  fs.writeFileSync(path.join(src, 'DriveSync.java'), local);
  const stubs = ['content/Context', 'content/SharedPreferences', 'net/ConnectivityManager', 'net/Uri'].map(f => path.join(__dirname, 'drive/stubs/android', f + '.java'));
  const run = await compile([path.join(src, 'DriveSync.java'), path.join(__dirname, 'drive/DriveHarness.java'), ...stubs], path.join(TMP, 'out')), p = run('hu.fogasnaplo.app.DriveHarness', TMP, String(DRV));
  await new Promise((r, j) => { p.stdout.once('data', r); p.once('exit', c => j(new Error('harness ' + c))); });
  return p;
}
const post = async (u, body = '') => (await fetch(H + u, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })).text();
const drive = async () => { const s = JSON.parse(await post('/ctl/state')); const live = s.files.filter(f => !f.trashed), isLog = f => f.name === 'fogasnaplo.json';
  return { history: s.history, logs: live.filter(isLog).map(f => { try { return JSON.parse(f.text); } catch (e) { return null; } }), files: s.files, live,
    photos: live.filter(f => /\.(jpg|mp4)$/.test(f.name)).map(f => f.name).sort(), binned: s.files.filter(f => f.trashed && /\.(jpg|mp4)$/.test(f.name)).map(f => f.name),
    aside: live.filter(f => /^fogasnaplo-regi-/.test(f.name)) }; };
// every log that went to the trash had a complete new one uploaded before it, and no log was ever written over
const orderly = h => !h.some(x => x === 'replace fogasnaplo.json') && h.every((x, i) => x !== 'trash fogasnaplo.json' || h.slice(0, i).filter(y => y === 'new fogasnaplo.json').length > h.slice(0, i).filter(y => y === 'trash fogasnaplo.json').length);

// n catches with one photo each; the ids and the picture names carry the prefix. They are already marked as waiting for their weather: without internet
// the page then writes nothing into the log by itself, and a check does not depend on whether that would have come before or after a sync
const mkLog = (pre, n, rev, extra = {}) => ({ species: [{ id: 'sp' + pre, name: 'Balin' }], rev, catches: Array.from({ length: n }, (_, i) => { const u = d => `file:///${pre}/${d}/${pre}-${i}.jpg`;
  return { id: pre + i, sp: 'sp' + pre, at: new Date(Date.UTC(2026, 5, 1, 5) + i * 36e5).toISOString(), y: 2026, t: true, l: 40 + i % 30, wxPending: true, media: [{ src: u('photos'), thumb: u('thumbs') }], photo: { src: u('photos'), thumb: u('thumbs') } }; }), ...extra });
const native = { // a phone without a page: only its saved log and DriveSync
  async log(name, log) { await post(`/phone/${name}/writeLog`, log); for (const c of log.catches) for (const m of c.media || []) for (const [d, u] of [['photos', m.src], ['thumbs', m.thumb]]) await post(`/phone/${name}/putFile`, `${d}/${u.split('/').pop()} ${d === 'photos' ? 900 : 90}`); },
  async sync(name, what = 'sync') { const r = await post(`/phone/${name}/${what}`), ev = JSON.parse(await post(`/phone/${name}/events`)); return { r, ev, last: ev.filter(e => e.fn === '__fnDrive' && !/ing$/.test(e.arg.state)).map(e => e.arg).pop() || {} }; }
};

(async () => {
  const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
  http.createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(WEB, '127.0.0.1').unref();
  const h = await harness();
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const errs = [];
  // a phone with the real page; the bridge hands every call to its DriveSync
  async function phone(name, log) {
    if (log) await native.log(name, log);
    const ctx = await b.newContext({ reducedMotion: 'reduce', bypassCSP: true, viewport: { width: 360, height: 800 } }), p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message)); p.on('dialog', d => d.accept());
    await p.route('https://**/*', r => r.abort());
    await ctx.addInitScript(({ H, name, log }) => {
      localStorage.setItem('fogasnaplo.welcome', '1');
      if (log && !localStorage.getItem('fogasnaplo.v1')) localStorage.setItem('fogasnaplo.v1', log);
      const sync = (what, body) => { const x = new XMLHttpRequest(); x.open('POST', `${H}/phone/${name}/${what}`, false); x.send(body || ''); return x.responseText; };
      const later = async what => { await fetch(`${H}/phone/${name}/${what}`, { method: 'POST' }); for (const e of JSON.parse(sync('events'))) window[e.fn](e.arg); window.__runs = (window.__runs || 0) + 1; };
      window.__broken = false;
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setReminders() {}, isNight: () => false, setTheme() {},
        readLog: () => sync('readLog'), writeLog: j => !window.__broken && sync('writeLog', j) === 'true',
        googleAccount: () => JSON.stringify({ email: 'teszt@example.com', name: 'Teszt' }), googleSignIn() {}, googleSignOut() {},
        findLost() { window.__fnLost(window.__past || {}); }, forgetLost() {}, driveSync() { later('sync'); }, driveRestore() { later('restore'); }, driveKeepBoth() { later('keepBoth'); }, driveMerged: j => sync('merged', j) === 'true' };
    }, { H, name, log: log ? JSON.stringify(log) : '' });
    await p.goto(`http://127.0.0.1:${WEB}/index.html`); await p.waitForFunction(() => window.__fnGo); await p.evaluate(() => window.__fnGo('more'));
    const until = f => p.waitForFunction(f, null, { timeout: 15000 }).catch(() => ok(false, `${name}: időtúllépés (${f})`));
    const run = async fn => { const n = await p.evaluate(() => window.__runs || 0); await p.evaluate(fn); await p.waitForFunction(n => (window.__runs || 0) > n, n, { timeout: 20000 }); };
    const me = { p, ctx, until,
      signIn: () => run(() => window.__fnDrive({ state: 'in', email: 'teszt@example.com' })), sync: () => run(() => window.FogasnaploAndroid.driveSync(false)),
      restore: () => run(() => [...document.querySelectorAll('#gAcct button')].find(b => /Visszaállítás/.test(b.textContent)).click()),
      box: async () => (await p.locator('#gAcct').innerText()).replace(/\s+/g, ' '), ask: async () => (await p.locator('#importAsk').isVisible()) ? (await p.locator('#importAsk').innerText()).replace(/\s+/g, ' ') : '',
      // answer the merge question; the backup that follows it has finished when this returns
      answer: async label => run(new Function(`[...document.querySelectorAll('#importAsk button')].find(b => b.textContent === ${JSON.stringify(label)}).click()`)),
      data: () => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1'))), files: async () => JSON.parse(await post(`/phone/${name}/files`)),
      edit: fn => p.evaluate(`(() => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')); (${fn})(d); d.rev = Date.now(); localStorage.setItem('fogasnaplo.v1', JSON.stringify(d)); window.FogasnaploAndroid.writeLog(JSON.stringify(d)); })()`)
        .then(() => p.reload()).then(() => p.waitForFunction(() => window.__fnGo)).then(() => p.evaluate(() => window.__fnGo('more'))) };
    return me;
  }
  const ids = d => new Set(d.catches.map(c => c.id)).size;
  const start = async t => { await post('/ctl/reset'); console.log('--- ' + t); };

  // B: the audit's case. 100 catches on Drive from phone A; phone B has 3 newer ones and signs in
  await start('B: 3 helyi + 100 távoli');
  await native.log('A', mkLog('a', 100, 1000)); await native.sync('A');
  let d = await drive(); ok(d.logs.length === 1 && d.logs[0].catches.length === 100 && d.photos.length === 200, 'az A telefon 100 fogása, fotója és előnézete a Drive-on');
  let B = await phone('B', mkLog('b', 3, Date.now())); await B.signIn();
  d = await drive(); ok(d.logs.length === 1 && d.logs[0].catches.length === 100 && !d.binned.length, 'bejelentkezés 3 újabb fogással: a 100 fogásos mentés és a fotói érintetlenek');
  ok((await B.box()).includes('A Drive-on 100 fogásos mentés van'), 'a B telefon szól, hogy a Drive-on másik mentés van');
  // the bypass: one more catch makes the local log newer still; "Mégse" and another sync neither
  await B.edit("d => d.catches.push({ id: 'bx', sp: 'spb', at: new Date().toISOString(), y: 2026 })"); await B.sync();
  await B.restore(); await B.p.locator('#importAsk button', { hasText: 'Mégse' }).click(); await B.sync();
  d = await drive(); ok(d.logs[0].catches.length === 100 && d.photos.length === 200, 'új fogás vagy „Mégse” után sem írja felül');
  await B.edit("d => { d.catches = d.catches.filter(c => c.id !== 'bx'); }"); await B.sync();
  await B.restore(); ok((await B.ask()).includes('100 új fogás'), 'visszaállítás: 100 új fogást kínál, megerősítéssel');
  await B.answer('Betöltés');
  d = await drive(); let l = await B.data();
  ok(l.catches.length === 103 && ids(l) === 103 && l.species.length === 1, `B telefon: 3 + 100 = ${l.catches.length} fogás`);
  ok(d.logs.length === 1 && d.logs[0].catches.length === 103 && d.photos.length === 206 && !d.binned.length, `Drive: ${d.logs[0].catches.length} fogás, ${d.photos.length / 2} fotó előnézettel, kukában ${d.binned.length}`);
  let f = await B.files(); ok(Object.keys(f).filter(x => x.startsWith('photos/')).length === 103 && l.catches.every(c => f['photos/' + c.media[0].src.split('/').pop()] === 900) && l.catches.filter(c => c.id[0] === 'a').every(c => c.media[0].src.includes('/B/files/photos/')), 'E: mind a 103 fotó a B telefonon is megvan, a letöltöttek a helyi fájlokra mutatnak');
  ok(orderly(d.history), 'K: a régi napló csak az ellenőrzött új után került a kukába');

  // I: again and again: nothing new, no copies
  const before = d.history.length; await B.sync(); await B.sync(); await B.restore(); await sleep(1700); await B.sync();
  d = await drive(); l = await B.data(); ok(l.catches.length === 103 && d.logs.length === 1 && d.logs[0].catches.length === 103 && d.photos.length === 206 && !d.binned.length, 'I: ismételt mentés és visszaállítás: továbbra is 103, nincs másolat');
  ok(!d.history.slice(before).some(x => /\.jpg/.test(x)), 'I: fotó sem megy fel újra');
  // the first phone comes back: it has not seen the 3 catches, so it stops too, then merges
  let A = await phone('A', mkLog('a', 100, 1000)); await A.sync(); d = await drive();
  ok(d.logs[0].catches.length === 103 && (await A.box()).includes('másik telefonról újabb mentés van (103 fogás)'), 'az A telefon sem írja felül a 103-asat');
  await A.restore(); ok((await A.ask()).includes('3 új fogás'), 'A telefon: csak a 3 hiányzó fogás új'); await A.answer('Betöltés');
  ok((await A.data()).catches.length === 103 && (await drive()).logs[0].catches.length === 103, 'mindkét telefonon és a Drive-on 103 fogás');

  // C, D: an edit on one phone travels; the same catch edited on both asks
  await A.edit("d => { d.catches.find(c => c.id === 'b1').l = 77; }"); await A.sync();
  await B.sync(); await B.restore(); ok((await B.ask()).includes('1 máshol módosított'), 'csak a másik telefonon módosított fogás: egyértelmű, frissülésként kínálja (' + await B.ask() + ')');
  await B.answer('Betöltés'); l = await B.data(); ok(l.catches.length === 103 && l.catches.find(c => c.id === 'b1').l === 77, 'a módosítás átjött, duplikáció nélkül');
  await A.sync(); if (await A.p.locator('#gAcct button', { hasText: 'Visszaállítás' }).count()) { await A.restore(); await sleep(1800); }
  await A.edit("d => { d.catches.find(c => c.id === 'a5').l = 91; }"); await A.sync();
  await B.edit("d => { d.catches.find(c => c.id === 'a5').l = 55; }"); await B.sync();
  d = await drive(); ok(d.logs.some(x => x.catches.find(c => c.id === 'a5').l === 91) && (await B.data()).catches.find(c => c.id === 'a5').l === 55, 'D: két eltérő változat: a szinkron egyiket sem írja felül');
  await B.restore(); let q = await B.ask();
  ok(/1 adat eltér/.test(q) && q.includes('hossz: itt 55 cm, a Drive-on 91 cm') && ['Mindkettő maradjon', 'Ami ezen a telefonon van', 'Ami a Drive-on van', 'Mégse'].every(x => q.includes(x)), 'D: kérdez, és mutatja az eltérést: ' + q);
  ok(await B.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#importAsk button')].every(b => b.getBoundingClientRect().height >= 40)), 'D: a kérdés 360 px-en elfér, a gombok legalább 40 px magasak');
  if (process.env.SHOTS) await B.p.locator('#importAsk').screenshot({ path: path.join(process.env.SHOTS, 'drive-utkozes.png') });
  await B.answer('Mindkettő maradjon'); l = await B.data(); d = await drive();
  ok(l.catches.length === 104 && [55, 91].every(n => l.catches.some(c => c.id.startsWith('a5') && c.l === n && (c.id === 'a5' || c.id.startsWith('a5-')))), 'D: mindkét változat megmaradt');
  ok(d.logs[0].catches.length === 104 && d.photos.length === 206 && !d.binned.length, 'D: a Drive-on is mindkettő, a fotók hiánytalanok');
  await A.sync(); await A.restore(); q = await A.ask(); if (q) await A.answer('Betöltés'); l = await A.data();
  ok(!/eltér/.test(q) && l.catches.length === 104 && [55, 91].every(n => l.catches.some(c => c.id.startsWith('a5') && c.l === n)), 'D: a másik telefon a döntést átveszi, nem kérdez újra, nem kettőz');
  await A.ctx.close(); await B.ctx.close();

  // D: the other two answers, without a common past
  for (const [label, want] of [['Ami ezen a telefonon van', 50], ['Ami a Drive-on van', 60]]) {
    await start('D: ' + label);
    const one = mkLog('a', 2, 1000), two = mkLog('a', 2, 2000); one.catches[0].l = 60; one.catches[0].note = 'csak a Drive-on'; two.catches[0].l = 50; two.catches[1].wx = { temp: 5 };
    one.lures = [{ id: 'cs', name: 'Shad', type: 'gumi', size: 10 }]; two.lures = [{ id: 'cs', name: 'Shad', type: 'gumi', color: 'zold' }];
    await native.log('A', one); await native.sync('A');
    const X = await phone('X', two); await X.signIn(); await X.restore(); await X.answer(label); l = await X.data();
    ok(l.catches.length === 2 && l.catches[0].l === want && l.catches[0].note === 'csak a Drive-on', `„${label}”: ${l.catches[0].l} cm, a hiányzó megjegyzés is átjött`);
    ok(l.catches[1].wx && l.lures.length === 1 && l.lures[0].size === 10 && l.lures[0].color === 'zold', 'C: azonos id nem kettőződik; a saját időjárás nem ütközés, a csali adatai kiegészülnek');
    ok((await drive()).logs.length === 1, 'egy napló a Drive-on'); await X.ctx.close();
  }

  // A: the larger log is the local one, the 3 remote catches must survive just the same
  await start('A: 100 helyi + 3 távoli');
  await native.log('A', mkLog('b', 3, 1000)); await native.sync('A');
  B = await phone('B', mkLog('a', 100, 9000)); await B.signIn(); d = await drive(); ok(d.logs[0].catches.length === 3 && !d.binned.length, 'a nagyobb helyi napló sem írja felül a 3 fogásosat');
  await B.restore(); await B.answer('Betöltés'); l = await B.data(); d = await drive();
  ok(l.catches.length === 103 && d.logs[0].catches.length === 103 && d.photos.length === 206 && !d.binned.length, 'A: 100 + 3 = 103, minden fotó megvan');
  await B.ctx.close();

  // a merge that could not be saved on the phone must not count as merged
  await start('nem mentett összefésülés');
  await native.log('A', mkLog('a', 10, 1000)); await native.sync('A');
  B = await phone('B', mkLog('b', 1, 2000)); await B.signIn(); await B.restore(); await B.p.evaluate(() => { window.__broken = true; });
  await B.p.locator('#importAsk button', { hasText: 'Betöltés' }).click(); await sleep(1800); await native.sync('B'); d = await drive();
  ok(d.logs.length === 1 && d.logs[0].catches.length === 10 && !d.binned.length && (await B.p.locator('#backupMsg').innerText()).includes('változatlan maradt'), 'ha az összefésült napló nem menthető a telefonra, a Drive-on semmi nem változik');
  await B.ctx.close();

  // F: an empty phone restores, and cannot upload even if asked to
  await start('F: üres telefon');
  await native.log('A', mkLog('a', 5, 1000)); await native.sync('A');
  B = await phone('B', { species: [], catches: [], rev: 5000 }); await B.sync(); await post('/phone/B/keepBoth'); d = await drive();
  ok(d.logs.length === 1 && d.logs[0].catches.length === 5 && d.photos.length === 10, 'F: üres napló nem ír a Drive-ra');
  await B.signIn(); ok((await B.ask()).includes('5 új fogás'), 'F: bejelentkezéskor a visszaállítás indul'); await B.answer('Betöltés'); ok((await B.data()).catches.length === 5, 'F: mind az 5 fogás visszajött'); await B.ctx.close();
  await native.log('A', { species: [], catches: [], rev: 9e12 }); let r = await native.sync('A'); ok(r.last.state === 'remote' && (await drive()).logs[0].catches.length === 5, 'F: ha a saját telefon naplója ürül ki, a mentés akkor is marad');

  // G: interrupted or damaged uploads
  await start('G: megszakított feltöltés');
  const log5 = mkLog('a', 5, 1000), log6 = mkLog('a', 6, 2000);
  await native.log('A', log5); await native.sync('A'); await native.log('A', log6);
  for (const x of ['cut-media', 'cut-log', 'corrupt-log']) { await post('/ctl/fault', x); r = await native.sync('A'); d = await drive();
    ok(r.last.state === 'error' && d.logs.length === 1 && d.logs[0].catches.length === 5 && d.photos.length >= 10 && !d.binned.length, `G: ${x}: hiba, az előző mentés sértetlen (${r.r})`); }
  await post('/ctl/fault', ''); r = await native.sync('A'); d = await drive(); ok(r.last.state === 'synced' && d.logs.length === 1 && d.logs[0].catches.length === 6 && orderly(d.history), 'G: a következő mentés rendben végigmegy');
  await native.log('A', mkLog('a', 7, 3000)); await post('/ctl/fault', 'lose-answer'); await native.sync('A'); await post('/phone/A/restart'); await native.log('A', mkLog('a', 8, 4000)); r = await native.sync('A'); d = await drive();
  ok(r.last.state === 'synced' && d.logs.length === 1 && d.logs[0].catches.length === 8, 'G: elveszett válasz és újraindítás után felismeri a saját félbemaradt mentését');

  // H: a log on Drive that cannot be read
  for (const [name, text] of [['csonka', '{"species":[],"catches":[{"id":"r1"'], ['nem napló', '{"valami":1}']]) {
    await start('H: sérült távoli napló, ' + name);
    await post('/ctl/putLog', { text, props: { catches: '50', rev: '1', device: 'masik' } });
    B = await phone('B', mkLog('b', 3, 2000)); await B.signIn(); await B.restore(); await B.sync(); d = await drive();
    ok(d.live.length === 1 && d.live[0].text === text && (await B.box()).includes('sérült'), 'H: nem írja felül, szól, hogy sérült');
    await B.p.locator('#gAcct button', { hasText: 'Új mentés készítése mellé' }).click(); await B.until(() => document.querySelector('#gAcct').innerText.includes('Minden fent van')); d = await drive();
    ok(d.logs.length === 1 && d.logs[0].catches.length === 3 && d.aside.length === 1 && d.aside[0].text === text, 'H: döntés után az új mentés elkészül, a sérült fájl más néven megmarad'); await B.ctx.close();
  }

  // J: both phones know the same backup and save at the same moment
  await start('J: egyidejű mentés');
  const base = mkLog('a', 10, 1000); await native.log('A', base); await native.sync('A');
  B = await phone('B', { species: [], catches: [], rev: 1 }); await B.signIn(); await B.answer('Betöltés');
  const plus = (x, id) => { const n = mkLog(id, 1, Date.now()); return { ...x, rev: n.rev, species: x.species.concat(n.species.map(s => ({ ...s, name: 'Csuka' }))), catches: x.catches.concat(n.catches) }; };
  ok((await native.sync('A')).last.state === 'synced' && (await native.sync('B')).last.state === 'synced' && (await drive()).history.filter(x => x === 'new fogasnaplo.json').length === 1, 'két azonos tartalmú telefon nem kérdezgeti egymást, és nem tölt fel újra');
  const inB = await B.data(); await B.ctx.close(); await native.log('A', plus(base, 'x')); await native.log('B', plus(inB, 'z'));
  await post('/ctl/hook', 'B'); r = await native.sync('A'); d = await drive();
  ok(d.logs.length === 2 && d.logs.some(x => x.catches.some(c => c.id === 'x0')) && d.logs.some(x => x.catches.some(c => c.id === 'z0')) && !d.binned.length, 'J: két egyidejű mentés: mindkét napló megmarad a Drive-on');
  ok(r.last.state === 'remote', 'J: a telefon jelzi, hogy össze kell fésülni');
  const C = await phone('C', { species: [], catches: [], rev: 1 }); await C.signIn(); await C.answer('Betöltés'); d = await drive();
  ok((await C.data()).catches.length === 12 && d.logs.length === 1 && d.logs[0].catches.length === 12 && d.photos.length === 24 && !d.binned.length, 'J: összefésülve 10 + 1 + 1 = 12 fogás, minden fotóval'); await C.ctx.close();

  // two phones created the folder at the same time: the second folder's log is found too
  await start('két mappa'); await native.log('A', mkLog('a', 4, 1000)); await native.sync('A');
  await post('/ctl/putLog', { newFolder: true, text: JSON.stringify(mkLog('m', 2, 1)), props: { catches: '2', rev: '1', device: 'masik' } });
  await native.log('A', mkLog('a', 5, 2000)); r = await native.sync('A'); ok(r.last.state === 'remote' && r.last.catches === 2 && (await drive()).logs.length === 2, 'a második „Kapás mentés” mappa naplóját is észreveszi');

  // the log suddenly lost most of its catches on the same phone; the photo of one deleted catch goes, the rest stays
  await start('törlés és eltűnt fogások'); await native.log('A', mkLog('a', 20, 1000)); await native.sync('A');
  const less = mkLog('a', 20, 2000); less.catches.splice(3, 1); await post('/phone/A/writeLog', less); await native.sync('A'); d = await drive();
  ok(d.logs[0].catches.length === 19 && d.binned.sort().join() === 'a-3.jpg,thumb-a-3.jpg' && orderly(d.history), 'K: a törölt fogás fotója az új mentés után a kukába megy, más nem');
  await post('/phone/A/writeLog', mkLog('a', 2, 3000)); r = await native.sync('A'); d = await drive(); ok(r.last.shrunk && d.logs[0].catches.length === 19 && d.photos.length === 38, 'ha a fogások több mint fele eltűnt, nem ment rá: kérdez');
  r = await native.sync('A', 'keepBoth'); d = await drive(); ok(r.last.state === 'synced' && d.logs[0].catches.length === 2 && JSON.parse(d.aside[0].text).catches.length === 19 && d.photos.length === 38, '„Én töröltem, mentsd így”: a régi napló és a fotók is megmaradnak');

  // a deleted catch comes back from the phone's own earlier states (LogStore): Drive gets it again with its pictures, the other phone is not asked
  await start('törölt fogás visszahozva'); A = await phone('A', mkLog('a', 6, 1000)); await A.signIn(); const six = await A.data(); B = await phone('B', { species: [], catches: [], rev: 1 }); await B.signIn(); await B.answer('Betöltés');
  await A.edit("d => { d.catches = d.catches.filter(c => c.id !== 'a2'); }"); await A.sync(); d = await drive(); ok(d.logs[0].catches.length === 5 && d.binned.sort().join() === 'a-2.jpg,thumb-a-2.jpg', 'visszahozás előtt: a törölt fogás fotója a Drive kukájában');
  await A.p.evaluate(p => { window.__past = p; }, { ...six, when: { a2: Date.now() } }); await A.p.locator('#lostBox button', { hasText: 'Megnézem, mi hiányzik' }).click(); ok(await A.p.locator('#lostBox .lost-r').count() === 1, 'a törölt fogás a listában');
  await A.p.locator('#lostBox .lost-r button').click(); await A.sync(); d = await drive(); l = await A.data(); f = await A.files();
  ok(l.catches.length === 6 && JSON.stringify(l.catches.find(c => c.id === 'a2').media) === JSON.stringify(six.catches[2].media) && f['photos/a-2.jpg'] === 900, 'visszahozva: a fogás a fotójával a naplóban');
  ok(d.logs.length === 1 && d.logs[0].catches.length === 6 && d.photos.length === 12 && orderly(d.history), 'visszahozás után a Drive-on is mind a 6 fogás és a 12 fájl');
  await B.sync(); ok(!(await B.ask()) && (await B.data()).catches.length === 6 && (await drive()).logs[0].catches.length === 6, 'a másik telefon közben semmit nem veszített'); await A.ctx.close(); await B.ctx.close();

  // a small log is worth as much: lost on the phone, then one new catch
  for (const [had, left, asks] of [[4, 0, true], [1, 0, true], [3, 1, true], [2, 1, false]]) {
    await start(`kis napló: ${had} fogásból ${left} maradt`); await native.log('A', mkLog('a', had, 1000)); await native.sync('A');
    const now = mkLog('a', left, 2000), one = mkLog('n', 1, 2000); now.species.push(...one.species); now.catches.push(...one.catches);
    await native.log('A', now); r = await native.sync('A'); d = await drive();
    if (asks) ok(r.last.state === 'remote' && r.last.shrunk && r.last.gone === had - left && d.logs.length === 1 && d.logs[0].catches.length === had && d.photos.length === 2 * had && !d.binned.length, `N1: nem írja felül, a ${had} fogás és a fotóik a Drive-on maradnak`);
    else ok(r.last.state === 'synced' && d.logs[0].catches.length === 2, 'N1: egy fogás törlése kettőből: kérdés nélkül ment');
  }

  // a picture the log names but this phone does not have
  await start('hiányzó helyi fotó'); await native.log('A', mkLog('a', 3, 1000)); await post('/phone/A/delFile', 'photos/a-1.jpg'); r = await native.sync('A'); d = await drive();
  ok(r.last.state === 'synced' && r.last.lost === 1 && r.last.up === 5 && r.last.total === 6 && d.photos.length === 5, 'N2: a sehol meg nem lévő fotót nem számolja feltöltöttnek (5/6, 1 hiányzik)');
  await post('/phone/A/putFile', 'photos/a-1.jpg 900'); r = await native.sync('A'); ok(r.last.lost === 0 && r.last.up === 6 && (await drive()).photos.length === 6, 'N2: ha a fotó előkerül, felmegy, és a jelzés megszűnik');
  await post('/phone/A/delFile', 'photos/a-1.jpg'); r = await native.sync('A'); ok(r.last.lost === 0 && r.last.up === 6 && (await drive()).photos.length === 6, 'N2: ami a Drive-on megvan, az nem hiányzik');

  // Google's own phone backup restores 1280 px copies under the original names
  await start('kicsinyített fotók'); await native.log('A', mkLog('a', 2, 1000)); await native.sync('A');
  await post('/phone/A/putFile', 'photos/a-0.jpg 300'); await post('/phone/A/writeLog', mkLog('a', 2, 2000)); await native.sync('A'); d = await drive();
  ok(d.live.find(x => x.name === 'a-0.jpg').size === '900', 'a kisebb helyi másolat nem írja felül a teljes méretű fotót'); await native.sync('A', 'restore'); ok(JSON.parse(await post('/phone/A/files'))['photos/a-0.jpg'] === 900, 'visszaállításkor a teljes méretű jön le');

  // an installation from before the fix: its own backup continues, another phone's does not
  await start('régi verzió után'); await native.log('A', mkLog('a', 3, 1000)); await native.sync('A'); await post('/phone/A/forgetState'); await native.log('A', mkLog('a', 4, 2000)); r = await native.sync('A'); d = await drive();
  ok(r.last.state === 'synced' && d.logs.length === 1 && d.logs[0].catches.length === 4, 'frissítés után a saját korábbi mentését kérdés nélkül folytatja');
  await native.log('B', mkLog('b', 9, 9e12)); r = await native.sync('B'); ok(r.last.state === 'remote' && (await drive()).logs[0].catches.length === 4, 'idegen mentésre a frissítés után sem ír rá');
  const old = (await drive()).files.find(x => x.trashed && x.name === 'fogasnaplo.json'); await post('/ctl/untrash', old.id); r = await native.sync('A'); d = await drive();
  ok(r.last.state === 'remote' && d.logs.length === 2, 'a kukából kézzel visszahozott naplót nem dobja ki újra');

  // left with the back button and opened again while the page before was still waiting for an answer (test build 1082: 18 catches became 17)
  await start('régi lap a Drive mellett'); const X = await phone('X', mkLog('a', 16, 1000)); await X.signIn(); await X.p.evaluate(() => { window.__fnQuick({ sp: 'spa' }); window.__fnBack(); });
  const nu = await X.ctx.newPage(); nu.on('pageerror', e => errs.push('X: ' + e.message)); await nu.route('https://**/*', r => r.abort()); await nu.goto(`http://127.0.0.1:${WEB}/index.html`); await nu.waitForFunction(() => window.__fnGo);
  const send = async p => { await sleep(700); const n = await p.evaluate(() => window.__runs || 0); await p.evaluate(() => window.FogasnaploAndroid.driveSync(false)); await p.waitForFunction(n => (window.__runs || 0) > n, n, { timeout: 20000 }); };
  await post('/phone/X/putFile', 'photos/uj.jpg 900'); await post('/phone/X/putFile', 'thumbs/uj.jpg 90');
  await nu.evaluate(() => { window.__fnQuick({ sp: 'spa' }); window.__fnPhoto({ src: 'file:///X/photos/uj.jpg', thumb: 'file:///X/thumbs/uj.jpg' }); document.querySelector('#sheet .sheet-actions .btn-main').click(); }); await send(nu);
  d = await drive(); ok(d.logs[0].catches.length === 18 && d.photos.includes('uj.jpg'), 'újranyitás után 18 fogás a Drive-on, az új fotóval');
  await X.p.evaluate(() => { window.__fnLocation({ lat: 46.25, lng: 20.15, acc: 8 }); }); await send(X.p); await send(nu); d = await drive();
  ok(d.logs.length === 1 && d.logs[0].catches.length === 18 && d.photos.length === 34 && !d.binned.length && (await X.data()).catches.length === 18, `a régi lap késői mentése és szinkronja után is 18 fogás a Drive-on és a telefonon, fotó nincs a kukában (${d.logs[0].catches.length}, ${d.binned.length})`);
  const Y = await phone('Y', { species: [], catches: [], rev: 1 }); await Y.signIn(); await Y.answer('Betöltés'); l = await Y.data(); f = await Y.files();
  ok(l.catches.length === 18 && f['photos/uj.jpg'] === 900, 'másik telefonra visszaállítva: 18 fogás, az új fotóval'); await X.ctx.close(); await Y.ctx.close();

  ok(errs.length === 0, 'nincs JS-hiba ' + errs.join(' | '));
  await b.close(); h.stdin.end(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `Drive: ${fails} HIBA` : 'Drive: MIND RENDBEN'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e.stack || e)); process.exit(1); });
