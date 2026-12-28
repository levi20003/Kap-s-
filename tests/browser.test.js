// Browser tests of index.html with a fake Android bridge.  Run: cd tests && npm test
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const os = require('os');
// the app's assets over a tiny local web server: headless Chromium forgets file:// localStorage across reloads (the phone's WebView does not)
const ASSETS = path.resolve(__dirname, '../app/src/main/assets');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const server = require('http').createServer((req, res) => {
  const f = path.join(ASSETS, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(17821, '127.0.0.1');
server.unref();
const PAGE = process.env.TEST_FILE_URL ? 'file://' + ASSETS + '/index.html' : 'http://127.0.0.1:17821/index.html';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-'));
const TH = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
const seed = {species:[{id:'s1',name:'Csuka'},{id:'s2',name:'Süllő'}],
  catches:[
    {id:'c1',sp:'s1',at:new Date(Date.now()-864e5).toISOString(),y:new Date().getFullYear(),t:true,photo:{src:'file:///data/photos/p1.jpg',thumb:TH}},
    {id:'c2',sp:'s1',at:new Date(Date.now()-2*864e5).toISOString(),y:new Date().getFullYear(),t:true,photo:{thumb:TH}},
    {id:'c3',sp:'s2',at:new Date(Date.now()-3*864e5).toISOString(),y:new Date().getFullYear(),t:true}]};
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
// Statisztika is in three parts (all: Összkép, pat: Mintázatok, game: Kihívások), only the open one is drawn
const part = async (q, k) => { await q.locator(`#statParts button[data-part="${k}"]`).click(); await q.waitForTimeout(80); };
// a catch's own weather gets an answer; the forecast does not
const catchWx = r => { const u = new URL(r.request().url()).searchParams; if (!u.get('start_date')) return r.abort();
  const time = [u.get('start_date'), u.get('end_date')].flatMap(d => Array.from({ length: 24 }, (_, h) => d + 'T' + String(h).padStart(2, '0') + ':00')), fill = v => time.map(() => v);
  return r.fulfill({ json: { hourly: { time, temperature_2m: fill(9), pressure_msl: fill(1015), wind_speed_10m: fill(10), wind_direction_10m: fill(200), wind_gusts_10m: fill(15), cloud_cover: fill(60), weather_code: fill(3), precipitation: fill(0) } } }); };
(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); // PW_CHROMIUM: a preinstalled Chromium instead of the pinned one
  // reduced motion makes the checks deterministic; the motion tests ask for 'no-preference' themselves
  const rawNew = b.newContext.bind(b);
  // the river discharge API is never reached for real (page routes in a test override this)
  // and the first-start welcome counts as seen, unless a test asks for it with { welcome: true }
  b.newContext = async (o = {}) => { const { welcome, ...rest } = o; const c = await rawNew({ reducedMotion: 'reduce', ...rest }); c.setDefaultTimeout(6000);
    await c.route('https://flood-api.open-meteo.com/**', r => r.abort());
    if (!welcome) await c.addInitScript(() => { try { localStorage.setItem('fogasnaplo.welcome', '1'); } catch (e) {} });
    return c; };
  const ctx = await b.newContext(); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(({seed}) => {
    if (!localStorage.getItem('fogasnaplo.v1')) localStorage.setItem('fogasnaplo.v1', JSON.stringify(seed));
    const files = {}; let n = 0; window.__log = { deleted: [], cleanup: null, backup: null };
    window.FogasnaploAndroid = {
      saveThumb(d) { const u = 'file:///data/thumbs/t' + (++n) + '.jpg'; files[u] = d; return u; },
      readThumb(u) { return files[u] || ''; },
      deletePhoto(u) { window.__log.deleted.push(u); },
      cleanup(j) { window.__log.cleanup = JSON.parse(j); },
      saveBackup(json) { window.__log.backup = JSON.parse(json); },
      getLocation() {}, pickPhoto() {}
    };
  }, { seed });
  await p.goto(PAGE); await p.waitForTimeout(1500);
  // a syntax error anywhere stops the whole app script: say so first, plainly
  ok(await p.evaluate(() => typeof window.__fnBack === 'function' && typeof window.__fnZipDone === 'function'), 'az app szkriptje hiba nélkül betöltődött');
  const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
  let d = await stored();
  ok(d.catches.filter(c => c.photo).every(c => c.photo.thumb.startsWith('file:')), 'előnézetek fájlba költöztek');
  ok(JSON.stringify(d).length < 2000, 'napló mérete kicsi: ' + JSON.stringify(d).length + ' karakter');
  const cl = await p.evaluate(() => window.__log.cleanup);
  ok(cl && cl.includes('file:///data/photos/p1.jpg') && cl.filter(u => u.includes('thumbs')).length === 2, 'takarítás a helyes megtartandó listát kapta');

  // undo on minus (Csuka has 2 catches this year)
  const csukaMinus = p.locator('button.minus[aria-label^="Csuka"]');
  await csukaMinus.click();
  ok((await stored()).catches.length === 2, '− gomb törölt egy fogást');
  ok(await p.locator('#toast button', { hasText: 'Visszavonás' }).isVisible(), 'Visszavonás gomb látszik');
  await p.locator('#toast button').click();
  d = await stored();
  ok(d.catches.length === 3 && d.catches.some(c => c.id === 'c1'), 'visszavonás visszahozta a fogást');
  ok((await p.evaluate(() => window.__log.deleted)).length === 0, 'visszavonáskor a fotó nem törlődött');
  await csukaMinus.click(); await p.waitForTimeout(7000);
  const del = await p.evaluate(() => window.__log.deleted);
  ok(del.includes('file:///data/photos/p1.jpg') && del.some(u => u.includes('thumbs')), 'idő lejárta után fotó és előnézet törölve');
  ok((await stored()).catches.length === 2, 'a törlés végleges maradt');

  // export carries thumbnails as data urls
  await p.locator('.tabbar button[data-tab="more"]').click(); await p.locator('#saveBtn').click();
  const bk = await p.evaluate(() => window.__log.backup);
  ok(bk && bk.catches.filter(c => c.photo).every(c => c.photo.thumb && c.photo.thumb.startsWith('data:')), 'mentésfájlban az előnézet beágyazva');

  // import merge: one existing catch (changed locally), one new catch, one new species, one same-name species
  const file = path.join(TMP, 'b.json');
  fs.writeFileSync(file, JSON.stringify({ app: 'fogasnaplo', version: 2,
    species: [{ id: 's1', name: 'Csuka' }, { id: 'x9', name: 'süllő' }, { id: 's7', name: 'Balin' }],
    catches: [{ id: 'c2', sp: 's1', at: seed.catches[1].at, y: 2026, w: 99 },
      { id: 'n1', sp: 's7', at: '2025-06-01T10:00:00.000Z', y: 2025, photo: { thumb: TH } },
      { id: 'n2', sp: 'x9', at: '2025-06-02T10:00:00.000Z', y: 2025 }] }));
  await p.locator('#importFile').setInputFiles(file); await p.waitForTimeout(300);
  const askTxt = await p.locator('#importAsk').innerText();
  ok(askTxt.includes('2 új fogás') && askTxt.includes('1 új halfaj'), 'megerősítés: ' + askTxt.split('\n')[0]);
  ok((await stored()).catches.length === 2, 'megerősítés előtt nem változott semmi');
  await p.locator('#importAsk .btn-main').click();
  d = await stored();
  ok(d.catches.length === 4 && d.species.length === 3, 'összefésülés: 4 fogás, 3 faj');
  ok(!d.catches.find(c => c.id === 'c2').w, 'meglévő fogást nem írt felül');
  ok(d.catches.find(c => c.id === 'n2').sp === 's2', 'azonos nevű fajhoz kötötte (süllő → Süllő)');
  ok(d.catches.find(c => c.id === 'n1').photo.thumb.startsWith('file:'), 'importált előnézet fájlba került');
  await p.locator('#importFile').setInputFiles(file); await p.waitForTimeout(300);
  ok((await p.locator('#backupMsg').innerText()).includes('nincs új fogás'), 'ismételt betöltés: nincs új');

  // storage full warning
  ok(await p.locator('#saveWarn').isHidden(), 'figyelmeztetés alapból rejtve');
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('QuotaExceeded'); }; });
  await p.locator('#newName').fill('Harcsa'); await p.locator('#addForm button').click();
  ok(await p.locator('#saveWarn').isVisible(), 'tele tárhelynél figyelmeztetés látszik');

  // maps: leaflet is loaded lazily
  ok(!(await p.evaluate(() => !!window.L)), 'térképkönyvtár induláskor nincs betöltve');
  await p.locator('.tabbar button[data-tab="map"]').click(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => !!window.L) && await p.locator('#bigMap.leaflet-container').count() === 1, 'térkép fül: térkép betöltődött');
  await p.locator('.tabbar button[data-tab="list"]').click(); await p.waitForTimeout(200);
  await p.locator('.citem').first().click(); await p.waitForTimeout(200);
  ok(await p.locator('#sheet .vhead h3').isVisible() && await p.locator('#sheet input, #sheet textarea, #sheet select').count() === 0, 'fogásra koppintva megtekintő kártya nyílik (nem szerkesztő)');
  await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await p.waitForTimeout(150);
  await p.locator('#sheet button', { hasText: 'Hely megadása' }).click(); await p.waitForTimeout(500);
  ok(await p.locator('#picker').isVisible() && await p.locator('#pickMap.leaflet-container').count() === 1, 'helyválasztó térkép megnyílt');
  await p.locator('#pickCancel').click();
  // a long list: the first 100 rows at once, the rest in slices; a new search cancels the pending slices
  {
    const cx = await b.newContext(); const q = await cx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear(), many = [];
    for (let i = 0; i < 420; i++) many.push({ id: 'm' + i, sp: i % 3 ? 's1' : 's2', at: new Date(Y, 0, 1, 6, 0).getTime() + i * 3600e3, y: Y, l: 40 + i % 30, lure: i % 2 ? 'Wobbler' : 'Gumihal' });
    many.forEach(c => c.at = new Date(Math.min(c.at, Date.now() - 60000)).toISOString());
    await q.addInitScript(d => localStorage.setItem('fogasnaplo.v1', JSON.stringify(d)), { species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Süllő' }], catches: many });
    await q.goto(PAGE); await q.waitForTimeout(400);
    // counted inside the page: from outside a busy machine sees the list only later, and the weather arriving in the background redraws it meanwhile
    const L = await q.evaluate(async () => {
      const rows = () => document.querySelectorAll('#catchList .citem').length, title = () => document.getElementById('listTitle').textContent, until = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < ms) await new Promise(r => setTimeout(r, 10)); return f() };
      window.__fnGo('list'); const first = rows(), all = await until(() => rows() === 420, 8000), i = document.getElementById('catchSearch');
      i.value = 'Süllő'; i.dispatchEvent(new Event('input', { bubbles: true })); const typing = title();
      const found = await until(() => title() === 'Idei fogások (140)' && rows() === 140, 8000); let most = 0;
      for (const t = performance.now(); performance.now() - t < 400;) { most = Math.max(most, rows()); await new Promise(r => setTimeout(r, 10)) }
      return { first, all, typing, found, most, title: title() } });
    ok(L.first === 100 && L.all, 'hosszú lista: először 100 sor, utána darabokban mind (' + L.first + ' → 420)');
    ok(L.typing === 'Idei fogások (420)', 'keresés: gépelés közben nem rajzol újra minden betűre');
    ok(L.found && L.most === 140 && L.title === 'Idei fogások (140)', 'keresés: a szünet után szűr, a régi lista maradéka nem kerül vissza' + (L.found && L.most === 140 ? '' : ' (' + JSON.stringify(L) + ')'));
    await cx.close();
  }
  // far down in a long list: whatever redraws it (weather arriving, a closed card, a deleted catch), the reader stays at the same row
  {
    const cx = await b.newContext({ viewport: { width: 412, height: 860 } }); await cx.route('https://**/*', r => r.abort()); const q = await cx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await cx.route('https://api.open-meteo.com/**', catchWx);
    const Y = new Date().getFullYear(), many = [];
    for (let i = 0; i < 420; i++) many.push({ id: 'm' + i, sp: i % 3 ? 's1' : 's2', at: new Date(Date.now() - 6e4 - i * 1e3).toISOString(), y: Y, l: 40 + i % 30, lure: i % 2 ? 'Wobbler' : 'Gumihal' });
    await q.addInitScript(d => { if (!localStorage.getItem('fogasnaplo.v1')) localStorage.setItem('fogasnaplo.v1', JSON.stringify(d)); }, { species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Süllő' }], catches: many });
    await q.goto(PAGE);
    // the app fills in what it can by itself (up to 80 answers after a start): that must not redraw the page for each of them
    const redraws = await q.evaluate(async () => { window.__fnGo('list'); let n = 0; new MutationObserver(ms => { if (ms.some(m => m.removedNodes.length)) n++ }).observe(document.getElementById('catchList'), { childList: true });
      const got = () => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.filter(c => c.wx).length; for (const t = performance.now(); got() < 40 && performance.now() - t < 9000;) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 1200)); return { n, got: got() } });
    ok(redraws.got === 40 && redraws.n >= 1 && redraws.n <= 6, 'háttérben kitöltött időjárás: 40 fogás válasza legfeljebb néhány újrarajzolás (' + redraws.n + ')');
    const there = id => q.evaluate(id => { const r = [...document.querySelectorAll('#catchList .citem')][id]; return r ? Math.round(r.getBoundingClientRect().top) : null }, id);
    const goto = async n => { await q.waitForFunction(() => document.querySelectorAll('#catchList .citem').length >= 418); for (let k = 0; k < 3; k++) { await q.evaluate(n => document.querySelectorAll('#catchList .citem')[n].scrollIntoView({ block: 'center' }), n); await q.waitForTimeout(120) } return there(n) };
    // painted between the slices, as on a slow phone: the short first part would pull the page up
    const paint = () => q.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    let y0 = await goto(300); await q.locator('#catchList .citem').nth(300).evaluate(e => e.focus({ preventScroll: true })); await q.evaluate(() => window.__fnGo('list')); await paint(); const y1 = await there(300); await q.waitForTimeout(400); const y2 = await there(300);
    ok(Math.abs(y1 - y0) < 3 && Math.abs(y2 - y0) < 3 && await q.locator('#catchList .citem').nth(300).evaluate(e => e === document.activeElement), 'hosszú lista: háttérben újrarajzolva az olvasó a helyén marad, a fókusz is (' + [y0, y1, y2].join(' → ') + ')');
    y0 = await goto(300); await q.locator('#catchList .citem').nth(300).click(); await q.waitForTimeout(200); await q.evaluate(() => window.__fnBack()); await paint(); const y3 = await there(300);
    ok(await q.locator('#sheetWrap').isHidden() && Math.abs(y3 - y0) < 3, 'hosszú lista: a fogáskártya bezárása után ugyanott folytatódik (' + y0 + ' → ' + y3 + ')');
    y0 = await goto(300); const bx = await q.locator('#catchList .citem').nth(300).boundingBox(); await q.mouse.move(bx.x + 300, bx.y + 30); await q.mouse.down(); await q.mouse.move(bx.x + 150, bx.y + 30, { steps: 8 }); await q.mouse.up(); await paint();
    const y4 = await there(300); ok(await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.length) === 419 && Math.abs(y4 - y0) < 3, 'hosszú lista: törlés után a következő fogás kerül a törölt helyére (' + y0 + ' → ' + y4 + ')');
    await q.locator('#toast button', { hasText: 'Visszavonás' }).click(); await paint(); const y5 = await there(300);
    ok(await q.locator('#catchList .citem').count() === 420 && Math.abs(y5 - y0) < 3 && await q.evaluate(() => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.slice().sort((a, b) => a.at < b.at ? 1 : -1)[300]; return document.querySelectorAll('#catchList .citem')[300].textContent.includes(d.l + ' cm') }), 'hosszú lista: a visszavont fogás a saját helyére kerül vissza (' + y0 + ' → ' + y5 + ')');
    // a picture that is ready only after „Mentés” (a slow phone): the catch's row shows it too
    await q.evaluate(() => document.querySelector('#catchList .citem').scrollIntoView({ block: 'center' })); await q.locator('#catchList .citem').first().click(); await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    const [fc] = await Promise.all([q.waitForEvent('filechooser'), q.locator('#sheet button', { hasText: 'Galéria' }).click()]); await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(200);
    const before = await q.locator('#catchList .citem').first().locator('.thumb img').count(); await fc.setFiles({ name: 'k.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await q.waitForTimeout(500);
    ok(before === 0 && await q.locator('#catchList .citem').first().locator('.thumb img').count() === 1 && await q.locator('#catchList .citem').count() === 420, 'mentés után elkészült fotó: a lista sorában is megjelenik');
    await q.evaluate(() => { if (!document.getElementById('sheetWrap').hidden) window.__fnBack() });
    // nothing found: the rows of the earlier list, still being added in slices, must not turn up under the message
    const none = await q.evaluate(async () => { window.__fnGo('list'); const i = document.getElementById('catchSearch'); i.value = 'nincs ilyen'; i.dispatchEvent(new Event('input', { bubbles: true })); window.__fnGo('list');
      let rows = 0; for (const t = performance.now(); performance.now() - t < 500;) { rows = Math.max(rows, document.querySelectorAll('#catchList .citem').length); await new Promise(r => setTimeout(r, 10)) } return { rows, text: document.getElementById('catchList').innerText } });
    ok(none.rows === 0 && none.text.includes('Nincs a szűrésnek megfelelő fogás'), 'keresés találat nélkül: a régi lista sorai nem jelennek meg az üzenet alatt (' + none.rows + ')');
    // a half-typed goal survives what the app does in the background, and the field keeps the keyboard
    await q.evaluate(() => { document.getElementById('catchSearch').value = ''; document.getElementById('catchSearch').dispatchEvent(new Event('input', { bubbles: true })); window.__fnGo('more') }); await q.waitForTimeout(300);
    const goal = q.locator('#angProfBox [aria-label="Célszám"]'); await goal.click(); await goal.pressSequentially('12');
    await q.evaluate(() => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')); window.__pend = d.catches.filter(c => c.wxPending).length; window.dispatchEvent(new Event('online')) }); await q.waitForTimeout(1600);
    ok(await goal.inputValue() === '12' && await goal.evaluate(e => e === document.activeElement), 'félig beírt cél: a háttérben érkező időjárás nem törli ki');
    // nor does anything else that draws the page again: a button above the form, an answer after the keyboard was closed
    await q.locator('#angProfBox [aria-label="Cél típusa"]').selectOption('meret'); await q.locator('#angProfBox [aria-label="Halfaj"]').selectOption({ label: 'Csuka' }); await q.locator('#angProfBox .pill', { hasText: 'Hétvégén' }).click(); await q.evaluate(() => window.__fnGo('more'));
    const half = await q.evaluate(() => [...document.querySelectorAll('.goalform select,.goalform input')].map(x => x.value).join()); await q.locator('.goalform .btn-main').click(); await q.waitForTimeout(100);
    ok(half === 'meret,csuka,12' && (await q.locator('#angProfBox .goal').allInnerTexts()).join().includes('12 cm') && await goal.inputValue() === '', 'félig beírt cél: másik gomb és újrarajzolás után is megvan, mentés után üres az űrlap (' + half + ')');
    // an opened explanation stays open when the forecast arrives, a closed one stays closed
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(200);
    const why = q.locator('#tab-home details.why-more').filter({ hasText: 'Miért ez a hal?' }).first(); await why.locator('summary').click(); const open1 = await why.evaluate(d => d.open);
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(100); const open2 = await why.evaluate(d => d.open); await why.locator('summary').click(); await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(100);
    ok(open1 && open2 && !(await why.evaluate(d => d.open)), 'kinyitott magyarázat: újrarajzolás után is nyitva marad, a becsukott csukva');
    await cx.close();
  }
  // kept / released and the daily limit (fresh page, normal storage)
  {
    const ctx2 = await b.newContext(); const q = await ctx2.newPage(); q.on('pageerror', e => errs.push(e.message));
    const now = Date.now(), at = k => new Date(now - k * 60000).toISOString(), Y = new Date().getFullYear();
    await q.addInitScript(({ at5, Y }) => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Süllő' }],
      catches: at5.map((a, i) => ({ id: 'k' + i, sp: i < 3 ? 's1' : 's2', at: a, y: Y, t: true, kept: true })) })), { at5: [1, 2, 3, 4, 5].map(at), Y });
    await q.goto(PAGE); await q.waitForTimeout(400);
    ok((await q.locator('#totalSide').innerText()).includes('Ma elvitt: 5/5'), 'Számláló: „Ma elvitt: 5/5 db”');
    await q.locator('.tabbar button[data-tab="list"]').click();
    await q.locator('#addLater').click();
    await q.locator('#edSp').selectOption('s1');
    await q.locator('#sheet .chip', { hasText: 'Elvittem' }).click();
    ok((await q.locator('#sheet .note.warn').innerText()).includes('Fajonként napi 3'), 'negyedik csuka: fajonkénti figyelmeztetés');
    await q.locator('#edSp').selectOption('s2');
    ok((await q.locator('#sheet .note.warn').innerText()).includes('Összesen napi 5'), 'hatodik hal: összesített figyelmeztetés');
    await q.locator('#sheet .chip', { hasText: 'Visszaengedtem' }).click();
    ok(await q.locator('#sheet .note.warn').count() === 0, 'visszaengedett halra nincs figyelmeztetés');
    await q.locator('#sheet .btn-main').click();
    const t = await q.locator('#listTitle').textContent();
    ok(t.includes('ebből 5 elvitt') && (await q.locator('#catchList').textContent()).includes('elengedve'), 'lista: ' + t);
    await ctx2.close();
  }
  // backup with photos: folder setup, weekly auto backup, zip restore
  {
    const mk = async (opts) => {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(({ seed, opts }) => {
        localStorage.setItem('fogasnaplo.v1', JSON.stringify(seed));
        if (opts.lastTs) localStorage.setItem('fogasnaplo.autobackup', JSON.stringify({ ts: opts.lastTs, name: 'x.zip', photos: 1 }));
        let folder = opts.folder || ''; window.__z = { calls: [], saved: null };
        window.FogasnaploAndroid = {
          saveThumb() { return ''; }, readThumb() { return ''; }, deletePhoto() {}, cleanup() {}, getLocation() {}, pickPhoto() {}, saveBackup() {},
          backupFolder() { return folder; }, clearBackupFolder() { folder = ''; },
          pickBackupFolder() { folder = 'Drive/Fogások'; setTimeout(() => window.__fnBackupFolder({ name: folder })); },
          zipToFolder(json, name, auto) { window.__z.calls.push({ name, auto, n: JSON.parse(json).catches.length });
            setTimeout(() => window.__fnZipDone(opts.fail ? { error: 'A mentési mappa nem érhető el.', auto } : { ok: true, name, photos: 2, auto })); },
          saveZip(json, name) { window.__z.saved = name; },
          restoreZip() { setTimeout(() => window.__fnZipIn({ json: JSON.stringify(opts.zip), photos: 'file:///new/files/photos/', thumbs: 'file:///new/files/thumbs/' })); }
        };
      }, { seed, opts });
      await q.goto(PAGE); await q.waitForTimeout(1200); return { ctx, q };
    };
    let { ctx, q } = await mk({});
    await q.locator('.tabbar button[data-tab="more"]').click();
    ok((await q.locator('#autoBk').innerText()).includes('Mappa kiválasztása'), 'mentés: mappa még nincs, választó gomb látszik');
    await q.locator('#saveBtn').click();
    ok((await q.evaluate(() => window.__z.saved) || '').endsWith('.zip'), 'Mentés fájlba mappa nélkül: fájlmentés (ZIP) indul');
    await q.locator('#autoBk .btn-ghost').click(); await q.waitForTimeout(200);
    let z = await q.evaluate(() => window.__z);
    ok(z.calls.length === 1 && z.calls[0].auto === false && z.calls[0].n === 3, 'mappaválasztás után azonnal ment');
    ok((await q.locator('#autoBk').innerText()).includes('Utoljára'), 'állapot: „Hetente automatikus mentés ide … Utoljára”');
    await q.locator('#saveBtn').click(); await q.waitForTimeout(200);
    z = await q.evaluate(() => window.__z);
    ok(z.calls.length === 2 && z.calls[1].auto === false, 'Mentés fájlba mappával: egyenesen a mappába ment');
    await ctx.close();

    ({ ctx, q } = await mk({ folder: 'Drive', lastTs: Date.now() - 8 * 864e5 }));
    z = await q.evaluate(() => window.__z);
    ok(z.calls.length === 1 && z.calls[0].auto === true, '8 napja volt mentés: induláskor automatikusan ment');
    await ctx.close();
    ({ ctx, q } = await mk({ folder: 'Drive', lastTs: Date.now() - 2 * 864e5 }));
    ok((await q.evaluate(() => window.__z.calls.length)) === 0, '2 napja volt mentés: nem ment újra');
    await ctx.close();
    ({ ctx, q } = await mk({ folder: 'Drive', fail: true }));
    ok(await q.locator('#autoBk .err').count() === 1, 'sikertelen automatikus mentés: hibaüzenet látszik');
    await ctx.close();

    ({ ctx, q } = await mk({ zip: { species: [{ id: 's1', name: 'Csuka' }], catches: [{ id: 'z1', sp: 's1', at: '2026-05-01T08:00:00.000Z', y: 2026,
      photo: { src: 'file:///old/phone/files/photos/abc-1.jpg', thumb: 'file:///old/phone/files/thumbs/abc-t.jpg' } }] } }));
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#restoreBtn').click(); await q.waitForTimeout(200);
    ok((await q.locator('#importAsk').innerText()).includes('1 új fogás'), 'ZIP-visszatöltés: megerősítést kér');
    await q.locator('#importAsk .btn-main').click();
    const zc = (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')))).catches.find(c => c.id === 'z1');
    ok(zc && zc.photo.src === 'file:///new/files/photos/abc-1.jpg' && zc.photo.thumb === 'file:///new/files/thumbs/abc-t.jpg', 'ZIP-visszatöltés: fotók az új telefon mappájára mutatnak');
    await ctx.close();
  }
  // statistics: per month, per species, search
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear();
    const cs = Array.from({ length: 12 }, (_, i) => ({ id: 'm' + i, sp: i % 3 ? 's1' : 's2', at: new Date(Y, i < 7 ? 4 : 8, 3 + i, 10).toISOString(), y: Y, t: true,
      lure: i % 2 ? 'Wobbler' : 'Gumihal', place: { name: i < 4 ? 'Holt-Tisza' : 'Maros', lat: 46.2, lng: 20.1 }, note: i === 9 ? 'hidegfront után' : undefined }));
    await q.addInitScript(cs => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Süllő' }], catches: cs })), cs);
    await q.goto(PAGE); await q.waitForTimeout(400);
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(150);
    ok((await q.locator('#monthStats').innerText()).includes('májusban (7)'), 'havonta: legtöbb fogás májusban (7)');
    ok(await q.locator('#speciesList').isVisible() && (await q.locator('#speciesList').innerText()).includes('8 db · 67%'), 'halfajonként: a megoszlás tényleg látszik a Statisztikában');
    await part(q, 'pat'); ok((await q.locator('#bestStats').innerText()).includes('Csuka · 8 fogás') && await q.locator('#monthStats').isHidden(), 'fajonként: Csuka · 8 fogás (Mintázatok rész, az Összkép rejtve)'); await part(q, 'all');
    await q.locator('.months button').nth(8).click();
    ok(await q.locator('#tab-list').isVisible() && (await q.locator('#listTitle').textContent()) === 'Idei fogások (5)', 'hónapra koppintva a Fogások fülre ugrik, szeptemberre szűrve (5)');
    ok((await q.locator('#activeFilters').innerText()).includes('Szeptember'), 'látszik az aktív hónap-szűrő');
    await q.locator('#catchSearch').fill('hidegfront'); await q.waitForTimeout(250); // the search redraws after a short pause
    ok((await q.locator('#listTitle').textContent()) === 'Idei fogások (1)', 'keresés a megjegyzésben');
    await q.locator('#catchSearch').fill('holt-tisza'); await q.waitForTimeout(250);
    ok(await q.locator('#catchList .empty-act').count() === 1 && (await q.locator('#catchList').innerText()).includes('Nincs a szűrésnek megfelelő fogás'),
      'nincs találat: üzenet (szeptemberben nem volt Holt-Tisza)');
    ok(await q.locator('#catchList .empty-act .btn-main', { hasText: 'Szűrők törlése' }).count() === 1, 'nincs találat: „Szűrők törlése” gomb ott, ahol kell');
    await q.locator('#activeFilters .chip').click();
    ok((await q.locator('#listTitle').textContent()) === 'Idei fogások (4)', 'hónapszűrő törlése a chippel, keresés marad: Holt-Tisza 4');
    await ctx.close();
  }
  // closed-season reminders and home-screen shortcuts
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.clock.setFixedTime(new Date('2027-01-20T10:00:00'));
    await q.addInitScript(() => {
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Domolykó' }, { id: 's3', name: 'Jászkeszeg' }, { id: 's4', name: 'Balin' }, { id: 's5', name: 'Menyhal' }],
        catches: [1, 2, 3].map(i => ({ id: 'b' + i, sp: 's4', at: '2026-06-0' + i + 'T08:00:00.000Z', y: 2026 })).concat([{ id: 'j1', sp: 's3', at: '2026-07-01T08:00:00.000Z', y: 2026 }]) }));
      window.__n = { rem: null, sc: null };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {},
        setReminders(j) { window.__n.rem = JSON.parse(j); }, setShortcuts(j) { window.__n.sc = JSON.parse(j); },
        enableNotifications() { setTimeout(() => window.__fnNotify({})); } };
    });
    await q.goto(PAGE); await q.waitForTimeout(400);
    let n = await q.evaluate(() => window.__n);
    ok(n.rem && n.rem.length === 0, 'értesítés alapból ki: üres lista megy az Androidnak');
    ok(n.sc && n.sc.map(x => x.name).join() === 'Balin,Jászkeszeg,Csuka,Domolykó', 'parancsikonok: a 4 leggyakoribb faj (' + (n.sc || []).map(x => x.name).join(', ') + ')');
    await q.locator('.tabbar button[data-tab="more"]').click();
    await q.locator('#notifyBox .btn-main').click(); await q.waitForTimeout(150);
    n = await q.evaluate(() => window.__n);
    const first = n.rem[0], d = new Date(first.at);
    ok(first.title === 'Holnaptól tilalom: Csuka' && d.getMonth() === 0 && d.getDate() === 31 && d.getHours() === 18, 'első értesítés: jan. 31. 18:00, „Holnaptól tilalom: Csuka”');
    ok(first.text.includes('márc. 31-ig'), 'szöveg a tilalom végével: ' + first.text);
    ok(n.rem.some(r => r.title === 'Holnaptól tilalom: Domolykó, Jászkeszeg'), 'azonos napi kezdés egy értesítésben összevonva');
    ok(n.rem.some(r => r.title === 'Újra fogható: Csuka' && new Date(r.at).getMonth() === 3 && new Date(r.at).getDate() === 1), 'tilalom vége: ápr. 1. reggel „Újra fogható: Csuka”');
    ok(!n.rem.some(r => r.title.includes('Menyhal')), 'tilalom nélküli fajra nincs értesítés');
    ok(n.rem.every(r => r.k === 'tilalom') && first.late === 'Tilalom kezdődött: Csuka' && new Date(first.lateAt).getDate() === 1 && first.end - first.at === 72 * 36e5, 'értesítés: ha a telefon ki volt kapcsolva, másnap a tilalom kezdetéről szól, három napig');
    ok((await q.locator('#notifyBox').innerText()).includes('Következő: jan. 31.'), 'állapot: következő értesítés látszik');
    // a launch intent from another app (no install key) must not save on its own: it opens an unsaved new catch
    await q.evaluate(() => window.__fnQuick({ sp: 's1', trusted: false })); await q.waitForTimeout(200);
    const st0 = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.filter(c => c.sp === 's1').length);
    ok(st0 === 0 && await q.locator('#sheetWrap').isVisible() && (await q.locator('#sheet').innerText()).includes('Csuka'), 'idegen gyorsrögzítés: nem ment, csak megnyitja az új csukafogás szerkesztőjét');
    await q.evaluate(() => window.__fnBack()); await q.waitForTimeout(100);
    ok(await q.locator('#sheetWrap').isHidden() && await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.filter(c => c.sp === 's1').length) === 0, 'idegen gyorsrögzítés: vissza gombra semmi nem mentődik');
    await q.evaluate(() => window.__fnQuick({ sp: 's1', trusted: true })); await q.waitForTimeout(200);
    const st =await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.filter(c => c.sp === 's1').length);
    ok(st === 1 && (await q.locator('#sheet h3').innerText()).toLowerCase().includes('csuka rögzítve'), 'parancsikon: új csukafogás és megnyílt a szerkesztő');
    await ctx.close();
  }
  // field-test fixes: GPS catches on the map, picker starts at the catch, compact forecast, folded statistics
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.stack));
    const Y = new Date().getFullYear(), now = new Date();
    const hours = Array.from({ length: 24 * 8 }, (_, k) => { const d = new Date(now); d.setMinutes(0, 0, 0); d.setHours(d.getHours() - 24 + k);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + 'T' + String(d.getHours()).padStart(2, '0') + ':00'; });
    const H = { time: hours, temperature_2m: hours.map(() => 18), pressure_msl: hours.map((_, k) => 1020 - k * 0.1), wind_speed_10m: hours.map(() => 8),
      wind_direction_10m: hours.map(() => 0), wind_gusts_10m: hours.map(() => 15), cloud_cover: hours.map(() => 80), weather_code: hours.map(() => 3),
      precipitation: hours.map((_, k) => k % 7 === 0 ? 0.6 : 0), precipitation_probability: hours.map(() => 10) };
    const days = Array.from({ length: 8 }, (_, k) => { const d = new Date(now); d.setDate(d.getDate() - 1 + k);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
    const D = { time: days, weather_code: days.map(() => 61), temperature_2m_max: days.map((_, k) => 15 + k), temperature_2m_min: days.map(() => 6),
      precipitation_sum: days.map(() => 2.4), precipitation_probability_max: days.map(() => 70), wind_speed_10m_max: days.map(() => 21),
      wind_gusts_10m_max: days.map(() => 40), wind_direction_10m_dominant: days.map(() => 270), sunrise: days.map(d => d + 'T06:58'), sunset: days.map(d => d + 'T17:44') };
    await q.addInitScript(({ Y, H, D }) => {
      window.__gps = 0;
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() { window.__gps++; } };
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'g1', sp: 's1', at: new Date().toISOString(), y: Y, t: true, gps: { lat: 46.2557, lng: 20.1575 } }] }));
      localStorage.setItem('fogasnaplo.today', JSON.stringify({ fetched: Date.now(), lat: 46.253, lng: 20.148, h: H, d: D }));
    }, { Y, H, D });
    await q.route('https://geocoding-api.open-meteo.com/**', r => r.fulfill({ contentType: 'application/json',
      body: JSON.stringify({ results: [{ name: 'Csongrád', latitude: 46.71, longitude: 20.14, admin1: 'Csongrád-Csanád', country: 'Magyarország', country_code: 'HU' }] }) }));
    let wxUrl = '';
    await q.route('https://api.open-meteo.com/**', r => { if (r.request().url().includes('daily=')) wxUrl = r.request().url(); r.fulfill({ contentType: 'application/json', body: JSON.stringify({ hourly: H, daily: D }) }); });
    await q.goto(PAGE); await q.waitForTimeout(600);
    ok((await q.locator('#wxPlaceBtn').innerText()).includes('Szeged') && await q.evaluate(() => window.__gps) === 0, 'időjárás: alapból Szeged, a GPS-t nem kéri');
    ok(await q.locator('#today .hours .hr').count() === 25 && (await q.locator('#today .hours .hr').first().innerText()).includes('Most'), 'időjárás: óránkénti sáv a következő 24 órára');
    const facts = await q.locator('#today .facts').first().innerText(), arc = await q.locator('#today svg.sun-arc').textContent();
    ok(arc.includes('06:58') && arc.includes('17:44') && arc.includes('Nappal') && facts.includes('Eső 2,4 mm') && facts.includes('Szél max 21 km/h'), 'időjárás: napív (napkelte, napnyugta), eső, szél');
    ok(await q.locator('#today .hours .hr').first().evaluate(e => e.classList.contains('now')), 'időjárás: a „Most” óra kiemelve');
    const maRow = q.locator('#today .days .day').first(), lbl = (await q.locator('#today .score .lbl').innerText()).toLowerCase();
    ok(await maRow.isVisible() && (await maRow.innerText()).includes('Ma') && await maRow.evaluate(e => e.classList.contains('today') && e.classList.contains('on')), 'napsáv: a „Ma” elöl, kiemelve és kiválasztva');
    ok((await q.locator('#today .selday .d-lv').innerText()).toLowerCase() === lbl && (await maRow.getAttribute('aria-label')).toLowerCase().includes(lbl), 'értékelés: a fejléc és a „Ma” ugyanazt írja');
    ok(await q.locator('#today .days .day').count() === 7 && await q.locator('#today svg.spark').count() === 0, 'napsáv: 7 nap, alapból nincs légnyomás-görbe');
    await q.locator('#today .days .day').nth(1).click();
    ok((await q.locator('#today .wx-sub').first().textContent()).startsWith('Holnap') && (await q.locator('#today .hours .hr').first().innerText()).includes('04:00'), 'napra koppintva annak az órái látszanak');
    ok(await q.locator('#today .day.today').count() === 1 && !(await q.locator('#today .day.today').evaluate(e => e.classList.contains('on'))) && (await q.locator('#today .day.on').getAttribute('aria-label')).startsWith('Holnap'), 'másik nap: kiválasztva, a „Ma” jelölése megmarad');
    await q.locator('#today .today-more').click();
    ok(await q.locator('#today svg.spark').count() === 1 && await q.locator('#today .days .day').count() === 7 && (await q.locator('#today .today-more').innerText()).includes('Kevesebb'), 'Részletek: 7 nap és a légnyomás-görbe');
    const eve = (await q.locator('#today .win').nth(1).innerText()).match(/(\d\d):(\d\d)–(\d\d):(\d\d)/), mins = eve && (eve[3] * 60 + +eve[4]) - (eve[1] * 60 + +eve[2]);
    ok(eve && eve[1] + ':' + eve[2] === '17:44' && mins >= 25 && mins <= 45, 'esti rablás: napnyugtától kb. fél óra (' + (eve && eve[0]) + ')');
    ok(await q.locator('#today .wx-explain').count() === 1 && (await q.locator('#today .wx-explain').textContent()).includes('hektopascal'), 'Részletek: magyarázat az értékelésről és a hPa-ról');
    await q.locator('#wxPlaceBtn').click();
    await q.locator('#today .wxsearch input').fill('Csongrád'); await q.evaluate(() => { document.activeElement.blur(); window.__fnGo('home') }); await q.locator('#today .wxsearch button').click(); await q.waitForTimeout(300); // drawn again in between: what is typed stays
    await q.locator('#today .wxopt', { hasText: 'Csongrád' }).first().click(); await q.waitForTimeout(400);
    ok((await q.locator('#wxPlaceBtn').innerText()).includes('Csongrád') && wxUrl.includes('latitude=46.710') && await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.wxplace')).name) === 'Csongrád', 'kézi hely: keresés után arra frissül, és megjegyzi');
    for (const w of [360, 412]) { await q.setViewportSize({ width: w, height: 800 }); await q.waitForTimeout(100);
      ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'időjárás: nincs vízszintes túlcsordulás ' + w + ' px-en'); }
    await q.setViewportSize({ width: 390, height: 844 });
    ok(await q.locator('details.more:not(.wx-explain)').count() === 2, 'Mentés és szabályok: hosszú szöveg lenyitható részben');

    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(150);
    ok(await q.locator('#kpis .kpi').count() === 3 && await q.locator('#statsEmpty').isHidden(), 'statisztika: 3 összefoglaló csempe, nincs üres állapot');

    await q.locator('.tabbar button[data-tab="map"]').click(); await q.waitForTimeout(800);
    ok(await q.locator('#bigMap .pin.gps').count() === 1 && (await q.locator('#mapHint').innerText()).includes('GPS'), 'térkép: GPS-es fogás kék jelölővel látszik');
    await q.route('https://tile.openstreetmap.org/**', r => r.abort()); await q.evaluate(() => window.dispatchEvent(new Event('resize')));
    await q.locator('#bigMap .leaflet-control-zoom-in').click(); await q.waitForTimeout(600);
    ok(await q.locator('#bigMap .map-offline').isVisible(), 'térkép internet nélkül: jelzi, miért üres a háttér');

    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('.citem').first().click(); await q.waitForTimeout(150);
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    await q.locator('#sheet button', { hasText: 'Hely megadása' }).click(); await q.waitForTimeout(500);
    ok((await q.locator('#pickHint').innerText()).includes('rögzítéskori helyed'), 'helyválasztó: a rögzítéskori GPS-hely előre kijelölve');
    ok(await q.evaluate(() => document.querySelector('#pickMap').querySelectorAll('.pin').length) === 1, 'helyválasztó: jelölő a GPS-helyen');
    await q.locator('#pickDone').click(); await q.locator('#sheet .btn-main').click(); await q.waitForTimeout(150);
    const pl = (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')))).catches[0].place;
    ok(pl && Math.abs(pl.lat - 46.2557) < 1e-4, 'Kész után a hely elmentve a GPS-pontra');
    await ctx.close();
  }
  {
    // a quick catch with a poor position says how poor it is: in the viewer, in the picker, in the map's bubble; a good one carries no remark
    const ctx = await b.newContext({ viewport: { width: 320, height: 700 }, reducedMotion: 'reduce' }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { if (!localStorage.getItem('fogasnaplo.v1')) localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: [{ id: 'r1', sp: 's1', at: '2026-01-05T08:00:00.000Z', y: 2026 }] }));
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() { setTimeout(() => window.__fnLocation(window.__fix), 20); } }; });
    await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(300);
    const log = () => q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches);
    const quick = async fix => { const had = (await log()).map(c => c.id); await q.evaluate(f => { window.__fix = f; window.__fnQuick({ sp: 's1', trusted: true }); }, fix); await q.waitForTimeout(200);
      await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(150); return (await log()).find(c => !had.includes(c.id)); };
    const good = await quick({ lat: 46.25, lng: 20.15, acc: 12 }), poor = await quick({ lat: 46.2512, lng: 20.1534, acc: 287.4 });
    ok(good.gps && !('acc' in good.gps) && poor.gps.acc === 300 && poor.gps.lat === 46.2512, 'pontatlan hely: a fogással együtt mentve, mennyire az; a jó hely megjegyzés nélkül');
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.waitForTimeout(150);
    const seen = []; for (let i = 0; i < 2; i++) { await q.locator('.citem').nth(i).click(); await q.waitForTimeout(150); seen.push((await q.locator('#sheet').innerText()).replace(/\u00a0/g, ' ')); await q.evaluate(() => window.__fnBack()); await q.waitForTimeout(100); }
    ok(seen.filter(t => t.includes('Pontatlan GPS-hely (± 300 m)')).length === 1 && seen.filter(t => t.includes('Rögzítéskori GPS-hely')).length === 1, 'pontatlan hely: a fogás kártyája kiírja: „Pontatlan GPS-hely (± 300 m)”');
    const far = await quick({ lat: 46.2512, lng: 20.1534, acc: 2345 }); await q.evaluate(() => window.__fnGo('list')); await q.waitForTimeout(150);
    await q.locator('.citem').first().click(); await q.waitForTimeout(150);
    ok(far.gps.acc === 2300 && (await q.locator('#sheet').innerText()).replace(/\u00a0/g, ' ').includes('(± 2,3 km)') && await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'pontatlan hely: egy kilométer felett kilométerben, 320 px-en is kifér');
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await q.locator('#sheet button', { hasText: 'Hely megadása' }).click(); await q.waitForTimeout(500);
    ok((await q.locator('#pickHint').innerText()).replace(/\u00a0/g, ' ').includes('pontatlan (± 2,3 km)'), 'helyválasztó: a pontatlan helynél kéri a pontosat');
    { const m = await q.locator('#pickMap').boundingBox(), at = { x: Math.round(m.x + 70), y: Math.round(m.y + m.height - 90) }; await q.mouse.click(at.x, at.y); await q.waitForTimeout(150);
      const pin = await q.locator('#pickMap .pin').boundingBox(), hit = await q.locator('#pickMap .leaflet-marker-icon').boundingBox();
      ok(Math.abs(pin.x + pin.width / 2 - at.x) <= 1.5 && Math.abs(pin.y + pin.height - at.y) <= 1.5 && hit.width >= 44 && hit.height >= 44,
        'helyválasztó: a jelölő hegye oda mutat, ahová koppintottál, és ujjal is megfogható (' + [pin.x + pin.width / 2 - at.x, pin.y + pin.height - at.y].map(v => v.toFixed(1)).join(' / ') + ' px)'); }
    await ctx.close();
  }
  {
    // no GPS, no home: the picker starts zoomed out, a tap there only zooms in
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: [{ id: 'n1', sp: 's1', at: new Date().toISOString(), y: new Date().getFullYear() }] })));
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('.citem').first().click();
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    await q.locator('#sheet button', { hasText: 'Hely megadása' }).click(); await q.waitForTimeout(500);
    const box = await q.locator('#pickMap').boundingBox(); await q.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await q.waitForTimeout(400);
    ok((await q.locator('#pickHint').innerText()).includes('Ránagyítottam') && await q.locator('#pickMap .pin').count() === 0, 'országos nézetben koppintás: ránagyít, nem tesz le jelölőt');
    await ctx.close();
  }
  // the page with the settings is called Profil: no text sends the user to a page that does not exist (the phone's own settings are another thing)
  {
    const src = ['index.html', 'community.js'].map(f => fs.readFileSync(path.resolve(__dirname, '../app/src/main/assets', f), 'utf8')).join('\n');
    const old = (src.match(/.{0,24}Beállítások(ban|nál)? →.{0,40}/g) || []).filter(t => !/telefon Beállítások|Beállítások → Alkalmazások/.test(t));
    ok(!old.length && !/Mentés most/.test(src), 'szövegek: a „Profil” és a gombok mai nevén szólnak' + (old.length ? ': ' + old.join(' | ') : ''));
  }
  // theme: light / dark sage, automatic by the phone's mode, or chosen by hand
  {
    const seedT = () => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: [] }));
    let ctx = await b.newContext({ colorScheme: 'light' }); let q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(seedT); await q.goto(PAGE); await q.waitForTimeout(200);
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'light', 'böngésző világos módban: világos zsálya');
    ok((await q.locator('#themeBtn').getAttribute('aria-label')) === 'Váltás sötét módra', 'téma-gomb: világosban „Váltás sötét módra”');
    await q.locator('#themeBtn').click();
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'dark' && await q.evaluate(() => localStorage.getItem('fogasnaplo.theme')) === 'dark', 'gomb: sötétre vált (a telefon világos, ez felülbírálás), megmarad');
    await q.waitForTimeout(400); await q.reload(); await q.waitForTimeout(200);
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'újraindítás után is sötét (a választás felülírja a rendszert)');
    await q.locator('#themeBtn').click();
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'light' && await q.evaluate(() => localStorage.getItem('fogasnaplo.theme')) === null, 'a telefon módjára visszaváltva újra követi a telefont (a választás törlődik)');
    await ctx.close();

    ctx = await b.newContext({ colorScheme: 'dark' }); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] })); window.__th = [];
      window.FogasnaploAndroid = { isNight() { return false; }, setTheme(l) { window.__th.push(l); }, saveThumb() { return ''; }, cleanup() {}, getLocation() {} }; });
    await q.goto(PAGE); await q.waitForTimeout(200);
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'light' && (await q.evaluate(() => window.__th)).slice(-1)[0] === true, 'Android nappali mód: világos téma, a rendszersávok is világosak');
    await q.evaluate(() => window.__fnSysTheme({ night: true }));
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'dark' && (await q.evaluate(() => window.__th)).slice(-1)[0] === false, 'telefon sötét módra vált: az app is átvált');
    await ctx.close();
  }
  // catch card, several photos + video, share card
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await q.addInitScript(({ PX }) => {
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: [{ id: 'm1', sp: 's1', at: new Date().toISOString(), y: new Date().getFullYear(), t: true, l: 62,
        lure: 'Gumihal', note: 'Akadó mellől', place: { name: 'Holt-Tisza', lat: 46.3, lng: 20.1 }, photo: { src: 'file:///data/photos/p1.jpg', thumb: 'file:///data/thumbs/t1.jpg' } }] }));
      let n = 1; window.__m = { deleted: [], share: null };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, readThumb() { return PX; }, readPhoto() { return PX; },
        deletePhoto(u) { window.__m.deleted.push(u); }, shareImage(u, t) { window.__m.share = { u, t }; },
        pickPhoto(src) { setTimeout(() => window.__fnPhoto(src === 'video' ? { src: 'file:///data/photos/v1.mp4', thumb: 'file:///data/thumbs/v1.jpg', video: true, dur: 12000 }
          : { src: 'file:///data/photos/p' + (++n) + '.jpg', thumb: 'file:///data/thumbs/t' + n + '.jpg' })); } };
    }, { PX });
    await q.goto(PAGE); await q.waitForTimeout(300);
    const st = () => q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches[0]);
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('.citem').first().click(); await q.waitForTimeout(150);
    const info = await q.locator('#sheet .vinfo').innerText();
    ok((await q.locator('#sheet .vhead').innerText()).includes('62 cm') && info.includes('Gumihal') && info.includes('Holt-Tisza') && info.includes('Akadó mellől') && await q.locator('#sheet .vslide').count() === 1, 'megtekintő: régi fotó, méret, csali, hely, megjegyzés');
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await q.waitForTimeout(100);
    await q.locator('#sheet .media-add button', { hasText: 'Videó' }).click(); await q.waitForTimeout(100);
    await q.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); await q.waitForTimeout(100);
    ok(await q.locator('#sheet .mtile').count() === 3 && (await q.locator('#sheet .mtile.vid .mbadge').innerText()).includes('0:12'), 'szerkesztő: több fotó és videó (hossz a jelvényen)');
    await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(150);
    let c = await st();
    ok(c.media.length === 3 && c.media[1].video && c.photo.src.endsWith('p1.jpg') && await q.locator('#sheet .vslide').count() === 3 && await q.locator('#sheet .vslide video').count() === 1 && await q.locator('#sheet .vdots i').count() === 3,
      'mentés után vissza a kártyára: 3 elem lapozva, videó lejátszóval; a régi „photo” mező az első fotó marad');
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    await q.locator('#sheet .mtile .xbtn').first().click(); await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(150);
    c = await st();
    ok(c.media.length === 2 && c.photo.src.endsWith('p2.jpg') && (await q.evaluate(() => window.__m.deleted)).includes('file:///data/photos/p1.jpg'), 'eltávolított fotó: fájl törölve, a „photo” a következő fotó');
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    await q.locator('#sheet .media-add button', { hasText: 'Fotó' }).click(); await q.waitForTimeout(100);
    await q.locator('#sheet .btn-ghost', { hasText: 'Mégse' }).click(); await q.waitForTimeout(100);
    ok((await st()).media.length === 2 && (await q.evaluate(() => window.__m.deleted)).includes('file:///data/photos/p3.jpg') && await q.locator('#sheet .vhead').isVisible(), 'Mégse: az új fotó fájlja törlődik, vissza a kártyára');
    await q.locator('#sheet .btn-ghost', { hasText: 'Kártya megosztása' }).click(); await q.waitForTimeout(800);
    ok(await q.locator('#sheet .cm-preview img').count() === 1 && (await q.locator('#sheet .cm-preview img').getAttribute('src')).startsWith('data:image/jpeg') &&
      await q.locator('#sheet .pill', { hasText: 'Trófea' }).count() === 1 && await q.locator('#sheet .pill', { hasText: 'Sztori 9:16' }).count() === 1,
      'fogáskártya: élő előnézet, 3 stílus és 2 formátum');
    for (const st of ['Trófea', 'Napló']) { await q.locator('#sheet .pill', { hasText: st }).click(); await q.waitForTimeout(500);
      ok((await q.locator('#sheet .cm-preview img').getAttribute('src') || '').length > 5000, 'fogáskártya: ' + st + ' stílus elkészül'); }
    await q.locator('#sheet .pill', { hasText: 'Sztori 9:16' }).click(); await q.waitForTimeout(500);
    ok(await q.evaluate(() => new Promise(r => { const i = new Image(); i.onload = () => r(i.width === 1080 && i.height === 1920); i.src = document.querySelector('#sheet .cm-preview img').src; })),
      'fogáskártya: a sztori formátum 1080×1920');
    ok(JSON.parse(await q.evaluate(() => localStorage.getItem('fogasnaplo.kartya'))).style === 'paper', 'fogáskártya: a választott stílust megjegyzi');
    await q.locator('#sheet .pill', { hasText: 'Fotó' }).click(); await q.locator('#sheet .pill', { hasText: 'Poszt 4:5' }).click(); await q.waitForTimeout(500);
    await q.locator('#sheet .btn-main', { hasText: 'Megosztás' }).click(); await q.waitForTimeout(300);
    const sh = await q.evaluate(() => window.__m.share);
    ok(sh && sh.u.startsWith('data:image/jpeg') && sh.u.length > 5000 && sh.t.includes('Csuka') && sh.t.includes('62 cm'), 'megosztás: fogáskártya kép + szöveg');
    ok(await q.evaluate(() => window.__fnBack()) && await q.locator('#sheet .vclose').isVisible(), 'vissza gomb: a kártyaszerkesztőből vissza a fogáshoz');
    ok(await q.evaluate(() => window.__fnBack()) && await q.locator('#sheetWrap').isHidden(), 'vissza gomb: bezárja a kártyát');
    ok((await q.locator('.citem .mcount').textContent()) === '2', 'listában: a bélyegképen a darabszám');
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(150);
    const yc = await q.locator('#yearCard').innerText();
    ok(await q.locator('#yearCard').isVisible() && yc.includes('Az idei éved') && yc.includes('Csuka, 62 cm'), 'statisztika: év összefoglaló kártya (rekorddal)');
    await q.evaluate(() => { window.__m.share = null; }); await q.locator('#yearCard .hero-go').click(); await q.waitForTimeout(800);
    const ys = await q.evaluate(() => window.__m.share);
    ok(ys && ys.u.startsWith('data:image/jpeg') && ys.t.includes('1 hal') && ys.t.includes('Csuka, 62 cm'), 'évösszefoglaló: sztori-kép megosztása');
    await ctx.close();
  }
  // old catches without weather (and without a place) get it from the archive, near the weather place
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear() - 1;
    await q.addInitScript(({ Y }) => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
      catches: [{ id: 'o1', sp: 's1', at: new Date(Y, 4, 21, 19, 20).toISOString(), y: Y, t: true }, { id: 'o2', sp: 's1', at: new Date(Y, 7, 15, 12).toISOString(), y: Y, t: false }] })), { Y });
    const urls = [];
    await q.route('https://archive-api.open-meteo.com/**', r => { const u = new URL(r.request().url()); urls.push(u);
      const s = u.searchParams.get('start_date'), e = u.searchParams.get('end_date'), time = [];
      for (const d of [s, e]) for (let h = 0; h < 24; h++) time.push(d + 'T' + String(h).padStart(2, '0') + ':00');
      const n = time.length, f = v => Array(n).fill(v);
      r.fulfill({ contentType: 'application/json', body: JSON.stringify({ hourly: { time, temperature_2m: f(19), pressure_msl: time.map((_, k) => 1016 - k * 0.3), wind_speed_10m: f(8),
        wind_direction_10m: f(140), wind_gusts_10m: f(15), cloud_cover: f(60), weather_code: f(3), precipitation: f(0) } }) }); });
    await q.route('https://api.open-meteo.com/**', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(2500);
    const cs = (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')))).catches;
    ok(cs.every(c => c.wx && c.wx.p && c.wx.dp != null && c.wx.near === 'Szeged környéki') && urls.length === 2 && urls.every(u => u.searchParams.get('latitude').startsWith('46.2')),
      'régi, hely nélküli fogások: archív időjárás Szeged környékéről (' + urls.length + ' kérés)');
    ok(cs.find(c => c.id === 'o2').wx.noon === true, 'idő nélküli fogás: déli adat');
    await ctx.close();
  }
  // quick log button, and the season's species share and lure ranking
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear(), at = (m, d) => new Date(Y, m, d, 10).toISOString();
    const catches = [
      { id: 'b1', sp: 's1', at: at(4, 3), y: Y, t: true, l: 40, lure: 'Wobbler' }, { id: 'b2', sp: 's1', at: at(4, 9), y: Y, t: true, l: 50, lure: 'Wobbler' },
      { id: 'b3', sp: 's1', at: at(5, 2), y: Y, t: true, l: 60, lure: 'Wobbler' }, { id: 'c1', sp: 's2', at: at(5, 5), y: Y, t: true, l: 80, lure: 'Spintail' }];
    await q.addInitScript(({ catches }) => {
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Csuka' }], catches }));
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {} };
    }, { catches });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(400);
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(200);
    const sp = await q.locator('#speciesList').innerText();
    ok(sp.includes('Balin') && sp.includes('3 db · 75%') && sp.includes('Csuka') && sp.includes('1 db · 25%'), 'statisztika: halfajonkénti megoszlás darabbal és %-kal');
    await part(q, 'pat'); const lr = await q.locator('#lures .lure-row').first().innerText();
    ok(lr.includes('Wobbler') && lr.includes('3 fogás') && lr.includes('Balin · 60 cm'), 'csali-rangsor: a legtöbb fogású csali legnagyobb hala is látszik');
    await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(200);
    ok(await q.locator('#fab').isVisible(), 'gyors rögzítés: a gomb látszik');
    await q.locator('#fab').click(); await q.waitForTimeout(200);
    ok(await q.locator('#quick .pill').count() === 9 && await q.locator('#quick .pill.species').count() === 5, 'gyors rögzítés: 4 csali és 5 halfaj gomb');
    await q.locator('#quick .pill', { hasText: 'Spintail' }).click();
    await q.locator('#quick .pill', { hasText: 'Harcsa' }).click(); await q.waitForTimeout(300);
    const st = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    const nc = st.catches.find(c => c.sp && st.species.find(x => x.id === c.sp && x.name === 'Harcsa'));
    ok(st.species.some(x => x.name === 'Harcsa') && nc && nc.lure === 'Spintail', 'gyors rögzítés: hiányzó halfaj felkerül, a fogás a választott csalival mentődik');
    ok(await q.locator('#sheet h3').innerText().then(t => t.includes('Harcsa rögzítve')), 'gyors rögzítés: a részletek szerkesztő azonnal nyílik');
    await q.locator('#sheet .sheet-actions .btn-ghost').click(); await q.waitForTimeout(100);
    ok(await q.locator('#fab').isVisible() && await q.locator('#sheetWrap').isHidden(), 'gyors rögzítés: a szerkesztő bezárása után a kezdőlap látszik');
    // the own lure box on the quick sheet: today's best, the ones used last, the favourites, six at most; the fish by favourites and by number
    { const c2 = await b.newContext({ viewport: { width: 390, height: 844 } }), r = await c2.newPage(); r.on('pageerror', e => errs.push(e.message)); await r.route('https://**/*', x => x.abort());
      await r.addInitScript(() => { if (sessionStorage.s) return; sessionStorage.s = 1; const now = Date.now(), Y = new Date().getFullYear();
        const lures = [['l1', 'Shad 10', 'gumi'], ['l2', 'Salmo Thrill', 'wobbler'], ['l3', 'Spintail kék', 'spintail'], ['l4', 'Wobbler 11', 'wobbler'], ['l5', 'Twister', 'twister'], ['l6', 'Géb 12', 'gumi'], ['l7', 'Popper', 'popper'], ['l8', 'Körforgó 3', 'korforgo']].map(([id, name, type]) => ({ id, name, type }));
        const c = (i, sp, lure, days) => ({ id: 'q' + i, sp, at: new Date(now - days * 864e5 - 6e4).toISOString(), y: new Date(now - days * 864e5 - 6e4).getFullYear(), t: true, lure });
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }, { id: 's3', name: 'Domolykó' }], lures,
          catches: [c(1, 's1', 'Popper', 0), c(2, 's2', 'Shad 10', 9), c(3, 's2', 'Shad 10', 12), c(4, 's2', 'Shad 10', 15), c(5, 's1', 'Régi kanál', 40)] }));
        localStorage.setItem('fogasnaplo.profil', JSON.stringify({ favSp: ['domolykó'], favLures: ['l8'] })); });
      await r.goto(PAGE); await r.waitForTimeout(400); await r.locator('#fab').click(); await r.waitForTimeout(150);
      const names = () => r.$$eval('#quick .pill:not(.species)', a => a.map(x => x.textContent)), first = await names();
      ok(first.length === 7 && /^★ /.test(first[0]) && first[6] === 'Mind (9)' && first.slice(0, 5).some(n => n.endsWith('Popper')) && first.includes('Körforgó 3'), 'gyors lap: a mai ajánlás elöl, a legutóbbi és a kedvenc csali köztük, legfeljebb hat, a többi a „Mind” alatt (' + first.join(', ') + ')');
      const tip = await r.locator('#quick .hint').innerText();
      ok(/^★ a mai ajánlás (balinra|süllőre|domolykóra)$/.test(tip), 'gyors lap: megmondja, melyik halra szól az ajánlás, jó raggal (' + tip + ')');
      ok((await r.$$eval('#quick .pill.species', a => a.map(x => x.textContent))).join() === 'Domolykó,Süllő,Balin,Sügér,Csuka', 'gyors lap: a kedvenc hal elöl, aztán a leggyakoribb, a sor végén a szokásos ragadozók');
      await r.locator('#quick .more-pill').click(); const all = await names();
      ok(all.length === 9 && all.includes('Régi kanál') && !all.some(n => n.startsWith('Mind')), 'gyors lap: a „Mind” az összes csalit mutatja, a régen használtat is (' + all.length + ')');
      await r.locator('#quick .pill', { hasText: 'Twister' }).click(); await r.evaluate(() => window.__fnBack()); await r.locator('#fab').click(); await r.waitForTimeout(100);
      ok(!first.includes('Twister') && await r.locator('#quick .pill.on').innerText() === 'Twister' && (await names()).length === 8, 'gyors lap: a kiválasztott csali becsukott sornál is látszik');
      await r.locator('#quick .pill', { hasText: 'Popper' }).click(); await r.locator('#quick .pill.species', { hasText: 'Balin' }).click(); await r.waitForTimeout(200);
      const n = await r.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.slice().sort((a, b) => a.at < b.at ? 1 : -1)[0]);
      ok(n.sp === 's1' && n.lure === 'Popper' && !/^q/.test(n.id), 'gyors lap: a legutóbbi csalival két koppintás a mentés'); await c2.close(); }
    await ctx.close();
  }
  // Kap-ás Kihívások: streak, XP and level, badges, one-time announcements
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const now = Date.now(), ago = d => new Date(now - d * 864e5).toISOString(), Y = new Date().getFullYear();
    const catches = [{ id: 'g1', sp: 's1', at: ago(0), y: new Date(ago(0)).getFullYear(), t: true, l: 50, kept: false },
      { id: 'g2', sp: 's1', at: ago(7), y: new Date(ago(7)).getFullYear(), t: true }, { id: 'g3', sp: 's1', at: ago(14), y: new Date(ago(14)).getFullYear(), t: true }];
    await q.addInitScript(({ catches }) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches })); }
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {} };
    }, { catches });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(1300);
    ok(await q.locator('#toast').isHidden(), 'kihívások: első indításkor nincs XP-értesítés (a meglévő fogások csendben számítanak)');
    ok(await q.evaluate(() => !!JSON.parse(localStorage.getItem('fogasnaplo.kihivasok')).xp), 'kihívások: a már bejelentett állás külön kulcsban, a napló nem változik');
    await q.evaluate(() => window.__fnGo('stats')); await part(q, 'game'); await q.waitForTimeout(200);
    const g = await q.locator('#gameSec').innerText();
    const xp = +(await q.locator('#gameSec .gm-level .gm-num').innerText());
    ok(xp >= 80 && /Novícius Pergető|Kezdő Pergető/.test(g), 'kihívások: XP és szint (' + xp + ' XP)');
    ok((await q.locator('#gameSec .gm-streak .gm-num').innerText()) === '3' && g.includes('Leghosszabb: 3 hét'), 'kihívások: 3 hetes sorozat egymást követő hetekből');
    ok(xp === 80, 'kihívások: az XP pontosan a régi képlet szerint (20+10+10 fogás + 2 jelvényszint × 20 = 80; az új kihívások és jelvények nem adnak XP-t), most ' + xp);
    ok(!g.includes('küldetés') && !/kihívás[^\n]*\+\d+ XP/i.test(g), 'kihívások: nincs XP-s heti küldetés');
    const OLD = '#gameSec > .gm-grid:not(.gm-engage) .gm-badge';
    const balin = q.locator(OLD, { hasText: 'Balin' }), rel = q.locator(OLD, { hasText: 'Fogd és engedd' });
    ok(await balin.evaluate(e => e.classList.contains('t1')) && await rel.evaluate(e => e.classList.contains('t1')) && await q.locator(OLD + '.locked', { hasText: 'Harcsa' }).count() === 1,
      'kihívások: Balin és fogd-és-engedd bronz, Harcsa még zárva');
    await q.locator('#fab').click(); await q.locator('#quick .pill', { hasText: 'Spintail' }).click(); await q.locator('#quick .pill', { hasText: 'Harcsa' }).click();
    await q.waitForTimeout(1200);
    const t = await q.locator('#toast').innerText();
    ok(/\+\d+ XP/.test(t) && t.includes('Új jelvény: Harcsa') && t.includes('Új jelvény: Spintail'), 'kihívások: új fogás után XP és új jelvények értesítése (' + t + ')');
    await ctx.close();
  }
  // Közösségi aktivitás (helyben): heti / havi / szezonális kihívás, egyéni célok, heti összefoglaló, szezonális események,
  // mérföldkő- és ritka jelvények (XP nélkül), választható értesítések (alapból ki)
  {
    const ctx = await b.newContext({ viewport: { width: 360, height: 800 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const now = Date.now(), ago = d => new Date(now - d * 864e5).toISOString();
    const ws = (() => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x })();
    const inWeek = new Date(Math.max(ws.getTime() + 3600e3, now - 3600e3)).toISOString();
    const catches = [{ id: 'e1', sp: 's1', at: inWeek, y: new Date(inWeek).getFullYear(), t: true, l: 105, lure: 'Gumihal', kept: false },
      { id: 'e2', sp: 's2', at: ago(400), y: new Date(ago(400)).getFullYear(), t: true, l: 40 }];
    await q.addInitScript(({ catches }) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Harcsa' }, { id: 's2', name: 'Csuka' }], catches }));
        localStorage.setItem('fogasnaplo.profil', JSON.stringify({ goals: [{ id: 'g', kind: 'db', n: 5 }] })); }
      window.__rem = [];
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {}, setReminders(j) { window.__rem.push(JSON.parse(j)); }, canNotify() { return true; }, enableNotifications() {} };
    }, { catches });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(1200);
    const mo = await q.locator('#momentumSec .mo-ch').innerText();
    ok(/^Heti kihívás: .+ · (\d\/\d|teljesítve)$/.test(mo), 'kihívások: a Kezdőlap lendület-kártyáján egy csendes sor a heti kihívásról (' + mo + ')');
    await q.evaluate(() => window.__fnGo('stats')); await part(q, 'game'); await q.waitForTimeout(250);
    const E = q.locator('#gameSec .gm-engage');
    const rows = E.locator('.gm-card').first().locator('.gm-ch');
    const labels = (await rows.locator('.gm-chk').allTextContents()).map(x => x.toLocaleLowerCase('hu'));
    ok(labels.length >= 2 && labels[0] === 'heti kihívás', 'kihívások: heti kihívás az első (' + labels.join(', ') + ')');
    ok(labels.some(l => /kihívása$/i.test(l)), 'kihívások: van szezonális kihívás');
    const wk = await rows.first().locator('b').innerText();
    ok(['Mérd meg', 'Csalinapló', 'Fogd és engedd', 'Két faj', 'Hajnal vagy alkony', 'Fotó a vízpartról', 'Új csali'].includes(wk), 'kihívások: minőségi heti feladat (' + wk + '), nem darabszám');
    const open = await rows.evaluateAll(rs => rs.filter(r => !r.classList.contains('done')).map(r => !!r.querySelector('.gm-new')));
    ok(open.length >= 1 && open.every(Boolean) && await rows.locator('.gm-new').count() === open.length, 'kihívások: a még nem teljesített új kihívás „Új” jelzést kap (' + open.length + ')');
    const et = await E.innerText();
    ok(et.includes('Nem jár értük XP'), 'kihívások: átlátható, hogy nem jár XP');
    ok(/Idén 5 fogás/.test(et) && /1\/5|1 db/.test(et), 'kihívások: az egyéni cél (Horgászprofil) haladása a naplóból');
    ok(/Ez a hét[\s\S]*1 fogás, 1 faj \(Harcsa\), a legnagyobb 105 cm-es harcsa, 1 visszaengedve/.test(et) && et.includes('Múlt hét'), 'kihívások: heti összefoglaló');
    ok(await E.locator('.gm-events .gm-ev').count() >= 1, 'kihívások: szezonális esemény (a futó vagy a következő)');
    const rare = E.locator('.gm-badge', { hasText: 'Harcsa 100 cm felett' }), pike = E.locator('.gm-badge', { hasText: 'Csuka 80 cm felett' });
    ok(!(await rare.evaluate(e => e.classList.contains('locked'))) && await pike.evaluate(e => e.classList.contains('locked')) && (await pike.innerText()).includes('Eddig: 40 cm'), 'kihívások: ritka fogás jelvény mért hosszból (harcsa 105 cm megvan, csuka 40 cm még nincs)');
    const xp = +(await q.locator('#gameSec .gm-level .gm-num').innerText());
    // old formula: e1 10+5+3+5 = 23, e2 10+5 = 15; release badge 1 tier + 20; no Harcsa/Csuka count badges beyond tier 1: Harcsa 1 (+20), Csuka 1 (+20)
    ok(xp === 23 + 15 + 20 + 20 + 20, 'kihívások: az új jelvények nem adnak XP-t (' + xp + ' XP)');
    // seen 4 days ago: no longer "new"
    await q.evaluate(() => { const m = JSON.parse(localStorage.getItem('fogasnaplo.kihivas_latott')); Object.keys(m).forEach(k => m[k] -= 4 * 864e5); localStorage.setItem('fogasnaplo.kihivas_latott', JSON.stringify(m)); window.__fnGo('home'); window.__fnGo('stats'); });
    await q.waitForTimeout(150);
    ok(await q.locator('#gameSec .gm-engage .gm-new').count() === 0, 'kihívások: 3 nap után már nem „Új”');
    ok(await q.evaluate(() => !JSON.parse(localStorage.getItem('fogasnaplo.v1')).challenges && Object.keys(JSON.parse(localStorage.getItem('fogasnaplo.v1'))).every(k => ['species', 'catches', 'rev', 'lures', 'trips'].includes(k))), 'kihívások: a napló formátuma nem változik');
    // notifications: all off by default, each one separately
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(250);
    const box = q.locator('#engageBox');
    ok(await box.isVisible() && await box.locator('input[type=checkbox]:checked').count() === 0 && await box.locator('input[type=checkbox]').count() === 3, 'értesítések: kihívás / összefoglaló / szezon, alapból mind ki');
    const last = () => q.evaluate(() => (window.__rem[window.__rem.length - 1] || []).map(e => e.title));
    ok(!(await last()).some(t => /heted|kihívás|Szezonális|hónap hala/.test(t)), 'értesítések: kikapcsolva nem ütemez semmit');
    await box.locator('input[data-k=challenge]').check(); await q.waitForTimeout(150);
    let tl = await last();
    ok(tl.some(t => t.startsWith('Új heti kihívás: ')) && tl.some(t => /kihívása: /.test(t)) && !tl.some(t => /heted/.test(t)), 'értesítések: új kihívás bekapcsolva (' + tl.join(' | ') + ')');
    await box.locator('input[data-k=weekly]').check(); await q.waitForTimeout(150);
    const evs = await q.evaluate(() => window.__rem[window.__rem.length - 1]);
    const wkEv = evs.find(e => e.title === 'A heted a vízparton');
    ok(wkEv && new Date(wkEv.at).getDay() === 1 && new Date(wkEv.at).getHours() === 8 && wkEv.text.includes('1 fogás') && wkEv.text.includes('Az új heti kihívás'), 'értesítések: heti összefoglaló hétfő 8:00, benne az új kihívás');
    ok(!evs.some(e => e.title.startsWith('Új heti kihívás')), 'értesítések: hétfőn egy értesítés, nem kettő');
    await box.locator('input[data-k=season]').check(); await q.waitForTimeout(150);
    ok((await last()).some(t => t.startsWith('Szezonális esemény: ')), 'értesítések: szezonális esemény');
    ok(JSON.parse(await q.evaluate(() => localStorage.getItem('fogasnaplo.engage'))).season === true, 'értesítések: a beállítás a fogasnaplo.engage kulcsban');
    for (const k of ['challenge', 'weekly', 'season']) await box.locator('input[data-k=' + k + ']').uncheck();
    await q.waitForTimeout(150);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.engage')) === null && !(await last()).some(t => /heted|kihívás|Szezonális|hónap hala/.test(t)), 'értesítések: mind kikapcsolva újra csend');
    await ctx.close();
  }
  // feedback email with device diagnostics
  {
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) TestAgent/1.0', deviceScaleFactor: 2.5 });
    const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => {
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'f1', sp: 's1', at: new Date().toISOString(), y: new Date().getFullYear(), t: true, note: 'TITOKHELY-123', place: { name: 'Titkos-holtág', lat: 46.123456, lng: 20.654321 } }] }));
      window.__fb = null;
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {}, appVersion() { return '1.8-abc1234 (1042)'; }, isTestBuild() { return true; },
        sendFeedback(to, subject, body) { window.__fb = { to, subject, body }; } };
    });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(200);
    ok(await q.locator('#feedbackBtn').isVisible(), 'visszajelzés: a gomb látszik a Beállításokban');
    await q.locator('#feedbackBtn').click(); await q.waitForTimeout(150);
    const fb = await q.evaluate(() => window.__fb);
    ok(fb && fb.subject.includes('1.8-abc1234 (1042)'), 'visszajelzés: a tárgyban az app verziója és a build-azonosító');
    ok(fb && /Verzió: 1\.8-abc1234 \(1042\) \(tesztverzió\)/.test(fb.body) && fb.body.includes('Képernyő: ') && fb.body.includes('ablak 412×915') && fb.body.includes('TestAgent/1.0') && fb.body.includes('Telefon: '),
      'visszajelzés: verzió, képernyőméret, felbontás és a telefon azonosítója a levélben');
    ok(fb && fb.body.includes('1 fogás, 1 halfaj') && !fb.body.includes('TITOKHELY') && !fb.body.includes('Titkos') && !fb.body.includes('46.123'), 'visszajelzés: csak darabszám megy ki, a napló, a hely és a megjegyzés nem');
    {
      const doc = f => require('fs').readFileSync(require('path').join(__dirname, '..', 'docs', f), 'utf8');
      const mails = f => [...new Set(doc(f).match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || [])];
      const priv = mails('adatvedelem.html'), del = mails('fiok-torles.html');
      ok(fb && /^[\w.+-]+@[\w-]+\.[\w.]+$/.test(fb.to) && priv.length === 1 && priv[0] === fb.to && del.length === 1 && del[0] === fb.to,
        'visszajelzés: a címzett valós formátumú, és ugyanaz, mint az adatvédelmi és a fióktörlési oldal kapcsolattartó címe');
    }
    await ctx.close();
  }
  // error log in the feedback e-mail: JS errors and native crash notes, last 20, no log data (this page's errors are on purpose)
  {
    const ctx = await b.newContext(); const q = await ctx.newPage();
    await q.addInitScript(() => {
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [{ id: 'f1', sp: 's1', at: new Date().toISOString(), y: 2026, note: 'TITOKHELY-123' }] }));
      window.__fb = null; window.__crash = '2026-11-12 18:03 NullPointerException: x @ MainActivity.onCreate:120\n';
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, takeCrashes() { const c = window.__crash; window.__crash = ''; return c; },
        sendFeedback(to, subject, body) { window.__fb = body; } };
    });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#feedbackBtn').click(); await q.waitForTimeout(100);
    let fb = await q.evaluate(() => window.__fb);
    ok(fb.includes('Hibák (utolsó 1)') && fb.includes('Natív: 2026-11-12 18:03 NullPointerException'), 'hibanapló: a natív összeomlás a következő indításkor bekerül a levélbe');
    for (let i = 0; i < 3; i++) await q.evaluate(() => setTimeout(() => { throw new Error('próba-hiba'); }));
    await q.evaluate(() => { Promise.reject(new Error('elutasított ígéret')); });
    for (let i = 0; i < 25; i++) await q.evaluate(i => setTimeout(() => { throw new Error('sok-' + i); }), i);
    await q.waitForTimeout(300);
    const log = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.errlog')));
    ok(log.length === 20 && log[log.length - 1].m.includes('sok-24'), 'hibanapló: legfeljebb az utolsó 20 hiba marad');
    await q.evaluate(() => localStorage.setItem('fogasnaplo.errlog', '[]'));
    for (let i = 0; i < 3; i++) await q.evaluate(() => setTimeout(() => { throw new Error('próba-hiba'); }));
    await q.evaluate(() => { Promise.reject(new Error('elutasított ígéret')); });
    await q.waitForTimeout(200);
    await q.locator('#feedbackBtn').click(); await q.waitForTimeout(100);
    fb = await q.evaluate(() => window.__fb);
    ok(/×3 .*próba-hiba/.test(fb) && fb.includes('Promise: elutasított ígéret') && !fb.includes('TITOKHELY'), 'hibanapló: ismétlődő hiba egy sorban (×3), elutasított ígéret is, napló adat nincs benne');
    await ctx.close();
  }
  // lure box and the day's lure plan
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const lures = [{ id: 'l1', name: 'Popper pikkely', type: 'popper', color: 'natur', size: 8 }, { id: 'l2', name: 'VIB ezüst', type: 'vib', color: 'ezust', size: 5 },
      { id: 'l3', name: 'Spintail kék', type: 'spintail', color: 'ezust', size: 5 }, { id: 'l4', name: 'Minnow 11', type: 'minnow', color: 'natur', size: 11 },
      { id: 'l5', name: 'Körforgó 3', type: 'korforgo', color: 'fluo', size: 6 }];
    const Y = new Date().getFullYear();
    await q.addInitScript(({ lures, Y }) => {
      if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }],
        catches: [{ id: 'k1', sp: 's2', at: new Date(Y, 0, 5, 18).toISOString(), y: Y, t: true, lure: 'Spintail kék' }, { id: 'k2', sp: 's2', at: new Date(Y, 0, 9, 18).toISOString(), y: Y, t: true, lure: 'Spintail kék' }], lures }));
      localStorage.setItem('fogasnaplo.terv', JSON.stringify({ sp: ['s1', 's2'], day: 0, parts: ['alkony', 'ejjel'] }));
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {} };
    }, { lures, Y });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(400);
    ok(await q.locator('#plan .plan-res').count() === 2 && await q.locator('#plan .plan-res').first().innerText().then(t => t.includes('Balin')), 'csaliajánló: a kiválasztott két halra külön lista');
    const sullo = q.locator('#plan .plan-res', { hasText: 'Süllő' });
    const items = await sullo.locator('.plan-item b').allInnerTexts();
    ok(items.length === 3 && !items.includes('Popper pikkely'), 'csaliajánló: süllőre 3 csali, popper nincs köztük (' + items.join(', ') + ')');
    ok(items[0] === 'Spintail kék' && (await sullo.locator('.plan-item').first().innerText()).includes('A naplód szerint ezzel már 2 süllő jött'), 'csaliajánló: amivel már fogtál, az kerül előre, és ezt meg is írja');
    ok((await sullo.locator('.plan-miss').innerText()).includes('Gumihal') && (await sullo.locator('.plan-miss').innerText()).includes('sötét'), 'csaliajánló: szól, hogy süllőre gumihal és éjszakára sötét csali hiányzik a dobozból');
    ok((await q.locator('#plan').innerText()).includes('helyi horgászrend'), 'csaliajánló: éjszakánál figyelmeztet a helyi szabályra');
    await q.locator('#plan .plan-row', { hasText: 'Napszak' }).locator('.pill', { hasText: 'Éjszaka' }).click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.terv')).parts.join()) === 'alkony', 'csaliajánló: a napszak-választás megmarad');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(150);
    ok((await q.locator('#lureBoxTitle').innerText()).includes('(5)'), 'csalitár: a Beállításokban a csalik listája');
    await q.locator('#lureName').fill('Gumihal 10 cm'); await q.locator('#lureType').selectOption('gumi'); await q.locator('#lureColor').selectOption('fluo'); await q.locator('#lureSize').fill('10');
    await q.locator('#lureForm button').click(); await q.waitForTimeout(100);
    let st = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(st.lures.length === 6 && st.lures[5].type === 'gumi' && st.lures[5].size === 10 && st.catches.length === 2, 'csalitár: új csali felvéve, a napló többi része érintetlen');
    await q.locator('#lureBoxList .myrow', { hasText: 'Popper pikkely' }).locator('.del').click(); await q.waitForTimeout(100);
    ok((await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).lures.length)) === 5, 'csalitár: törlés');
    await q.locator('#toast button').click(); await q.waitForTimeout(100);
    ok((await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).lures.map(l => l.name).join())) .startsWith('Popper pikkely'), 'csalitár: a törlés visszavonható, a helyére kerül');
    await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(150);
    ok(!(await q.locator('#plan .plan-res', { hasText: 'Süllő' }).innerText()).includes('Gumihal 8–10'), 'csaliajánló: gumihal után már nem jelzi hiányként');
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('.citem').first().click(); await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click();
    ok(await q.locator('#sheet .chip', { hasText: 'Gumihal 10 cm' }).count() === 1, 'csalitár: a szerkesztő csali-gombjai között ott vannak a saját csalik');
    await q.locator('#sheet .sheet-actions .btn-ghost').click(); await q.waitForTimeout(100); await q.evaluate(() => window.__fnBack());
    // a backup file with a lure box merges into it
    const f = path.join(os.tmpdir(), 'kapas-csalitar-teszt.json');
    fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [], catches: [], lures: [{ id: 'x1', name: 'Stickbait 9', type: 'stick', color: 'ezust' }, { id: 'zz', name: 'VIB ezüst', type: 'vib' }] }));
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#importFile').setInputFiles(f); await q.waitForTimeout(300);
    ok((await q.locator('#importAsk').innerText()).includes('1 új csali'), 'mentésből: a csalitár is betölthető (azonos nevűt nem duplikál)');
    await q.locator('#importAsk .btn-main').click(); await q.waitForTimeout(100);
    st = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(st.lures.length === 7 && st.lures.some(l => l.name === 'Stickbait 9'), 'mentésből: a csali bekerült');
    await ctx.close();
  }
  // lure pictures: taken in the lure box, shown in the plan, kept by the file sweep, saved as files on restore
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    await q.addInitScript(({ PX }) => {
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Süllő' }], catches: [{ id: 'c1', sp: 's1', at: new Date().toISOString(), y: new Date().getFullYear() }],
          lures: [{ id: 'v1', name: 'VIB sárga', type: 'vib', color: 'fluo' }] }));
        localStorage.setItem('fogasnaplo.terv', JSON.stringify({ sp: ['s1'], day: 0, parts: ['ejjel'] })); }
      window.__lp = { cleanup: null, saved: 0 };
      window.FogasnaploAndroid = { getLocation() {}, cleanup(j) { window.__lp.cleanup = JSON.parse(j); },
        saveThumb(d) { window.__lp.saved++; return 'file:///data/thumbs/imp' + window.__lp.saved + '.jpg'; },
        pickPhoto() { setTimeout(() => window.__fnPhoto({ src: 'file:///data/photos/lure1.jpg', thumb: 'file:///data/thumbs/lure1.jpg' })); } };
    }, { PX });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    await q.locator('#lureBoxList .lthumb-btn').first().click();
    await q.locator('#lureBoxList .lphoto-menu button', { hasText: 'Fotó' }).first().click(); await q.waitForTimeout(150);
    let st = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(st.lures[0].photo && st.lures[0].photo.src === 'file:///data/photos/lure1.jpg' && st.catches.length === 1 && await q.locator('#sheetWrap').isHidden(),
      'csalifotó: a kép a csalihoz kerül, nem nyit szerkesztőt');
    ok(await q.locator('#lureBoxList .lthumb img').count() === 1, 'csalifotó: a csalitárban látszik');
    await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(150);
    ok(await q.locator('#plan .plan-item .plan-img img').count() === 1, 'csalifotó: az ajánlásban is látszik');
    await q.waitForTimeout(400); await q.reload(); await q.waitForFunction(() => window.__lp && window.__lp.cleanup, null, { timeout: 5000 }).catch(() => {});
    const keep = await q.evaluate(() => window.__lp.cleanup);
    ok(keep && keep.includes('file:///data/photos/lure1.jpg') && keep.includes('file:///data/thumbs/lure1.jpg'), 'csalifotó: a fájltakarítás megtartja' + (keep ? '' : ' (nem futott le)'));
    const f = path.join(os.tmpdir(), 'kapas-csalifoto-teszt.json');
    fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [], catches: [], lures: [{ id: 'n1', name: 'Új minnow', type: 'minnow', photo: { thumb: PX } }] }));
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#importFile').setInputFiles(f); await q.waitForTimeout(300);
    await q.locator('#importAsk .btn-main').click(); await q.waitForTimeout(100);
    st = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    const nl = st.lures.find(l => l.name === 'Új minnow');
    ok(nl && nl.photo && nl.photo.thumb.startsWith('file:') && !JSON.stringify(st).includes('base64'), 'mentésből: a csalifotó fájlba kerül, nem base64-ként a naplóba');
    await ctx.close();
  }
  // seasons: four colourways, each light and dark
  {
    const open = async (opts, init) => { const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce', ...opts }); const q = await ctx.newPage();
      q.on('pageerror', e => errs.push(e.message)); if (init.clock) await q.clock.setFixedTime(new Date(init.clock));
      await q.addInitScript(i => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [] }));
        if (i.season) localStorage.setItem('fogasnaplo.season', i.season); if (i.theme) localStorage.setItem('fogasnaplo.theme', i.theme); }, init);
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(250); return { ctx, q }; };
    const bgOf = q => q.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    let { ctx, q } = await open({}, { clock: '2026-01-15T12:00:00' });
    ok(await q.evaluate(() => document.documentElement.dataset.season) === 'tel', 'évszak: januárban magától tél');
    await ctx.close(); ({ ctx, q } = await open({}, { clock: '2026-07-01T12:00:00' }));
    ok(await q.evaluate(() => document.documentElement.dataset.season) === 'nyar', 'évszak: júliusban magától nyár');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    ok((await q.locator('#seasonPills .pill.on').innerText()).includes('Automatikus (nyár)'), 'évszak: a Beállításokban automatikus, a mostani évszakkal');
    const before = await bgOf(q), fab = () => q.evaluate(() => getComputedStyle(document.querySelector('#fab')).backgroundColor);
    const fabSummer = await fab();
    await q.locator('#seasonPills .pill', { hasText: 'Tél' }).click(); await q.waitForTimeout(150);
    ok(await q.evaluate(() => document.documentElement.dataset.season + '|' + localStorage.getItem('fogasnaplo.season')) === 'tel|tel' && await bgOf(q) !== before, 'évszak: kézzel télre váltva megmarad, a színek változnak');
    ok(await fab() !== fabSummer, 'évszak: a Tailwind-réteg (lebegő gomb) is az évszak színét kapja');
    await q.waitForTimeout(400); await q.reload(); await q.waitForFunction(() => document.documentElement.dataset.season === 'tel', null, { timeout: 3000 }).catch(() => {});
    ok(await q.evaluate(() => document.documentElement.dataset.season) === 'tel', 'évszak: újraindítás után is tél (a választás felülírja a naptárt)');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#seasonPills .pill', { hasText: 'Automatikus' }).click(); await q.waitForTimeout(150);
    ok(await q.evaluate(() => document.documentElement.dataset.season + '|' + localStorage.getItem('fogasnaplo.season')) === 'nyar|null', 'évszak: az Automatikus visszaállítja a naptár szerintit');
    await ctx.close();
    const seen = new Set();
    for (const season of ['tavasz', 'nyar', 'osz', 'tel']) for (const theme of ['dark', 'light']) {
      ({ ctx, q } = await open({}, { season, theme }));
      seen.add(await bgOf(q));
      const okLayout = await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.dataset.theme);
      if (okLayout !== theme) ok(false, 'évszak ' + season + ' / ' + theme + ': elrendezés vagy téma hibás');
      await ctx.close();
    }
    ok(seen.size === 8, 'évszak: 4 évszak × világos/sötét = 8 különböző színvilág (' + seen.size + ')');
  }
  // test build: update banner
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] })); window.__u = { inst: 0 };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {},
        checkUpdate() { setTimeout(() => { window.__fnUpdate({ versionCode: 1042, versionName: 'abc1234', notes: 'Zsálya színvilág' });
          setTimeout(() => window.__fnUpdateState({ state: 'downloaded' }), 800); }); },
        installUpdate() { window.__u.inst++; setTimeout(() => window.__fnUpdateState({ state: 'installing' })); } }; });
    await q.goto(PAGE); await q.waitForTimeout(2900);
    ok(await q.locator('#updBar').isVisible() && (await q.locator('#updBar').innerText()).includes('letöltése'), 'tesztverzió: új verziónál magától letölt, a sáv jelzi');
    await q.waitForTimeout(900);
    const ub = await q.locator('#updBar').innerText();
    ok(ub.includes('Zsálya színvilág') && ub.includes('magától frissül') && await q.locator('#updBar .btn-main').isVisible(), 'letöltve: kilépéskor magától frissül, „Frissítés most” gomb');
    await q.locator('#updBar .btn-main').click(); await q.waitForTimeout(100);
    ok((await q.evaluate(() => window.__u.inst)) === 1 && (await q.locator('#updBar').innerText()).includes('telepítése'), '„Frissítés most”: azonnal telepít');
    await ctx.close();
  }
  // test build: the new build has another signing key -> explain the one-time reinstall instead of a raw error
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] })); window.__u = { zip: 0 };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, backupFolder() { return ''; },
        zipToFolder() {}, saveZip() { window.__u.zip++; }, checkUpdate() { setTimeout(() => window.__fnUpdateState({ state: 'resign', notes: 'x' })); } }; });
    await q.goto(PAGE); await q.waitForTimeout(2800);
    const t = await q.locator('#updBar').innerText();
    ok(await q.locator('#updBar').isVisible() && t.includes('új aláíró kulccsal') && t.includes('Visszaállítás') && !t.includes('INSTALL_FAILED'),
      'tesztverzió: kulcsváltásnál érthető újratelepítési lépések, nem nyers hibakód');
    await q.locator('#updBar .btn-main').click(); await q.waitForTimeout(100);
    ok((await q.evaluate(() => window.__u.zip)) === 1, 'kulcsváltás: a sáv „Mentés fájlba” gombja ZIP-mentést indít');
    ok(await q.locator('#updBar .btn-ghost').innerText() === 'Letöltés', 'kulcsváltás: „Letöltés” gomb az új tesztapphoz');
    await ctx.close();
  }
  // data safety: the log mirrored to a file (Android), rescued from it, backup nudge
  {
    const sp = [{ id: 's1', name: 'Balin' }];
    const mk = (n, rev) => ({ species: sp, catches: Array.from({ length: n }, (_, i) => ({ id: 'm' + i, sp: 's1', at: '2026-05-0' + (i + 1) + 'T10:00:00.000Z', y: 2026, t: true })), ...(rev ? { rev } : {}) });
    const bridge = mirror => `window.__m = { writes: [] }; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {},
      readLog() { return ${JSON.stringify(JSON.stringify(mirror))}; }, writeLog(j) { window.__m.writes.push(j); return true; } };`;
    // 1) localStorage empty (reinstall restored only the file, or the WebView lost it) -> the file comes back
    let ctx = await b.newContext(); let q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(bridge(mk(3, 500)));
    await q.goto(PAGE); await q.waitForTimeout(900);
    let d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(d && d.catches.length === 3, 'adatbiztonság: üres localStorage-nál a belső másolatból tölt vissza (3 fogás)');
    ok((await q.locator('#toast').innerText()).includes('belső másolat'), 'adatbiztonság: szól, hogy a belső másolatból töltötte vissza');
    await ctx.close();
    // 2) the file is newer than localStorage (a save that did not fit) -> the file wins; older file -> localStorage wins
    for (const [lr, mr, want] of [[100, 200, 2], [300, 200, 1]]) {
      ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(([l, m]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', 1); localStorage.setItem('fogasnaplo.v1', l); } }, [JSON.stringify(mk(1, lr)), '']);
      await q.addInitScript(bridge(mk(2, mr)));
      await q.goto(PAGE); await q.waitForTimeout(600);
      d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
      ok(d.catches.length === want, `adatbiztonság: ${lr < mr ? 'újabb belső másolat nyer' : 'régebbi belső másolatot nem tölt vissza'} (${d.catches.length})`);
      await ctx.close();
    }
    // 3) every save stamps rev and writes the file (debounced); a full localStorage writes it at once and says so
    ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(bridge({ species: [], catches: [] }));
    await q.addInitScript(() => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [] })));
    await q.goto(PAGE); await q.waitForTimeout(2300);
    const w0 = await q.evaluate(() => window.__m.writes.length);
    ok(w0 === 1, 'adatbiztonság: régi naplóról induláskor egyszer elkészül a belső másolat');
    await q.locator('.row .plus').first().click(); await q.waitForTimeout(700); await q.evaluate(() => window.__fnBack && window.__fnBack());
    const last = await q.evaluate(() => JSON.parse(window.__m.writes[window.__m.writes.length - 1]));
    ok(last.catches.length === 1 && last.rev > 0, 'adatbiztonság: fogásrögzítéskor a belső másolat is frissül (rev bélyeggel)');
    await q.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'fogasnaplo.v1') throw new Error('QuotaExceededError'); return o.call(this, k, v); }; });
    const before = await q.evaluate(() => window.__m.writes.length);
    await q.locator('.tabbar button[data-tab="home"]').click(); await q.locator('.row .plus').first().click(); await q.waitForTimeout(150);
    ok((await q.evaluate(() => window.__m.writes.length)) > before && (await q.locator('#saveWarn').innerText()).includes('tartalék'),
      'adatbiztonság: megtelt tárhelynél azonnal a belső másolatba ment, és ezt írja ki');
    await ctx.close();
    // 3b) a damaged log: the app starts, uses what is readable, and nothing overwrites the original
    {
      const full = mk(6, 100); full.catches.forEach((c, i) => { c.note = 'süllő { "id": ' + i + ' \\ ]'; c.photo = { src: 'file:///data/photos/p' + i + '.jpg' }; }); full.lures = [{ id: 'l1', name: 'Gumi' }];
      const raw = JSON.stringify(full), cut = raw.slice(0, raw.indexOf('"id":"m4"') + 40), hole = raw.replace('"id":"m2","sp":"s1"', '"id":"m2","sp""s1"');
      const broken = JSON.stringify({ ...full, species: [null, ...sp], catches: [null, { id: 'x' }, { ...full.catches[0], id: 'y', at: 'tegnap' }, ...full.catches.slice(0, 2)] });
      const open = async (local, files, drive) => { const c = await b.newContext(); await c.route('https://**/*', r => r.abort()); const page = await c.newPage(); page.on('pageerror', e => errs.push(e.message));
        await c.addInitScript(([local, files, drive]) => { if (!localStorage.getItem('__x')) { localStorage.setItem('__x', '1'); if (local != null) localStorage.setItem('fogasnaplo.v1', local); }
          window.__m = { kept: [], writes: [], sync: 0, sweep: 0, saved: null };
          if (files != null) window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() { window.__m.sweep++; }, getLocation() {}, readLog() { return files; }, writeLog(j) { window.__m.writes.push(j); return true; },
            keepBrokenLog(t) { window.__m.kept.push(t); return true; }, saveBrokenLog(n) { window.__m.saved = n; }, googleSignIn() {}, googleAccount() { return drive ? '{"email":"x@y.hu"}' : '{}'; }, driveSync() { window.__m.sync++; }, driveRestore() { window.__m.restore = 1; } };
        }, [local, files, drive]); await page.goto(PAGE); await page.waitForTimeout(400); return { c, page, log: () => page.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1'))) }; };
      let r = await open(cut, null);
      ok(await r.page.locator('#totalN').count() === 1 && (await r.page.locator('#hurtBox').innerText()).includes('4 fogást vissza tudtam olvasni'), 'sérült napló: a félbevágott naplóból az ép fogások visszajönnek, és szól');
      await r.page.evaluate(() => window.__fnQuick({ sp: 's1', trusted: true })); await r.page.waitForTimeout(100);
      ok((await r.log()).catches.length === 5 && await r.page.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.serult')).raw) === cut, 'sérült napló: mentés után is megvan az eredeti szöveg');
      await r.page.reload(); await r.page.waitForTimeout(300);
      ok(await r.page.locator('#hurtBox').isVisible() && (await r.log()).catches.length === 5, 'sérült napló: a figyelmeztetés újraindítás után is ott van');
      await r.c.close();
      r = await open(hole, null); ok((await r.page.locator('#hurtBox').innerText()).includes('5 fogást'), 'sérült napló: egy hibás rekord után a többi (és a csali) megmarad'); await r.c.close();
      r = await open(broken, null); ok((await r.page.locator('#hurtBox').innerText()).includes('2 fogást') && await r.page.locator('.row').count() === 1, 'sérült napló: üres vagy dátum nélküli rekordok miatt nem áll le az app'); await r.c.close();
      r = await open('null', null); ok(!(await r.page.locator('#hurtBox').isVisible()) && await r.page.evaluate(() => typeof window.__fnBack) === 'function', 'sérült napló: a „null” tartalom üres napló, nem hiba'); await r.c.close();
      // Android: a good second copy wins without alarm; with both damaged the fuller one is read, Drive and the clean-up wait
      r = await open(cut, raw); ok((await r.log()).catches.length === 6 && !(await r.page.locator('#hurtBox').isVisible()) && (await r.page.evaluate(() => window.__m.kept.length)) === 1, 'sérült napló: ép belső másolatból minden visszajön, a sérült eredeti félre van téve'); await r.c.close();
      r = await open(raw.slice(0, 300), cut, true); await r.page.waitForTimeout(5400); const M = await r.page.evaluate(() => window.__m);
      ok((await r.log()).catches.length === 4 && M.kept.length === 2 && M.kept.includes(cut), 'sérült napló: két sérült példányból a teljesebbet olvassa, mindkettőt félreteszi');
      ok(M.sync === 0 && M.sweep === 0, 'sérült napló: amíg nincs döntés, nincs Drive-mentés és fotótakarítás');
      await r.page.locator('#hurtBox button', { hasText: 'Sérült napló mentése' }).click(); ok(/^fogasnaplo-serult-.*json$/.test(await r.page.evaluate(() => window.__m.saved)), 'sérült napló: az eredeti fájlba menthető');
      await r.page.locator('#hurtBox button', { hasText: 'Visszaállítás a Drive-ról' }).click(); await r.page.evaluate(j => window.__fnZipIn({ drive: true, logs: [j], md5: ['x'], photos: 'file:///p/', thumbs: 'file:///t/' }), raw);
      await r.page.locator('#importAsk .btn-main').click(); await r.page.waitForTimeout(100);
      ok((await r.log()).catches.length === 6 && !(await r.page.locator('#hurtBox').isVisible()), 'sérült napló: a Drive-mentés pótolja a hiányzókat, a figyelmeztetés eltűnik');
      await r.c.close();
      r = await open(cut, '', true); r.page.on('dialog', x => x.accept()); await r.page.evaluate(() => window.__fnGo('more'));
      const saveNow = r.page.locator('#gAcct button', { hasText: 'Mentés a Drive-ra' }); ok(await saveNow.isDisabled() && (await r.page.locator('#gAcct').innerText()).includes('A Drive-mentés áll'), 'sérült napló: a Drive-mentés áll, és a Profil is megmondja, miért');
      await r.page.locator('#hurtBox button', { hasText: 'Maradjon így' }).click(); await saveNow.click();
      ok(!(await r.page.locator('#hurtBox').isVisible()) && await r.page.evaluate(() => window.__m.sync) === 1, 'sérült napló: „Maradjon így” után a Drive-mentés újra megy'); await r.c.close();
    }
    // 3c) deleted or lost catches: listed from the earlier states of the log (the native side is a made-up one here, see naplo.test.js for the real one)
    {
      ctx = await b.newContext({ viewport: { width: 320, height: 700 } }); await ctx.route('https://**/*', r => r.abort()); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message)); const ask = []; let yes = false; q.on('dialog', d => { ask.push(d.message()); return yes ? d.accept() : d.dismiss(); });
      const log = mk(3, 100); log.lures = [{ id: 'l1', name: 'Gumi' }]; const y = new Date().getFullYear();
      const old = { species: [...sp, { id: 's9', name: 'Fogassüllő a legnagyobb névvel' }], lures: [{ id: 'l1b', name: 'gumi' }, { id: 'l2', name: 'Nagyon hosszú nevű wobbler a régi dobozból, piros hátú', type: 'minnow' }], trips: [],
        catches: [...Array.from({ length: 23 }, (_, i) => ({ id: 'x' + i, sp: i ? 's1' : 's9', at: new Date(y, 0, 1, i).toISOString(), y, l: 30 + i, w: 1.25, media: [{ src: 'file:///data/photos/x' + i + '.jpg', thumb: 'file:///data/thumbs/x' + i + '.jpg' }], place: { name: 'Alsó-Tisza, a nagy kanyar alatti kövezés', lat: 46.2, lng: 20.1 } })), { id: 'm0', sp: 's1', at: log.catches[0].at, y }, { id: 'rossz', sp: 's1', at: 'tegnap' }, null], when: { x5: 9e12 } };
      await ctx.addInitScript(([log, old]) => { if (!localStorage.getItem('__x')) { localStorage.setItem('__x', '1'); localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); }
        window.__m = { forgot: 0, sweep: 0, dropped: [] }; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() { window.__m.sweep++; }, deletePhoto(u) { window.__m.dropped.push(u.split('/data/')[1]); }, getLocation() {}, readLog() { return ''; }, writeLog() { return true; }, findLost() { window.__m.asked = 1; }, forgetLost() { window.__m.forgot++; } }; window.__old = old; }, [log, old]);
      await q.goto(PAGE); await q.waitForTimeout(300); await q.evaluate(() => window.__fnGo('more')); const L = q.locator('#lostBox'), rows = q.locator('#lostBox .lost-r'), n = () => q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
      ok((await L.innerText()).includes('30 napig') && await rows.count() === 0, 'törölt fogások: alapból csak egy gomb, magától nem keres');
      await L.locator('button').click(); ok(await L.locator('button').isDisabled() && await q.evaluate(() => window.__m.asked) === 1, 'törölt fogások: amíg keres, a gomb nem nyomható'); await q.evaluate(() => window.__fnLost(window.__old));
      ok((await L.innerText()).includes('23 fogás és 1 csali') && await rows.count() === 21 && (await L.innerText()).includes('És még 3.'), 'törölt fogások: csak az látszik, ami most hiányzik; hibás és meglévő rekord nem');
      ok(/35\scm/.test(await rows.first().innerText()) && await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'törölt fogások: a legutóbb törölt elöl, 320 px-en sem lóg ki');
      await rows.first().locator('button').click(); let l = await n(); ok(l.catches.length === 4 && l.catches.some(c => c.id === 'x5' && c.place && c.w === 1.25), 'törölt fogások: egy koppintásra visszajön minden adatával');
      await L.locator('.no').click(); ok(ask.length === 1 && await q.evaluate(() => window.__m.forgot) === 0 && await rows.count() === 21, 'törölt fogások: a végleges törlés rákérdez, nemre semmi sem történik');
      await L.locator('.btn-main').click(); l = await n(); ok(l.catches.length === 26 && l.lures.length === 2 && l.species.some(s => s.id === 's9') && (await L.innerText()).includes('sincs olyan fogás'), 'törölt fogások: „Mind vissza” a halfajt és a csalit is pótolja, utána nincs mit visszahozni');
      await q.evaluate(() => { const o = window.__old.catches; o[0].id = 'uj'; o[1].id = 'uj2'; o[1].media[0] = { src: 'file:///data/photos/uj2.jpg' }; window.__fnLost(window.__old); }); yes = true; await q.waitForFunction(() => window.__m.sweep > 0); const sw = await q.evaluate(() => window.__m.sweep); await L.locator('.no').click();
      ok(await q.evaluate(() => window.__m.forgot) === 1 && await q.evaluate(() => window.__m.sweep) === sw + 1 && await rows.count() === 0, 'törölt fogások: igenre végleg törli, és a fotók takarítása is elindul');
      ok((await q.evaluate(() => window.__m.dropped)).join() === 'photos/uj2.jpg', 'törölt fogások: a fotóik azonnal törlődnek, kivéve amit a napló még mutat (' + await q.evaluate(() => window.__m.dropped.join()) + ')');
      await q.evaluate(() => { document.querySelector('#lostBox button').click(); window.__fnLost({}); }); ok((await L.innerText()).includes('sincs olyan fogás'), 'törölt fogások: sikertelen keresésnél sincs hiba'); await ctx.close();
    }
    // 4) the nudge: 3+ catches and no copy off the phone -> Kezdőlap card; "Később" hides it; a backup folder makes it go away
    ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(l => localStorage.setItem('fogasnaplo.v1', l), JSON.stringify(mk(4)));
    await q.goto(PAGE); await q.waitForTimeout(400);
    ok(await q.locator('#bkNudge').isVisible() && (await q.locator('#bkNudge').innerText()).includes('4 fogásod csak ezen a telefonon'), 'mentés-emlékeztető: 3+ fogásnál, mentés nélkül a Kezdőlapon');
    await q.locator('#bkNudge .no').click(); await q.waitForTimeout(100);
    ok(!(await q.locator('#bkNudge').isVisible()) && (await q.evaluate(() => +localStorage.getItem('fogasnaplo.bknudge') > Date.now())), 'mentés-emlékeztető: „Később” 14 napra elrejti');
    await ctx.close();
    ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(l => { localStorage.setItem('fogasnaplo.v1', l); localStorage.setItem('fogasnaplo.autobackup', JSON.stringify({ ts: Date.now() - 864e5, name: 'x.zip', photos: 0 }));
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, zipToFolder() {}, backupFolder() { return 'Drive/Kapás'; } }; }, JSON.stringify(mk(4)));
    await q.goto(PAGE); await q.waitForTimeout(400);
    ok(!(await q.locator('#bkNudge').isVisible()), 'mentés-emlékeztető: heti mentés mappába -> nincs figyelmeztetés');
    await ctx.close();
    // 5) a brand-new (empty) log offers the restore right on the Kezdőlap
    ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('.restore-offer').isVisible(), 'üres napló: a Kezdőlap felajánlja a visszaállítást mentésből');
    await ctx.close();
  }
  // Google-account backup: the newest photos (no videos) go to the native side, the settings say how many fit
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear(), f = n => 'file:///data/files/photos/' + n;
    const cs = [
      { id: 'a', sp: 's1', at: new Date(Y, 3, 1).toISOString(), y: Y, photo: { src: f('old.jpg'), thumb: '' } },
      { id: 'b', sp: 's1', at: new Date(Y, 6, 1).toISOString(), y: Y, media: [{ src: f('new1.jpg'), thumb: '' }, { src: f('clip.mp4'), thumb: '', video: true }, { src: f('new2.jpg'), thumb: '' }], photo: { src: f('new1.jpg'), thumb: '' } }];
    await q.addInitScript(cs => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: cs,
        lures: [{ id: 'l1', name: 'Spintail', type: 'spintail', photo: { src: 'file:///data/files/photos/lure.jpg', thumb: '' } }] }));
      window.__bk = null; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {},
        syncBackupPhotos(j) { window.__bk = JSON.parse(j); setTimeout(() => window.__fnBkPhotos({ n: 3, total: 4, bytes: 3.2 * 1048576 })); } }; }, cs);
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForFunction(() => window.__bk, null, { timeout: 8000 }).catch(() => {});
    const list = await q.evaluate(() => window.__bk);
    ok(JSON.stringify(list) === JSON.stringify([f('new1.jpg'), f('new2.jpg'), f('old.jpg'), 'file:///data/files/photos/lure.jpg']),
      'Google-mentés: a fotók a legújabbtól visszafelé, videó nélkül, a csalifotóval (' + JSON.stringify(list) + ')');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    const t = await q.locator('#gbkInfo').innerText();
    ok(t.includes('a 4 fotóból a legújabb 3') && t.includes('25 MB'), 'Google-mentés: a Beállítások kiírja, hány fotó fért bele');
    await ctx.close();
  }
  // the Horgászat mode is gone from the app (2026-11): no start card, no statistics; a trip an older version left running is finished;
  // old trips stay in the log and still come back from a backup
  {
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { if (sessionStorage.getItem('seed')) return; sessionStorage.setItem('seed', 1);
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [{ id: 'k1', sp: 's1', at: new Date(Date.now() - 2 * 36e5).toISOString(), y: new Date().getFullYear() }],
        trips: [{ id: 'old', start: '2026-05-01T05:00:00.000Z', end: '2026-05-01T08:00:00.000Z' }, { id: 'run', start: new Date(Date.now() - 3 * 36e5).toISOString() }] })); });
    await q.addInitScript(() => { window.__tn = []; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setTripNotification(j) { window.__tn.push(j); } }; });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('#tripSec').count() === 0 && !(await q.locator('#tab-home').innerText()).includes('Horgászat indítása'), 'horgászat-mód: nincs a Kezdőlapon');
    const d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    const run = d.trips.find(t => t.id === 'run');
    ok(d.trips.length === 2 && run.end && Math.abs(new Date(run.end) - (Date.now() - 2 * 36e5 + 30 * 6e4)) < 6e4, 'horgászat-mód: a régi, futva maradt horgászat lezárul (utolsó fogás + 30 perc), az adatok megmaradnak');
    ok((await q.evaluate(() => window.__tn)).includes(''), 'horgászat-mód: a régi stopperes értesítés eltűnik');
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(100); let stx = '';
    for (const k of ['all', 'pat', 'game']) { await part(q, k); stx += await q.locator('#tab-stats').innerText(); }
    ok(await q.locator('#tripStatSec').count() === 0 && !stx.includes('Horgászataid'), 'horgászat-mód: nincs a Statisztikában');
    await q.evaluate(() => window.__fnTripStart()); await q.waitForTimeout(100);
    ok(await q.locator('#tripWrap').isHidden() && await q.locator('#tab-home').isVisible(), 'horgászat-mód: egy régi widget „Horgászat” gombja csak megnyitja az appot');
    await ctx.close();
    const c2 = await b.newContext(); const q2 = await c2.newPage(); q2.on('pageerror', e => errs.push(e.message));
    await q2.route('https://**/*', r => r.abort());
    await q2.goto(PAGE); await q2.waitForTimeout(200);
    const f = path.join(TMP, 'trips.json');
    fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [{ id: 's1', name: 'Balin' }], catches: [], trips: [
      { id: 't1', start: '2026-05-01T05:00:00.000Z', end: '2026-05-01T08:00:00.000Z', place: { name: 'Holt-Maros', lat: 46.2, lng: 20.3 }, sp: ['s1'] },
      { id: 't2', start: '2026-05-02T05:00:00.000Z' }] }));
    await q2.locator('.tabbar button[data-tab="more"]').click(); await q2.locator('#importFile').setInputFiles(f); await q2.waitForTimeout(300);
    ok((await q2.locator('#importAsk').innerText()).includes('1 horgászat'), 'horgászat-mód: a régi mentés horgászatai (a befejezettek) visszajönnek');
    await c2.close();
  }
  // feel: haptics, record celebration, swipe on the catch list, skeleton while the forecast loads
  {
    const mk = async opts => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...opts }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      const Y = new Date().getFullYear();
      await q.addInitScript(Y => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', 1); localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'a', sp: 's1', at: new Date(Y, 4, 2, 9).toISOString(), y: Y, l: 40 }, { id: 'b', sp: 's1', at: new Date(Y, 4, 3, 9).toISOString(), y: Y, l: 45 }] })); }
        window.__h = []; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, haptic(k) { window.__h.push(k); } }; }, Y);
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(250); return { ctx, q }; };
    let { ctx, q } = await mk({});
    await q.locator('#list .row .plus').first().click(); await q.waitForTimeout(150);
    ok((await q.evaluate(() => window.__h)).join() === 'confirm', 'rezgés: gyors fogásnál egy rövid jelzés');
    await q.locator('#edL').fill('52');
    await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(250);
    const rec = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.find(c => c.l === 52));
    ok(rec && (await q.evaluate(() => window.__h)).includes('success') && (await q.locator('#toast').innerText()).includes('Új rekord! Balin, 52 cm') && await q.locator('canvas.confetti').count() === 0,
      'ünneplés: rekordnál dupla rezgés és „Új rekord!”; csökkentett mozgásnál konfetti nélkül');
    // typed on the number keyboard: a number field drops the comma on a phone set to English, 2,4 kg became 24 kg
    await q.locator('#list .row .plus').first().click(); await q.waitForTimeout(150);
    await q.locator('#edW').pressSequentially('2,4'); await q.locator('#edL').pressSequentially('51'); await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(150);
    let kg = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.find(c => c.l === 51)); ok(kg && kg.w === 2.4, 'súly: tizedesvesszővel beírva 2,4 kg, nem 24 (' + (kg && kg.w) + ')');
    await q.evaluate(id => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')); d.catches = d.catches.filter(c => c.id !== id); localStorage.setItem('fogasnaplo.v1', JSON.stringify(d)); }, kg.id); await q.reload(); await q.waitForTimeout(250);
    // swipe: left deletes (with undo), a short drag does nothing, right opens the editor
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.waitForTimeout(150);
    const drag = async (sel, dx) => { const bx = await q.locator(sel).boundingBox(); const y = bx.y + bx.height / 2, x = bx.x + bx.width / 2;
      await q.mouse.move(x, y); await q.mouse.down(); for (let i = 1; i <= 6; i++) await q.mouse.move(x + dx * i / 6, y + 1); await q.mouse.up(); await q.waitForTimeout(150); };
    const count = () => q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.length);
    const n0 = await count();
    await drag('#catchList .swipe >> nth=0', -40);
    ok(await count() === n0 && await q.locator('#sheetWrap').isHidden(), 'húzás: rövid húzás nem csinál semmit (és nem nyit)');
    await drag('#catchList .swipe >> nth=0', -130);
    ok(await count() === n0 - 1 && (await q.locator('#toast').innerText()).includes('törölve') && (await q.evaluate(() => window.__h)).includes('reject'), 'húzás: balra húzva törlés, visszavonással és rezgéssel');
    await q.locator('#toast button').click(); await q.waitForTimeout(150);
    ok(await count() === n0, 'húzás: a törlés visszavonható');
    { // a redraw in the middle of the gesture (weather arriving, sync) must not swallow the swipe
      const bx = await q.locator('#catchList .swipe >> nth=0').boundingBox(); const y = bx.y + bx.height / 2, x = bx.x + bx.width / 2;
      await q.mouse.move(x, y); await q.mouse.down(); await q.mouse.move(x - 30, y + 1); await q.mouse.move(x - 60, y + 1);
      await q.evaluate(() => window.__fnGo('list')); await q.mouse.move(x - 100, y + 1); await q.mouse.move(x - 130, y + 1); await q.mouse.up(); await q.waitForTimeout(150);
      ok(await count() === n0 - 1, 'húzás: a húzás közbeni újrarajzolás sem veszi el a mozdulatot');
      await q.locator('#toast button').click(); await q.waitForTimeout(150);
    }
    await drag('#catchList .swipe >> nth=0', 130);
    ok(await q.locator('#sheetWrap').isVisible() && (await q.locator('#sheet').innerText()).includes('Mentés'), 'húzás: jobbra húzva a szerkesztő nyílik');
    await q.evaluate(() => window.__fnBack()); await q.waitForTimeout(100);
    await q.locator('#catchList .citem').first().click(); await q.waitForTimeout(150);
    ok(await q.locator('#sheetWrap').isVisible(), 'húzás: a sima koppintás továbbra is a fogás kártyáját nyitja');
    await ctx.close();
    // with motion: the confetti canvas appears and goes away by itself
    ({ ctx, q } = await mk({ reducedMotion: 'no-preference' }));
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('#catchList .citem').first().click(); await q.waitForTimeout(150);
    await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await q.waitForTimeout(150);
    await q.locator('#edL').fill('60');
    await q.locator('#sheet .btn-main', { hasText: 'Mentés' }).click(); await q.waitForTimeout(200);
    const had = await q.locator('canvas.confetti').count(); await q.waitForTimeout(1700);
    ok(had === 1 && await q.locator('canvas.confetti').count() === 0, 'ünneplés: konfetti, ami magától eltűnik');
    await ctx.close();
    // skeleton while the forecast is on its way
    const c3 = await b.newContext(); const q3 = await c3.newPage(); q3.on('pageerror', e => errs.push(e.message));
    await q3.addInitScript(() => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [] })));
    await q3.route('https://api.open-meteo.com/**', () => {}); await q3.route('https://flood-api.open-meteo.com/**', r => r.abort());
    await q3.goto(PAGE); await q3.waitForTimeout(500);
    ok(await q3.locator('#today .today.skel .sk').count() === 4 && await q3.locator('#today .today.skel').getAttribute('aria-busy') === 'true', 'töltés: az előrejelzés helyén váz, nem csak szöveg');
    await c3.close();
  }
  // editing a lure in the lure box; a new name carried over to the earlier catches (or not)
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'a', sp: 's1', at: '2026-05-01T10:00:00.000Z', y: 2026, lure: 'Spintail' }, { id: 'b', sp: 's1', at: '2026-05-02T10:00:00.000Z', y: 2026, lure: 'spintail' }],
        lures: [{ id: 'l1', name: 'Spintail', type: 'spintail', color: 'ezust', size: 5 }, { id: 'l2', name: 'Popper', type: 'popper' }] })); });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(250);
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    await q.locator('#lureBoxList .lure-edit-btn').first().click(); await q.waitForTimeout(100);
    ok(await q.locator('#lureBoxList .lure-edit').count() === 1 && (await q.locator('#lureBoxList .lure-carry').innerText()).includes('2 korábbi fogásnál'), 'csali szerkesztése: a névre koppintva szerkesztő nyílik, a korábbi fogások számával');
    await q.locator('#lureEditName').fill('Popper'); await q.locator('#lureBoxList .lure-edit .btn-main').click(); await q.waitForTimeout(100);
    ok((await q.locator('#toast').innerText()).includes('Ilyen nevű csali már van'), 'csali szerkesztése: foglalt névre nem menti');
    await q.locator('#lureEditName').fill('Spintail kék'); await q.locator('#lureBoxList .lure-edit select').nth(1).selectOption('sotet'); await q.evaluate(() => { document.activeElement.blur(); window.__fnGo('more') });
    ok(await q.locator('#lureEditName').inputValue() === 'Spintail kék' && await q.locator('#lureBoxList .lure-edit select').nth(1).inputValue() === 'sotet', 'csali szerkesztése: a háttérben érkező adat (újrarajzolás) nem dobja el, amit beírtál');
    await q.locator('#lureBoxList .lure-edit input[inputmode="decimal"]').fill('6,5'); await q.locator('#lureBoxList .lure-edit .btn-main').click(); await q.waitForTimeout(150);
    let d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    let l1 = d.lures.find(l => l.id === 'l1');
    ok(l1.name === 'Spintail kék' && l1.color === 'sotet' && l1.size === 6.5 && l1.type === 'spintail' && d.catches.every(c => c.lure === 'Spintail kék'), 'csali szerkesztése: név, szín, méret mentve, a korábbi fogásoknál is átírva');
    ok(await q.locator('#lureBoxList .lure-edit').count() === 0, 'csali szerkesztése: mentés után a szerkesztő bezárul');
    await q.locator('#lureBoxList .lure-edit-btn').first().click(); await q.locator('#lureEditName').fill('Spintail 2'); await q.locator('#lureBoxList .lure-carry input').uncheck();
    await q.locator('#lureBoxList .lure-edit select').nth(1).selectOption(''); await q.locator('#lureBoxList .lure-edit .btn-main').click(); await q.waitForTimeout(150);
    d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1'))); l1 = d.lures.find(l => l.id === 'l1');
    ok(l1.name === 'Spintail 2' && !('color' in l1) && d.catches.every(c => c.lure === 'Spintail kék'), 'csali szerkesztése: kikapcsolva a fogások nem változnak; a szín törölhető');
    await ctx.close();
  }
  // what the app fills in by itself (the weather and the river of a dozen catches) takes nothing away from the user: not the text being typed, not the keyboard, not the button held down
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1); const catches = [];
      for (let i = 0; i < 12; i++) { const at = new Date(Date.now() - (i + 1) * 36e5); catches.push({ id: 'c' + i, sp: 's1', at: at.toISOString(), y: at.getFullYear(), lure: 'Spintail' }); }
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches, lures: [{ id: 'l1', name: 'Spintail', type: 'spintail' }] })); });
    let letWx, letRiver; const wx = new Promise(r => letWx = r), river = new Promise(r => letRiver = r); // the answers come when the test lets them
    await q.route('https://**/*', async r => { if (!r.request().url().includes('flood-api')) { await wx; return catchWx(r); }
      await river; return r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ daily: { time: ['a', 'b', 'c', 'd'], river_discharge: [5, 5, 5, 5] } }]) }); });
    const all = k => q.waitForFunction(k => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.every(c => c[k]), k, { timeout: 15000 });
    await q.goto(PAGE); await q.evaluate(() => { window.__fnGo('more'); window.dispatchEvent(new Event('online')); window.__draws = 0;
      new MutationObserver(() => window.__draws++).observe(document.getElementById('lureBoxList'), { childList: true }); });
    await q.locator('#lureBoxList .lure-edit-btn').click(); await q.locator('#lureEditName').fill('Spin'); await q.evaluate(() => { window.__draws = 0; });
    letWx(); await all('wx'); await q.waitForTimeout(900); await q.keyboard.type('tail kék');
    const name = () => q.evaluate(() => { const i = document.getElementById('lureEditName'); return { v: i && i.value, on: document.activeElement === i, draws: window.__draws }; }), n1 = await name();
    ok(n1.v === 'Spintail kék' && n1.on && n1.draws === 0, 'gépelés közben érkező időjárás: a szöveg, a mező és a billentyűzet is marad (' + JSON.stringify(n1) + ')');
    await q.evaluate(() => document.activeElement.blur()); await q.waitForFunction(() => window.__draws > 0, null, { timeout: 5000 }).catch(() => {}); const n2 = await name();
    ok(n2.draws === 1 && n2.v === 'Spintail kék', 'gépelés után: a 12 fogás válasza egyetlen újrarajzolás, a félig szerkesztett csali megmarad (' + JSON.stringify(n2) + ')');
    const save = q.locator('#lureBoxList .lure-edit .btn-main'); await save.evaluate(e => e.scrollIntoView({ block: 'center' })); const r = await save.boundingBox();
    await q.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await q.mouse.down(); letRiver(); await all('water'); await q.waitForTimeout(900); await q.mouse.up(); await q.waitForTimeout(150);
    const d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(d.lures[0].name === 'Spintail kék' && d.catches.length === 12 && d.catches.every(c => c.lure === 'Spintail kék' && c.water && c.wx), 'nyomva tartott gomb: a közben érkező adat nem nyeli el a koppintást, és az is megmarad');
    await ctx.close();
  }
  // "Mire jó?": a lure marked for a fish comes first in the advisor for that fish, with the reason; an imported list keeps the marks
  {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Csuka' }], catches: [],
        lures: [{ id: 'g1', name: 'Gumi A', type: 'gumi', color: 'arany', size: 12 }, { id: 'g2', name: 'Gumi B géb', type: 'gumi', color: 'natur', size: 11.5 }] }));
      localStorage.setItem('fogasnaplo.terv', JSON.stringify({ sp: ['s1'], day: 0, parts: ['nappal'] })); });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(250);
    const first = async () => { await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(150);
      const t = (await q.locator('#planSec').innerText()).split('\n').map(x => x.trim()).filter(Boolean); const i = t.indexOf('1'); return [t[i + 1], t.join(' ')] };
    let [top] = await first();
    ok(top === 'Gumi A', 'mire jó: jelölés nélkül a két gumi közül a nagyobb, élénkebb az első');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    await q.locator('#lureBoxList .lure-edit-btn', { hasText: 'Gumi B géb' }).click(); await q.waitForTimeout(100);
    await q.locator('#lureBoxList .lure-fish .pill', { hasText: 'Süllő' }).click(); await q.locator('#lureBoxList .lure-edit .btn-main').click(); await q.waitForTimeout(150);
    const d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(JSON.stringify(d.lures.find(l => l.id === 'g2').fish) === '["Süllő"]' && !('fish' in d.lures.find(l => l.id === 'g1')), 'mire jó: a csali szerkesztőjében halfajra jelölhető, mentve');
    ok((await q.locator('#lureBoxList .myrow', { hasText: 'Gumi B géb' }).innerText()).includes('Süllő'), 'mire jó: a Csalitár sorában látszik');
    let txt; [top, txt] = await first();
    ok(top === 'Gumi B géb' && /a csalitárban ehhez a halhoz jelölted/i.test(txt), 'mire jó: süllőre a jelölt csali kerül előre, indoklással');
    // an imported list keeps the marks (and ignores junk)
    const f = path.join(TMP, 'lures-fish.json');
    fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [], catches: [], lures: [{ id: 'g9', name: 'Gobster', type: 'gumi', fish: ['Csuka', 42, '', 'Süllő'] }] }));
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#importFile').setInputFiles(f); await q.waitForTimeout(300);
    await q.locator('#importAsk button', { hasText: 'Betöltés' }).click(); await q.waitForTimeout(300);
    const g9 = (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')))).lures.find(l => l.id === 'g9');
    ok(g9 && JSON.stringify(g9.fish) === '["Csuka","Süllő"]', 'mire jó: a visszaállított csali megtartja a jelölést (a hibás elemek nélkül)');
    await ctx.close();
  }
  // Csaliajánló 2.0: estimated water temperature, the shape of a soft bait, learning from own catches by season and part of the day, enriching import
  {
    const Y = new Date().getFullYear();
    const open = async (when, log, plan) => {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.clock.setFixedTime(when);
      await q.addInitScript(([log, plan]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
        localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); localStorage.setItem('fogasnaplo.terv', JSON.stringify(plan)); }, [log, plan]);
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(250); return [ctx, q];
    };
    const topOf = async q => { const t = (await q.locator('#planSec').innerText()).split('\n').map(x => x.trim()).filter(Boolean); const i = t.indexOf('1'); return [t[i + 1], t.join(' ')] };
    const sp = [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Harcsa' }];
    const gumis = [{ id: 'k1', name: 'Gumi karcsú', type: 'gumi', color: 'natur', size: 10, form: 'karcsu' }, { id: 'k2', name: 'Gumi géb', type: 'gumi', color: 'natur', size: 10, form: 'geb' }];
    // winter: cold water from the Tisza's monthly mean (no forecast loaded)
    let [ctx, q] = await open(new Date(Y, 0, 15, 12), { species: sp, catches: [], lures: gumis }, { sp: ['s2'], day: 0, parts: ['nappal'] });
    let w = await q.locator('#planSec .plan-water').innerText();
    ok(/Becsült vízhő: kb\. 2(,5)? °C/.test(w) && w.includes('hideg víz') && w.includes('havi átlagából'), 'csaliajánló: januárban becsült vízhő kb. 2 °C, „hideg víz” (' + w.slice(0, 40) + ')');
    let [top, txt] = await topOf(q);
    ok(top === 'Gumi géb' && txt.includes('gébformájú'), 'csaliajánló: harcsára a gébformájú gumi az első, indoklással');
    await q.evaluate(() => localStorage.setItem('fogasnaplo.terv', JSON.stringify({ sp: ['s1'], day: 0, parts: ['nappal'] })));
    await q.reload(); await q.waitForTimeout(250); [top] = await topOf(q);
    ok(top === 'Gumi karcsú', 'csaliajánló: süllőre (hideg vízben) a karcsú gumi az első');
    ok((await q.locator('#planSec .plan-item').first().innerText()).includes('Karcsú'), 'csaliajánló: a forma a csali címkéi között');
    // the form in the lure editor: only for soft baits, saved and shown in the box
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    await q.locator('#lureBoxList .lure-edit-btn', { hasText: 'Gumi géb' }).click(); await q.waitForTimeout(100);
    const fo = q.locator('#lureBoxList .lure-edit select.lure-form');
    ok(await fo.isVisible() && (await fo.inputValue()) === 'geb', 'csali szerkesztése: gumihoz forma választható (géb)');
    await q.locator('#lureBoxList .lure-edit select').first().selectOption('spintail'); ok(await fo.isHidden(), 'csali szerkesztése: nem gumi csalinál a forma rejtve');
    await q.locator('#lureBoxList .lure-edit select').first().selectOption('gumi'); await fo.selectOption('shad');
    await q.locator('#lureBoxList .lure-edit .btn-main').click(); await q.waitForTimeout(150);
    let d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(d.lures.find(l => l.id === 'k2').form === 'shad' && (await q.locator('#lureBoxList .myrow', { hasText: 'Gumi géb' }).innerText()).includes('Lapátfarkú'), 'csali szerkesztése: a forma mentve és a Csalitár sorában látszik');
    // enriching import: the same lure gets the missing "Mire jó?" marks, nothing is overwritten
    const f = path.join(TMP, 'lures-enrich.json');
    fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [], catches: [], lures: [{ id: 'k1', name: 'Gumi karcsú', type: 'gumi', form: 'geb', fish: ['Süllő'] }] }));
    await q.locator('#importFile').setInputFiles(f); await q.waitForTimeout(300);
    ok((await q.locator('#importAsk').innerText()).includes('1 csali kiegészítése'), 'visszaállítás: a meglévő csali kiegészítését is jelzi');
    await q.locator('#importAsk button', { hasText: 'Betöltés' }).click(); await q.waitForTimeout(300);
    d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    const k1 = d.lures.find(l => l.id === 'k1');
    ok(d.lures.length === 2 && JSON.stringify(k1.fish) === '["Süllő"]' && k1.form === 'karcsu', 'visszaállítás: a hiányzó jelölés bekerül, a meglévő forma nem íródik felül');
    await ctx.close();
    // summer: warm water
    [ctx, q] = await open(new Date(Y, 6, 15, 12), { species: sp, catches: [], lures: gumis }, { sp: ['s1'], day: 0, parts: ['nappal'] });
    w = await q.locator('#planSec .plan-water').innerText();
    ok(/kb\. 23 °C/.test(w) && w.includes('meleg víz'), 'csaliajánló: júliusban becsült vízhő kb. 23 °C, „meleg víz”');
    await ctx.close();
    // own catches: the same lure at this time of the year and part of the day counts more, and the reason says so
    const at = new Date(Y, 0, 14, 12).toISOString(), old = new Date(Y - 1, 6, 10, 23).toISOString();
    [ctx, q] = await open(new Date(Y, 0, 15, 12), { species: sp, lures: gumis, catches: [
      { id: 'c1', sp: 's1', at, y: Y, lure: 'Gumi géb' }, { id: 'c2', sp: 's1', at: old, y: Y - 1, lure: 'Gumi géb' }] }, { sp: ['s1'], day: 0, parts: ['nappal'] });
    [top, txt] = await topOf(q);
    ok(top === 'Gumi géb' && txt.includes('ezzel már 2 süllő jött (1 ebben az időszakban, 1 nappal)'), 'csaliajánló: saját fogás évszak és napszak szerint (' + txt.slice(txt.indexOf('naplód'), txt.indexOf('naplód') + 70) + ')');
    await ctx.close();
  }
  // "Mire menj?": the chosen water's predators ranked for a day, the best two hours, own lures; the water sets rules and weather place; strong wind spoils it
  {
    const Y = new Date().getFullYear();
    const lures = [{ id: 'k1', name: 'Gobster géb', type: 'gumi', color: 'natur', size: 10, form: 'geb' }, { id: 'k2', name: 'Salmo Thrill', type: 'minnow', color: 'ezust', size: 7 },
      { id: 'k3', name: 'Spintail 14g', type: 'spintail', color: 'ezust' }, { id: 'k4', name: 'Kis twister', type: 'twister', color: 'fluo', size: 5 }];
    const wxOf = (when, wind) => { const hours = [], days = [];
      for (let k = -1; k < 8; k++) { const d = new Date(when); d.setDate(d.getDate() + k); const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        days.push(ds); for (let h = 0; h < 24; h++) hours.push(ds + 'T' + String(h).padStart(2, '0') + ':00'); }
      const H = { time: hours, temperature_2m: hours.map(() => 22), pressure_msl: hours.map(() => 1015), wind_speed_10m: hours.map(() => wind), wind_direction_10m: hours.map(() => 0),
        wind_gusts_10m: hours.map(() => wind + 10), cloud_cover: hours.map(() => 30), weather_code: hours.map(() => 1), precipitation: hours.map(() => 0), precipitation_probability: hours.map(() => 0) };
      const D = { time: days, weather_code: days.map(() => 1), temperature_2m_max: days.map(() => 27), temperature_2m_min: days.map(() => 16), precipitation_sum: days.map(() => 0),
        precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => wind), wind_gusts_10m_max: days.map(() => wind + 10), wind_direction_10m_dominant: days.map(() => 0),
        sunrise: days.map(d => d + 'T05:10'), sunset: days.map(d => d + 'T20:30') };
      return { fetched: when.getTime(), lat: 46.253, lng: 20.148, h: H, d: D }; };
    const open = async (when, log, wx) => {
      const ctx = await b.newContext({ viewport: { width: 360, height: 800 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.clock.setFixedTime(when);
      await q.addInitScript(([log, wx]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
        localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); if (wx) localStorage.setItem('fogasnaplo.today', JSON.stringify(wx)); }, [log, wx]);
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(300); return [ctx, q];
    };
    const names = q => q.locator('#mire .best-head b').allInnerTexts();
    // December, no forecast: the winter predators first, default water Tisza – Szeged, own lures for the top fish
    let [ctx, q] = await open(new Date(Y, 11, 10, 9), { species: [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Balin' }], catches: [], lures }, null);
    ok(await q.locator('#mireSec').isVisible() && (await q.locator('#waterSel').inputValue()) === 'tisza-szeged', 'mire menj: a Kezdőlapon, alapból Tisza – Szeged');
    let n = await names(q);
    ok(n.length === 7 && ['Süllő', 'Csuka'].includes(n[0]) && n.indexOf('Harcsa') > 2, 'mire menj: télen süllő/csuka elöl, a harcsa hátrébb (' + n.join(', ') + ')');
    let first = await q.locator('#mire .best-item').first().innerText();
    ok(/\d+–\d+ óra/.test(first) && (first.match(/\d\. (Gobster géb|Salmo Thrill|Spintail 14g|Kis twister)/g) || []).length === 3, 'mire menj: a legjobb 2 óra és 3 saját csali');
    ok((await q.locator('#mire .plan-water').innerText()).includes('Időjárás nélkül'), 'mire menj: időjárás nélkül is ad ajánlást, és jelzi');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mire menj: 360 px-en nincs vízszintes túlcsordulás');
    // a fish that is not on my list yet: one tap adds it and opens the lure plan for it
    const csuka = q.locator('#mire .best-item', { hasText: 'Csuka' });
    await csuka.locator('.linkbtn').click(); await q.waitForTimeout(200);
    let d = await q.evaluate(() => ({ log: JSON.parse(localStorage.getItem('fogasnaplo.v1')), plan: JSON.parse(localStorage.getItem('fogasnaplo.terv')) }));
    const cs = d.log.species.find(s => s.name === 'Csuka');
    ok(cs && d.plan.sp.length === 1 && d.plan.sp[0] === cs.id && (await q.locator('#planSec .plan-head h3').first().innerText()) === 'Csuka', 'mire menj: a csukát felveszi, és a csaliajánló rá áll');
    // choosing a water: rules, weather place and the water-temperature model follow it
    await q.locator('#waterSel').selectOption('duna-baja'); await q.waitForTimeout(200);
    d = await q.evaluate(() => [localStorage.getItem('fogasnaplo.viz'), localStorage.getItem('fogasnaplo.region'), JSON.parse(localStorage.getItem('fogasnaplo.wxplace')).name]);
    ok(d.join() === 'duna-baja,duna,Baja' && (await q.locator('#wxPlaceBtn').innerText()).includes('Baja') && (await q.locator('#regionSel').inputValue()) === 'duna', 'vízválasztás: Duna – Baja → Duna-szabály, időjárás Baján');
    await q.locator('#waterSel').selectOption('holtag-szeged'); await q.waitForTimeout(200);
    ok((await q.locator('#planSec .plan-water').innerText()).includes('állóvizek havi átlagából') && (await names(q)).length === 4, 'vízválasztás: holtágnál állóvízi vízhő és a holtág 4 rablója');
    await q.reload(); await q.waitForTimeout(300);
    ok((await q.locator('#waterSel').inputValue()) === 'holtag-szeged', 'vízválasztás: újraindítás után is megmarad');
    await ctx.close();
    // December on the Tisza: the catfish only may not be kept (not a closed season); a sluggish balin stays modest
    [ctx, q] = await open(new Date(Y, 11, 10, 9), { species: [{ id: 's1', name: 'Balin' }], catches: [], lures }, null);
    await q.evaluate(() => localStorage.setItem('fogasnaplo.region', 'tisza')); await q.reload(); await q.waitForTimeout(300);
    const cat = await q.locator('#mire .best-item', { has: q.locator('b', { hasText: /^Harcsa$/ }) }).innerText(), bal = await q.locator('#mire .best-item', { has: q.locator('b', { hasText: /^Balin$/ }) }).innerText();
    ok(!cat.includes('tilalom\n') && cat.includes('vissza kell engedni'), 'mire menj: a téli tiszai harcsa elviteli tilalma nem horgászati tilalom („vissza kell engedni”)');
    ok(bal.includes('lomha') && !/Nagyon jó|Kiváló/.test(bal), 'mire menj: a hideg vízben lomha balin nem lehet „Nagyon jó”');
    await ctx.close();
    // "Ma neked": a lure for the fish of that place, but none while the fish has to go back (pike-perch, March and April)
    const forYou = async when => {
      const SZ = { name: 'Sziget', lat: 46.3, lng: 20.2 }, w = wxOf(when, 10), day = w.d.time[1];
      const [ctx, q] = await open(when, { species: [{ id: 's1', name: 'Süllő' }], lures,
        catches: [1, 2, 3].map(k => ({ id: 'f' + k, sp: 's1', at: new Date(Y - 1, 5, k, 19).toISOString(), y: Y - 1, t: true, place: SZ, lure: 'Effzett 3' })) }, w);
      await q.evaluate(v => localStorage.setItem('fogasnaplo.spotswx', JSON.stringify(v)),
        { sig: 'Sziget@46.3,20.2', day, fetched: when.getTime(), spots: [{ name: 'Sziget', h: w.h, d: w.d, water: null }] });
      await q.reload(); await q.waitForTimeout(300);
      const t = (await q.locator('#forYou').innerText()).replace(/\s+/g, ' '); await ctx.close(); return t; };
    const june = await forYou(new Date(Y, 5, 10, 12)), march = await forYou(new Date(Y, 2, 15, 12));
    ok(/Csali süllőre: \S/.test(june), 'ma neked: a hely halára a csalitárból ajánl (' + june.slice(0, 140) + ')');
    ok(march.startsWith('Ma Sziget') && !march.includes('Csali süllő') && march.includes('Itt eddig az Effzett 3 vált be legjobban.'), 'ma neked: tilalmi idő alatt nem ajánl csalit a tilalmi halra (' + march.slice(0, 160) + ')');
    // April: the zander is closed: listed last, no lures for it
    [ctx, q] = await open(new Date(Y, 3, 15, 9), { species: [{ id: 's1', name: 'Süllő' }], catches: [], lures }, null);
    n = await names(q); const last = await q.locator('#mire .best-item').last().innerText();
    const zander = await q.locator('#mire .best-item', { has: q.locator('b', { hasText: /^Süllő$/ }) }).innerText();
    ok(n.slice(0, 2).sort().join() === 'Csuka,Harcsa' && zander.includes('tilalom') && !zander.includes('Saját csalid') && last.includes('tilalom'), 'mire menj: áprilisban a tilalmi halak (süllő, balin…) a végén, csali nélkül');
    await ctx.close();
    // wind: a calm summer day vs a stormy one, same everything else
    const summer = new Date(Y, 6, 15, 6);
    [ctx, q] = await open(summer, { species: [{ id: 's1', name: 'Balin' }], catches: [], lures }, wxOf(summer, 12));
    const calm = await q.locator('#mire .best-item', { hasText: 'Balin' }).innerText();
    const calmLv = await q.locator('#today .score .lbl').innerText();
    await ctx.close();
    // one day for the whole Kezdőlap; "A nap legjobbja": my best spot that day and my top 3 lures with their photos
    const PH = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const wx = wxOf(summer, 12), spotLog = { species: [{ id: 's1', name: 'Balin' }], lures: lures.map((l, k) => k < 2 ? { ...l, photo: { src: PH, thumb: PH } } : l),
      catches: [1, 2].map(k => ({ id: 'p' + k, sp: 's1', at: new Date(Y, 5, k, 19).toISOString(), y: Y, lure: 'Spintail 14g', place: { name: 'Tisza-part', lat: 46.26, lng: 20.15 } })) };
    ctx = await b.newContext({ viewport: { width: 360, height: 800 } }); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.clock.setFixedTime(summer);
    await q.addInitScript(([log, wx]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
      localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); localStorage.setItem('fogasnaplo.today', JSON.stringify(wx));
      localStorage.setItem('fogasnaplo.spotswx', JSON.stringify({ sig: 'x', fetched: Date.now(), day: '', spots: [{ name: 'Tisza-part', lat: 46.26, lng: 20.15, h: wx.h, d: wx.d, water: null }] })); }, [spotLog, wx]);
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok((await q.locator('#dayTop .dt-kick').innerText()).toLowerCase().startsWith('ma a legjobb') && (await q.locator('#dayTop h3').innerText()) === 'Tisza-part'
      && (await q.locator('#dayTop').innerText()).includes('Hal: Balin'), 'a nap legjobbja: a legjobb saját hely és hal');
    ok(await q.locator('#dayTop .dt-lure').count() === 3 && await q.locator('#dayTop .dt-lure img').count() >= 1
      && (await q.locator('#dayTop .dt-lure').first().getAttribute('aria-label')) === (await q.locator('#mire .best-item').first().locator('.best-lures .spec').first().innerText()), 'a nap legjobbja: top 3 saját csali képpel, ugyanaz, mint a Mire menj?-ben');
    await q.locator('#mire .pill', { hasText: /^Holnap$/ }).click(); await q.waitForTimeout(150);
    ok((await q.locator('#today .score .kick').innerText()) === 'Horgászidő holnap' && (await q.locator('#today .day.on').getAttribute('aria-label')).startsWith('Holnap')
      && await q.locator('#planSec .pill.on', { hasText: /^Holnap$/ }).count() === 1 && (await q.locator('#dayTop .dt-kick').innerText()).toLowerCase().startsWith('holnap'),
      'napváltás: a Mire menj?-ben választott napra felül az időjárás, a nap legjobbja és a csaliajánló is átáll');
    await q.locator('#today .day').nth(0).click(); await q.waitForTimeout(150);
    ok((await q.locator('#today .score .kick').innerText()) === 'Horgászidő ma' && (await q.locator('#mire .pill.on').innerText()) === 'Ma', 'napváltás: az időjárás napsávja is mindent átállít');
    await q.locator('#dayTop .dt-lure').first().click(); await q.waitForTimeout(150);
    ok((await q.locator('#planSec .plan-head h3').first().innerText()) === 'Balin', 'a nap legjobbja: csalira koppintva a csaliajánló arra a halra áll');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'a nap legjobbja: 360 px-en nincs vízszintes túlcsordulás');
    await ctx.close();
    [ctx, q] = await open(summer, { species: [{ id: 's1', name: 'Balin' }], catches: [], lures }, wxOf(summer, 42));
    const storm = await q.locator('#mire .best-item', { hasText: 'Balin' }).innerText(), stormLv = await q.locator('#today .score .lbl').innerText();
    const L = ['Gyenge', 'Közepes', 'Jó', 'Nagyon jó', 'Kiváló'], lv = t => L.findIndex(x => t.includes('\n' + x + '\n') || t.split('\n').includes(x));
    ok(lv(storm) >= 0 && lv(calm) - lv(storm) >= 2 && /erős szél \(42 km\/h\)/i.test(storm), 'szél: viharos szélben a balin legalább 2 szinttel gyengébb, indoklással (' + L[lv(calm)] + ' → ' + L[lv(storm)] + ')');
    ok(L.indexOf(calmLv) - L.indexOf(stormLv) >= 2, 'szél: a napi horgászidő is sokkal gyengébb (' + calmLv + ' → ' + stormLv + ')');
    await ctx.close();
  }
  // first start: species, waters, look, Google backup, reminders, tour; skippable; never for an existing log
  {
    let ctx = await b.newContext({ welcome: true, viewport: { width: 360, height: 760 } }); let q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { window.__w = []; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setReminders() {},
      googleAccount() { return '{}'; }, googleSignIn() { window.__w.push('google'); setTimeout(() => window.__fnDrive({ state: 'out' })); },
      enableNotifications() { window.__w.push('notify'); setTimeout(() => window.__fnNotify({})); } }; });
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('#welcomeWrap').isVisible() && (await q.locator('#welcome h3').innerText()) === 'Üdv a Kapásban!' && await q.locator('#welcome .w-dots i').count() === 6,
      'üdvözlő: új naplónál megjelenik, 6 rövid lépés (halak, vizek, megjelenés, mentés, értesítés, bemutató)');
    ok((await q.locator('#welcome .w-actions .btn-main').innerText()) === 'Kihagyom', 'üdvözlő: hal nélkül „Kihagyom”');
    await q.locator('#welcome .pill', { hasText: /^Balin$/ }).click(); await q.locator('#welcome .pill', { hasText: /^Süllő$/ }).click();
    await q.locator('#welcome .pill[data-level="kezdo"]').click();
    ok(await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.profil')).level) === 'kezdo' && (await q.locator('#welcome .pill[data-level="kezdo"]').getAttribute('aria-pressed')) === 'true', 'üdvözlő: a tapasztalat is megadható');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'üdvözlő: 360 px-en nincs vízszintes túlcsordulás');
    await q.locator('#welcome .w-actions .btn-main').click(); await q.waitForTimeout(100);
    let d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(d.species.map(s => s.name).join() === 'Balin,Süllő', 'üdvözlő: a választott halfajok elmentve');
    ok((await q.locator('#welcome h3').innerText()) === 'Hol horgászol?' && (await q.locator('#welcome .w-actions .btn-main').innerText()) === 'Kihagyom', 'üdvözlő: 2. lépés a kedvenc vizek (víz nélkül „Kihagyom”)');
    await q.locator('#welcome .pill', { hasText: 'Duna – Baja' }).click(); await q.locator('#welcome .pill', { hasText: 'Tisza – Szeged' }).click();
    ok((await q.locator('#welcome .pill.on', { hasText: 'Duna – Baja' }).innerText()).startsWith('★') && !(await q.locator('#welcome .pill.on', { hasText: 'Tisza – Szeged' }).innerText()).startsWith('★'), 'üdvözlő: az elsőnek választott víz csillagot kap (ez lesz az alap)');
    await q.locator('#welcome .w-actions .btn-main').click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.viz')) === 'duna-baja' && await q.evaluate(() => localStorage.getItem('fogasnaplo.region')) === 'duna'
       && await q.evaluate(() => localStorage.getItem('fogasnaplo.vizek')) === '["duna-baja","tisza-szeged"]', 'üdvözlő: az első víz lett az alap (és a szabály), mindkettő kedvenc');
    ok((await q.locator('#welcome h3').innerText()) === 'Milyen legyen?', 'üdvözlő: 3. lépés a megjelenés');
    await q.locator('#welcome .pill[data-mode="dark"]').click(); await q.locator('#welcome .pill[data-season="tel"]').click();
    ok(await q.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.season, localStorage.getItem('fogasnaplo.theme'), localStorage.getItem('fogasnaplo.season')].join()) === 'dark,tel,dark,tel',
      'üdvözlő: a mód és a színvilág azonnal vált és mentődik');
    await q.locator('#welcome .w-actions .btn-main').click(); await q.waitForTimeout(100);
    ok((await q.locator('#welcome h3').innerText()).includes('Ne vesszen el') && (await q.locator('#welcome').innerText()).includes('Google Drive'), 'üdvözlő: 2. lépés a Google-mentés');
    await q.locator('#welcome .btn-ghost', { hasText: 'Most nem' }).click(); await q.waitForTimeout(100);
    ok((await q.locator('#welcome').innerText()).includes('Balin, Süllő'), 'üdvözlő: 3. lépés az értesítések, a választott halakkal');
    await q.locator('#welcome .btn-main').click(); await q.waitForTimeout(200);
    ok((await q.evaluate(() => window.__w)).join() === 'notify' && (await q.locator('#welcome h3').innerText()) === 'Ennyi az egész' && await q.locator('#welcome .w-tour li').count() === 4
       && await q.locator('#welcome .w-skip').count() === 0, 'üdvözlő: az értesítés után a rövid bemutató (4 pont, itt már nincs „átugrás”)');
    await q.locator('#welcome .btn-main', { hasText: 'Kezdjük' }).click(); await q.waitForTimeout(200);
    ok(await q.locator('#welcomeWrap').isHidden() && await q.evaluate(() => localStorage.getItem('fogasnaplo.welcome')) === '1', 'üdvözlő: a „Kezdjük” bezárja, és többet nem jön elő');
    ok(await q.locator('#list .row').count() === 2, 'üdvözlő: a Kezdőlapon ott a két választott hal');
    await q.waitForTimeout(400); await q.reload(); await q.waitForTimeout(300);
    ok(await q.locator('#welcomeWrap').isHidden(), 'üdvözlő: újraindítás után sem jelenik meg');
    await ctx.close();
    // an existing log never sees it; the back button skips a step
    ctx = await b.newContext({ welcome: true }); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: [] })));
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('#welcomeWrap').isHidden(), 'üdvözlő: meglévő naplónál nem jelenik meg');
    await ctx.close();
    ctx = await b.newContext({ welcome: true }); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('#welcome .w-dots i').count() === 4, 'üdvözlő: böngészőben (Google és értesítés nélkül) 4 lépés');
    ok(await q.evaluate(() => window.__fnBack()) && (await q.locator('#welcome h3').innerText()) === 'Hol horgászol?', 'üdvözlő: a Vissza gomb továbblép');
    await q.locator('#welcome .w-skip').click(); await q.waitForTimeout(100);
    ok(await q.locator('#welcomeWrap').isHidden() && await q.evaluate(() => localStorage.getItem('fogasnaplo.welcome')) === '1' && await q.evaluate(() => localStorage.getItem('fogasnaplo.vizek')) === null,
      'üdvözlő: „Bemutató átugrása” egy koppintással bezár, semmit nem állít be');
    // a new install starts with a short Kezdőlap; what is left out opens from the buttons at the top
    const cards = () => q.$$eval('#tab-home > [data-card]', a => a.filter(x => !x.classList.contains('card-off')).map(x => x.dataset.card).join());
    const SHORT = 'fav,lastyear,total,today,daytop,species';
    ok(await cards() === SHORT, 'rövid kezdőlap: új telepítésnél az öt fő kártya látszik (' + await cards() + ')');
    ok(await q.locator('#lastYearSec').isHidden(), 'rövid kezdőlap: üres naplónál a „Tavaly ilyenkor” kártya nem látszik');
    await q.locator('#favBar .fav[data-fav="mire"]').click(); await q.waitForTimeout(250);
    ok(await q.locator('#mireSec').isVisible() && await cards() === 'fav,lastyear,total,today,daytop,mire,species', 'rövid kezdőlap: a „Mire menj?” gomb megnyitja a rejtett kártyát');
    await q.locator('#favBar .fav[data-fav="plan"]').click(); await q.waitForTimeout(250);
    ok(await q.locator('#planSec').isVisible(), 'rövid kezdőlap: a „Csaliajánló” gomb is');
    await q.reload(); await q.waitForTimeout(300); ok(await cards() === SHORT && await q.locator('#welcomeWrap').isHidden(), 'rövid kezdőlap: a következő indításnál újra rövid');
    await q.locator('#homeEditBtn').click(); ok(await q.locator('.herow.off').count() === 5, 'rövid kezdőlap: a testreszabás mutatja, mi van kikapcsolva');
    await q.locator('.herow[data-card="records"] .switch').click(); await q.locator('#pref .btn-main', { hasText: 'Kész' }).click();
    ok(await cards() === SHORT + ',records', 'rövid kezdőlap: egy kapcsolóval bővíthető');
    await q.locator('#homeEditBtn').click(); await q.locator('#pref .btn-ghost', { hasText: 'Alapértelmezett' }).click(); await q.locator('#pref .btn-main', { hasText: 'Kész' }).click();
    ok(await cards() === SHORT, 'rövid kezdőlap: az „Alapértelmezett” a rövidhez tér vissza');
    // someone coming back with a saved log gets the whole page
    { const f = path.join(TMP, 'vissza.json'); fs.writeFileSync(f, JSON.stringify({ app: 'fogasnaplo', version: 2, species: [{ id: 's1', name: 'Csuka' }], catches: [{ id: 'v1', sp: 's1', at: '2026-05-01T10:00:00.000Z', y: 2026 }] }));
      await q.evaluate(() => window.__fnGo('more')); await q.locator('#importFile').setInputFiles(f); await q.waitForTimeout(300); await q.locator('#importAsk .btn-main').click(); await q.waitForTimeout(200); await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(150);
      ok((await cards()).split(',').length === 11, 'rövid kezdőlap: visszaállított naplónál a teljes Kezdőlap jön vissza'); }
    await ctx.close();
  }
  // Google account + Drive backup: sign in, state, restore on a new phone, sign out (fake bridge stands in for MainActivity/DriveSync)
  {
    const mkBridge = () => `window.__g = { acct: JSON.parse(sessionStorage.getItem('acct') || '{}'), calls: [] };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, zipToFolder() {}, backupFolder() { return ''; }, pickBackupFolder() {},
        googleAccount() { return JSON.stringify(window.__g.acct); },
        googleSignIn() { window.__g.calls.push('in'); window.__g.acct = { email: 'horgasz@example.com', name: 'Horgász' }; sessionStorage.setItem('acct', JSON.stringify(window.__g.acct));
          setTimeout(() => window.__fnDrive({ state: 'in', email: 'horgasz@example.com', name: 'Horgász' })); },
        driveSync(v) { window.__g.calls.push('sync:' + v); setTimeout(() => { window.__fnDrive({ state: 'syncing', done: 1, total: 3 });
          setTimeout(() => window.__fnDrive({ state: 'synced', up: 3, total: 3, waiting: v ? 0 : 1, ts: Date.now() }), 100); }); },
        driveRestore() { window.__g.calls.push('restore'); setTimeout(() => { window.__fnDrive({ state: 'restoring', done: 0, total: 2 });
          window.__fnZipIn({ drive: true, photos: 'file:///p/', thumbs: 'file:///t/', json: JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
            catches: [{ id: 'd1', sp: 's1', at: '2026-05-21T15:20:00.000Z', y: 2026, media: [{ src: 'file:///old/photos/a.jpg', thumb: 'file:///old/thumbs/a.jpg' }, { src: 'file:///old/photos/v.mp4', thumb: 'file:///old/thumbs/v.jpg', video: true }] }] }) });
          window.__fnDrive({ state: 'restored', files: 4, missing: 0 }); }, 50); },
        googleSignOut() { window.__g.calls.push('out'); window.__g.acct = {}; sessionStorage.removeItem('acct'); setTimeout(() => window.__fnDrive({ state: 'out' })); } };`;
    // a new phone: empty log -> the Kezdőlap offers Google; signing in restores straight away (the merge still asks)
    let ctx = await b.newContext(); let q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message)); q.on('dialog', d => d.accept());
    await q.addInitScript(mkBridge());
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    const offer = q.locator('.restore-offer .btn-main');
    ok(await offer.isVisible() && (await offer.innerText()) === 'Bejelentkezés Google-fiókkal', 'Google: üres naplónál a Kezdőlap Google-bejelentkezést kínál');
    await offer.click(); await q.waitForTimeout(400);
    ok((await q.evaluate(() => window.__g.calls)).join() === 'in,restore' && await q.locator('#importAsk').isVisible() && (await q.locator('#importAsk').innerText()).includes('1 új fogás'),
      'Google: új telefonon a bejelentkezés után a Drive-ról tölt vissza, és megerősítést kér');
    await q.locator('#importAsk .btn-main').click(); await q.waitForTimeout(1800);
    const d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(d.catches.length === 1 && d.catches[0].media[0].src === 'file:///p/a.jpg' && d.catches[0].media[1].src === 'file:///p/v.mp4' && d.catches[0].media[1].video,
      'Google: a visszatöltött fotók és videók az új telefon mappáira mutatnak');
    ok((await q.evaluate(() => window.__g.calls)).some(c => c.startsWith('sync:')), 'Google: összefésülés után ez a telefon is ment a Drive-ra');
    const g = (await q.locator('#gAcct').innerText()).replace(/\s+/g, ' ');
    ok(g.includes('Horgász') && g.includes('horgasz@example.com') && g.includes('Minden fent van a Drive-on (3/3 fájl)') && g.includes('1 videó wifire vár'), 'Google: a Beállítások mutatja a fiókot és a mentés állását');
    await q.locator('#gAcct .g-opt input').check(); await q.waitForTimeout(300);
    ok((await q.evaluate(() => window.__g.calls)).includes('sync:true') && !(await q.locator('#gAcct').innerText()).includes('wifire vár'), 'Google: „Videók mobilneten is” bekapcsolva feltölti a videót');
    await q.locator('#gAcct button', { hasText: 'Kijelentkezés' }).click(); await q.waitForTimeout(200);
    ok((await q.locator('#gAcct').innerText()).includes('Bejelentkezés Google-fiókkal'), 'Google: kijelentkezés után újra a bejelentkezés gomb látszik');
    await ctx.close();
    // the Drive holds a log and this phone has none / another phone wrote a newer one: offer the restore, never overwrite
    ctx = await b.newContext(); q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(() => { sessionStorage.setItem('acct', JSON.stringify({ email: 'h@example.com' }));
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [{ id: 'x', sp: 's1', at: new Date().toISOString(), y: 2026 }] })); });
    await q.addInitScript(mkBridge());
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.evaluate(() => window.__fnDrive({ state: 'remote', catches: 16, newer: true }));
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(100);
    const t = await q.locator('#gAcct').innerText();
    ok(t.includes('másik telefonról újabb mentés van (16 fogás)') && (await q.locator('#gAcct .btn-main').innerText()) === 'Visszaállítás a Drive-ról', 'Google: másik telefon újabb mentését nem írja felül, összefésülést kínál');
    await q.evaluate(() => window.__fnDrive({ state: 'error', error: 'A Google-bejelentkezés ehhez az apphoz még nincs beállítva (a fejlesztő Google Cloud-beállítása hiányzik).' }));
    ok((await q.locator('#gAcct').innerText()).includes('még nincs beállítva'), 'Google: érthető hibaüzenet, ha a Google Cloud-beállítás hiányzik');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Google: nincs vízszintes túlcsordulás');
    await ctx.close();
  }
  // river discharge: today's trend on the weather card and in the score, each catch's river, and "Mintázataid"
  {
    const now = new Date(), Y = now.getFullYear(), fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const hours = Array.from({ length: 24 * 8 }, (_, k) => { const d = new Date(now); d.setMinutes(0, 0, 0); d.setHours(d.getHours() - 24 + k); return fmt(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':00'; });
    const H = { time: hours, temperature_2m: hours.map(() => 18), pressure_msl: hours.map(() => 1015), wind_speed_10m: hours.map(() => 8), wind_direction_10m: hours.map(() => 0),
      wind_gusts_10m: hours.map(() => 15), cloud_cover: hours.map(() => 20), weather_code: hours.map(() => 1), precipitation: hours.map(() => 0), precipitation_probability: hours.map(() => 0) };
    const days = Array.from({ length: 8 }, (_, k) => { const d = new Date(now); d.setDate(d.getDate() - 1 + k); return fmt(d); });
    const D = { time: days, weather_code: days.map(() => 1), temperature_2m_max: days.map(() => 18), temperature_2m_min: days.map(() => 8), precipitation_sum: days.map(() => 0),
      precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => 10), wind_gusts_10m_max: days.map(() => 20), wind_direction_10m_dominant: days.map(() => 0),
      sunrise: days.map(d => d + 'T06:58'), sunset: days.map(d => d + 'T16:20') };
    const wdays = Array.from({ length: 15 }, (_, k) => { const d = new Date(now); d.setDate(d.getDate() - 7 + k); return fmt(d); });
    const run = async (q7) => {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(({ H, D, W }) => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] }));
        localStorage.setItem('fogasnaplo.today', JSON.stringify({ fetched: Date.now(), lat: 46.253, lng: 20.148, h: H, d: D }));
        localStorage.setItem('fogasnaplo.water', JSON.stringify(W)); localStorage.setItem('fogasnaplo.todayOpen', '1'); },
        { H, D, W: { fetched: Date.now(), lat: 46.253, lng: 20.148, time: wdays, q: q7 } });
      await q.route('https://api.open-meteo.com/**', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(500);
      const r = { facts: await q.locator('#today .facts').first().innerText(), reasons: await q.locator('#today .reasons').first().innerText(),
        lv: await q.locator('#today .score .dots i.on').count(), ex: await q.locator('#today .wx-explain').textContent() };
      await ctx.close(); return r;
    };
    // the home-screen widget gets the next days' ratings, the evening window, the "+ fish" species and the running trip
    {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(({ H, D }) => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }],
          catches: [{ id: 'x', sp: 's2', at: new Date(Date.now() - 864e5 * 3).toISOString(), y: new Date().getFullYear() }] }));
        localStorage.setItem('fogasnaplo.today', JSON.stringify({ fetched: Date.now(), lat: 46.253, lng: 20.148, h: H, d: D }));
        window.__wg = []; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setWidget(j) { window.__wg.push(j); } }; }, { H, D });
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(400);
      let w = JSON.parse(await q.evaluate(() => window.__wg[window.__wg.length - 1]));
      const td = fmt(new Date());
      ok(w.place === 'Szeged' && w.days.length >= 6 && w.days[0].d === td && w.days[0].lv >= 1 && w.days[0].label && /^Esti rablás 16:20–16:\d\d$/.test(w.days[0].win),
        'widget: a következő napok értékelése és az esti rablás ideje (' + JSON.stringify(w.days[0]) + ')');
      ok(w.sp.map(x => x.name).join() === 'Süllő,Balin' && w.trip === null, 'widget: a két „+ hal” gomb a leggyakoribb halakra, horgászat nélkül');
      const d0 = w.days[0];
      ok(typeof d0.tx === 'number' && typeof d0.tn === 'number' && typeof d0.w === 'number' && typeof d0.r === 'number' && d0.sun === '16:20' && w.cfg && w.cfg.temp === true && w.cfg.btns === true,
        'widget: a nap időjárása (hőmérséklet, szél, eső, napnyugta) és a beállítás is megy (' + JSON.stringify(d0) + ')');
      ok(!Object.values(d0).some(v => v === null), 'widget: üres mező nem megy át (a natív rész has()-sal dönt)');
      await q.evaluate(() => window.__fnWidgetSettings()); await q.waitForTimeout(200);
      ok(await q.locator('#widgetSec').isVisible() && await q.locator('#widgetBox .wpv').isVisible() && (await q.locator('#widgetBox .wpv').textContent()).includes('km/h'),
        'widget szerkesztése: a widget „ceruzája” a Beállításokba visz, élő előnézettel');
      await q.locator('#widgetBox .pill', { hasText: 'Szél és lökés' }).click(); await q.waitForTimeout(100);
      w = JSON.parse(await q.evaluate(() => window.__wg[window.__wg.length - 1]));
      ok(w.cfg.wind === false && w.cfg.temp === true && !(await q.locator('#widgetBox .wpv').textContent()).includes('km/h') &&
        (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.widget')).wind)) === false, 'widget szerkesztése: a szél kikapcsolva, az előnézet és a widget is követi');
      await q.locator('#widgetBox .pill', { hasText: 'Szél és lökés' }).click(); await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(100);
      const calls = await q.evaluate(() => window.__wg.length);
      await q.evaluate(() => window.render && 0); await q.evaluate(() => window.__fnGo('stats')); await q.locator('.tabbar button[data-tab="home"]').click(); await q.waitForTimeout(100);
      ok(await q.evaluate(() => window.__wg.length) === calls, 'widget: csak változáskor frissül (fülváltásra nem)');
      await ctx.close();
    }
    // smart notifications: good days only, at the chosen hour, with reasons, window and lure; the streak saver; a trip keeps the streak
    {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      const lastWeek = new Date(); lastWeek.setDate(lastWeek.getDate() - 7);
      await q.addInitScript(({ H, D, lw }) => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', 1);
          localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], lures: [{ id: 'l1', name: 'Spintail kék', type: 'spintail', color: 'ezust', size: 5 }],
            catches: [{ id: 'x', sp: 's1', at: lw, y: new Date(lw).getFullYear() }] })); }
        localStorage.setItem('fogasnaplo.today', JSON.stringify({ fetched: Date.now(), lat: 46.253, lng: 20.148, h: H, d: D }));
        window.__rm = []; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setReminders(j) { window.__rm.push(j); }, canNotify() { return true; } }; },
        { H, D, lw: lastWeek.toISOString() });
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(300);
      ok((await q.evaluate(() => window.__rm.length ? JSON.parse(window.__rm[window.__rm.length - 1]).length : 0)) === 0, 'okos értesítés: alapból kikapcsolva, nem ütemez');
      await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#smartBox .switch').click(); await q.waitForTimeout(150);
      let ev = JSON.parse(await q.evaluate(() => window.__rm[window.__rm.length - 1]));
      const good = ev.filter(e => e.title.includes('horgászidő'));
      const days = new Set(good.map(e => new Date(e.at).toDateString()));
      ok(good.length >= 2 && good.length <= 4 && days.size === good.length && good.every(e => new Date(e.at).getHours() === 15 && e.at - Date.now() < 3.3 * 864e5),
        'okos értesítés: jó napokra, naponta legfeljebb egy, 15 órakor, legfeljebb 3 nappal előre (' + good.length + ')');
      ok(good[0].title.includes('nagyon jó horgászidő · Szeged') && /Esti rablás 16:20–16:\d\d\./.test(good[0].text) && good[0].text.includes('Ajánlott csali (balin): Spintail kék') && !/, [A-ZÁÉÍÓÖŐÚÜŰ]/.test(good[0].text),
        'okos értesítés: okokkal, esti rablással és a csalitár legjobb csalijával (' + good[0].text + ')');
      await q.locator('#smartBox .pill', { hasText: 'Reggel 7' }).click(); await q.waitForTimeout(100);
      ev = JSON.parse(await q.evaluate(() => window.__rm[window.__rm.length - 1]));
      ok(ev.filter(e => e.title.includes('horgászidő')).every(e => new Date(e.at).getHours() === 7) && ev.some(e => e.title.startsWith('Ma nagyon jó')), 'okos értesítés: a választott időpontban (reggel „Ma …”)');
      const sun = new Date(); sun.setDate(sun.getDate() + ((7 - sun.getDay()) % 7)); sun.setHours(17, 0, 0, 0);
      const st = ev.find(e => e.title.includes('hetes sorozatod'));
      ok(sun <= new Date() ? !st : (st && new Date(st.at).getDay() === 0 && new Date(st.at).getHours() === 17 && st.title.includes('1 hetes')), 'okos értesítés: sorozat-mentő vasárnap 17-kor, ha a héten még nem horgásztál');
      ok((await q.locator('#smartBox').innerText()).includes('Következő:'), 'okos értesítés: a Beállítások mutatja a következőt');
      // the angler profile's days: only the days the person can go
      const goodOf = async () => JSON.parse(await q.evaluate(() => window.__rm[window.__rm.length - 1])).filter(e => e.title.includes('horgászidő'));
      const all = await goodOf(), we = d => [0, 6].includes(new Date(d.at).getDay());
      await q.locator('#angProfBox .pill', { hasText: 'Hétvégén' }).click(); await q.waitForTimeout(100);
      const wk = await goodOf();
      await q.locator('#angProfBox .pill', { hasText: 'Hétvégén' }).click(); await q.locator('#angProfBox .pill', { hasText: 'Hétköznap' }).click(); await q.waitForTimeout(100);
      const wd = await goodOf();
      ok(wk.every(we) && wd.every(e => !we(e)) && wk.length + wd.length === all.length, 'okos értesítés: csak a profilban kijelölt napokra (' + wk.length + ' hétvégi, ' + wd.length + ' hétköznapi)');
      await ctx.close();
    }
    // Kezdőlap momentum card: streak, level ring, next quest, tip of the day; a tap opens the challenges
    {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(() => { if (!sessionStorage.s) { sessionStorage.s = 1; localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'm1', sp: 's1', at: new Date().toISOString(), y: new Date().getFullYear(), l: 40 }] })); } });
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(300);
      const mo = await q.locator('#momentumSec').textContent();
      ok(await q.locator('#momentumSec').isVisible() && /1\s*hét/.test(mo) && mo.includes('a sorozat él') && await q.locator('#momentumSec .mo-ring svg').count() === 1 && mo.includes('Napi tipp'),
        'kezdőlap: lendület-kártya (sorozat, szint, napi tipp) (' + mo.slice(0, 120) + ')');
      await q.locator('#momentumSec .mo-card').click(); await q.waitForTimeout(200);
      ok(await q.locator('#tab-stats').isVisible() && await q.locator('#gameSec').isVisible() && await q.locator('#kpis').isHidden(), 'lendület-kártya: koppintásra a Kihívások rész');
      await q.locator('#tab-stats .seg button[data-go="list"]').click(); await q.locator('#tab-list .seg button[data-go="stats"]').click(); await q.waitForTimeout(100);
      ok(await q.locator('#gameSec').isVisible(), 'Statisztika: a választott rész megmarad, amíg az app nyitva van');
      await q.evaluate(() => window.__fnGo('home')); await q.locator('#favBar .fav[data-fav="stats"]').click(); await q.waitForTimeout(100);
      ok(await q.locator('#kpis').isVisible() && await q.locator('#gameSec').isHidden(), 'Statisztika: a gyorselérés az Összképnél nyit');
      await ctx.close();
      const c2 = await b.newContext(); const q2 = await c2.newPage(); await q2.route('https://**/*', r => r.abort());
      await q2.goto(PAGE); await q2.evaluate(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] })); }); await q2.reload(); await q2.waitForTimeout(300);
      ok(await q2.locator('#momentumSec').isHidden(), 'lendület-kártya: üres naplónál nem látszik'); await c2.close();
    }
    // the optional always-on card (PinnedCard): off by default, a switch in Beállítások → Értesítések, kept in step on every start
    {
      const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(() => { window.__pin = []; window.__asked = 0; window.__can = false;
        window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setReminders() {}, setWidget() {},
          setPinned(on) { window.__pin.push(on); }, canNotify() { return window.__can; }, askNotifyPermission() { window.__asked++; } }; });
      await q.route('https://**/*', r => r.abort());
      await q.goto(PAGE); await q.waitForTimeout(200);
      ok((await q.evaluate(() => window.__pin)).join() === 'false', 'állandó kártya: alapból kikapcsolva, induláskor szinkronizál');
      await q.locator('.tabbar button[data-tab="more"]').click();
      ok(await q.locator('#pinBox').isVisible() && (await q.locator('#pinBox .switch').getAttribute('aria-checked')) === 'false', 'állandó kártya: kapcsoló a Beállításokban');
      await q.locator('#pinBox .switch').click(); await q.waitForTimeout(100);
      ok((await q.evaluate(() => [window.__pin.at(-1), window.__asked, localStorage.getItem('fogasnaplo.pinned')])).join() === 'true,1,1',
        'állandó kártya: bekapcsolás engedélyt kér és a natív részt élesíti');
      ok((await q.locator('#pinBox').innerText()).includes('le vannak tiltva'), 'állandó kártya: letiltott értesítésnél figyelmeztet');
      await q.evaluate(() => { window.__can = true; }); await q.waitForTimeout(400);
      await q.reload(); await q.waitForTimeout(200);
      ok((await q.evaluate(() => window.__pin)).join() === 'true', 'állandó kártya: újraindítás után is bekapcsolva marad');
      await q.locator('.tabbar button[data-tab="more"]').click(); await q.locator('#pinBox .switch').click(); await q.waitForTimeout(100);
      ok((await q.evaluate(() => [window.__pin.at(-1), localStorage.getItem('fogasnaplo.pinned')])).join() === 'false,', 'állandó kártya: kikapcsolható');
      await ctx.close();
      const q2 = await b.newPage(); await q2.goto(PAGE); await q2.locator('.tabbar button[data-tab="more"]').click();
      ok(await q2.locator('#pinBox').isHidden(), 'állandó kártya: böngészőben (híd nélkül) nem látszik'); await q2.close();
    }
    // Helyeim + Ma neked: spots from catches and trips, each with its own forecast (one request), the best one for today
    {
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      // "today's best hours" need hours left in the day: run at noon (late in the evening there are none, and the check would depend on the clock)
      { const noon = new Date(); noon.setHours(12, 0, 0, 0); await q.clock.setFixedTime(noon); }
      const Y = new Date().getFullYear(), at = (d, h) => new Date(Y, 4, d, h).toISOString();
      const HM = { name: 'Holt-Maros', lat: 46.2, lng: 20.3 }, BH = { name: 'Bertalan híd', lat: 46.25, lng: 20.15 };
      const cs = [{ id: 'm1', sp: 's1', at: at(2, 18), y: Y, place: HM, lure: 'Spintail' }, { id: 'm2', sp: 's1', at: at(5, 18), y: Y, place: HM, lure: 'Spintail' },
        { id: 'm3', sp: 's1', at: at(9, 18), y: Y, place: HM, lure: 'Spintail' }, { id: 'b1', sp: 's2', at: at(3, 7), y: Y, place: BH }, { id: 'b2', sp: 's2', at: at(6, 7), y: Y, place: BH },
        { id: 'x1', sp: 's1', at: at(7, 9), y: Y, place: { name: 'Egyszeri hely', lat: 47, lng: 19 } }];
      await q.addInitScript(cs => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }], catches: cs,
          trips: [{ id: 't1', start: new Date(Date.now() - 864e5 * 3).toISOString(), end: new Date(Date.now() - 864e5 * 3 + 3 * 36e5).toISOString(), place: { name: 'Holt-Maros', lat: 46.2, lng: 20.3 } }] })); }, cs);
      const Hof = dp => ({ ...H, pressure_msl: hours.map((_, k) => 1015 + k * dp), cloud_cover: hours.map(() => 70) });
      let multi = '';
      await q.route('https://api.open-meteo.com/**', r => { const u = r.request().url();
        if (/latitude=[^&]*%2C|latitude=[^&]*,/.test(u)) { multi = u; r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ hourly: Hof(-0.3), daily: D }, { hourly: Hof(1.2), daily: D }]) }); }
        else r.fulfill({ contentType: 'application/json', body: JSON.stringify({ hourly: H, daily: D }) }); });
      await q.goto(PAGE); await q.waitForTimeout(600);
      ok(/latitude=46\.200(,|%2C)46\.250/.test(multi), 'helyeim: a két visszatérő hely időjárása egy kérésben (az egyszeri hely nem hely)');
      const fy = (await q.locator('#forYou').innerText()).replace(/\s+/g, ' ');
      ok(await q.locator('#forYouSec').isVisible() && fy.startsWith('Ma Holt-Maros') && fy.includes('óra') && fy.includes('Bertalan híd ('),
        'ma neked: a ma legjobb helyed, a legjobb órákkal, a többi hely röviden (' + fy.slice(0, 120) + ')');
      ok((await q.locator('#forYou .btn-main').innerText()).includes('térképen'), 'ma neked: a hely a térképen nézhető meg');
      await q.locator('.tabbar button[data-tab="map"]').click(); await q.waitForTimeout(400);
      const cards = q.locator('#spots .spot');
      const c1 = (await cards.first().innerText()).replace(/\s+/g, ' ');
      ok(await cards.count() === 2 && c1.startsWith('Holt-Maros') && c1.includes('3 fogás') && !c1.includes('siker') && c1.includes('Legjobb csali: Spintail (3)') && /Ma \d+–\d+ óra/.test(c1),
        'helyeim: kártyánként a mai értékelés, legjobb órák, fogások, siker, legjobb csali (' + c1 + ')');
      ok(await cards.first().locator('.spot-lv').count() === 1 && await cards.nth(1).locator('.spot-lv').count() === 1, 'helyeim: mindkét helynek saját mai értékelése');
      ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'helyeim: nincs vízszintes túlcsordulás');
      await ctx.close();
    }
    const flat = await run(wdays.map(() => 130)), rising = await run(wdays.map((_, k) => k < 4 ? 100 : k < 7 ? 100 + (k - 3) * 40 : 260));
    ok(flat.facts.includes('Víz 130 m³/s') && flat.facts.includes('stagnál'), 'vízhozam: a mai nap kártyáján a folyó vízhozama és iránya (' + flat.facts.replace(/\n/g, ' ') + ')');
    ok(flat.reasons.includes('Stagnáló víz') && rising.reasons.includes('Gyorsan áradó víz'), 'vízhozam: az értékelés indoklásában szerepel');
    ok(flat.lv > rising.lv, `vízhozam: gyorsan áradó víznél gyengébb a horgászidő (${flat.lv} > ${rising.lv})`);
    ok(flat.ex.includes('vízhozam') && flat.ex.includes('gyorsan árad'), 'vízhozam: a magyarázat leírja, mit jelent és hogyan pontoz');
    const small = await run(wdays.map(() => 4));
    ok(!small.facts.includes('m³/s') && !small.reasons.includes('m³/s'), 'vízhozam: ahol nincs igazi folyó (kis érték), nem mutat és nem pontoz');

    // a catch gets its river from the archive; viewer shows it; patterns appear with 5+ catches
    const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const at = i => new Date(Y, 4, 10 + i, 17, 30).toISOString();
    const cs = Array.from({ length: 6 }, (_, i) => ({ id: 'w' + i, sp: 's1', at: at(i), y: Y, t: true, place: { name: 'Bertalan híd', lat: 46.25, lng: 20.15 },
      wx: { key: 'x', temp: 20, p: 1015, dp: 0.2, ws: 8, wd: 0, cc: 20, code: 1, rain: 0 } }));
    await q.addInitScript(cs => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: cs })), cs);
    const asked = [];
    await q.route('https://flood-api.open-meteo.com/**', r => { const u = new URL(r.request().url()); asked.push(u);
      const cells = Array.from({ length: 9 }, (_, k) => ({ daily: { time: ['a', 'b', 'c', 'd'], river_discharge: k === 7 ? [400, 360, 330, 300] : [5, 6, 7, 8] } }));
      r.fulfill({ contentType: 'application/json', body: JSON.stringify(cells) }); });
    await q.route('https://api.open-meteo.com/**', r => r.abort()); await q.route('https://archive-api.open-meteo.com/**', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(2600);
    const d = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    const w0 = d.catches.find(c => c.id === 'w0').water;
    ok(w0 && w0.q === 300 && w0.k === 'down' && w0.pct === -25 && asked.some(u => u.searchParams.get('end_date') && u.searchParams.get('latitude').split(',').length === 9),
      'vízhozam: a fogás napjára az archívumból, a környék legnagyobb folyója (3 napos irány)');
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('.citem').first().click(); await q.waitForTimeout(150);
    ok((await q.locator('#sheet').innerText()).includes('300 m³/s, apad (-25% / 3 nap)'), 'vízhozam: a fogás kártyáján látszik');
    await q.evaluate(() => window.__fnBack());
    await q.evaluate(() => window.__fnGo('stats')); await part(q, 'pat');
    const pt = (await q.locator('#patSec').innerText()).replace(/\s+/g, ' ');
    ok(await q.locator('#patSec').isVisible() && pt.includes('Balin · 6 fogás') && pt.includes('6/6 stabil légnyomásnál') && pt.includes('6/6 apadó víznél') && pt.includes('nappal'),
      'mintázataid: fajonként a közös körülmények, darabszámmal (' + pt.replace(/\n/g, ' | ') + ')');
    ok(!pt.includes('Minden fogás'), 'mintázataid: egy fajnál nincs külön „Minden fogás” sor');
    await ctx.close();
  }
  // the daily limit for every fish of annex 9 of the decree (133/2013. VM), in pieces or in kg, and the 10 kg of the other native fish
  {
    const DB = ['Csuka', 'Balin', 'Süllő', 'Kősüllő', 'Márna', 'Ponty', 'Compó', 'Harcsa', 'Sebes pisztráng'], KG = ['Sügér', 'Garda', 'Domolykó', 'Jászkeszeg', 'Szilvaorrú keszeg', 'Paduc', 'Menyhal'];
    const names = [...DB, ...KG, 'Dévérkeszeg', 'Amur'], id = n => 's' + names.indexOf(n), Y = new Date().getFullYear();
    // cs: [name, kg, kept], caught one after the other in the morning; the new fish is of noon
    const open = async (cs, region) => {
      const ctx = await b.newContext({ viewport: { width: 320, height: 800 } }), q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.clock.install({ time: new Date(Y, 5, 20, 12) });
      await q.addInitScript(({ d, region }) => { if (localStorage.getItem('fogasnaplo.v1')) return; localStorage.setItem('fogasnaplo.v1', d); if (region) localStorage.setItem('fogasnaplo.region', region); }, { region,
        d: JSON.stringify({ species: names.map((name, i) => ({ id: 's' + i, name })), catches: cs.map(([n, w, kept], i) => ({ id: 'k' + i, sp: id(n), at: new Date(Y, 5, 20, 8, i).toISOString(), y: Y, t: true, kept: kept !== false, ...(w ? { w } : {}) })) }) });
      await q.goto(PAGE); await q.waitForTimeout(300);
      await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('#addLater').click();
      const note = q.locator('#sheet .fgroup', { hasText: 'A hal sorsa' }).locator('.note');
      return { q, note, close: () => ctx.close(), pick: async (n, w) => {
        await q.locator('#edSp').selectOption(id(n)); const el = q.locator('#sheet .chip', { hasText: 'Elvittem' }); if (!/\bsel\b/.test(await el.getAttribute('class'))) await el.click();
        await q.locator('#edW').fill(w || ''); return (await note.isVisible()) ? { t: await note.innerText(), warn: /warn/.test(await note.getAttribute('class')), good: /good/.test(await note.getAttribute('class')) } : null; } };
    };
    let p, v, bad = [];
    for (const n of DB) { p = await open([[n], [n], [n]]); v = await p.pick(n); if (!(v && v.warn && v.t.includes('Fajonként napi 3 db'))) bad.push(n); await p.close(); }
    ok(!bad.length, 'napi korlát: a melléklet mind a 9 darabra korlátozott halánál a negyedikre szól ' + bad);
    p = await open([['Márna'], ['Márna'], ['Compó'], ['Sebes pisztráng'], ['Csuka']]); v = await p.pick('Balin');
    ok(v && v.warn && v.t.includes('Összesen napi 5 db'), 'napi korlát: a márna, a compó és a sebes pisztráng beleszámít a napi 5-be'); await p.close();

    p = await open([]); bad = [];
    for (const n of KG) { const a = await p.pick(n, '3'), c = await p.pick(n, '3,1'); if (!(a && a.good && c && c.warn && c.t.includes('3,1 kg') && c.t.includes('fajonként napi 3 kg') && c.t.includes('még megtarthatod'))) bad.push(n); }
    ok(!bad.length, 'napi korlát: mind a 7 súlyra korlátozott halnál 3 kg még jó, 3,1 kg-nál szól ' + bad);
    v = await p.pick('Sügér'); ok(v && !v.warn && !v.good && v.t.includes('Írd be a súlyt') && v.t.includes('nem tudom'), 'napi korlát: súly nélkül nem állítja, hogy belefér');
    ok(await p.pick('Amur', '20') === null, 'napi korlát: nem őshonos halra nem szól');
    v = await p.pick('Dévérkeszeg', '9'); const w2 = await p.pick('Dévérkeszeg', '10,5');
    ok(v && v.good && !v.t.includes('3 kg') && w2.warn && w2.t.includes('összesen napi 10 kg'), 'napi korlát: a többi őshonos hal együtt 10 kg');
    await p.q.locator('#sheet .chip', { hasText: 'Visszaengedtem' }).click(); ok(!(await p.note.isVisible()), 'napi korlát: visszaengedett halra nem szól');
    ok(await p.q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'napi korlát: 320 px-en nincs vízszintes túlcsordulás'); await p.close();

    // the fish that steps over may be kept, the next may not; released fish and fish of unknown weight
    p = await open([['Sügér', 1.6], ['Sügér', 1.6]]); v = await p.pick('Domolykó', '0,5'); ok(v && v.warn && v.t.includes('már átlépted'), 'napi korlát: az átlépés után aznap más ilyen halra is szól');
    v = await p.pick('Csuka', '2'); ok(v && v.good, 'napi korlát: a súlykeret átlépése a csukát nem érinti'); await p.close();
    p = await open([['Sügér', 1.6], ['Sügér', 5, false]]); v = await p.pick('Sügér', '0,5'); ok(v && v.good && v.t.includes('2,1 kg'), 'napi korlát: a visszaengedett hal súlya nem számít'); await p.close();
    p = await open([['Sügér']]); v = await p.pick('Sügér', '0,5'); ok(v && !v.good && v.t.includes('1 aznap elvitt halnál nincs súly'), 'napi korlát: a korábbi, súly nélküli halat jelzi');
    await p.q.locator('#sheet .btn-main').click(); await p.q.waitForTimeout(200);
    ok(await p.q.evaluate(() => { const c = JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches; return c.length === 2 && c.some(x => x.w === 0.5 && x.kept === true); }), 'napi korlát: a figyelmeztetés nem akadályozza a mentést'); await p.close();
    p = await open([], 'duna'); v = await p.pick('Dévérkeszeg', '7,5'); const w3 = await p.pick('Dévérkeszeg', '7');
    ok(v && v.warn && v.t.includes('összesen napi 7 kg') && w3.good, 'napi korlát: a Dunán 7 kg'); await p.close();
  }

  // the official catch log: kept fish by day, place (water code), species; unmarked catches; copy; hand-in reminder
  {
    const ctx = await b.newContext({ viewport: { width: 360, height: 800 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear(), at = (m, d, h) => new Date(Y, m, d, h || 10).toISOString();
    const pl = { name: 'Bertalan híd', lat: 46.25, lng: 20.15 };
    const cs = [
      { id: 'k1', sp: 's1', at: at(4, 21, 17), y: Y, t: true, l: 48, w: 1.2, kept: true, place: pl },
      { id: 'k2', sp: 's1', at: at(4, 21, 18), y: Y, t: true, l: 45, kept: true, place: pl },
      { id: 'k3', sp: 's2', at: at(5, 2, 19), y: Y, t: true, l: 50, w: 1.5, kept: true },
      { id: 'r1', sp: 's1', at: at(5, 4), y: Y, kept: false, place: pl },
      { id: 'u1', sp: 's1', at: at(6, 1), y: Y, l: 40 }, { id: 'u2', sp: 's2', at: at(6, 2), y: Y }];
    await q.addInitScript(cs => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }], catches: cs }));
      localStorage.setItem('fogasnaplo.notify', '1'); window.__x = { clip: null, rem: null };
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, copyText(l, t) { window.__x.clip = t; return true; }, setReminders(j) { window.__x.rem = j; } }; }, cs);
    await q.route('https://**/*', r => r.abort());
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(150);
    const sec = q.locator('#offSec'), txt = async () => (await sec.innerText()).replace(/\s+/g, ' ');
    let t = await txt();
    // the card is short: how much there is and what is missing; the rows open on a tap
    ok(t.includes('Összesen: Balin 2 db') && t.includes('Hiányzó víztérkód') && t.includes('Beírandó sorok (2), nincs megjelölve, elvitted-e (2)') && !(await q.locator('#offSec .off-tab').isVisible()) && !(await q.locator('#offSec .off-q').first().isVisible()),
      'fogási napló: a kártya röviden, a sorok egy koppintásra');
    await q.locator('#offSec summary').click(); t = await txt();
    ok(await sec.isVisible() && t.includes('2 fogásnál nincs megadva, elvitted-e'), 'fogási napló: a jelöletlen fogásokat külön kéri megjelölni');
    const rows = q.locator('#offSec .off-tab tr');
    ok(await rows.count() === 3, 'fogási napló: csak az elvitt halak, naponta, helyenként, fajonként egy sor (' + (await rows.count() - 1) + ')');
    ok((await rows.nth(1).innerText()).replace(/\s+/g, ' ').includes('Balin 2 1,2+?') && t.includes('1 elvitt halnál nincs súly'), 'fogási napló: összevont darab és súly, a hiányzó súlyt jelzi');
    ok(t.includes('Hiányzó víztérkód') && await q.locator('#offSec .off-vrow').count() === 2, 'fogási napló: helyenként egyszer kéri a víztérkódot (hely nélkül is)');
    await q.locator('#offSec .off-vrow input').first().fill('06-123'); await q.locator('#offSec .off-vrow input').first().dispatchEvent('change'); await q.waitForTimeout(100);
    ok((await rows.nth(1).innerText()).includes('06-123') && (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.vtk'))['Bertalan híd'])) === '06-123', 'fogási napló: a víztérkód megmarad, és a sorokban látszik');
    await q.locator('#offSec .off-q').first().locator('button', { hasText: 'Elvittem' }).click(); await q.waitForTimeout(150);
    t = await txt();
    ok(await q.locator('#offSec .off-tab').isVisible(), 'fogási napló: jelölés és víztérkód után is nyitva marad');
    ok(t.includes('1 fogásnál nincs megadva') && await rows.count() === 4 && (await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.find(c => c.id === 'u1').kept)) === true, 'fogási napló: „Elvittem” után bekerül a naplóba');
    ok(t.includes('Összesen: Balin 3 db (1,2 kg), Süllő 1 db (1,5 kg)') && t.includes('Horgásznap elvitt hallal: 3'), 'fogási napló: összesítő fajonként és a horgásznapok száma');
    await q.locator('#offSec button', { hasText: 'Összesítő másolása' }).click(); await q.waitForTimeout(100);
    const clip = await q.evaluate(() => window.__x.clip);
    ok(clip && clip.includes(Y + '. évi fogási napló') && clip.includes('05.21. | 06-123 | Balin | 2 | 1,2 + 1 db súly nélkül') && clip.includes('? (Hely nélkül)'), 'fogási napló: az összesítő vágólapra kerül, soronként');
    ok(t.includes((Y + 1) + '. február 28-ig'), 'fogási napló: kiírja a leadási határidőt');
    const rem = JSON.parse(await q.evaluate(() => window.__x.rem) || '[]').filter(r => r.title.startsWith('Fogási napló'));
    ok(rem.length === 2 && rem.every(r => new Date(r.at).getMonth() === 1 && new Date(r.at).getFullYear() === Y + 1) && rem[0].text.includes(Y + '. évi'), 'fogási napló: értesítés a leadás előtt egy héttel és előző nap');
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fogási napló: 360 px-en nincs vízszintes túlcsordulás');
    await ctx.close();
  }
  // the e-napló bridge: which official log it is this year, a word at „Elvittem", the way to the HORGÁSZ app
  {
    const Y = new Date().getFullYear(), H = 36e5, now = Date.now(), iso = ms => new Date(ms).toISOString();
    const open = async (o = {}) => { const ctx = await b.newContext({ viewport: { width: o.w || 360, height: 800 }, colorScheme: 'light' }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(o => { if (!sessionStorage.k) { sessionStorage.k = 1; localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Sügér' }, { id: 's3', name: 'Amur' }], catches: o.cs || [] }));
          localStorage.setItem('fogasnaplo.notify', '1'); localStorage.setItem('fogasnaplo.theme', o.mode || 'light'); if (o.type !== undefined) localStorage.setItem('fogasnaplo.naplotipus', o.type); }
        window.__b = { open: [], rem: '[]', clip: '' }; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, copyText(l, t) { window.__b.clip = t; return true; }, setReminders(j) { window.__b.rem = j; } };
        if (!o.old) window.FogasnaploAndroid.openOfficialLog = (...a) => { window.__b.open.push(a.length); }; }, o);
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(250);
      const edit = async id => { await q.evaluate(() => window.__fnGo('list')); await q.locator('.citem').nth(id || 0).click(); await q.locator('#sheet button', { hasText: 'Szerkesztés' }).first().click(); await q.waitForTimeout(80); };
      const note = async () => { const n = q.locator('#sheet .logslot'); return await n.isVisible() ? (await n.innerText()).replace(/\s+/g, ' ') : null; };
      const rem = async () => JSON.parse(await q.evaluate(() => window.__b.rem)).filter(r => r.title.startsWith('Fogási napló')).map(r => new Date(r.at).getFullYear());
      const off = async y => { await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(100); return (await q.locator('#offBox').textContent()).replace(/\s+/g, ' '); };
      return { q, edit, note, rem, off, wide: () => q.evaluate(() => document.documentElement.scrollWidth - innerWidth), close: () => ctx.close() }; };
    const E = JSON.stringify({ [Y]: 'e' }), PAPER = JSON.stringify({ [Y]: 'papir' }), fish = (o = {}) => ({ id: 'n1', sp: 's1', at: iso(now - 6e4), y: new Date(now - 6e4).getFullYear(), t: true, kept: true, l: 52, w: 1.5, ...o });
    let p, t;

    // no choice, or a broken one: as if there was no bridge
    for (const type of [undefined, 'x{', '[]', 'null', '"e"', JSON.stringify({ [Y]: 'E' })]) { p = await open({ cs: [fish()], type }); await p.edit(); const n = await p.note(); await p.q.evaluate(() => { window.__fnBack(); window.__fnBack(); }); t = await p.off(); const r = await p.rem(); await p.q.locator('#fab').click();
      ok(n === null && t.includes('Víztérkódok') && await p.q.locator('#offSec .off-tab small').count() === 0 && r.length === 2 && await p.q.locator('.logstart').count() === 0 && !t.includes('HORGÁSZ'), 'e-napló híd: választás nélkül minden a régi (' + type + ')'); await p.close(); }

    // e-napló: said at „Elvittem", by the kind of the fish
    p = await open({ cs: [fish({ kept: undefined, w: undefined, l: undefined })], type: E }); await p.edit(); ok(await p.note() === null, 'e-napló híd: jelöletlen halnál nem szól');
    const kept = p.q.locator('#sheet .chip', { hasText: 'Elvittem' }), sp = v => p.q.locator('#edSp').selectOption(v); await kept.click(); t = await p.note();
    ok(t && t.includes('Írd be most az e-naplóba is.') && t.includes('azonnal') && t.includes('Az e-napló súlyt és méretet is kér.'), 'e-napló híd: darabra korlátozott halnál azonnal, és kéri a hiányzó súlyt és méretet');
    await p.q.locator('#edW').fill('1,5'); await p.q.locator('#edL').fill('52'); t = await p.note(); ok(t.includes('Süllő · 1,5 kg · 52 cm') && !t.includes('Mérd meg') && await p.q.evaluate(() => document.activeElement.id) === 'edL', 'e-napló híd: gépelés közben követi az adatokat, a mező megmarad');
    const btn = p.q.locator('#sheet .logslot button'); await btn.click(); ok(JSON.stringify(await p.q.evaluate(() => window.__b.open)) === '[0]' && await p.q.locator('#edW').inputValue() === '1,5', 'e-napló híd: a gomb egyszer nyitja meg az appot, adatot nem ad át, a szerkesztő marad');
    await sp('s2'); t = await p.note(); ok(t.includes('összsúlyát a horgászat végén') && !t.includes('azonnal'), 'e-napló híd: a többi halnál a horgászat végén');
    await sp('s3'); t = await p.note(); ok(t.includes('egyenként') && !t.includes('összsúlyát'), 'e-napló híd: az amurt egyenként kell');
    await p.q.locator('#sheet .chip', { hasText: 'Visszaengedtem' }).click(); ok(await p.note() === null, 'e-napló híd: visszaengedett halnál nem szól');
    await kept.click(); await p.q.locator('#edW').fill(''); await p.q.locator('#sheet .btn-main').click(); await p.q.waitForTimeout(150);
    ok(await p.q.evaluate(() => { const c = JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches[0]; return c.kept === true && !c.w && !Object.keys(c).some(k => /naplo|log/i.test(k)); }), 'e-napló híd: súly nélkül is ment, a fogás új mezőt nem kap'); await p.close();
    p = await open({ cs: [fish({ at: iso(now - 30 * H), y: new Date(now - 30 * H).getFullYear() })], type: JSON.stringify({ [Y]: 'e', [Y - 1]: 'e' }) }); await p.edit(); ok(await p.note() === null, 'e-napló híd: régi fogásnál nem szól'); await p.close();
    p = await open({ cs: [fish()], type: E, old: true }); await p.edit(); ok((await p.note()).includes('e-naplóba') && await p.q.locator('#sheet .logslot button').count() === 0, 'e-napló híd: régi buildben szól, de gomb nincs'); await p.close();

    // paper: at once too, with the time, without the button
    p = await open({ cs: [fish({ sp: 's1' })], type: PAPER }); await p.edit(); t = await p.note(); const hm = await p.q.locator('#edTime').inputValue();
    ok(t.includes('Írd be most a papír naplóba is.') && t.includes(hm) && await p.q.locator('#sheet .logslot button').count() === 0, 'papír napló: azonnal, a fogás idejével, HORGÁSZ-gomb nélkül');
    await p.q.evaluate(() => { window.__fnBack(); window.__fnBack(); }); t = await p.off(); ok(t.includes('Víztérkódok') && (await p.q.locator('#offSec .off-tab small').textContent()) === hm && t.includes('február 28-ig'), 'papír napló: a táblázatban ott a fogás ideje');
    await p.q.locator('#offSec summary').click(); await p.q.locator('#offSec button', { hasText: 'Összesítő másolása' }).click(); t = await p.q.evaluate(() => window.__b.clip); ok(t.includes('kg | Idő') && t.includes('1,5 | ' + hm) && (await p.rem()).length === 2, 'papír napló: az időpont a másolatban is, a leadási emlékeztető marad'); await p.close();

    // a new year without a choice: asks whoever chose last year
    p = await open({ cs: [fish()], type: JSON.stringify({ [new Date(now - 6e4).getFullYear() - 1]: 'e' }) }); await p.edit(); t = await p.note(); await p.q.locator('#sheet .logslot [data-log="e"]').click();
    ok(t.includes('Az új évre még nem jelölted meg') && (await p.note()).includes('Írd be most az e-naplóba is.'), 'e-napló híd: új évben a szerkesztőben kérdez, és a választás azonnal él'); await p.close();

    // the first catch of the day: the day has to be started too
    for (const [type, txt, n] of [[E, 'E-napló: elindítottad ma', 1], [PAPER, 'Papír napló: bejelölted', 0]]) { p = await open({ type }); await p.q.locator('#fab').click(); const l = p.q.locator('.logstart');
      ok((await l.innerText()).includes(txt) && await l.locator('button').count() === n, 'e-napló híd: a nap kezdetére a gyors lap kérdez rá (' + txt + ')'); await p.close(); }
    p = await open({ cs: [fish()], type: E }); await p.q.locator('#fab').click(); ok(await p.q.locator('.logstart').count() === 0, 'e-napló híd: az első fogás után már nem kérdez rá'); await p.close();

    // the statistics and the reminder: by the type of that year
    p = await open({ cs: [fish(), fish({ id: 'n2', w: undefined }), fish({ id: 'n3', sp: 's2', kept: undefined })], type: E }); t = await p.off();
    ok(t.includes('Egyezik az e-naplóddal?') && t.includes('Süllő: 2 db, 1,5 kg (1 db súly nélkül)') && t.includes('1 fogásnál nincs megadva') && !t.includes('Víztérkód') && t.includes('nem ír bele'), 'e-napló híd: rövid ellenőrzés a táblázat helyett');
    ok(!(await p.rem()).length, 'e-napló híd: e-naplónál nincs leadási emlékeztető'); await p.q.locator('#offSec [data-log="papir"]').click(); await p.q.waitForTimeout(100);
    ok((await p.rem()).length === 2 && await p.q.locator('#offSec .off-tab').count() === 1, 'e-napló híd: a kártyán átváltva a táblázat és az emlékeztető visszajön');
    await p.q.evaluate(() => window.__fnGo('more')); await p.q.locator('#logTypeSec [data-log="papir"]').click(); ok(await p.q.evaluate(() => localStorage.getItem('fogasnaplo.naplotipus')) === '{}', 'e-napló híd: a Profilban újra koppintva a választás törlődik'); await p.close();
    { const ctx = await b.newContext(); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message)); await q.clock.setFixedTime(new Date(2027, 0, 10, 12)); // 10 January 2027: last year on paper, this year electronic
      await q.addInitScript(() => { localStorage.setItem('fogasnaplo.naplotipus', '{"2026":"papir","2027":"e"}'); localStorage.setItem('fogasnaplo.notify', '1');
        localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Süllő' }], catches: [['a', 2026, 9], ['b', 2027, 0]].map(([id, y, m]) => ({ id, sp: 's1', at: new Date(y, m, 5, 10).toISOString(), y, t: true, kept: true, w: 1 })) }));
        window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, setReminders(j) { window.__r = j; } }; });
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForFunction(() => window.__r); const r = JSON.parse(await q.evaluate(() => window.__r)).filter(x => x.title.startsWith('Fogási napló'));
      ok(r.length === 2 && r.every(x => new Date(x.at).getFullYear() === 2027 && x.text.includes('2026. évi')), 'e-napló híd: papíros 2026 után, e-naplós 2027-ben is szól a 2026-os napló leadására (' + r.length + ')'); await ctx.close(); }

    // sizes, both modes
    for (const [w, mode] of [[320, 'light'], [360, 'dark'], [412, 'light']]) { const bad = []; p = await open({ cs: [fish({ w: undefined, l: undefined })], type: E, w, mode }); await p.edit(); await p.q.locator('#sheet .logslot').scrollIntoViewIfNeeded();
      const see = async (n, sel) => { await p.q.waitForTimeout(500); if (await p.wide() > 0) bad.push(n + ' kilóg'); const h = await p.q.locator(sel).first().evaluate(e => e.offsetHeight); if (n !== 'profil' && h < 44) bad.push(n + ' ' + h); /* the pills: kinezet.test.js */ if (process.env.SHOTS) await p.q.screenshot({ path: process.env.SHOTS + '/hid-' + w + '-' + n + '.png' }); };
      await see('szerkeszto', '#sheet .logslot button'); await p.q.evaluate(() => { window.__fnBack(); window.__fnBack(); }); await p.off(); await p.q.locator('#offSec').scrollIntoViewIfNeeded(); await see('statisztika', '#offSec .off-check button');
      await p.q.evaluate(() => { window.__fnGo('more'); document.getElementById('logTypeSec').scrollIntoView(); }); await see('profil', '#logTypeSec [data-log="e"]');
      ok(!bad.length, 'e-napló híd: ' + w + ' px, ' + mode + ': semmi nem lóg ki, a gombok legalább 44 px ' + bad); await p.close(); }
  }
  // right after a quick catch: size, kept or not and photo on top, the rest under "Több adat"; a catch opened later is as it was
  {
    const q = await b.newPage({ viewport: { width: 360, height: 700 } }); q.on('pageerror', e => errs.push(e.message)); await q.route('https://**/*', r => r.abort());
    await q.addInitScript(() => { if (!localStorage.getItem('fogasnaplo.v1')) localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Balin' }], catches: [], lures: [{ id: 'l1', name: 'Kopyto 10', type: 'gumi' }] }));
      window.__k = sessionStorage.k || ''; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, pickPhoto() {}, keepOpen(s) { sessionStorage.k = s; }, readOpen() { return window.__k; } }; });
    const load = async () => { await q.goto(PAGE); await q.waitForTimeout(300); }, log = () => q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches), sees = s => q.locator('#sheet ' + s).first().isVisible(), sum = q.locator('#sheet .ed-more summary');
    await load(); await q.locator('#fab').click(); await q.locator('#quickWrap .chip, #quickWrap button', { hasText: 'Kopyto 10' }).first().click(); await q.locator('#quickWrap button', { hasText: 'Süllő' }).first().click(); await q.waitForTimeout(150);
    const low = await q.evaluate(() => ({ a: document.querySelector('#sheet .sheet-actions').getBoundingClientRect().top, m: document.querySelector('#sheet .ed-more').getBoundingClientRect().bottom, wide: document.documentElement.scrollWidth > innerWidth, first: document.querySelector('#sheet input').id, sub: document.querySelector('#sheet .sub').textContent }));
    ok(await sees('#edL') && await sees('#edW') && await sees('.chip:has-text("Elvittem")') && await sees('.media-add button') && low.first === 'edL' && !low.wide, 'friss fogás: felül a hossz, a súly, a hal sorsa és a fotó');
    ok(low.m <= low.a + 1, 'friss fogás: 360×700-on görgetés nélkül elfér (' + Math.round(low.m) + ' / ' + Math.round(low.a) + ')'); ok(/^\d\d:\d\d · Kopyto 10 · /.test(low.sub), 'friss fogás: látszik, mi van már beírva (' + low.sub + ')');
    ok(!(await sees('#edSp')) && !(await sees('#edNote')) && !(await sees('#edLure')) && !(await sees('#edDate')), 'friss fogás: a többi mező csukva');
    await q.locator('#edL').fill('52'); await sum.click(); await q.locator('#edNote').fill('kő mellett'); await q.locator('#sheet .chip', { hasText: 'Visszaengedtem' }).click();
    ok(await sees('#edNote') && await q.locator('#edNote').inputValue() === 'kő mellett' && await q.locator('#edL').inputValue() === '52', 'Több adat: újrarajzolás után is nyitva, a beírtak megmaradnak');
    await q.locator('#edSp').selectOption('s2'); ok(await sees('#edSp') && (await q.locator('#sheet h3').innerText()).includes('Balin'), 'Több adat: a halfaj itt javítható'); await q.locator('#edSp').selectOption('s1');
    await q.waitForTimeout(400); await load(); ok(await sees('#edNote') && await q.locator('#edNote').inputValue() === 'kő mellett' && await q.locator('#edL').inputValue() === '52', 'Több adat: a közben leállított app után is nyitva, a beírtakkal');
    await sum.click(); ok(!(await sees('#edNote')), 'Több adat: becsukható'); await q.locator('#sheet .sheet-actions .btn-main').click(); await q.waitForTimeout(150); let c = await log();
    ok(c.length === 1 && c[0].l === 52 && c[0].note === 'kő mellett' && c[0].kept === false && c[0].lure === 'Kopyto 10' && c[0].sp === 's1' && Object.keys(c[0]).every(k => ['id', 'sp', 'at', 'y', 't', 'l', 'note', 'kept', 'lure', 'wxPending', 'wx', 'water', 'gps'].includes(k)), 'csukott „Több adat” mellett is minden mentődik, új mező nélkül (' + Object.keys(c[0]) + ')');
    await q.evaluate(() => window.__fnGo('list')); await q.locator('.citem').first().click(); await q.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); ok(await q.locator('#sheet .ed-more').count() === 0 && await sees('#edSp') && await sees('#edNote'), 'későbbi szerkesztés: minden mező egyben, mint eddig');
    await q.evaluate(() => { window.__fnBack(); window.__fnBack(); }); await q.locator('#addLater').click(); ok(await q.locator('#sheet .ed-more').count() === 0 && await sees('#edDate'), 'fogás utólag: a dátum elöl, mint eddig'); await q.evaluate(() => window.__fnBack());
    await q.locator('#fab').click(); await q.locator('#quickWrap button', { hasText: 'Balin' }).first().click(); await q.waitForTimeout(150); ok(!(await sees('#edNote')) && await sees('.danger-link'), 'új friss fogásnál megint csukva, a törlés elérhető');
    await q.locator('#sheet .danger-link').click(); await q.locator('#sheet .confirm .yes').click(); await q.waitForTimeout(100); ok((await log()).length === 1, 'félrenyomott hal: egyből törölhető'); await q.close();
  }

  // tabs: structure, home content, species management
  {
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    const Y = new Date().getFullYear();
    const cs = Array.from({ length: 9 }, (_, i) => ({ id: 't' + i, sp: i % 2 ? 's1' : 's2', at: new Date(Y, 3 + (i % 4), 2 + i, 9).toISOString(), y: Y, t: true, l: 40 + i * 3, lure: 'Wobbler' }));
    await q.addInitScript(cs => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }, { id: 's2', name: 'Süllő' }], catches: cs })), cs);
    await q.goto(PAGE); await q.waitForTimeout(300);
    ok(await q.locator('.tabbar button:visible').count() === 4 && (await q.locator('.tabbar').innerText()).replace(/\s+/g, ' ').trim() === 'Kezdőlap Napló Térkép Profil',
      'szerver nélkül négy fül: Kezdőlap, Napló, Térkép, Profil (a Közösség rejtve)');
    const ALL = ['home', 'list', 'stats', 'community', 'map', 'more'];
    for (const t of ['home', 'list', 'map', 'more']) {
      await q.locator(`.tabbar button[data-tab="${t}"]`).click(); await q.waitForTimeout(120);
      const vis = await q.evaluate(all => all.filter(x => !document.getElementById('tab-' + x).hidden), ALL);
      ok(vis.length === 1 && vis[0] === t, `„${t}” fül: csak az az egy tartalom látszik`);
    }
    // Statisztika: the second half of Napló, through the switch at the top; the Napló button stays lit
    await q.locator('.tabbar button[data-tab="list"]').click(); await q.locator('#tab-list .seg button[data-go="stats"]').click(); await q.waitForTimeout(120);
    ok(await q.locator('#statParts button[aria-pressed="true"]').innerText() === 'Összkép', 'Statisztika: az Összkép résznél nyílik');
    ok(await q.locator('#tab-stats').isVisible() && (await q.locator('.tabbar button[data-tab="list"]').getAttribute('aria-selected')) === 'true' &&
      (await q.locator('#tab-stats .seg button[data-go="stats"]').getAttribute('aria-pressed')) === 'true', 'Napló → Statisztika váltó; a Napló gomb marad kijelölve');
    await q.locator('#tab-stats .seg button[data-go="list"]').click(); await q.waitForTimeout(120);
    ok(await q.locator('#tab-list').isVisible(), 'Statisztika → vissza a fogásokhoz');
    await q.evaluate(() => window.__fnGo('community')); await q.waitForTimeout(200);
    ok(await q.locator('#tab-home').isVisible() && await q.locator('#tab-community').isHidden() && await q.locator('#community input').count() === 0,
      'Közösség szerver nélkül: a fül nem nyitható meg (a Kezdőlapra vált), nincs belépés');
    await q.evaluate(() => window.__fnCommunityNotes()); await q.waitForTimeout(100);
    ok(await q.locator('#tab-community').isHidden(), 'szerver nélkül a közösségi értesítés sem nyitja meg a fület');
    await q.locator('#homeEditBtn').click(); await q.waitForTimeout(100);
    ok(!(await q.locator('#pref .quick-pills').innerText()).includes('Közösség'), 'szerver nélkül a gyorselérés választói között nincs Közösség');
    await q.locator('#pref .btn-main', { hasText: 'Kész' }).click(); await q.waitForTimeout(100);
    await q.evaluate(() => window.__fnGo('map')); await q.waitForTimeout(100);
    ok((await q.locator('#tabind').getAttribute('style')).replace(/\s/g, '').includes('--ti:2;--tn:4'), '4 fülnél a jelző a Térképnél a 3. helyre és negyed szélességgel áll');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(120);
    ok(await q.locator('#yearbar').isHidden(), 'a Beállítások fülön nincs évválasztó');
    await q.locator('.tabbar button[data-tab="home"]').click();
    ok(await q.locator('#yearbar').isVisible(), 'a Kezdőlapon van évválasztó');
    const homeTxt = await q.locator('#tab-home').innerText();
    ok(!homeTxt.includes('Utolsó:') && !homeTxt.includes('Rekord:'), 'a Kezdőlapon nincsenek régebbi fogások részletei');
    ok(await q.locator('#records .rcard').count() === 2 && await q.locator('#records .rcard.gold').count() === 1, 'rekordok: vízszintes sor, az első arany');
    ok(await q.locator('#list .row').count() === 2 && await q.locator('#list .row .plus').count() === 2, 'halfaj-kártyák + gombbal');
    await q.locator('#list .addrow').click();
    ok(await q.locator('#tab-more').isVisible(), '„Halfajok hozzáadása és törlése” a Beállításokra visz');
    await q.locator('#newName').fill('Balin'); await q.locator('#addForm button').click();
    ok(await q.locator('#myList .myrow').count() === 3, 'új halfaj a Beállításokban felvehető');
    await q.locator('#myList .myrow', { hasText: 'Süllő' }).locator('.del').click();
    ok((await q.locator('#myList .confirm').innerText()).includes('rögzített fogása is törlődik'), 'törlés előtt megerősítést kér (a fogások is törlődnek)');
    await q.locator('#myList .confirm .yes').click();
    const left = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')));
    ok(left.species.map(x => x.name).sort().join() === 'Balin,Csuka' && left.catches.every(c => c.sp !== 's2'), 'törölt halfaj és fogásai eltűntek');
    await ctx.close();

    // empty log: the first-run card offers the common species right on the home page
    const c2 = await b.newContext({ viewport: { width: 412, height: 915 } }); const e = await c2.newPage(); e.on('pageerror', x => errs.push(x.message));
    await e.addInitScript(() => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] })));
    await e.goto(PAGE); await e.waitForTimeout(300);
    ok(await e.locator('#list .empty-card .chip').count() >= 5, 'üres naplónál a Kezdőlapon ott vannak a gyakori halfajok');
    await e.locator('#list .empty-card .chip', { hasText: 'Csuka' }).click();
    ok(await e.locator('#list .row').count() === 1 && (await e.locator('#list .row .name').innerText()) === 'Csuka', 'egy koppintással felvehető az első halfaj');
    await e.evaluate(() => window.__fnGo('stats'));
    ok(await e.locator('#statsEmpty').isVisible(), 'üres statisztika: barátságos üzenet');
    await part(e, 'pat'); ok(await e.locator('#statsEmpty').isVisible(), 'üres statisztika: a Mintázatoknál is'); await part(e, 'game'); ok(await e.locator('#gameSec').isVisible() && await e.locator('#statsEmpty').isHidden(), 'üres statisztika: a Kihívások üres naplónál is megnyílik');
    await e.evaluate(() => window.__fnGo('home')); await e.waitForTimeout(150);
    ok(await e.locator('#speciesSec').isVisible() && await e.locator('#list .row').count() === 1, 'a Statisztika megnyitása után is ott a „Halfajok” kártya a Kezdőlapon (üres évnél eltűnt)');
    await c2.close();
  }
  // layout: nothing wider than the screen, on small and normal phones, in both themes; hero text stays white
  {
    const Y = new Date().getFullYear(), lures = ['Wobbler', 'Gumihal', 'Támolygó'];
    const cs = Array.from({ length: 22 }, (_, i) => ({ id: 'l' + i, sp: ['s1', 's2', 's3'][i % 3], at: new Date(Y, 3 + (i % 6), 2 + i, 7 + i % 10).toISOString(), y: Y, t: true,
      lure: lures[i % 3], l: 38 + i * 2, w: i % 3 === 0 ? 1.2 + i / 10 : undefined, kept: i % 4 === 0 ? true : undefined, place: { name: 'Tisza, Szeged felső', lat: 46.25, lng: 20.15 } }));
    for (const W of [320, 360, 412]) for (const scheme of ['light', 'dark']) {
      const ctx = await b.newContext({ viewport: { width: W, height: 915 }, colorScheme: scheme }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(cs => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Sebes pisztráng' }, { id: 's2', name: 'Szilvaorrú keszeg' }, { id: 's3', name: 'Balin' }], catches: cs })), cs);
      await q.goto(PAGE); await q.waitForTimeout(300);
      const wide = [];
      for (const t of ['home', 'list', 'stats', 'community', 'map', 'more']) {
        await q.evaluate(t => window.__fnGo(t), t); await q.waitForTimeout(100);
        for (const k of t === 'stats' ? ['all', 'pat', 'game'] : ['']) { if (k) await part(q, k);
          const over = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          if (over > 1) wide.push(t + k + ' +' + over + 'px'); }
      }
      ok(wide.length === 0, `${W}px, ${scheme}: nincs vízszintes túlcsordulás` + (wide.length ? ' (' + wide.join(', ') + ')' : ''));
      await q.locator('.tabbar button[data-tab="home"]').click();
      ok(await q.evaluate(() => getComputedStyle(document.querySelector('.total .n')).color.match(/\d+/g).slice(0, 3).every(v => +v >= 230)), `${W}px, ${scheme}: a hős-kártya száma világos (krémfehér)`);
      await ctx.close();
    }
  }
  // backup in a plain browser: one button saves a .json, one opens the file picker; version line
  {
    const ctx = await b.newContext({ acceptDownloads: true }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(seedT => localStorage.setItem('fogasnaplo.v1', JSON.stringify(seedT)), seed);
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="more"]').click();
    ok(await q.locator('#autoBk').isHidden() && (await q.locator('#verLine').innerText()) === 'böngésző', 'böngészőben nincs mappa-mentés, a verzió „böngésző”');
    const [dl] = await Promise.all([q.waitForEvent('download'), q.locator('#saveBtn').click()]);
    ok(/^fogasnaplo-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), 'Mentés fájlba: .json letöltés (' + dl.suggestedFilename() + ')');
    const [fc] = await Promise.all([q.waitForEvent('filechooser'), q.locator('#restoreBtn').click()]);
    ok(!!fc, 'Visszaállítás: megnyílik a fájlválasztó');
    await ctx.close();
    const c2 = await b.newContext(); const a = await c2.newPage(); a.on('pageerror', e => errs.push(e.message));
    await a.addInitScript(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [], catches: [] }));
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, appVersion() { return '1.8 (1012)'; }, backupFolder() { return ''; }, zipToFolder() {}, saveZip() {}, restoreZip() {}, pickBackupFolder() {} }; });
    await a.goto(PAGE); await a.waitForTimeout(300);
    await a.locator('.tabbar button[data-tab="more"]').click();
    ok((await a.locator('#verLine').innerText()) === '1.8 (1012)', 'Beállítások: az app verziója látszik');
    await c2.close();
  }
  // motion: tabs rise in, the total counts up, the theme switch animates and still lands right
  {
    const Y = new Date().getFullYear();
    const cs = Array.from({ length: 12 }, (_, i) => ({ id: 'a' + i, sp: 's1', at: new Date(Y, 4, 2 + i, 9).toISOString(), y: Y, t: true }));
    const ctx = await rawNew({ reducedMotion: 'no-preference', colorScheme: 'light', viewport: { width: 412, height: 915 } }); ctx.setDefaultTimeout(6000);
    const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.addInitScript(cs => localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Csuka' }], catches: cs })), cs);
    await q.goto(PAGE); await q.waitForTimeout(150);
    ok(await q.locator('#tab-home.enter').count() === 1, 'induláskor a Kezdőlap kártyái animálva érkeznek');
    await q.waitForTimeout(1700);
    ok(await q.locator('#tab-home.enter').count() === 0 && (await q.locator('#totalN').innerText()) === '12', 'az animáció lefut, a szám megáll a végértéken (12)');
    await q.evaluate(() => window.__fnGo('stats'));
    ok(await q.locator('#tab-stats.enter').count() === 1 && (await q.locator('#tabind').getAttribute('style')).includes('--ti: 1'), 'fülváltáskor belépő animáció; a Statisztikánál a jelző a Napló alatt marad');
    await q.locator('.tabbar button[data-tab="map"]').click(); await q.waitForTimeout(100);
    ok((await q.locator('#tabind').getAttribute('style')).includes('--ti: 2'), 'a Térképnél (szerver nélkül a 3. fül) a jelző a 3. helyre csúszik');
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(100);
    await q.waitForTimeout(1700);
    ok(await q.evaluate(() => getComputedStyle(document.querySelector('#tab-stats section')).opacity) === '1', 'animáció után minden kártya teljesen látszik');
    await q.locator('#themeBtn').click(); await q.waitForTimeout(1100);
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'animált témaváltás: sötét lett');
    await q.locator('#themeBtn').click(); await q.waitForTimeout(1100);
    ok(await q.evaluate(() => document.documentElement.dataset.theme) === 'light', 'animált témaváltás: vissza világosra');
    await ctx.close();
  }
  // personalization: home layout + quick access, mode, accent, text size, motion, waters, privacy, settings groups, empty states
  {
    const Y = new Date().getFullYear();
    const mk = async (opts = {}, bridge = false) => { const ctx = await b.newContext({ viewport: { width: 360, height: 760 }, ...opts }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.addInitScript(([Y, bridge]) => { if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', 1); localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
        catches: [{ id: 'a', sp: 's1', at: new Date(Y, 4, 2, 9).toISOString(), y: Y, l: 40, lure: 'Spintail 14 g' }] })); }
        if (bridge) { window.__loc = 0; window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() { window.__loc++; }, haptic() {} }; } }, [Y, bridge]);
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(300); return { ctx, q }; };
    const cards = q => q.$$eval('#tab-home > [data-card]', a => a.filter(x => !x.classList.contains('card-off')).map(x => x.dataset.card));
    let { ctx, q } = await mk();
    ok((await q.locator('#favBar .fav').allInnerTexts()).join('|') === 'Fogás utólag|Mire menj?|Csaliajánló|Statisztika|Szerkesztés', 'gyorselérés: alapból 4 gomb + szerkesztés a Kezdőlap tetején');
    const def = await cards(q);
    ok(def.join() === 'fav,momentum,lastyear,total,today,daytop,foryou,mire,plan,species,records', 'kezdőlap: az alap sorrend');
    await q.locator('#favBar .fav[data-fav="stats"]').click(); await q.waitForTimeout(150);
    ok(await q.locator('#tab-stats').isVisible(), 'gyorselérés: egy koppintás a Statisztikára');
    await q.evaluate(() => window.__fnGo('home')); await q.locator('#homeEditBtn').click(); await q.waitForTimeout(100);
    ok(await q.locator('#prefWrap').isVisible() && await q.locator('.herow').count() === 11, 'testreszabás: a lap mind a 11 kártyát listázza');
    ok(await q.locator('.herow').first().locator('.hmove[data-dir="up"]').isDisabled() && await q.locator('.herow').last().locator('.hmove[data-dir="down"]').isDisabled(), 'testreszabás: a szélső kártya nem mozdul ki');
    await q.locator('.herow[data-card="records"] .hmove[data-dir="up"]').click();
    await q.locator('.herow[data-card="records"] .hmove[data-dir="up"]').click();
    ok(await q.evaluate(() => document.activeElement && document.activeElement.closest('.herow') && document.activeElement.closest('.herow').dataset.card) === 'records', 'testreszabás: mozgatás után a fókusz a mozgatott kártyán marad');
    await q.locator('.herow[data-card="momentum"] .switch').click(); await q.locator('.herow[data-card="total"] .switch').click();
    ok((await q.locator('.herow[data-card="total"] .switch').getAttribute('aria-checked')) === 'false' && await q.locator('.herow.off').count() === 2, 'testreszabás: elrejtés kapcsolóval');
    await q.locator('#pref .pill', { hasText: 'Térkép' }).click(); await q.locator('#pref .pill', { hasText: 'Csalitár' }).click(); await q.locator('#pref .pill', { hasText: 'Kihívások' }).click();
    ok(await q.locator('#pref .pill.on').count() === 6 && (await q.locator('#toast').innerText()).includes('Legfeljebb 6'), 'gyorselérés: legfeljebb 6 gomb, a hetediknél szól');
    ok(await q.evaluate(() => window.__fnBack()) && await q.locator('#prefWrap').isHidden(), 'testreszabás: a Vissza gomb bezárja');
    const mine = await cards(q);
    ok(mine.join() === 'fav,lastyear,today,daytop,foryou,mire,records,plan,species' && await q.locator('#totalSec').isHidden(), 'kezdőlap: az új sorrend és a rejtett kártyák azonnal érvényesek');
    ok(await q.locator('#favBar .fav').count() === 7, 'gyorselérés: a választott 6 gomb + szerkesztés');
    await q.reload(); await q.waitForTimeout(300);
    ok((await cards(q)).join() === mine.join() && await q.locator('#favBar .fav').count() === 7, 'kezdőlap: újraindítás után is megmarad (fogasnaplo.kezdolap)');
    await q.locator('#homeEditBtn').click(); await q.locator('#pref .btn-ghost', { hasText: 'Alapértelmezett' }).click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.kezdolap')) === null && (await q.locator('#pref .btn-ghost', { hasText: 'Alapértelmezett' }).isDisabled()), 'testreszabás: „Alapértelmezett” törli a mentett elrendezést');
    await q.locator('#pref .btn-main', { hasText: 'Kész' }).click(); await q.waitForTimeout(100);
    ok((await cards(q)).join() === def.join(), 'kezdőlap: visszaállt az alap sorrend és láthatóság');
    // a broken saved value never breaks the home tab; a card the saved list does not know yet still shows
    await q.evaluate(() => localStorage.setItem('fogasnaplo.kezdolap', '{"order":["records","nincs-ilyen","records"],"off":"x","fav":["stats","stats","???"]}')); await q.reload(); await q.waitForTimeout(300);
    ok((await cards(q)).slice().sort().join() === def.slice().sort().join() && await q.locator('#favBar .fav').count() === 2, 'kezdőlap: hibás mentett elrendezésnél is minden kártya megvan (egyszer), a hibás gyorselérés kimarad');
    // settings centre: groups and jump buttons
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    ok(await q.locator('#setNav button:visible').count() === 4 && await q.locator('.setgroup:visible').count() === 4, 'beállítások: csoportok és ugrógombok (böngészőben értesítések nélkül 4)');
    await q.locator('#setNav button[data-to="grpSync"]').click(); await q.waitForTimeout(300);
    ok(await q.evaluate(() => { const r = document.getElementById('grpSync').getBoundingClientRect(); return r.top >= 0 && r.top < 120 }), 'beállítások: az ugrógomb a csoporthoz görget');
    // mode, accent, text size
    await q.locator('#modePills .pill[data-mode="dark"]').click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => document.documentElement.dataset.theme === 'dark' && localStorage.getItem('fogasnaplo.theme') === 'dark'), 'megjelenés: sötét mód választható');
    await q.locator('#modePills .pill[data-mode="auto"]').click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.theme')) === null && (await q.locator('#modePills .pill.on').innerText()).startsWith('Automatikus'), 'megjelenés: az automatikus a telefont követi (kulcs törölve)');
    const acc0 = await q.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
    await q.locator('#accentPills .swatch[data-accent="turkiz"]').click();
    ok(await q.evaluate(() => document.documentElement.dataset.accent) === 'turkiz' && await q.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()) !== acc0, 'hangsúlyszín: a választott szín felülírja az évszakét');
    await q.locator('#fontPills .pill[data-font="125"]').click();
    ok(await q.evaluate(() => getComputedStyle(document.body).fontSize) === '20px', 'betűméret: „Legnagyobb” = 125% (a törzsszöveg 20 px)');
    await q.reload(); await q.waitForTimeout(300);
    ok(await q.evaluate(() => document.documentElement.dataset.accent === 'turkiz' && document.documentElement.style.fontSize === '125%'), 'megjelenés: újraindítás után már az első rajzolásnál érvényes');
    for (const w of [320, 360]) { await q.setViewportSize({ width: w, height: 760 }); let bad = [];
      for (const tab of ['home', 'list', 'stats', 'map', 'more']) { await q.evaluate(tab => window.__fnGo(tab), tab); await q.waitForTimeout(150); if (await q.evaluate(() => document.documentElement.scrollWidth > innerWidth)) bad.push(tab); }
      ok(!bad.length, 'legnagyobb betűméret, ' + w + ' px: nincs vízszintes túlcsordulás' + (bad.length ? ' (' + bad + ')' : '')); }
    await q.setViewportSize({ width: 360, height: 760 });
    await q.evaluate(() => window.__fnGo('more')); await q.locator('#accentPills .swatch[data-accent="auto"]').click(); await q.locator('#fontPills .pill[data-font="100"]').click();
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.accent') === null && localStorage.getItem('fogasnaplo.betumeret') === null && !document.documentElement.dataset.accent && !document.documentElement.style.fontSize), 'megjelenés: az alapérték törli a kulcsot');
    // waters: favourites become one-tap pills in "Mire menj?"
    await q.locator('#waterPrefBox .pill', { hasText: 'Maros' }).click(); await q.locator('#waterPrefBox .pill', { hasText: 'Tisza – Szeged' }).click();
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(150);
    ok(await q.locator('#mire .fav-waters .pill').count() === 2, 'vizeim: a kedvencek a „Mire menj?” tetején');
    await q.locator('#mire .fav-waters .pill', { hasText: 'Maros' }).click(); await q.waitForTimeout(150);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.viz')) === 'maros' && (await q.locator('#waterSel').inputValue()) === 'maros', 'vizeim: egy koppintással vált a kedvenc vízre');
    // empty states lead to the next step
    await q.evaluate(() => { localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [] })); }); await q.reload(); await q.waitForTimeout(300);
    await q.evaluate(() => window.__fnGo('list')); await q.waitForTimeout(150);
    ok(await q.locator('#catchList .empty-act .btn-main', { hasText: 'Fogás most' }).count() === 1 && await q.locator('#catchList .empty-act .btn-ghost', { hasText: 'Fogás utólag' }).count() === 1,
      'üres napló: „Fogás most” és „Fogás utólag” gomb');
    await ctx.close();
    // reduced motion by choice (the phone does not ask for it here)
    ({ ctx, q } = await mk({ reducedMotion: 'no-preference' }));
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    const sw = q.locator('#motionBox .switch');
    ok((await sw.getAttribute('aria-checked')) === 'false' && !(await sw.isDisabled()), 'mozgás: alapból a telefont követi (itt nincs csökkentve)');
    await sw.click();
    ok(await q.evaluate(() => document.documentElement.dataset.motion === 'reduce' && localStorage.getItem('fogasnaplo.mozgas') === 'reduce'), 'mozgás: kézzel csökkenthető');
    await q.evaluate(() => window.__fnGo('stats')); await q.waitForTimeout(80);
    ok(await q.evaluate(() => getComputedStyle(document.querySelector('#tab-stats section')).animationName) === 'none', 'mozgás: csökkentve nincs beúszó animáció');
    await ctx.close();
    // privacy: quick catch without location when switched off
    ({ ctx, q } = await mk({}, true));
    await q.locator('#list .row .plus').first().click(); await q.waitForTimeout(150);
    ok(await q.evaluate(() => window.__loc) === 1, 'adatvédelem: alapból a gyors fogás helyet kér');
    await q.evaluate(() => window.__fnBack()); await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    await q.locator('#privacyBox .switch').click();
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.autogps')) === '0' && (await q.locator('#privacyBox').innerText()).includes('Kikapcsolva'), 'adatvédelem: a hely rögzítése kikapcsolható');
    await q.evaluate(() => window.__fnGo('home')); await q.locator('#list .row .plus').first().click(); await q.waitForTimeout(150);
    ok(await q.evaluate(() => window.__loc) === 1 && await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.length) === 3, 'adatvédelem: kikapcsolva a gyors fogás hely nélkül mentődik');
    await ctx.close();
  }
  // the angler profile and the explained, feedback-tuned advice (on top of the unchanged scoring)
  {
    const Y = new Date().getFullYear(), when = new Date(Y, 11, 10, 9);
    const lures = [{ id: 'k1', name: 'Gobster géb', type: 'gumi', color: 'natur', size: 10, form: 'geb' }, { id: 'k2', name: 'Salmo Thrill', type: 'minnow', color: 'ezust', size: 7 },
      { id: 'k3', name: 'Spintail 14g', type: 'spintail', color: 'ezust' }, { id: 'k4', name: 'Kis twister', type: 'twister', color: 'fluo', size: 5 }];
    const log = { species: [{ id: 's1', name: 'Süllő' }, { id: 's2', name: 'Balin' }, { id: 's3', name: 'Csuka' }], lures,
      catches: [{ id: 'c1', sp: 's1', at: new Date(Y, 10, 20, 16).toISOString(), l: 55, lure: 'Gobster géb' }, { id: 'c2', sp: 's1', at: new Date(Y, 11, 2, 16).toISOString(), l: 61, lure: 'Gobster géb', kept: false }] };
    const wxOf = () => { const hours = [], days = [];
      for (let k = -5; k < 8; k++) { const d = new Date(when); d.setDate(d.getDate() + k); const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        days.push(ds); for (let h = 0; h < 24; h++) hours.push(ds + 'T' + String(h).padStart(2, '0') + ':00'); }
      const H = { time: hours, temperature_2m: hours.map(() => 4), pressure_msl: hours.map(() => 1018), wind_speed_10m: hours.map(() => 9), wind_direction_10m: hours.map(() => 0),
        wind_gusts_10m: hours.map(() => 18), cloud_cover: hours.map(() => 70), weather_code: hours.map(() => 3), precipitation: hours.map(() => 0), precipitation_probability: hours.map(() => 0) };
      const D = { time: days, weather_code: days.map(() => 3), temperature_2m_max: days.map(() => 7), temperature_2m_min: days.map(() => 1), precipitation_sum: days.map(() => 0),
        precipitation_probability_max: days.map(() => 0), wind_speed_10m_max: days.map(() => 12), wind_gusts_10m_max: days.map(() => 20), wind_direction_10m_dominant: days.map(() => 0),
        sunrise: days.map(d => d + 'T07:20'), sunset: days.map(d => d + 'T16:00') };
      return { fetched: when.getTime(), lat: 46.253, lng: 20.148, h: H, d: D }; };
    const open = async (wx, extra) => {
      const ctx = await b.newContext({ viewport: { width: 360, height: 800 } }); const q = await ctx.newPage(); q.on('pageerror', e => errs.push(e.message));
      await q.clock.setFixedTime(when);
      await q.addInitScript(([log, wx, extra]) => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
        localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); if (wx) localStorage.setItem('fogasnaplo.today', JSON.stringify(wx));
        Object.entries(extra || {}).forEach(([k, v]) => localStorage.setItem(k, v)); }, [log, wx, extra]);
      await q.route('https://**/*', r => r.abort()); await q.goto(PAGE); await q.waitForTimeout(300); return [ctx, q];
    };
    const names = q => q.locator('#mire .best-head b').allInnerTexts();
    const levels = q => q.$$eval('#mire .best-item', a => Object.fromEntries(a.map(li => [li.querySelector('.best-head b').textContent, (li.querySelector('.best-lv') || {}).textContent || 'tilalom']).sort((x, y) => x[0] < y[0] ? -1 : 1)));
    // without data: says so, invents nothing
    let [ctx, q] = await open(null);
    const top = q.locator('#mire .best-item').first();
    ok(await top.locator('details.why-more').count() === 1 && await top.locator('.fb .fb-b').count() === 2, 'magyarázat: a top ajánlásnál „Miért?” és hasznos/nem hasznos gomb');
    await top.locator('details.why-more summary').click();
    let why = await top.locator('details.why-more').innerText();
    ok(/MIÉRT EZ A HAL\?/i.test(why) && /MIÉRT EZ A CSALI\?/i.test(why) && /MIRE ALAPOZTAM\?/i.test(why), 'magyarázat: hal, csali és körülmények külön');
    ok(why.includes('Időjárás: nincs betöltve') && why.includes('nem mért érték') && why.includes('Bizonyosság: alacsony') && !/% felhő|km\/h/.test(why),
      'magyarázat: időjárás nélkül jelzi a bizonytalanságot, és nem talál ki időjárási adatot');
    ok((await top.innerText()).includes('bizonyosság: alacsony'), 'magyarázat: a bizonytalanság a kártyán is látszik');
    const planTxt = await q.locator('#plan').evaluate(e => e.textContent);
    ok(planTxt.includes('A nap előrejelzése nincs betöltve') && !/\d+% felhő/.test(planTxt), 'csaliajánló: előrejelzés nélkül nem ír felhőt, szelet');
    ok(/Saját fogásaid: 2 süllő a naplóban/.test(why) || !(await names(q))[0].startsWith('Süllő'), 'magyarázat: a saját fogások száma a naplóból');
    await ctx.close();
    // with a forecast: the hourly data is named and the advice is surer
    [ctx, q] = await open(wxOf());
    const base = await names(q), baseLv = await levels(q);
    await q.locator('#mire .best-item').first().locator('details.why-more summary').click();
    why = await q.locator('#mire .best-item').first().locator('details.why-more').innerText();
    ok(why.includes('Időjárás: óránkénti előrejelzés') && !why.includes('nincs betöltve, ezért'), 'magyarázat: előrejelzéssel az időjárási alapot nevezi meg');
    // the angler profile: favourite fish moves up, the level of the day stays
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    ok(await q.locator('#angProfSec').isVisible() && await q.locator('#angProfBox .pill', { hasText: 'Haladó' }).getAttribute('aria-pressed') === 'true', 'horgászprofil: a Profilban, alapból Haladó');
    const last = base[base.length - 1] === 'Harcsa' ? base[base.length - 2] : base[base.length - 1];
    const lastSp = { 'Süllő': 'Süllő', 'Balin': 'Balin', 'Csuka': 'Csuka' }[last];
    if (lastSp) await q.locator('#angProfBox .pill', { hasText: new RegExp('^' + lastSp + '$') }).click();
    else { await q.locator('#angProfBox .pill', { hasText: /^Balin$/ }).click(); }
    let P = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.profil')));
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(200);
    const fav = P.favSp[0], favName = { 'fogassüllő': 'Süllő', balin: 'Balin', csuka: 'Csuka' }[fav];
    const after = await names(q), afterLv = await levels(q);
    ok(after.indexOf(favName) <= base.indexOf(favName) && JSON.stringify(afterLv) === JSON.stringify(baseLv), 'ajánló: a kedvenc hal előrébb kerül, a nap értékelése nem változik (' + favName + ' ' + base.indexOf(favName) + '→' + after.indexOf(favName) + ')');
    ok((await q.locator('#mire .best-item', { has: q.locator('b', { hasText: new RegExp('^' + favName + '$') }) }).innerText()).includes('A kedvenc halad'), 'ajánló: a kedvenc hal indoka látszik');
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    await q.locator('#angProfBox .pill', { hasText: 'Gumizás, jigelés' }).click();
    await q.locator('#angProfBox .pill', { hasText: /^Spintail 14g$/ }).click();
    await q.locator('#angProfBox .pill', { hasText: /^Alkony$/ }).click();
    P = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.profil')));
    ok(P.favSp.length === 1 && P.methods.join() === 'jig' && P.favLures.join() === 'k3' && P.parts.join() === 'alkony', 'horgászprofil: kedvenc hal, módszer, csali, napszak mentve');
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(200);
    ok((await q.locator('#mire').evaluate(e => e.textContent)).includes('a kedvelt napszakodban (alkonyatkor)'), 'ajánló: a kedvelt napszakot indokként is jelzi');
    const plan = await q.locator('#plan').innerText();
    ok(plan.includes('a kedvenc csalid') || plan.includes('A kedvenc csalid'), 'csaliajánló: a kedvenc csali indoka');
    ok(/a kedvelt módszered \(gumizás, jigelés\)/i.test(plan), 'csaliajánló: a kedvelt módszer indoka');
    // feedback on a fish: stored, explained, can be taken back; the toast leads to the preferences
    const first = q.locator('#mire .best-item').first(), firstName = await first.locator('.best-head b').innerText();
    const key = { 'Süllő': 'fogassüllő', 'Balin': 'balin', 'Csuka': 'csuka', 'Harcsa': 'harcsa', 'Sügér': 'sügér', 'Kősüllő': 'kősüllő', 'Domolykó': 'domolykó' }[firstName];
    await first.locator('.fb-b.neg').click(); await q.waitForTimeout(150);
    let fb = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.visszajelzes')).e);
    ok(fb.length === 1 && fb[0].k === 'sp:' + key && fb[0].v === -1, 'visszajelzés: a „Nem” mentődik (' + firstName + ')');
    const moved = q.locator('#mire .best-item', { has: q.locator('b', { hasText: new RegExp('^' + firstName + '$') }) });
    ok((await moved.innerText()).includes('nem tartottad hasznosnak') && (await moved.locator('.fb-b.neg').getAttribute('aria-pressed')) === 'true', 'visszajelzés: az ajánló hátrébb sorolja, és megírja miért');
    ok(await q.locator('#toast button', { hasText: 'Preferenciák' }).isVisible(), 'visszajelzés: a „Nem” után a preferenciákhoz vezet');
    await moved.locator('.fb-b.neg').click(); await q.waitForTimeout(100);
    ok(await q.evaluate(() => localStorage.getItem('fogasnaplo.visszajelzes')) === null, 'visszajelzés: újra koppintva visszavonható');
    // feedback on a lure
    const sullo = q.locator('#plan .plan-res', { has: q.locator('h3', { hasText: 'Süllő' }) });
    if (await sullo.count()) {
      const second = sullo.locator('.plan-item').nth(1), lname = await second.locator('b').first().innerText();
      await second.locator('.fb-b:not(.neg)').click(); await q.waitForTimeout(150);
      fb = await q.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.visszajelzes')).e);
      const li = q.locator('#plan .plan-res', { has: q.locator('h3', { hasText: 'Süllő' }) }).locator('.plan-item', { has: q.locator('b', { hasText: lname }) });
      ok(fb[0].k.startsWith('lure:') && fb[0].k.endsWith(':fogassüllő') && fb[0].v === 1 && (await li.innerText()).match(/hasznosnak jelölted|Miért ezt ajánlom/), 'visszajelzés: a csali „Igen” jelölése halanként mentődik');
    }
    // goals: progress from the log, a reason in the advice
    await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    const gf = q.locator('#angProfBox .goalform');
    await gf.locator('select').first().selectOption('meret'); await gf.locator('input').fill('70'); await gf.locator('button').click();
    ok(await q.locator('#toast').innerText() === 'A méret-célhoz válassz halfajt.', 'célok: méret-célhoz halfaj kell');
    await gf.locator('select').nth(1).selectOption('fogassüllő'); await gf.locator('button').click(); await q.waitForTimeout(100);
    await q.locator('#angProfBox .goalform select').first().selectOption('db'); await q.locator('#angProfBox .goalform select').nth(1).selectOption('fogassüllő');
    // the page is drawn again before the tap on the button, as when the forecast arrives: what is filled in stays
    await q.locator('#angProfBox .goalform input').fill('5'); await q.evaluate(() => { document.activeElement.blur(); window.__fnGo('more') }); await q.locator('#angProfBox .goalform button').click(); await q.waitForTimeout(100);
    const goals = await q.locator('#angProfBox .goal').allInnerTexts();
    ok(goals.length === 2 && goals[0].includes('Eddigi legnagyobb: 61 cm') && goals[1].includes('2 / 5'), 'célok: a haladás a naplóból (61 cm, 2/5)');
    ok(await q.locator('#angProfBox .goal-bar').first().getAttribute('aria-valuenow') === '61', 'célok: haladásjelző');
    await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(150);
    const zi = q.locator('#mire .best-item', { has: q.locator('b', { hasText: /^Süllő$/ }) });
    if (await zi.locator('details.why-more').count()) { await zi.locator('details.why-more summary').click(); ok(/célod: süllő legalább 70 cm \(eddig 61 cm\)/i.test(await zi.innerText()), 'célok: az ajánló indokolja a célt'); }
    else ok((await zi.innerText()).toLowerCase().includes('célod'), 'célok: az ajánló indokolja a célt');
    // persists; a broken value falls back
    await q.reload(); await q.waitForTimeout(300); await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    ok(await q.locator('#angProfBox .goal').count() === 2 && (await q.locator('#angProfBox .pill', { hasText: 'Gumizás, jigelés' }).getAttribute('aria-pressed')) === 'true', 'horgászprofil: újraindítás után is megmarad');
    await q.evaluate(() => localStorage.setItem('fogasnaplo.profil', '"hibás"')); await q.reload(); await q.waitForTimeout(300); await q.evaluate(() => window.__fnGo('more')); await q.waitForTimeout(150);
    ok((await q.locator('#angProfBox .pill', { hasText: 'Haladó' }).getAttribute('aria-pressed')) === 'true' && await q.locator('#angProfBox .goal').count() === 0, 'horgászprofil: hibás érték → alapértelmezés');
    // beginner: the first explanation is open; the plan's default part comes from the profile
    await q.locator('#angProfBox .pill', { hasText: 'Kezdő' }).click(); await q.locator('#angProfBox .pill', { hasText: /^Hajnal$/ }).click();
    await q.evaluate(() => localStorage.removeItem('fogasnaplo.terv')); await q.evaluate(() => window.__fnGo('home')); await q.waitForTimeout(150);
    ok(await q.locator('#mire .best-item').first().locator('details.why-more[open]').count() === 1, 'tapasztalat: kezdőnek az első magyarázat nyitva');
    ok((await q.locator('#plan .pill[aria-pressed="true"]', { hasText: 'Hajnal' }).count()) === 1, 'horgászprofil: a csaliajánló napszaka a kedvelt napszakból indul');
    for (const w of [320, 412]) { await q.setViewportSize({ width: w, height: 800 }); for (const t of ['home', 'more']) { await q.evaluate(t => window.__fnGo(t), t); await q.waitForTimeout(80);
      ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horgászasszisztens: nincs túlcsordulás ' + w + ' px, ' + t); } }
    await ctx.close();
  }
  ok(errs.length === 0, 'nincs JS-hiba' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close(); console.log(fails ? fails + ' HIBA' : 'MIND RENDBEN'); process.exit(fails ? 1 : 0);
})();
