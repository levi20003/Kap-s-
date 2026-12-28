// How the app looks and feels under a finger, measured on every page: frames, touch areas, letters, overlaps, empty boxes, contrast.
// Run: cd tests && node kinezet.test.js [screenshot-dir]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(__dirname, '../app/src/main/assets');
const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const PORT = 17861, OUT = process.argv[2] || ''; // a folder for screenshots (optional)
require('http').createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(PORT, '127.0.0.1').unref();
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };

// a made-up log and made-up weather; nothing leaves the machine
const SP = ['Balin', 'Süllő', 'Csuka', 'Harcsa', 'Sügér'].map((name, i) => ({ id: 's' + i, name }));
const LURES = [['l1', 'Shad 10', 'gumi', 'zold', 10], ['l2', 'Salmo Thrill 7 ezüst', 'wobbler', 'ezust', 7], ['l3', 'Spintail kék', 'spintail', 'kek', 4], ['l4', 'Wobbler 11 mély', 'wobbler', 'sotet', 11],
  ['l5', 'Twister fehér', 'twister', 'feher', 8], ['l6', 'Géb 12', 'gumi', 'barna', 12], ['l7', 'Popper', 'popper', 'natur', 8], ['l8', 'Körforgó 3', 'korforgo', 'arany', 3]]
  .map(([id, name, type, color, size]) => ({ id, name, type, color, size }));
const DAY = 864e5;
const LOG = { rev: 1, species: SP, lures: LURES, catches: Array.from({ length: 24 }, (_, i) => { const d = new Date(Date.now() - (i === 1 ? DAY / 48 : i * 3 * DAY)); // the second one is today's too: the word about the official log is in its editor
  return { id: 'c' + i, sp: 's' + i % 5, at: d.toISOString(), y: d.getFullYear(), t: true, l: i % 7 === 6 ? undefined : 40 + i * 3, w: i % 2 ? 1.5 + i * 0.35 : undefined, lure: LURES[i % 3].name, kept: i % 4 === 3 ? undefined : i % 3 > 0,
    wx: { temp: 4, p: 1013, ws: 10, wd: 200, code: 3, cc: 60 }, place: { name: i % 4 ? 'Tisza, Tápé' : 'Csongrád-Bokros, Holt-Tisza alsó vége', lat: 46.25 + (i % 4 ? 0 : 0.4), lng: 20.15 } }; }).concat((d => ({ id: 'tavaly', sp: 's1', at: d.toISOString(), y: d.getFullYear(), t: true, l: 62 }))(new Date(new Date().setFullYear(new Date().getFullYear() - 1)))) }; // and one a year ago
const p2 = x => String(x).padStart(2, '0'), day = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const forecast = () => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); t0.setDate(t0.getDate() - 1); const N = 9 * 24, H = { time: [] }, D = { time: [] };
  for (let i = 0; i < N; i++) { const d = new Date(+t0 + i * 36e5); H.time.push(day(d) + 'T' + p2(d.getHours()) + ':00'); }
  for (const [k, g] of Object.entries({ temperature_2m: i => 4 + Math.sin(i / 4) * 3, pressure_msl: i => 1015 - i * 0.05, wind_speed_10m: () => 10, wind_direction_10m: () => 200, wind_gusts_10m: () => 20, cloud_cover: () => 60,
    weather_code: () => 3, precipitation: i => i % 9 ? 0 : 0.4, precipitation_probability: () => 10 })) H[k] = H.time.map((_, i) => g(i));
  for (let i = 0; i < 9; i++) D.time.push(day(new Date(+t0 + i * DAY)));
  for (const [k, v] of Object.entries({ weather_code: 3, temperature_2m_max: 7, temperature_2m_min: 1, precipitation_sum: 0, precipitation_probability_max: 10, wind_speed_10m_max: 14, wind_gusts_10m_max: 25, wind_direction_10m_dominant: 200 })) D[k] = D.time.map(() => v);
  D.sunrise = D.time.map(t => t + 'T07:20'); D.sunset = D.time.map(t => t + 'T15:55'); return { hourly: H, daily: D }; };
