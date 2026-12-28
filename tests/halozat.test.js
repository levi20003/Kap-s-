// When the network or the weather service misbehaves, when the weekly copy does not get made, and when the page cannot start.
// Run: cd tests && node halozat.test.js      ASSETS=<folder>: the same against another version of the page
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(process.env.ASSETS || path.resolve(__dirname, '../app/src/main/assets')), PORT = 17881, DAY = 864e5;
const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// /net/<host>: the page's calls to the outside land here, and the server behaves as `mode` says
let mode = {}, calls = [], breakPage = false;
require('http').createServer((q, r) => {
  if (q.url.startsWith('/net/')) { const host = q.url.split('/')[2]; calls.push(host); const m = mode[host] || mode.all || 'ok';
    if (m === 'drop') return q.socket.destroy();
    if (m === 'body') { r.writeHead(200, { 'Content-Type': 'application/json' }); return r.write('{"hourly":'); } // the header arrives, the rest never does
    if (typeof m === 'number') { r.writeHead(m); return r.end('{"error":true}'); }
    const u = new URL(q.url, 'http://x').searchParams, n = (u.get('latitude') || '').split(',').length, days = [];
    if (u.get('start_date')) for (let d = new Date(u.get('start_date') + 'T12:00Z'); d.toISOString().slice(0, 10) <= u.get('end_date'); d = new Date(+d + DAY)) days.push(d.toISOString().slice(0, 10));
    else for (let i = -(+u.get('past_days') || 0); i < 7; i++) days.push(new Date(Date.now() + i * DAY).toISOString().slice(0, 10));
    const time = days.flatMap(d => Array.from({ length: 24 }, (_, h) => d + 'T' + String(h).padStart(2, '0') + ':00')), H = { time }, D = { time: days, river_discharge: days.map(() => 800) };
    for (const [k, v] of Object.entries({ temperature_2m: 9, pressure_msl: 1015, wind_speed_10m: 10, wind_direction_10m: 200, wind_gusts_10m: 15, cloud_cover: 60, weather_code: 3, precipitation: 0, precipitation_probability: 5 })) H[k] = time.map(() => v);
    for (const [k, v] of Object.entries({ weather_code: 3, temperature_2m_max: 11, temperature_2m_min: 3, precipitation_sum: 0, precipitation_probability_max: 5, wind_speed_10m_max: 14, wind_gusts_10m_max: 20, wind_direction_10m_dominant: 200 })) D[k] = days.map(() => v);
    D.sunrise = days.map(d => d + 'T07:20'); D.sunset = days.map(d => d + 'T16:00');
    const one = { hourly: H, daily: D }; r.writeHead(200, { 'Content-Type': 'application/json' }); return r.end(JSON.stringify(n > 1 ? Array(n).fill(one) : one)); }
  const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' });
  if (breakPage && f.endsWith('index.html')) return r.end(fs.readFileSync(f, 'utf8').replace('const NOW=', 'const @@NOW=')); // a word this browser does not know: the main script does not run at all
  fs.createReadStream(f).pipe(r); }).listen(PORT, '127.0.0.1').unref();

