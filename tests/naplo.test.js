// No catch and no picture may be lost, however the app is left, stopped and opened again (test build 1082: 18 catches became 17 after leaving with the
// back button and coming back). The real page (index.html), several of them at once, over the real LogStore.java: opening the app is a new page, stopping
// it is killing the process that holds LogStore, with localStorage as it had last reached the disk. Only made-up data, nothing leaves 127.0.0.1.
// Needs a JDK (17+). Run: cd tests && node naplo.test.js
const { chromium } = require('playwright');
const { compile } = require('./java');
const crypto = require('crypto'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), ASSETS = path.join(ROOT, 'app/src/main/assets'), JAVA = path.join(ROOT, 'app/src/main/java/hu/fogasnaplo/app');
const WEB = 'http://127.0.0.1:17851', TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kapas-naplo-'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const line = p => new Promise((r, j) => { p.stdout.once('data', d => r(String(d).trim())); p.once('exit', c => j(new Error('java: ' + c))); });

// how the page before is treated when the app is opened again
const CLOSED = { t: 'a régi lap lezárva' };                                        // MainActivity: it ends before the new one starts
const ALIVE = { t: 'a régi lap tovább él', stays: true };                          // as in 1082; its file writes are refused (LogStore)
const NAKED = { t: 'a régi lap tovább él, natív védelem nélkül', stays: true, any: true }; // and even the file is taken from it: only the page protects the log

// n catches, two hours old or more, each with a picture on the disk when `dir` is given
function makeLog(n, dir) {
  const y = new Date().getFullYear(), at = i => new Date(Math.max(Date.now() - (n - i + 2) * 36e5, new Date(y, 0, 1).getTime())).toISOString();
  return { species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }], rev: 1000, catches: Array.from({ length: n }, (_, i) => ({ id: 'c' + i, sp: 's' + (1 + i % 2), at: at(i), y, t: true, l: 40 + i, wx: { key: 'x' },
    ...(dir ? (m => (age(dir, [m.src, m.thumb]), { media: [m], photo: m }))(picture(dir, 'p' + i)) : {}) })) };
}
function picture(dir, name) { // its files, as the app writes them
  const m = {}; for (const [k, d] of [['src', 'photos'], ['thumb', 'thumbs']]) { const f = path.join(dir, d, name + '.jpg');
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, crypto.randomBytes(300)); m[k] = `file:///data/${d}/${name}.jpg`; }
  return m;
}
// the clean-up leaves a picture alone for an hour after it was taken; from here on it is older than that, and only the log (or the open editor) protects it
function age(dir, uris) { const at = new Date(Date.now() - 72e5); for (const u of uris) { const f = path.join(dir, u.replace('file:///data/', '')); if (fs.existsSync(f)) fs.utimesSync(f, at, at); } }