const flood = () => { const time = Array.from({ length: 14 }, (_, i) => new Date(Date.now() + (i - 7) * DAY).toISOString().slice(0, 10)); return Array(9).fill({ daily: { time, river_discharge: time.map(() => 800) } }); };
const weather = r => { const u = r.request().url(); if (u.includes('flood-api')) return r.fulfill({ json: flood() });
  if (/open-meteo.*\/(forecast|archive)/.test(u)) { const one = forecast(), k = (new URL(u).searchParams.get('latitude') || '').split(',').length; return r.fulfill({ json: k > 1 ? Array(k).fill(one) : one }); }
  return r.abort(); };
// the phone's side: only what the pages show something of, so that every box of the Profil is there
// licences: one ending soon, one good for long
const inDays = n => { const d = new Date(Date.now() + n * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const PAPERS = JSON.stringify([{ id: 'p1', k: 'teruleti', name: 'Tisza, Szeged és környéke', until: inDays(5) }, { id: 'p2', k: 'allami', name: '', until: inDays(200) }]);
// a photo held upright, for "Régi fotókból"
const PIC = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#6d8791"/><rect y="760" width="900" height="440" fill="#7a6a4c"/><ellipse cx="450" cy="700" rx="330" ry="95" fill="#c9cfc4"/></svg>');
const bridge = () => { const none = () => {}; window.FogasnaploAndroid = { saveThumb: () => '', readThumb: () => '', readPhoto: () => '', deletePhoto: none, cleanup: none, getLocation: none, pickPhoto: none, saveZip: none, restoreZip: none,
  backupFolder: () => '', pickBackupFolder: none, zipToFolder: none, setReminders: none, canNotify: () => true, enableNotifications: none, setWidget: none, setPinned: none, haptic: none, openOfficialLog: none, appVersion: () => '1.9 (1999)' }; };

/* what the page function measures, everything in CSS pixels */
const scan = want => {
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); }; // not what is in a closed <details>
  const name = e => ((typeof e.className === 'string' && e.className.split(' ')[0]) || e.id || e.tagName) + ' „' + String(e.getAttribute('aria-label') || e.textContent || e.type || '').trim().replace(/\s+/g, ' ').slice(0, 24) + '”';
  const root = [...document.querySelectorAll('.overlay')].reverse().find(o => !o.hidden) || document.body;
  const out = { over: document.documentElement.scrollWidth - innerWidth, frame: [], small: [], tiny: [], tall: [] };
  const ctl = [...root.querySelectorAll('button,a[href],input,select,textarea,summary')].filter(e => vis(e) && e.type !== 'file' && !e.closest('.leaflet-control-attribution,.leaflet-marker-pane'));
  out.n = ctl.length;
  // a frame is one thin, even line on all four sides (without a base rule the browser draws its own two-coloured "outset" one)
  if (want.includes('frame')) ctl.forEach(e => { if (/checkbox|radio/.test(e.type)) return; const s = getComputedStyle(e), side = ['Top', 'Right', 'Bottom', 'Left'].filter(k => parseFloat(s['border' + k + 'Width']) > 0);
    if (side.some(k => !/solid|dashed/.test(s['border' + k + 'Style'])) || (side.length === 4 && new Set(side.map(k => s['border' + k + 'Color'])).size > 1)) out.frame.push(name(e)); });
  // the area that answers to a touch, felt out from the middle of the control: at least 44 × 44
  if (want.includes('touch')) ctl.forEach(e => { if (e.closest('.months')) return; // the 12 months of one row are narrower, they are 44 px high
    const lab = e.closest('label') || (e.id && document.querySelector('label[for="' + e.id + '"]')), box = /checkbox|radio/.test(e.type) && lab ? lab : e; // a tick box answers on its whole row
    box.scrollIntoView({ block: 'center', inline: 'center' }); const r = box.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const mine = (x, y) => { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true; const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h) || (lab && lab.contains(h))); };
    const reach = (dx, dy) => { let k = 0; while (k < 22 && mine(cx + dx * (k + 1), cy + dy * (k + 1))) k++; return k; };
    const w = reach(-1, 0) + reach(1, 0), h = reach(0, -1) + reach(0, 1); if (w < 43 || h < 43) out.small.push(name(e) + ' ' + w + '×' + h); });
  window.scrollTo(0, 0);
  const texts = [...root.querySelectorAll('*')].filter(e => vis(e) && !e.closest('.leaflet-control-attribution') && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()));
  // the smallest letters (a drawing shrinks its own letters)
  if (want.includes('letters')) texts.forEach(e => { const svg = e.ownerSVGElement; let f = parseFloat(getComputedStyle(e).fontSize); if (svg && svg.viewBox.baseVal.width) f *= svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    if (f < 11.9) out.tiny.push(name(e) + ' ' + f.toFixed(1) + ' px'); });
  // a box much taller than the text in it: an empty hole in a card
  if (want.includes('holes')) texts.forEach(e => { if (e.closest('svg,button,.swipe-under,select')) return; const g = document.createRange(); g.selectNodeContents(e); const s = getComputedStyle(e);
    const free = e.getBoundingClientRect().bottom - g.getBoundingClientRect().bottom - parseFloat(s.paddingBottom) - parseFloat(s.borderBottomWidth); if (free > 40) out.tall.push(name(e) + ' ' + Math.round(free) + ' px'); });
  return out;
};
/* every text with its colour and its lines, for the contrast check */
const letters = () => { const root = [...document.querySelectorAll('.overlay')].reverse().find(o => !o.hidden) || document.body, whole = root === document.body, out = [];
  root.querySelectorAll('*').forEach(e => { const s = getComputedStyle(e); if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('svg,option,.leaflet-container,[aria-hidden=true],:disabled,.swipe-under') || (whole && e.closest('.fab')) || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) return;
    let op = 1, box = [0, 0, innerWidth, whole ? 1e6 : innerHeight]; for (let n = e; n && n !== document.documentElement; n = n.parentElement) { const c = getComputedStyle(n); op *= +c.opacity; if (n !== document.body && c.overflow !== 'visible') { const r = n.getBoundingClientRect(); box = [Math.max(box[0], r.left), Math.max(box[1], r.top), Math.min(box[2], r.right), Math.min(box[3], r.bottom)]; } }
    if (op < 0.99) return; // switched off or not reached yet
    const g = document.createRange(), rs = []; e.childNodes.forEach(n => { if (n.nodeType !== 3 || !n.data.trim()) return; g.selectNodeContents(n); for (const r of g.getClientRects()) { const q = [Math.max(r.left, box[0]), Math.max(r.top, box[1]), Math.min(r.right, box[2]), Math.min(r.bottom, box[3])]; if (q[2] - q[0] < 4 || q[3] - q[1] < 4) continue;
        if (!whole) { const h = document.elementFromPoint((q[0] + q[2]) / 2, (q[1] + q[3]) / 2); if (!h || !(e.contains(h) || h.contains(e))) continue; } // under the bar with the buttons
        rs.push(q); } });
    if (!rs.length) return; const px = parseFloat(s.fontSize), m = s.color.match(/[\d.]+/g).map(Number);
    out.push({ n: ((typeof e.className === 'string' && e.className.split(' ')[0]) || e.id || e.tagName) + ' „' + e.textContent.trim().replace(/\s+/g, ' ').slice(0, 24) + '”', c: [m[0], m[1], m[2], m[3] === undefined ? 1 : m[3]], min: !/[\p{L}\d]/u.test(e.textContent) || px >= 24 || (px >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5, rs }); });
  return out; };