let fails = 0; const ok = (c, m, got) => { console.log((c ? 'OK   ' : 'FAIL ') + m + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); if (!c) fails++; };
const Y = new Date().getFullYear(), log = n => ({ species: [{ id: 's1', name: 'Balin' }], catches: Array.from({ length: n }, (_, i) => { const at = new Date(Date.now() - (i + 1) * 36e5 * 5);
  return { id: 'c' + i, sp: 's1', at: at.toISOString(), y: at.getFullYear(), t: true, place: { name: 'Hely ' + i, lat: 46.2 + i / 100, lng: 20.1 } }; }) });
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), errs = [];
  const open = async (o = {}) => { const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 800 } }), p = await ctx.newPage(); ctx.setDefaultTimeout(6000); if (!o.broken) p.on('pageerror', e => errs.push(e.message));
    await ctx.route('https://**/*', r => r.abort()); calls = [];
    await p.addInitScript(o => {
      if (o.old) { for (const C of [Element, Document, DocumentFragment]) delete C.prototype.replaceChildren; for (const m of ['flatMap', 'flat', 'at', 'findLast', 'toSorted']) delete Array.prototype[m]; for (const m of ['replaceAll', 'matchAll', 'at']) delete String.prototype[m]; delete Object.fromEntries; delete Promise.allSettled; delete CanvasRenderingContext2D.prototype.roundRect; }
      if (!localStorage.getItem('fogasnaplo.v1')) { localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify(o.log)); for (const k in o.ls || {}) localStorage.setItem(k, typeof o.ls[k] === 'string' ? o.ls[k] : JSON.stringify(o.ls[k])); }
      const F = window.fetch, S = window.setTimeout; // the outside calls go to the test's server; the page's 15 s limit takes 1.5 s here
      window.fetch = (u, i) => F(String(u).replace(/^https:\/\/([^/]+)/, (_, h) => '/net/' + h), i); window.setTimeout = (f, ms, ...a) => S(f, ms === 15000 ? 1500 : ms, ...a);
      if (o.folder !== undefined) { let folder = o.folder; window.__zip = [];
        window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, saveZip() {}, restoreZip() {}, backupFolder() { return folder; }, clearBackupFolder() { folder = ''; }, pickBackupFolder() {},
          ...(o.google ? { googleSignIn() {}, googleSignOut() {}, driveSync() {}, googleAccount() { return '{"email":"teszt@example.com"}'; } } : {}),
          zipToFolder(json, name, auto) { window.__zip.push(auto); if (o.zip) S(() => window.__fnZipDone({ ok: true, name, photos: 0, auto }), 50); } }; }
    }, { log: log(o.n || 5), ...o });
    await p.goto(`http://127.0.0.1:${PORT}/index.html`); return { ctx, p }; };
  const saved = p => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches), count = h => calls.filter(x => x === h).length;
  const API = 'api.open-meteo.com', FLOOD = 'flood-api.open-meteo.com';

  // everything answers: every catch gets its weather and river
  mode = {}; let { ctx, p } = await open(); await p.waitForFunction(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.every(c => c.wx && c.water), null, { timeout: 8000 }).catch(() => {});
  ok((await saved(p)).every(c => c.wx && c.water && !c.wxPending), 'jó hálózat: minden fogás megkapja az időjárást és a vízhozamot');
  ok(!(await p.locator('#today').innerText()).includes('Nincs internet') && await p.locator('#startWarn').isHidden().catch(() => false), 'jó hálózat: nincs hibaüzenet, az indulási figyelmeztetés rejtve'); await ctx.close();

  // a body that never ends: the time limit has to cover it, and the next answers still get through
  mode = { all: 'body' }; ({ ctx, p } = await open()); await p.waitForTimeout(6500);
  ok(!(await p.locator('#today').innerText()).includes('betöltése'), 'elakadt válasz: az időkorlát után nem marad „betöltés” alatt', await p.locator('#today').innerText());
  mode = {}; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForFunction(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.every(c => c.wx && c.water), null, { timeout: 6000 }).catch(() => {});
  ok((await saved(p)).every(c => c.wx && c.water), 'elakadt válasz után, ha visszajön a hálózat, minden pótlódik', (await saved(p)).map(c => [!!c.wx, !!c.water])); await ctx.close();

  // too many requests: stop asking, and do not blame the internet
  for (const code of [429, 503]) { mode = { all: code }; ({ ctx, p } = await open({ n: 60 })); await p.waitForTimeout(3500); const n = calls.length;
    ok(n <= 8, code + ': 60 hiányos fogásnál sem ostromolja a szolgáltatást', n);
    const t = await p.locator('#today').innerText(); ok(t.includes('szolgáltatás most nem ad adatot') && !t.includes('Nincs internet'), code + ': nem az internetet okolja', t);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(700); ok(calls.length - n <= 2, code + ': utána szünetet tart', calls.length - n);
    const c = await saved(p); ok(c.length === 60, code + ': a napló érintetlen'); await ctx.close(); }

  // one service is down: the other one's data still arrives; one record without data does not stop the rest
  mode = { [API]: 503 }; ({ ctx, p } = await open()); await p.waitForTimeout(3500); ok((await saved(p)).every(c => c.water && !c.wx), 'csak az időjárás áll: a vízhozam attól még megjön', (await saved(p)).map(c => [!!c.wx, !!c.water])); await ctx.close();
  mode = { [API]: 400 }; ({ ctx, p } = await open()); await p.waitForTimeout(3500); ok(count(API) >= 6, 'egy-egy fogás hibás válasza (400) nem állítja meg a többit', count(API)); await ctx.close();

  // no network at all
  mode = { all: 'drop' }; ({ ctx, p } = await open({ n: 60 })); await p.waitForTimeout(3500); ok(calls.length <= 14 && (await p.locator('#today').innerText()).includes('Nincs internet'), 'hálózat nélkül: „Nincs internet”, és nem próbálja végig mind a 60 fogást', calls.length);
  await p.evaluate(() => window.__fnGo('list')); await p.locator('#catchList .citem').first().click(); await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
  ok((await p.locator('#wxGroup').innerText()).includes('Az app magától letölti'), 'szerkesztő: megmondja, hogy az időjárás még hiányzik', await p.locator('#wxGroup').innerText()); await ctx.close();

  // the reminder to back up: a folder alone is no backup
  mode = {}; const nudge = async (o, want, name, word) => { const { ctx, p } = await open(o); await p.waitForTimeout(o.wait || 500); const N = p.locator('#bkNudge'), v = await N.isVisible(), t = v ? await N.innerText() : '';
    ok(v === want && (!word || t.includes(word)), 'mentés-emlékeztető: ' + name, { v, t }); return { ctx, p }; };
  const auto = d => ({ 'fogasnaplo.autobackup': { ts: Date.now() - d * DAY, name: 'x.zip', photos: 0 }, 'fogasnaplo.lastbk': String(Date.now() - d * DAY) }), FAIL = { 'fogasnaplo.autobackup': { failTs: Date.now() } };
  let r = await nudge({ folder: 'Letöltések', ls: FAIL }, true, 'van mappa, de még nem készült mentés → szól', 'még egy mentés sem készült el');
  for (const w of [320, 390]) { await r.p.setViewportSize({ width: w, height: 800 }); ok(await r.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mentés-emlékeztető: belefér ' + w + ' px-en'); }
  if (process.env.SHOTS) await r.p.locator('#bkNudge').screenshot({ path: process.env.SHOTS + '/nudge.png' });
  await r.p.locator('#bkNudge .btn-main').click({ timeout: 1500 }).catch(() => {}); ok((await r.p.evaluate(() => window.__zip)).includes(false), 'mentés-emlékeztető: a „Mentés fájlba” elindítja a mentést a mappába');
  await r.p.evaluate(() => { window.__fnZipDone({ ok: true, name: 'a.zip', photos: 0, auto: false }); }); ok(await r.p.locator('#bkNudge').isHidden(), 'mentés-emlékeztető: a kész mentés után eltűnik'); await r.ctx.close();
  r = await nudge({ folder: 'Letöltések', ls: { ...auto(90), 'fogasnaplo.autobackup': { ts: Date.now() - 90 * DAY, name: 'x.zip', photos: 0, failTs: Date.now() } } }, true, '90 napos mappás mentés → szól', 'Régen készült mentés'); await r.ctx.close();
  r = await nudge({ folder: 'Letöltések', ls: auto(3) }, false, 'friss mappás mentés → nem szól'); await r.p.evaluate(() => window.__fnGo('more'));
  ok((await r.p.locator('#autoBk').innerText()).includes('a telefon elvesztésekor a mentés is elvész'), 'heti mentés: kimondja, hogy a telefonon lévő mappa nem véd a telefon elvesztése ellen', await r.p.locator('#autoBk').innerText());
  if (process.env.SHOTS) await r.p.locator('#backupSec').screenshot({ path: process.env.SHOTS + '/mentes.png' }); await r.ctx.close();
  r = await nudge({ folder: '', google: true, ls: { 'fogasnaplo.gdrive': { state: 'ok', ts: Date.now() - DAY } } }, false, 'friss Drive-mentés → nem szól'); await r.ctx.close();
  r = await nudge({ folder: 'Letöltések', zip: true, wait: 2500 }, false, 'most választott mappa, az első mentés elkészül → nem szól'); await r.ctx.close();
  r = await nudge({ n: 2 }, false, '2 fogásnál még nem szól'); await r.ctx.close();

  // the main script cannot run (a WebView that is too old): not a silent dead page, and the log stays
  breakPage = true; ({ ctx, p } = await open({ broken: true })); await p.waitForTimeout(300); const W = p.locator('#startWarn');
  ok(await W.isVisible().catch(() => false) && (await W.innerText()).includes('Android System WebView'), 'nem induló fő szkript: megmondja, mit kell frissíteni');
  ok(await p.locator('#tab-home').isHidden(), 'nem induló fő szkript: nem mutat hamis „0 fogás”-t');
  ok((await saved(p)).length === 5, 'nem induló fő szkript: a napló érintetlen');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/indulas.png' }); breakPage = false; await ctx.close();
  // the WebView of an Android 9 phone that never updated it (Chrome 66): the missing functions are filled in, and the app starts
  ({ ctx, p } = await open({ old: true })); await p.waitForTimeout(300); ok(await p.evaluate(() => window.__fnReady === true) && await p.locator('#startWarn').isHidden(), 'régi WebView (Chrome 66) hiányzó függvényeivel is elindul');
  for (const t of ['list', 'stats', 'map', 'more', 'home']) { await p.evaluate(t => window.__fnGo(t), t); await p.waitForTimeout(80); } ok((await p.locator('#totalSec').innerText()).includes('5'), 'régi WebView: minden fül megnyílik, a fogások látszanak'); await ctx.close();
  const src = ['index.html', 'community.js'].map(f => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n').replace(/\/\/.*$/gm, '');
  ok(!/\?\?|\?\.[a-zA-Z_[(]|\|\|=|&&=|\.replaceAll\(|structuredClone/.test(src), 'nincs a kódban olyan nyelvi elem, amit a régi WebView-k nem értenek', (src.match(/.{20}(\?\?|\?\.[a-zA-Z_[(]|\|\|=|&&=|\.replaceAll\(|structuredClone).{20}/) || [])[0]);

  const css = ['index.html', 'tw.css'].map(f => fs.readFileSync(path.join(ASSETS, f), 'utf8')).join('\n'); ok(!/[;{]\s*inset:/.test(css), 'nincs inset a stílusban: a régi WebView eldobná, és a felugró lapok rossz helyre kerülnének');
  ok(!errs.length, 'nincs JS-hiba', errs); await b.close();
  console.log(fails ? `\n${fails} hiba` : '\nMinden rendben'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