(async () => {
  const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
  http.createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, WEB).pathname));
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' });
    if (f.endsWith('.html')) r.end(fs.readFileSync(f, 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')); else fs.createReadStream(f).pipe(r); // the bridge below is a server
  }).listen(17851, '127.0.0.1').unref();
  const run = await compile([path.join(JAVA, 'LogStore.java'), path.join(__dirname, 'naplo/LogHarness.java')], path.join(TMP, 'out')), LOG = 'hu.fogasnaplo.app.LogHarness';
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const errs = []; let phones = 0;

  /* ---------- a phone ---------- */
  async function phone(log, how = CLOSED, slow = 0) {
    const dir = path.join(TMP, 'phone' + (++phones)); fs.mkdirSync(dir, { recursive: true });
    if (typeof log === 'function') log = log(dir);
    fs.writeFileSync(path.join(dir, 'naplo.json'), JSON.stringify(log));
    const t = { dir, pages: [], how };
    // the app's process starts; ls: localStorage as it was on the disk
    t.boot = async ls => {
      t.java = run(LOG, 'serve', dir); const H = 'http://127.0.0.1:' + await line(t.java);
      t.ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 360, height: 800 }, storageState: { cookies: [], origins: [{ origin: WEB, localStorage: ls }] } });
      t.ctx.setDefaultTimeout(8000); await t.ctx.route('https://**/*', r => r.abort()); // no network: the weather stays „pending”
      await t.ctx.addInitScript(({ H, any }) => { if (location.href === 'about:blank') return;
        const id = crypto.randomUUID(), call = (what, body) => { const x = new XMLHttpRequest(); x.open('POST', `${H}/${what}?${id}`, false); x.send(body || ''); if (x.status !== 200) throw new Error(what); return x.responseText; };
        call('own'); // MainActivity.takeOver(), before the page starts
        let hid = false; Object.defineProperty(document, 'hidden', { get: () => hid });
        window.__hide = v => { hid = v; document.dispatchEvent(new Event('visibilitychange')); };
        window.__n = { picks: [], gone: [], late: 0, swept: 0 };
        window.FogasnaploAndroid = { isNight: () => false, setTheme() {}, setReminders() {}, getLocation() {}, saveThumb: () => '', readLog: () => call('read'),
          writeLog: j => { if (any) call('own'); return call('write', j) === 'true'; }, keepOpen: j => { call('keepOpen', j); }, readOpen: () => call('open'),
          findLost: () => { const r = JSON.parse(call('lost')); setTimeout(() => window.__fnLost(r), 0); }, forgetLost: () => { call('forget'); }, keepBrokenLog: s => call('broken', s) === 'true', saveBrokenLog() {},
          cleanup: j => { if (any) call('own'); call('cleanup', j); window.__n.swept++; }, deletePhoto: u => { window.__n.gone.push(u); call('delete', u); }, pickPhoto: s => { window.__n.picks.push(s); }, latePhoto: () => { window.__n.late++; } };
      }, { H, any: !!how.any });
    };
    t.page = () => t.pages[t.pages.length - 1];
    // the app is opened: a new page, in the same process and on the same thread as the ones before it, as on Android
    t.open = async () => {
      const old = t.pages.filter(p => !p.isClosed());
      if (!how.stays) { for (const p of old) await p.close(); old.length = 0; }
      const next = old.length ? t.ctx.waitForEvent('page') : t.ctx.newPage(); if (old.length) await old[0].evaluate(() => { window.open('about:blank'); });
      const p = await next;
      p.on('pageerror', e => errs.push(e.message));
      if (slow) await (await t.ctx.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow });
      await p.goto(WEB + '/index.html');
      await p.waitForFunction(() => document.readyState === 'complete' && !!window.__fnQuick, null, { timeout: 30000 });
      if (!await p.evaluate(() => !!window.FogasnaploAndroid)) throw new Error('a lap híd nélkül indult');
      t.pages.push(p); return p;
    };
    // what of localStorage is on the disk now; a kill without it goes back to the last time it was
    t.flush = async () => { t.disk = (await t.ctx.storageState()).origins.flatMap(o => o.localStorage); };
    t.kill = async () => { t.java.kill('SIGKILL'); await t.ctx.close(); t.pages = []; await t.boot(t.disk); };
    t.end = async () => { t.java.kill(); await t.ctx.close(); };
    t.log = (p = t.page()) => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    t.file = () => JSON.parse(fs.readFileSync(path.join(dir, 'naplo.json'), 'utf8'));
    t.kept = async s => { const f = path.join(dir, 'nyitva.json'); for (let i = 0; i < 100 && !(fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes(s)); i++) await sleep(50); }; // the open editor's file has it (0.3 s after typing)
    t.disk = [{ name: 'fogasnaplo.welcome', value: '1' }, { name: 'fogasnaplo.v1', value: JSON.stringify(log) }];
    await t.boot(t.disk); return t;
  }
  const ids = l => l.catches.map(c => c.id).sort().join();
  // a quick catch (the way the widget's „+ hal” makes one); the answer of the location is still to come. Then the editor is left with the back button
  async function quick(t, p = t.page(), sp = 's1') {
    const had = new Set((await t.log(p)).catches.map(c => c.id)); await p.evaluate(sp => window.__fnQuick({ sp }), sp);
    const c = (await t.log(p)).catches.find(c => !had.has(c.id)); if (!c) throw new Error(`az új fogás nincs a naplóban (előtte ${had.size}, utána ${(await t.log(p)).catches.length})`); await p.evaluate(() => window.__fnBack()); return c.id;
  }
  const swept = t => t.page().waitForFunction(() => window.__n.swept, null, { timeout: 20000 }); // the page's clean-up of pictures, 0.8 s after its start, is over
  const late = p => p.isClosed() ? null : p.evaluate(() => { window.__fnLocation({ lat: 46.25, lng: 20.15, acc: 8 }); });
  // out of the app with the back button: the page has nothing left to close
  const back = async t => { for (let i = 0; i < 6; i++) if (!await t.page().evaluate(() => window.__fnBack())) return; throw new Error('a Vissza gomb nem lép ki'); };
  // every catch the user has seen is in the open page, in the file, and after the app was killed and started again; no picture is missing or changed
  async function whole(t, want, msg, pics) {
    await sleep(600); if (pics) age(t.dir, pics.keys()); // the last automatic save has reached the file too
    const has = l => want.filter(id => !l.catches.some(c => c.id === id)).length, n = l => l.catches.length;
    const ls = await t.log(), file = t.file(); await t.kill(); await t.open(); await swept(t); const again = await t.log();
    const lost = [ls, file, again].map(has), bad = !pics ? [] : again.catches.flatMap(c => (c.media || []).flatMap(m => [m.src, m.thumb])).filter(u => { const f = path.join(t.dir, u.replace('file:///data/', '')); return !fs.existsSync(f) || (pics.get(u) && pics.get(u) !== sha(f)); });
    const miss = !pics ? 0 : [...pics.keys()].filter(u => !JSON.stringify(again).includes(u)).length;
    ok(!lost.some(Boolean) && n(again) === want.length && !bad.length && !miss, `${msg}: ${want.length} fogás` + (pics ? `, ${pics.size} képfájl` : '') +
      ` (telefonon ${n(ls)}, fájlban ${n(file)}, újraindítás után ${n(again)}${pics ? `, hiányzó kép ${bad.length + miss}` : ''})`);
  }
  const pictures = (dir, l) => new Map(l.catches.flatMap(c => (c.media || []).flatMap(m => [m.src, m.thumb])).map(u => [u, sha(path.join(dir, u.replace('file:///data/', '')))]));

  /* ---------- the cases ---------- */
  const all = l => l.catches.map(c => c.id);
  const cases = [];
  for (const how of [CLOSED, ALIVE, NAKED]) {
    cases.push(async () => { // the recorded one: two pages
      const t = await phone(makeLog(16), how), a = await t.open(), want = all(await t.log());
      want.push(await quick(t)); await back(t); await t.open(); want.push(await quick(t)); await late(a);
      await whole(t, want, `18 fogás, Vissza, újranyitás, késői válasz (${how.t})`); await t.end();
    });
    cases.push(async () => { // as reported: 18 catches, back, reopened, 17: the late answer belongs to the page before the last
      const t = await phone(makeLog(16), how), a = await t.open(), want = all(await t.log());
      want.push(await quick(t)); await back(t); const p2 = await t.open(); want.push(await quick(t)); await back(t); const p3 = await t.open();
      const seen = (await t.log(p3)).catches.length; await late(a); await late(p2);
      ok(seen === 18 && (await t.log(p3)).catches.length === 18, `18 fogással újranyitva, utána érkezik a két régi lap válasza: 18 marad (${how.t})`);
      await whole(t, want, `három megnyitás egymás után (${how.t})`); await t.end();
    });
    cases.push(async () => { // over and over, quickly
      const t = await phone(makeLog(18), how), want = all(await phoneLog(t));
      const old = []; for (let i = 0; i < 6; i++) { old.push(t.page()); want.push(await quick(t)); await back(t); await t.open(); }
      for (const p of old.reverse()) await late(p); await late(t.page());
      await whole(t, want, `6 gyors kilépés és újranyitás, a válaszok fordított sorrendben (${how.t})`); await t.end();
    });
    cases.push(async () => { // deleted since: the late answer must not bring it back
      const t = await phone(makeLog(17), how), a = await t.open(), want = all(await t.log()), id = await quick(t); await back(t); const p = await t.open();
      await openCatch(p, id); await p.locator('#sheet .danger-link').click(); await p.locator('#sheet .confirm .yes').click(); await late(a);
      await whole(t, want, `közben törölt fogást a régi lap késői válasza sem hozza vissza (${how.t})`); await t.end();
    });
    cases.push(async () => { // with pictures
      let log; const t = await phone(d => log = makeLog(16, d), how), a = await t.open(), want = all(log), pics = pictures(t.dir, log);
      want.push(await quick(t)); await back(t); const p = await t.open();
      const id = await quickWithPhoto(t, p, 'uj', pics); want.push(id); await late(a);
      if (!a.isClosed()) await a.evaluate(k => window.FogasnaploAndroid.cleanup(JSON.stringify(k)), [...pics.keys()].filter(u => !u.includes('uj'))); // the old page's clean-up does not know the new picture
      await back(t); await t.open(); await swept(t);
      await whole(t, want, `fotós napló, új fogás fotóval, a régi lap mentése és takarítása után (${how.t})`, pics); await t.end();
    });
  }
  const phoneLog = async t => { await t.open(); return t.log(); };
  // a catch with a picture: camera, then „Mentés”
  async function quickWithPhoto(t, p, name, pics) {
    const had = new Set((await t.log(p)).catches.map(c => c.id)); await p.evaluate(() => window.__fnQuick({ sp: 's2' }));
    await p.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); const m = picture(t.dir, name); for (const u of [m.src, m.thumb]) pics.set(u, sha(path.join(t.dir, u.replace('file:///data/', ''))));
    await p.evaluate(m => window.__fnPhoto(m), m); await p.locator('#sheet .btn-main', { hasText: 'Mentés' }).click();
    const c = (await t.log(p)).catches.find(c => !had.has(c.id)); age(t.dir, [m.src, m.thumb]); return c.id;
  }

  // stopped in the middle: the app is killed at the moment the catch appears on the screen, and localStorage had not reached the disk since the start
  cases.push(async () => {
    const t = await phone(makeLog(17)), want = all(await phoneLog(t)); await t.flush();
    const had = new Set(want); await t.page().evaluate(() => { window.__fnQuick({ sp: 's1' }); }); const now = await t.log(); t.java.kill('SIGKILL');
    want.push(now.catches.find(c => !had.has(c.id)).id); await t.kill(); await t.open(); const l = await t.log();
    ok(l.catches.length === 18 && ids(l) === want.slice().sort().join(), `mentés közbeni leállás: a képernyőn megjelent 18. fogás az azonnal leállított appban is megvan (${l.catches.length})`);
    // and five times in a row
    for (let i = 0; i < 5; i++) { await t.flush(); const h = new Set((await t.log()).catches.map(c => c.id)); await t.page().evaluate(() => { window.__fnQuick({ sp: 's1' }); }); want.push((await t.log()).catches.find(c => !h.has(c.id)).id); await t.kill(); await t.open(); }
    await whole(t, want, 'mentés közbeni leállás ötször egymás után'); await t.end();
  });
  // a page closed while it is still working on the save: the log is whole, and what had been there stays
  cases.push(async () => {
    const t = await phone(makeLog(18)), want = all(await phoneLog(t));
    for (let i = 0; i < 6; i++) { const p = t.page(); const f = p.evaluate(() => { window.__fnQuick({ sp: 's1' }); }).catch(() => {}); if (i % 2) await sleep(i * 4); await p.close(); await f; t.pages = []; await t.open(); const l = await t.log();
      if (want.some(id => !l.catches.some(c => c.id === id))) { ok(false, 'bezárás mentés közben: eltűnt fogás'); return t.end(); } want.splice(0, want.length, ...all(l)); }
    await whole(t, want, 'a lap mentés közben záródik be (6×)'); await t.end();
  });
  // to the background and back, with an answer arriving meanwhile
  cases.push(async () => {
    const t = await phone(makeLog(17)), want = all(await phoneLog(t)), p = t.page(), id = await quick(t); want.push(id);
    await t.flush(); await p.evaluate(() => window.__hide(true)); await late(p); await p.evaluate(() => window.__hide(false)); await p.evaluate(() => window.__hide(true));
    await t.kill(); await t.open(); let l = await t.log();
    ok(l.catches.length === 18 && l.catches.find(c => c.id === id).gps, 'háttérbe küldés közben érkezett hely is megmarad, ha a rendszer utána leállítja az appot (18 fogás)');
    for (let i = 0; i < 4; i++) { const q = t.page(); await q.evaluate(() => window.__hide(true)); await q.evaluate(() => window.__hide(false)); want.push(await quick(t)); }
    await whole(t, want, 'háttérbe küldés és visszatérés 4×, közben új fogások'); await t.end();
  });
  // a slow phone: the page before is still busy when the app is opened again
  for (const how of [CLOSED, ALIVE]) cases.push(async () => {
    const t = await phone(makeLog(900), how, 6), a = await t.open(), want = all(await t.log());
    want.push(await quick(t)); const busy = late(a).catch(() => {}); await t.open(); want.push(await quick(t)); await busy;
    await whole(t, want, `lassú telefon (6×), hosszú napló, újranyitás a régi lap munkája közben (${how.t})`); await t.end();
  });
  // the clock was set back: the newest save still counts as the newest
  cases.push(async () => {
    const l = makeLog(17); l.rev = Date.now() + 864e5; const t = await phone(l), want = all(await phoneLog(t)); await t.flush(); want.push(await quick(t)); want.push(await quick(t)); await sleep(600);
    ok(t.file().rev > l.rev, 'visszaállított telefonóra: a mentések sorszáma akkor is nő'); await whole(t, want, 'visszaállított telefonóra, majd leállás'); await t.end();
  });

  /* ---------- pictures on their way ---------- */
  cases.push(async () => { // "Régi fotókból": the system stops the app while the fish are being given
    let log; const t = await phone(d => log = makeLog(17, d)), p = await t.open(), pics = pictures(t.dir, log), want = all(log); await p.evaluate(() => window.__fnGo('list')); await p.click('#addBulk');
    const got = []; const send = async (q, k, more) => { const m = picture(t.dir, 'regi' + k); for (const u of [m.src, m.thumb]) pics.set(u, sha(path.join(t.dir, u.replace('file:///data/', '')))); got.push(m); await q.evaluate(m => window.__fnPhoto(m), { ...m, taken: '2021:06:1' + k + ' 05:14:00', more }); };
    await send(p, 1, true); await send(p, 2, true); await p.waitForTimeout(100); await t.kill();
    const q = await t.open(); ok(await q.evaluate(() => window.__n.late) === 1, 'régi fotókból, leállás a képek átvétele közben: az app rákérdez a hiányzó képre'); await q.evaluate(() => window.__fnPhoto({}));
    ok(/1\. kép \/ 2/.test(await q.locator('#bulk').innerText()) && /nem minden kép érkezett meg/.test(await q.locator('#bulk').innerText()), 'a már átvett képek megmaradtak, és szól, hogy lehet, hogy nem mind érkezett meg');
    await q.locator('#bulk .pill').first().click(); await q.waitForTimeout(500); age(t.dir, got.flatMap(m => [m.src, m.thumb])); await t.kill();
    const r = await t.open(); await swept(t); ok(/2\. kép \/ 2/.test(await r.locator('#bulk').innerText()), 'még egy leállás: ott folytatja, ahol abbahagyta');
    await r.locator('#bulk .pill').first().click(); await r.locator('#bulk .btn-main', { hasText: 'Mentés' }).click(); await r.waitForTimeout(300);
    const L = await t.log(), n = L.catches.filter(c => !want.includes(c.id)); ok(n.length === 2 && n.every((c, k) => c.media[0].src === got[k].src && c.at.startsWith('2021-06-1' + (k + 1))), 'a két régi fogás a fotójával a naplóban', n); n.forEach(c => want.push(c.id));
    await whole(t, want, 'régi fotókból, két leállás, mentés', pics); await t.kill(); const z = await t.open(); ok(await z.locator('#bulkWrap').isHidden(), 'mentés után nem nyílik újra'); await t.end();
  });
  cases.push(async () => { // the system stops the app behind the camera
    let log; const t = await phone(d => log = makeLog(17, d)), p = await t.open(), pics = pictures(t.dir, log), want = all(log);
    await p.evaluate(() => window.__fnQuick({ sp: 's1' })); const id = (await t.log()).catches.find(c => !want.includes(c.id)).id; want.push(id);
    await p.locator('#edL').fill('62'); await p.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); await t.kill();
    const q = await t.open(); const open = await q.locator('#sheetWrap').isVisible() && await q.locator('#edL').inputValue();
    const m = picture(t.dir, 'kamera'); for (const u of [m.src, m.thumb]) pics.set(u, sha(path.join(t.dir, u.replace('file:///data/', '')))); await q.evaluate(m => window.__fnPhoto(m), m); age(t.dir, [m.src, m.thumb]);
    ok(open === '62' && await q.locator('#sheet .mtile').count() === 1, 'a kamera mögött leállított app: a szerkesztő a beírt adatokkal újra nyitva, a fotó a fogáshoz kerül');
    const asked = await q.evaluate(() => window.__n.late);
    await t.kill(); await t.open(); await swept(t); // once more, before it is saved: the picture is only in the open editor, and the clean-up runs
    ok(asked === 1 && await t.page().evaluate(() => window.__n.late) === 0, 'induláskor csak az a lap kéri a kamera ott maradt képét, amelyik még vár egyre');
    await t.page().locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); const c = (await t.log()).catches.find(c => c.id === id);
    ok(c.l === 62 && c.media.length === 1 && c.media[0].src === m.src, 'még egy leállás mentés előtt: a fotó és a hossz a nyitott szerkesztőből menthető');
    await whole(t, want, 'kamera, két leállás, mentés', pics); await t.end();
  });
  cases.push(async () => { // „Mentés” (or a kill, or the back button) before the picture has been prepared
    let log; const t = await phone(d => log = makeLog(16, d)), p = await t.open(), pics = pictures(t.dir, log), want = all(log), btn = s => t.page().locator('#sheet button', { hasText: s }).first().click();
    const take = name => { const m = picture(t.dir, name); for (const u of [m.src, m.thumb]) pics.set(u, sha(path.join(t.dir, u.replace('file:///data/', '')))); return m; };
    const fresh = async () => { await t.page().evaluate(() => window.__fnQuick({ sp: 's1' })); const id = (await t.log()).catches.find(c => !want.includes(c.id)).id; want.push(id); return id; };
    const of = async id => ((await t.log()).catches.find(c => c.id === id).media || []).length;
    let id = await fresh(); await btn('📷 Fotó'); await btn('Mentés'); await p.evaluate(m => window.__fnPhoto(m), take('gyors'));
    ok(await of(id) === 1, 'fotó után azonnal „Mentés”: a később elkészülő kép is a fogáshoz kerül');
    id = await fresh(); await btn('📷 Fotó'); await p.evaluate(() => window.__fnBack());
    ok(await p.locator('#sheet .sheet-actions').innerText().then(s => s.includes('Elmented')) && await p.locator('#sheetWrap').isVisible(), 'Vissza gomb, amíg a kép készül: nem dobja el, megkérdezi');
    await p.evaluate(m => window.__fnPhoto(m), take('var')); await btn('Mentés'); ok(await of(id) === 1, 'a kérdésre „Mentés”: a fotó megmarad');
    // several from the gallery, saved after the first one arrived
    await p.evaluate(() => window.__fnGo('list')); await p.locator('.citem').first().click(); await btn('Szerkesztés'); await btn('🖼 Galéria');
    const g = ['g1', 'g2', 'g3'].map(take); await p.evaluate(m => window.__fnPhoto({ ...m, more: true }), g[0]); await btn('Mentés'); await p.evaluate(m => window.__fnPhoto({ ...m, more: true }), g[1]); await p.evaluate(m => window.__fnPhoto(m), g[2]);
    ok(await of(id) === 4, 'galériából három kép, közben „Mentés”: mind a három a fogáshoz kerül');
    // a new catch entered later, stopped, then saved
    await p.evaluate(() => { window.__fnBack(); window.__fnBack(); window.__fnGo('list'); }); await p.locator('#addLater').click(); await p.locator('#edL').fill('71'); await btn('📷 Fotó'); await t.kill(); const q = await t.open();
    await q.evaluate(m => window.__fnPhoto(m), take('utolag')); await btn('Mentés'); const n = (await t.log()).catches.find(c => !want.includes(c.id)); want.push(n.id);
    ok(n.l === 71 && n.media.length === 1, 'utólag beírt, még nem mentett fogás: a leállás után a szerkesztőből menthető, fotóval');
    // typed, and the app stops while it is in sight (a crash, or the system builds it anew after a change of the font size)
    await q.evaluate(() => { window.__fnBack(); window.__fnGo('list'); }); await q.locator('.citem').first().click(); await btn('Szerkesztés'); await q.locator('#edL').fill('72'); await q.locator('#edNote').fill('nádas előtt'); await t.kept('nádas előtt'); await t.kill(); const r = await t.open();
    ok(await r.locator('#edL').inputValue() === '72' && await r.locator('#edNote').inputValue() === 'nádas előtt', 'beírt, még nem mentett adat: az app előtérben áll le, a szerkesztő a beírtakkal nyílik újra'); await btn('Mentés');
    await whole(t, want, 'fotók különböző sorrendben', pics); await t.end();
  });
  cases.push(async () => { // leaving the editor: asks only when something would be lost
    let log; const t = await phone(d => log = makeLog(18, d)), p = await t.open(), pics = pictures(t.dir, log), bk = () => p.evaluate(() => window.__fnBack()), up = () => p.locator('#sheetWrap').isVisible();
    const edit = async () => { await p.evaluate(() => window.__fnGo('list')); await p.locator('.citem').first().click(); await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); };
    await edit(); await bk(); ok(await p.locator('#sheet .vhead').isVisible(), 'Vissza gomb változtatás nélkül: a szerkesztő kérdés nélkül bezárul'); await bk();
    await edit(); await p.locator('#edNote').fill('fontos'); await bk(); const q1 = await p.locator('#sheet .sheet-actions').innerText(); await bk(); const q2 = await p.locator('#sheet .sheet-actions').innerText();
    ok(q1.includes('Elmented a változásokat?') && q1.includes('Elvetés') && !q2.includes('Elmented') && await p.locator('#edNote').inputValue() === 'fontos', 'Vissza gomb beírt adattal: megkérdezi; még egyszer Vissza: tovább szerkeszthető, a szöveg megvan');
    await p.locator('#sheetWrap').click({ position: { x: 180, y: 8 } }); ok(await up() && (await p.locator('#sheet .sheet-actions').innerText()).includes('Elmented'), 'a lap mellé koppintva is megkérdezi');
    await p.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); ok((await t.log()).catches.some(c => c.note === 'fontos'), 'a kérdésre „Mentés”: a változás megmarad'); await bk();
    await edit(); await p.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); const m = picture(t.dir, 'eldob'); await p.evaluate(m => window.__fnPhoto(m), m); await bk(); await p.locator('#sheet .btn-ghost', { hasText: 'Elvetés' }).click();
    ok(!fs.existsSync(path.join(t.dir, 'photos/eldob.jpg')) && !JSON.stringify(await t.log()).includes('eldob'), '„Elvetés”: csak a most készített, el nem mentett fotó törlődik');
    await bk(); await edit(); await p.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); await p.evaluate(() => window.__fnPhoto({})); await bk(); ok(await p.locator('#sheet .vhead').isVisible(), 'a kamera fotó nélkül bezárva: a Vissza gomb nem kérdez'); await bk();
    await edit(); await p.evaluate(() => window.__fnQuick({ sp: 's2' })); ok((await t.log()).catches.length === 19, 'nyitva felejtett, változatlan szerkesztő mellett a widget „+ hal” gombja rögzít');
    await p.locator('#sheet .ed-more summary').click(); await p.locator('#edNote').fill('félkész'); await p.evaluate(() => window.__fnQuick({ sp: 's1' })); ok((await t.log()).catches.length === 20 && await p.locator('#edNote').inputValue() === 'félkész', 'félig kitöltött szerkesztő mellett is rögzít, a szerkesztő a beírt szöveggel nyitva marad');
    await p.evaluate(() => window.__fnQuick({ sp: 's1', trusted: false })); ok((await t.log()).catches.length === 20, 'más app indítására ilyenkor sem kerül fogás a naplóba'); await p.locator('#sheet .btn-main', { hasText: 'Mentés' }).click();
    await whole(t, all(await t.log()), 'szerkesztő elhagyása többféleképp', pics); await t.end();
  });

  /* ---------- brought back: deleted by the user, or lost in any other way ---------- */
  const lostList = async p => { await p.evaluate(() => { window.__fnGo('home'); window.__fnGo('more'); }); await p.locator('#lostBox button', { hasText: 'Megnézem, mi hiányzik' }).click(); await p.locator('#lostBox button', { hasText: 'Megnézem' }).waitFor({ state: 'detached' }); return p.locator('#lostBox .lost-r'); };
  const remove = async (p, id) => { await openCatch(p, id); await p.locator('#sheet .danger-link').click(); await p.locator('#sheet .confirm .yes').click(); };
  cases.push(async () => { // five of eighteen deleted, their pictures released by the page, the app stopped, the clean-up over: all five come back
    let log; const t = await phone(d => log = makeLog(18, d)), p = await t.open(), pics = pictures(t.dir, log), want = all(log), five = want.slice(3, 8);
    for (const id of five) await remove(p, id);
    await p.waitForFunction(() => window.__n.gone.length >= 10, null, { timeout: 12000 }); // 6 s after the last one its pictures are given up, too
    await t.kill(); const q = await t.open(); await swept(t); const rows = await lostList(q);
    ok((await t.log()).catches.length === 13 && await rows.count() === 5 && (await rows.first().innerText()).includes('cm'), 'öt törölt fogás leállás és fotótakarítás után is látszik a „Törölt vagy eltűnt” listában');
    await rows.first().locator('button').click(); ok((await t.log()).catches.length === 14 && await rows.count() === 4, 'egyenként is visszahozható');
    await q.locator('#lostBox .btn-main', { hasText: 'Mind vissza (4)' }).click();
    const l = await t.log(), own = c => JSON.stringify(Object.entries(c).filter(([k]) => !/^(wx|water)/.test(k)).sort()); // the weather and the river are the app's own business
    ok(l.catches.every(c => own(c) === own(log.catches.find(x => x.id === c.id))), 'a visszahozott fogások minden adata a régi');
    await whole(t, want, '18 fogásból 5 törölve, majd visszahozva', pics); await t.end();
  });
  cases.push(async () => { // a mistake of the app writes a log with three catches over the one with eighteen, to both places
    let log; const t = await phone(d => log = makeLog(18, d)), p = await t.open(), pics = pictures(t.dir, log), want = all(log); await swept(t);
    await p.evaluate(() => { const l = JSON.parse(localStorage.getItem('fogasnaplo.v1')); l.catches = l.catches.slice(0, 3); l.species = l.species.slice(0, 1); l.rev = Date.now() + 5; const s = JSON.stringify(l); localStorage.setItem('fogasnaplo.v1', s); window.FogasnaploAndroid.writeLog(s); });
    const q = await t.open(); await swept(t); const n = (await t.log()).catches.length; await quick(t); await sleep(700); const rows = await lostList(q);
    ok(n === 3 && await rows.count() === 15, `egy elképzelt hiba 18 fogásból 3-at hagy (${n}): a hiányzó 15 a korábbi állapotban megvan`);
    await q.locator('#lostBox .btn-main', { hasText: 'Mind vissza' }).click(); await whole(t, all(await t.log()), 'a hiba után minden visszahozva', pics); ok(want.every(id => t.file().catches.some(c => c.id === id)) && t.file().species.length === 2, 'a hiba előtti 18 fogás és a törölt halfaj is megvan');
    await t.end();
  });
  cases.push(async () => { // both copies are cut in half
    let log; const t = await phone(d => log = makeLog(18, d)), p0 = await t.open(), pics = pictures(t.dir, log); await swept(t); await quick(t); await sleep(600);
    const raw = JSON.stringify(await t.log()), cut = raw.slice(0, raw.indexOf('"id":"c5"') + 30); await t.flush(); await p0.close(); // (an open page would put the good log back)
    t.disk.find(x => x.name === 'fogasnaplo.v1').value = cut; for (const f of ['naplo.json', 'naplo.prev.json']) fs.writeFileSync(path.join(t.dir, f), cut.slice(0, -40)); await t.kill();
    const p = await t.open(); await p.waitForTimeout(1200);
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.serult')).n) === 5 && (await p.locator('#hurtBox').innerText()).includes('5 fogást vissza tudtam olvasni') && await p.evaluate(() => window.__n.swept) === 0, 'sérült napló: az ép fogások betöltve, szól, és addig nincs fotótakarítás');
    await p.evaluate(() => { window.__fnQuick({ sp: 's1' }); window.__fnBack(); window.__fnGo('home'); }); await p.locator('#hurtBox .btn-main', { hasText: 'Megnézem, mi hiányzik' }).click(); await p.locator('#lostBox .btn-main', { hasText: 'Mind vissza' }).click();
    ok(!await p.locator('#hurtBox').isVisible() && fs.readdirSync(path.join(t.dir, 'allapot')).filter(f => f.startsWith('serult-')).length === 2, 'sérült napló: a korábbi állapotból minden visszajön, a sérült eredetik félre vannak téve');
    const back = all(await t.log()); ok(all(log).every(id => back.includes(id)) && back.length === 19, `sérült napló: mind a 18 korábbi fogás megvan, és az azóta rögzített is (${back.length})`); await whole(t, back, 'sérült napló után', pics); await t.end();
  });
  cases.push(async () => { // for good
    let log; const t = await phone(d => log = makeLog(18, d)), p = await t.open(), want = all(log); p.on('dialog', d => d.accept()); await remove(p, want[2]); await remove(p, want[4]); await p.waitForFunction(() => window.__n.gone.length >= 4, null, { timeout: 12000 });
    const pic = i => path.join(t.dir, `photos/p${i}.jpg`), had = fs.existsSync(pic(2)) && fs.existsSync(pic(4)); await lostList(p); await p.locator('#lostBox .no', { hasText: 'Végleg törlöm' }).click(); await quick(t); await quick(t); await t.kill(); const q = await t.open(); await swept(t); const rows = await lostList(q);
    ok(had && await rows.count() === 0 && !fs.existsSync(pic(2)) && !fs.existsSync(pic(4)) && fs.existsSync(pic(3)), '„Végleg törlöm”: a két törölt fogás és a fotóik eltűnnek, a többi fotó megmarad'); await t.end();
  });

  /* ---------- by chance: the same with random steps, against what the user has seen ---------- */
  const rnd = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  let steps = 0, runs = 0; const broken = [];
  async function chance(seed) {
    const r = rnd(seed), how = [CLOSED, ALIVE, NAKED][seed % 3]; let log; const t = await phone(d => log = makeLog(18, d), how), pics = pictures(t.dir, log), done = [], out = new Map(); await t.open(); // out: deleted by the user, with the length it had
    const want = new Map(log.catches.map(c => [c.id, c.l])); // what the user has on the screen: the catches and their lengths
    const check = (l, where) => { for (const [id, len] of want) { const c = l.catches.find(c => c.id === id); if (!c || c.l !== len) return `${where}: ${!c ? 'hiányzó fogás' : 'régi hossz'} (${id})`; } if (l.catches.length !== want.size) return `${where}: ${l.catches.length} fogás ${want.size} helyett`; return ''; };
    let bad = '';
    for (let i = 0; i < 16 && !bad; i++) {
      const x = r(), p = t.page(), pick = [...want.keys()][Math.floor(r() * want.size)]; steps++;
      if (x < .22) { done.push('fogás'); want.set(await quick(t), undefined); }
      else if (x < .3) { done.push('fogás fotóval'); want.set(await quickWithPhoto(t, p, 'r' + i, pics), undefined); }
      else if (x < .42) { done.push('hossz'); const len = 30 + Math.floor(r() * 90); await openCatch(p, pick); await p.locator('#edL').fill(String(len)); await p.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); want.set(pick, len); await p.evaluate(() => { window.__fnBack(); window.__fnGo('home'); }); }
      else if (x < .5) { done.push('törlés'); await openCatch(p, pick); await p.locator('#sheet .danger-link').click(); await p.locator('#sheet .confirm .yes').click(); out.set(pick, want.get(pick)); want.delete(pick); await p.evaluate(() => window.__fnGo('home'));
        const c = log.catches.find(c => c.id === pick); for (const m of (c && c.media) || []) { pics.delete(m.src); pics.delete(m.thumb); } for (const u of [...pics.keys()]) if (!c && !JSON.stringify(await t.log()).includes(u)) pics.delete(u); }
      else if (x < .62) { done.push('késői válasz'); const ps = t.pages.filter(p => !p.isClosed()); await late(ps[Math.floor(r() * ps.length)]); }
      else if (x < .84) { done.push('Vissza, újranyitás'); await back(t); await t.open(); bad = check(await t.log(), 'újranyitás után'); }
      else if (x < .9) { done.push('localStorage a lemezen'); await t.flush(); }
      else { done.push('leállás'); await t.kill(); await t.open(); bad = check(await t.log(), 'leállás után'); }
      if (!bad && x < .5) bad = check(t.file(), 'a fájlban');
    }
    if (!bad) { for (const p of t.pages) await late(p); await sleep(500); await t.kill(); await t.open(); await swept(t); const l = await t.log(); bad = check(l, 'a végén');
      const gone = [...pics].filter(([u, h]) => { const f = path.join(t.dir, u.replace('file:///data/', '')); return !fs.existsSync(f) || sha(f) !== h; }).length; if (!bad && gone) bad = gone + ' képfájl hiányzik vagy sérült';
      if (!bad) { const r = await t.page().evaluate(() => new Promise(done => { window.__fnLost = done; window.FogasnaploAndroid.findLost(); })); const miss = [...out].filter(([id, len]) => !r.catches.some(c => c.id === id && c.l === len));
        if (miss.length) bad = miss.length + ' törölt fogás nem hozható vissza'; else if (r.catches.flatMap(c => c.media || []).some(m => !fs.existsSync(path.join(t.dir, m.src.replace('file:///data/', ''))))) bad = 'egy törölt fogás fotója nincs meg'; } }
    runs++; if (bad) broken.push(`#${seed} (${how.t}): ${bad} – ${done.join(', ')}`); await t.end();
  }
  const openCatch = async (p, id) => { const nth = await p.evaluate(id => { window.__fnGo('list'); const l = JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.slice().sort((a, b) => a.at < b.at ? 1 : -1); return l.findIndex(c => c.id === id); }, id);
    await p.evaluate(n => document.querySelectorAll('.citem')[n].click(), nth); await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); };
  const RUNS = +process.env.RUNS || 24, FROM = +process.env.SEED || 1;

  /* ---------- LogStore.java alone ---------- */
  for (const [what, n] of [['check', 26], ['broken', 3]]) cases.push(async () => { const p = run(LOG, what, path.join(TMP, what)); let out = ''; p.stdout.on('data', d => out += d); await new Promise(r => p.once('close', r));
    const ls = out.split('\n').filter(Boolean); ls.forEach(l => ok(l.startsWith('OK'), l.slice(5))); ok(ls.length === n, `LogStore (${what}): minden ellenőrzés lefutott (${ls.length})`); });
  // killed while saving without a pause: whatever it had reported as saved is there
  // "shed": every one of these saves puts an earlier state away first
  const kills = []; const kill = async n => { const dir = path.join(TMP, 'kill' + n); let last = -1;
    for (let i = 0; i < 4; i++) { const p = run(LOG, n % 2 ? 'shed' : 'loop', dir); let out = ''; p.stdout.on('data', d => out += d); await line(p); await sleep(20 + (n * 37 + i * 53) % 160); p.kill('SIGKILL'); await new Promise(r => p.once('close', r));
      const said = +out.trim().split('\n').pop(), q = run(LOG, 'serve', dir), port = await line(q), ask = async w => JSON.parse(await (await fetch(`http://127.0.0.1:${port}/${w}`, { method: 'POST' })).text()), l = await ask('read'), old = await ask('lost'); q.kill();
      kills.push(l.rev >= said && said > last && l.catches.length === 18 && (n % 2 && l.rev > 0 ? old.catches.length >= 18 : !old.catches.length)); last = l.rev; } };
  for (let n = 0; n < 8; n++) cases.push(() => kill(n));

  // four at a time
  const todo = cases.map((f, i) => [f, i + 1]); for (let s = FROM; s < FROM + RUNS; s++) todo.push([() => chance(s), 'véletlen ' + s]);
  if (process.env.ONLY) todo.splice(0, todo.length, ...todo.filter(([, n]) => new RegExp('^(' + process.env.ONLY + ')$').test(n)));
  await Promise.all(Array.from({ length: 4 }, async () => { let j; while ((j = todo.shift())) try { await j[0](); } catch (e) { ok(false, `${j[1]}. eset: ${String(e.message).split('\n')[0]}`); } }));
  if (runs) { ok(!broken.length, `véletlen sorrend: ${runs} futás, ${steps} lépés (fogás, fotó, szerkesztés, törlés, késői válasz, Vissza, újranyitás, leállás), egyetlen fogás, adat vagy kép sem veszett el`); broken.slice(0, 6).forEach(x => console.log('     ' + x)); if (broken.length > 6) console.log(`     … összesen ${broken.length}`); }
  if (kills.length) ok(kills.every(Boolean), `folyamatos mentés közben leállítva ${kills.length}×: a visszaigazolt napló mindig megvan és ép (${kills.filter(Boolean).length})`);

  /* ---------- the activity ---------- */
  const M = fs.readFileSync(path.join(JAVA, 'MainActivity.java'), 'utf8'), fn = (s, n = 900) => M.slice(M.indexOf(s), M.indexOf(s) + n);
  ok(/protected void onDestroy\(\) \{\s*endPage\(\);/.test(M) && /private void endPage\(\)[\s\S]{0,300}web\.destroy\(\);/.test(M), 'MainActivity: az activity megszűnésekor a lapja is bezárul');
  ok(fn('protected void onCreate(', 2600).indexOf('takeOver();') > 0 && M.indexOf('takeOver();') < M.indexOf('web.loadUrl(') && /private void takeOver\(\)[\s\S]{0,200}endPage\(\);[\s\S]{0,60}LogStore\.own\(page\);/.test(M), 'MainActivity: új activity előbb bezárja a régi lapot és átveszi a naplót, csak utána tölt');
  ok(/private void handleBack\(\)[\s\S]{0,400}moveTaskToBack\(true\)/.test(M), 'MainActivity: a Vissza gomb a háttérbe küldi az appot, nem hagy hátra futó lapot');
  ok(!/restoreState\(|saveState\(/.test(M) && !/"naplo[.\w]*json/.test(M), 'MainActivity: a naplófájlt csak a LogStore kezeli, a lap mindig frissen töltődik');
  ok(/static final Object driveRun/.test(M) && /static final Object bkLock/.test(M), 'MainActivity: a Drive-mentés és a fotómásolat az egész appban egyszerre csak egyszer futhat');
  ok(!errs.length, 'nincs JavaScript-hiba' + (errs.length ? ': ' + [...new Set(errs)].slice(0, 3).join(' | ') : ''));
  await b.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `\n${fails} hiba` : '\nMinden napló-teszt rendben'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