/* the texts too pale for the pixels really behind them; the picture shows the page without its letters */
const pale = async ([png, texts]) => { const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + png)).blob()), cv = new OffscreenCanvas(im.width, im.height), x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const f = v => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, lum = c => 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]), out = [];
  for (const t of texts) { let low = 99; for (const [l, tp, r, b] of t.rs) { const w = Math.round(r - l), h = Math.round(b - tp); if (tp + h > im.height || l + w > im.width) continue; const d = x.getImageData(Math.round(l), Math.round(tp), w, h).data, seen = [];
      for (let i = 0; i < 40; i++) { const k = 4 * (Math.min(h - 1, Math.floor(h * (0.2 + 0.6 * ((i % 5) / 4)))) * w + Math.min(w - 1, Math.floor(w * (Math.floor(i / 5) + 0.5) / 8))), bg = [d[k], d[k + 1], d[k + 2]], fg = [0, 1, 2].map(j => t.c[j] * t.c[3] + bg[j] * (1 - t.c[3])), A = lum(bg), B = lum(fg); seen.push((Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05)); }
      low = Math.min(low, seen.sort((a, b) => a - b)[4]); } // a line or a dot under one letter does not count
    if (low < t.min - 0.02) out.push(t.n + ' ' + low.toFixed(2)); }
  return out; };
/* the log cards: no text over another one, nothing cut off */
const cards = () => { const bad = []; [...document.querySelectorAll('#catchList .citem')].slice(0, 12).forEach((c, i) => { const ps = [...c.querySelectorAll('.t1,.t2,.csize,.spec,.t3')].map(e => { const g = document.createRange(); g.selectNodeContents(e); return { k: e.className.split(' ')[0] || e.tagName, r: g.getBoundingClientRect() }; }).filter(x => x.r.width > 1);
    const b = c.getBoundingClientRect(); ps.forEach((x, a) => { if (x.r.right > b.right + 1 || x.r.left < b.left - 1) bad.push(i + '. kártya: ' + x.k + ' kilóg'); ps.slice(a + 1).forEach(y => { const w = Math.min(x.r.right, y.r.right) - Math.max(x.r.left, y.r.left), h = Math.min(x.r.bottom, y.r.bottom) - Math.max(x.r.top, y.r.top);
      if (w > 1 && h > 3 && !(x.k === 'spec' && y.k === 'spec' && h < 5)) bad.push(i + '. kártya: ' + x.k + ' és ' + y.k); }); }); }); return bad; };

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); // PW_CHROMIUM: a preinstalled Chromium instead of the pinned one
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const errs = [];
  const open = async ({ w, h = w < 350 ? 640 : 844, font = 100, mode = 'light', season }) => { const c = await b.newContext({ reducedMotion: 'reduce', viewport: { width: w, height: h }, hasTouch: true, isMobile: true }); c.setDefaultTimeout(8000); const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.route('https://**/*', weather); await p.addInitScript(bridge);
    await p.addInitScript(([d, ls]) => { if (sessionStorage.k) return; sessionStorage.k = 1; localStorage.setItem('fogasnaplo.v1', d); for (const k in ls) localStorage.setItem(k, ls[k]); },
      [JSON.stringify(LOG), { 'fogasnaplo.welcome': '1', 'fogasnaplo.papirok': PAPERS, 'fogasnaplo.theme': mode, 'fogasnaplo.todayOpen': '1', 'fogasnaplo.naplotipus': JSON.stringify({ [new Date().getFullYear()]: mode === 'dark' || w === 320 || w === 390 && !season ? 'e' : 'papir' }), ...(font !== 100 ? { 'fogasnaplo.betumeret': String(font) } : {}), ...(season ? { 'fogasnaplo.season': season } : {}) }]);
    await p.goto(`http://127.0.0.1:${PORT}/index.html`); await p.waitForSelector('#today .sun-arc'); return p; };
  // every page of the app, the parts of the statistics, the quick sheet, a catch and its editor
  const walk = async (p, tag, see) => {
    const at = async n => { if (OUT) await p.screenshot({ path: path.join(OUT, tag.replace(/\W+/g, '-') + '-' + n.replace(/\W+/g, '-') + '.png'), fullPage: !/lap|fogás|szerk/.test(n) }); await see(n); };
    for (const t of ['home', 'list', 'stats', 'map', 'more']) { await p.evaluate(t => window.__fnGo(t), t); await p.waitForTimeout(t === 'map' ? 400 : 150);
      if (t === 'more') { await p.locator('#paperBox .paper button').first().click(); await p.locator('#paperUntil').fill(''); await p.locator('#paperBox .paper-form .btn-main').click(); }
      if (t !== 'stats') { await at(t); continue; }
      for (const k of ['all', 'pat', 'game']) { await p.locator(`#statParts button[data-part="${k}"]`).click(); await p.waitForTimeout(100); await at('stats-' + k); if (k === 'all') { await p.locator('#offSec summary').click(); await at('stats-all-nyitva'); } } }
    await p.evaluate(() => window.__fnGo('home')); await p.locator('#fab').click(); await p.waitForTimeout(150); await at('gyors lap');
    await p.evaluate(() => window.__fnBack()); await p.evaluate(() => window.__fnGo('list')); await p.locator('.citem').nth(1).click(); await p.waitForTimeout(200); await at('fogás');
    await p.locator('#sheet button', { hasText: 'Szerkesztés' }).first().click(); await p.waitForTimeout(200); await at('szerkesztő');
    await p.evaluate(() => { __fnBack(); __fnBack(); __fnQuick({ sp: 's1', trusted: true }); }); await p.waitForTimeout(200); await at('friss szerkesztő'); await p.locator('#sheet .ed-more summary').click(); await at('friss szerkesztő nyitva');
    await p.evaluate(() => { __fnBack(); __fnBack(); __fnGo('list'); }); await p.locator('#addBulk').click(); await p.evaluate(g => { __fnPhoto({ src: g, thumb: g, taken: '2023:06:12 05:14:00', more: true }); __fnPhoto({ src: g, thumb: g, taken: '2023:06:12 05:17:00', more: true }); __fnPhoto({ src: g, thumb: g }); }, PIC);
    const tap = async t => { await p.locator('#bulk button', { hasText: t }).first().click(); await p.waitForTimeout(60); }; await tap('Balin'); await at('régi fotó lap'); await tap('Ugyanaz a hal'); await tap('Balin'); await at('régi fotó nap nélkül lap');
    await p.locator('#bulkDay').fill('2022-05-07'); await tap('Balin'); await at('régi fotó összesítő lap'); await p.evaluate(() => { __fnBack(); }); await at('régi fotó eldobás lap'); await tap('Eldobom');
  };
  const MAX = +process.env.LIST || 6, list = a => a.length ? ' (' + a.slice(0, MAX).join(' | ') + (a.length > MAX ? ' | +' + (a.length - MAX) : '') + ')' : '';
  const eye = await (await b.newContext()).newPage(); // looks at the pictures
  const BARE = '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important}.fab{visibility:hidden!important}.swipe{content-visibility:visible!important}.tabbar{position:static!important}';
  const contrast = async (p, whole) => { const st = await p.addStyleTag({ content: '.swipe{content-visibility:visible!important}.tabbar{position:static!important}*{transition:none!important}' }), texts = await p.evaluate(letters), bare = await p.addStyleTag({ content: BARE });
    const png = await p.screenshot({ fullPage: whole }); for (const e of [bare, st]) await e.evaluate(x => x.remove()); return eye.evaluate(pale, [png.toString('base64'), texts]); };
  const pool = async (jobs, n = 3) => { const q = jobs.slice(); await Promise.all(Array.from({ length: n }, async () => { let j; while ((j = q.shift())) await j(); })); };

  // the eight looks: 4 seasons, light and dark
  await pool(['tavasz', 'nyar', 'osz', 'tel'].flatMap(season => ['light', 'dark'].map(mode => async () => {
    const p = await open({ w: 390, season, mode }), tag = season + ' ' + (mode === 'light' ? 'világos' : 'sötét'), frame = [], low = [];
    await walk(p, tag, async n => { const r = await p.evaluate(scan, ['frame']); frame.push(...r.frame.map(x => n + ': ' + x)); low.push(...(await contrast(p, !/lap|fogás|szerk/.test(n))).map(x => n + ': ' + x)); });
    ok(!frame.length, tag + ': minden gomb és mező kerete egyenletes' + list(frame)); ok(!low.length, tag + ': minden szöveg olvasható (kontraszt legalább 4,5, nagy betűnél 3)' + list([...new Set(low)]));
    await p.context().close();
  })));

  // the sizes: small phones, big letters
  await pool([[320, 100], [320, 125], [360, 100], [390, 112], [412, 125]].map(([w, font]) => async () => {
    const p = await open({ w, font }), tag = w + ' px, ' + font + '% betű', small = [], tiny = [], tall = [], over = []; let n = 0;
    await walk(p, tag, async at => { const r = await p.evaluate(scan, ['touch', 'letters', 'holes']); n += r.n; if (r.over > 1) over.push(at + ' +' + r.over); small.push(...r.small.map(x => at + ': ' + x)); tiny.push(...r.tiny.map(x => at + ': ' + x)); tall.push(...r.tall.map(x => at + ': ' + x)); });
    ok(!over.length, tag + ': egyik oldal sem lóg ki oldalra' + list(over));
    ok(n > 250 && !small.length, tag + ': mind a ' + n + ' gomb és mező érintési területe legalább 44 px' + list(small));
    ok(!tiny.length, tag + ': nincs 12 px-nél kisebb betű' + list(tiny)); ok(!tall.length, tag + ': nincs üres hely a dobozokban' + list(tall));
    await p.evaluate(() => { window.__fnBack(); window.__fnBack(); window.__fnGo('list'); }); await p.waitForTimeout(150);
    const bad = await p.evaluate(cards); ok(!bad.length, tag + ': a fogáskártyán semmi nem takar mást' + list([...new Set(bad)]));
    // the + button: smaller while the list runs down, whole again on the way up, and nothing stays under it at the end of a page
    const fab = () => p.evaluate(() => document.getElementById('fab').getBoundingClientRect().width), W0 = await fab(), roll = y => p.evaluate(y => window.scrollBy(0, y), y);
    await roll(200); await p.waitForTimeout(60); await roll(200); await p.waitForTimeout(350); const W1 = await fab(); await roll(-200); await p.waitForTimeout(350); const W2 = await fab();
    ok(W1 < W0 * 0.9 && W1 >= 44 && Math.abs(W2 - W0) < 1, tag + ': a + gomb lefelé görgetve kisebb, felfelé újra nagy (' + [W0, W1, W2].map(Math.round).join(' → ') + ' px)');
    const under = []; for (const t of ['home', 'list', 'stats', 'map', 'more']) { await p.evaluate(t => window.__fnGo(t), t); await p.waitForTimeout(120); for (let y = -1, k = 0; k < 20; k++) { const now = await p.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return window.scrollY; }); if (now === y) break; y = now; await p.waitForTimeout(80); } // rows get their real height as they come up
      await p.waitForTimeout(200);
      under.push(...await p.evaluate(t => { const f = document.getElementById('fab').getBoundingClientRect(); return [...document.querySelectorAll('#tab-' + t + ' button,#tab-' + t + ' a[href],#tab-' + t + ' input,#tab-' + t + ' select,#tab-' + t + ' summary')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom; }).map(e => t + ': ' + (e.id || e.textContent.trim().slice(0, 20))); }, t)); }
    ok(!under.length, tag + ': az oldalak végén semmi nem marad a + gomb alatt' + list(under));
    await p.context().close();
  }));

  // every id is there once (a doubled one hid the „Halfajonként” part until December 2026)
  { const p = await open({ w: 390 }); const twice = await p.evaluate(() => { const n = {}; document.querySelectorAll('[id]').forEach(e => n[e.id] = (n[e.id] || 0) + 1); return Object.keys(n).filter(k => n[k] > 1); }); ok(!twice.length, 'minden azonosító egyszer szerepel az oldalban' + list(twice)); await p.context().close(); }
  ok(!errs.length, 'nincs hiba az oldalon' + list(errs)); await b.close();
  console.log(fails ? `\n${fails} hiba` : '\nMinden rendben'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
