// A day by the water: "Még egy ugyanilyen", lost lures and the shopping list, blank days, similar days in the log, the measured water temperature,
// the date of an old photo.  Run: cd tests && node horgasznap.test.js
process.env.TZ = 'Europe/Budapest'; // sunrise and sunset are compared with the clock of the river
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(__dirname, '../app/src/main/assets'), PORT = 17871;
const T = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
require('http').createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(PORT, '127.0.0.1').unref();
let fails = 0; const ok = (c, m, got) => { console.log((c ? 'OK   ' : 'FAIL ') + m + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); if (!c) fails++; };

// a made-up log and made-up weather, always on the same made-up day; nothing leaves the machine
const NOW = new Date(2026, 11, 10, 16, 10), DAY = 864e5, p2 = x => String(x).padStart(2, '0');
const day = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()), ago = (k, h = 0, m = 0) => new Date(2026, 11, 10 - k, h, m);
const COLD = [3, 8, 20], CHILLY = [6]; // these many days ago: a freezing storm (two things differ), only freezing (one differs)
const hour = (d, h) => { const k = Math.round((new Date(2026, 11, 10, 12) - new Date(d + 'T12:00')) / DAY), cold = COLD.includes(k);
  return { temperature_2m: cold || CHILLY.includes(k) ? -9 : 4, pressure_msl: 1015, wind_speed_10m: cold ? 40 : 10, wind_direction_10m: 200, wind_gusts_10m: cold ? 60 : 18, cloud_cover: 60, weather_code: 3, precipitation: 0, precipitation_probability: 5 }; };
const weather = r => { const u = new URL(r.request().url()), g = k => u.searchParams.get(k);
  const days = []; if (g('start_date')) { for (let d = new Date(g('start_date') + 'T12:00'); day(d) <= g('end_date'); d.setDate(d.getDate() + 1)) days.push(day(d)); }
  else for (let i = -(+g('past_days') || 0); i < (+g('forecast_days') || 7); i++) days.push(day(ago(-i, 12)));
  if (u.host.startsWith('flood')) return r.fulfill({ json: Array((g('latitude') || '').split(',').length).fill({ daily: { time: days, river_discharge: days.map(() => 800) } }) });
  if (!/open-meteo/.test(u.host)) return r.abort();
  const H = { time: days.flatMap(d => Array.from({ length: 24 }, (_, h) => d + 'T' + p2(h) + ':00')) }, D = { time: days };
  Object.keys(hour(days[0], 0)).forEach(k => { H[k] = H.time.map(t => hour(t.slice(0, 10), +t.slice(11, 13))[k]); });
  for (const [k, v] of Object.entries({ weather_code: 3, temperature_2m_max: 7, temperature_2m_min: 1, precipitation_sum: 0, precipitation_probability_max: 5, wind_speed_10m_max: 14, wind_gusts_10m_max: 25, wind_direction_10m_dominant: 200 })) D[k] = days.map(() => v);
  D.sunrise = days.map(d => d + 'T07:20'); D.sunset = days.map(d => d + 'T15:55');
  const one = { hourly: H, daily: D }, n = (g('latitude') || '').split(',').length; return r.fulfill({ json: n > 1 ? Array(n).fill(one) : one }); };
const SP = [['s0', 'Süllő'], ['s1', 'Balin'], ['s2', 'Csuka']].map(([id, name]) => ({ id, name }));
const LURES = [['l1', 'VIB 20 g', 'vib', 'ezust'], ['l2', 'Shad 10', 'gumi', 'zold', 10], ['l3', 'Spintail kék', 'spintail', 'kek'], ['l4', 'Wobbler 11', 'wobbler', 'sotet', 11]].map(([id, name, type, color, size]) => ({ id, name, type, color, ...(size ? { size } : {}) }));
const TAPE = { name: 'Tisza, Tápé', lat: 46.25, lng: 20.15 }, MAROS = { name: 'Maros-torok', lat: 46.26, lng: 20.19 };
const put = (k, h, sp, lure, place, x) => { const at = ago(k, h, 10); return { id: 'c' + k + '_' + h, sp, at: at.toISOString(), y: at.getFullYear(), t: true, lure, place: { ...place }, ...x }; };
// 11 like today (4 °C, 10 km/h, flat pressure, flat river), one of them only colder; 3 in a storm; one in October 70 days ago
const CATCHES = [put(1, 16, 's0', 'VIB 20 g', TAPE, { l: 52, w: 1.4, kept: true, note: 'alkonyatkor' }), put(2, 16, 's0', 'VIB 20 g', TAPE), put(5, 7, 's1', 'Shad 10', MAROS), put(6, 16, 's0', 'VIB 20 g', TAPE), put(9, 16, 's0', 'VIB 20 g', TAPE),
  put(9, 15, 's0', 'VIB 20 g', TAPE), put(10, 12, 's0', 'Shad 10', MAROS), put(12, 16, 's1', 'Spintail kék', TAPE), put(15, 16, 's0', 'VIB 20 g', TAPE), put(25, 16, 's0', 'VIB 20 g', MAROS), put(40, 16, 's0', 'Shad 10', TAPE),
  put(3, 16, 's1', 'Spintail kék', TAPE), put(8, 16, 's0', 'VIB 20 g', TAPE), put(20, 16, 's2', 'Wobbler 11', MAROS), put(70, 16, 's2', 'Wobbler 11', TAPE)];
const none = (k, place) => ({ id: 'n' + k, none: true, start: ago(k).toISOString(), end: ago(k, 23, 59).toISOString(), ...(place ? { place: { ...place } } : {}) });
const log = x => ({ rev: 1, species: SP, catches: CATCHES, lures: LURES, ...x });

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), errs = [];
  // asks again until it is so (the page's own clock is a made-up one, waitForFunction would wait for its frames)
  const until = async (p, f, x) => { for (let i = 0; i < 60; i++) { if (await p.evaluate(f, x)) return true; await p.waitForTimeout(100); } return false; };
  const open = async (data, { ls = {}, online = true, w = 390, h = 844 } = {}) => {
    const c = await b.newContext({ reducedMotion: 'reduce', viewport: { width: w, height: h }, timezoneId: 'Europe/Budapest' }); c.setDefaultTimeout(5000);
    const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); await p.clock.install({ time: NOW });
    await p.route('https://**/*', r => online ? weather(r) : r.abort());
    await p.addInitScript(([d, ls]) => {
      window.FogasnaploAndroid = { saveThumb: () => '', readThumb: () => '', readPhoto: () => '', deletePhoto() {}, cleanup() {}, pickPhoto() {}, getLocation() { setTimeout(() => window.__fnLocation({ lat: 46.2501, lng: 20.1502, acc: 8 }), 20); } };
      if (sessionStorage.k) return; sessionStorage.k = 1; localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', d); for (const k in ls) localStorage.setItem(k, ls[k]); }, [JSON.stringify(data), ls]);
    await p.goto('http://127.0.0.1:' + PORT + '/index.html'); await p.waitForTimeout(700);
    return Object.assign(p, { log: () => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1'))), tab: async t => { await p.evaluate(t => __fnGo(t), t); await p.waitForTimeout(120); },
      toast: () => p.evaluate(() => { const x = document.getElementById('toast'); return x.hidden ? null : [x.firstChild.textContent, ...[...x.querySelectorAll('button')].map(b => b.textContent)].join(' | '); }),
      act: () => p.click('#toast button'),
      // every catch and blank day has got its weather and river (the app asks for them one after the other at the start)
      settled: async () => { await until(p, () => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')); return d.catches.concat((d.trips || []).filter(t => t.none)).every(x => x.wx && x.water); }); await p.tab('list'); await p.tab('home'); }, last: async () => (await p.log()).catches.slice(-1)[0], xp: () => p.evaluate(() => (JSON.parse(localStorage.getItem('fogasnaplo.kihivasok')) || {}).xp),
      txt: s => p.evaluate(s => { const x = document.querySelector(s); return x && x.textContent; }, s), over: () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth), close: () => c.close() });
  };

  // ---------- "Még egy ugyanilyen"
  let p = await open(log());
  const N = CATCHES.length;
  await p.click('#fab'); await p.waitForTimeout(100);
  ok(await p.locator('.again-btn').count() === 0, 'még egy: a tegnapi fogásból a gyors lapon nincs (a hely már csak találgatás volna)');
  await p.locator('#quick .pill, #quick .chip', { hasText: /Shad 10$/ }).first().click(); await p.locator('#quick button', { hasText: /^Süllő$/ }).first().click(); await p.waitForTimeout(150);
  await p.click('#sheet .sheet-actions .btn-ghost'); await p.waitForTimeout(100);
  ok(await p.toast() === 'Süllő rögzítve | Még egy ugyanilyen', 'még egy: a „Kihagyás” után a sáv felajánlja', await p.toast());
  ok(await p.evaluate(() => { const r = document.getElementById('fab').getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h.closest('#fab'); }), 'még egy: a sáv nem takarja el a ＋ gombot, jöhet egy másik hal is');
  await p.waitForTimeout(1300); ok(/Még egy ugyanilyen$/.test(await p.toast()), 'még egy: a pontokról szóló üzenet mellett is ott a gomb', await p.toast());
  const first = await p.last(); await p.act(); await p.waitForTimeout(100); let c = await p.last();
  ok((await p.log()).catches.length === N + 2 && c.id !== first.id && c.sp === 's0' && c.lure === 'Shad 10' && c.t === true && Math.abs(new Date(c.at) - new Date(first.at)) < 6e4 && JSON.stringify(c.gps) === JSON.stringify(first.gps) && c.gps.lat === 46.2501,
    'még egy: új fogás ugyanazzal a hallal, csalival és hellyel, a mostani idővel', c);
  await p.waitForTimeout(500); await p.act(); await p.waitForTimeout(80);
  ok((await p.log()).catches.length === N + 1 && await p.toast() === 'Visszavonva', 'még egy: visszavonható', await p.toast());
  await p.waitForTimeout(1300); ok(await p.toast() === 'Visszavonva' || await p.toast() === null, 'még egy: a visszavont fogás pontjait már nem jelenti be', await p.toast());
  await p.click('#fab'); await p.waitForTimeout(100);
  ok(/Süllő/.test(await p.txt('.again-btn')) && /Shad 10/.test(await p.txt('.again-btn')), 'még egy: a gyors lap tetején is ott van, hallal és csalival', await p.txt('.again-btn'));
  // the message appears under the finger: the second tap of a double tap must not take the new catch back
  await p.evaluate(() => { document.querySelector('.again-btn').click(); document.querySelector('#toast button').click(); }); await p.waitForTimeout(80);
  ok((await p.log()).catches.length === N + 2, 'még egy: a dupla koppintás második fele nem vonja vissza', (await p.log()).catches.length - N);
  // each fish has its own size, photo, note and fate
  await p.evaluate(() => __fnQuick({ sp: 's1', trusted: true })); await p.waitForTimeout(120);
  await p.fill('#edL', '61'); await p.locator('#edW').pressSequentially('2,4'); await p.locator('#sheet .chip', { hasText: 'Visszaengedtem' }).click(); await p.click('#sheet .ed-more summary'); await p.fill('#edNote', 'nagy rablás');
  await p.evaluate(() => __fnPhoto({ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', thumb: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }));
  await p.locator('#sheet .sheet-actions .btn-main').click(); await p.waitForTimeout(100);
  ok(/Még egy ugyanilyen$/.test(await p.toast()), 'még egy: mentés után is', await p.toast()); await p.act(); await p.waitForTimeout(80); c = await p.last();
  ok((await p.log()).catches.slice(-2)[0].w === 2.4, 'súly: a „2,4” 2,4 kg marad (angol nyelvű rendszeren a számmező eldobta a vesszőt)', (await p.log()).catches.slice(-2)[0].w);
  ok(c.sp === 's1' && !('l' in c) && !('w' in c) && !('kept' in c) && !('note' in c) && !c.photo && !c.media, 'még egy: a méret, a fotó, a megjegyzés és a hal sorsa nem másolódik', c);
  await p.tab('list'); await p.locator('.citem').first().click(); await p.waitForTimeout(100); ok(await p.locator('#again').count() === 1, 'még egy: a mai fogás kártyáján is');
  await p.evaluate(() => __fnBack()); await p.waitForTimeout(80);
  await p.locator('.citem', { hasText: '52 cm' }).click(); await p.waitForTimeout(100); ok(await p.locator('#again').count() === 0, 'még egy: a tegnapi fogás kártyáján nincs');
  await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await p.fill('#edNote', 'új'); await p.locator('#sheet .sheet-actions .btn-main').click(); await p.waitForTimeout(80);
  ok(!/Még egy/.test(await p.toast() || ''), 'még egy: régi fogás szerkesztése után nem ajánlja', await p.toast());
  await p.evaluate(() => { __fnBack(); __fnQuick({ sp: 's0', trusted: true }); }); await p.waitForTimeout(120); await p.click('#sheet .sheet-actions .btn-ghost'); await p.waitForTimeout(60);
  const bar = await p.toast(); await p.tab('list'); await p.locator('.citem').first().click(); await p.waitForTimeout(60);
  ok(/Még egy ugyanilyen$/.test(bar) && await p.toast() === null, 'még egy: ha megnyitod a fogás kártyáját, a sáv eltűnik: a kártyán is ott a gomb', [bar, await p.toast()]); await p.close();

  // ---------- the message bar while a sheet is open: at the top of the screen, so that every button of the sheet can be pressed
  for (const [w, h] of [[320, 568], [390, 844]]) {
    p = await open(log(), { w, h });
    const under = () => p.evaluate(() => { const t = document.getElementById('toast'), a = t.getBoundingClientRect(); return t.hidden ? 'nincs üzenet' : [...document.querySelectorAll('.overlay:not([hidden]) .sheet *')].filter(x => x.matches('button,input,select,textarea') && x.offsetParent)
      .filter(x => { const r = x.getBoundingClientRect(), l = Math.max(r.left, a.left), q = Math.min(r.right, a.right), u = Math.max(r.top, a.top), v = Math.min(r.bottom, a.bottom); return q - l > 2 && v - u > 2 && document.elementFromPoint((l + q) / 2, (u + v) / 2).closest('#toast'); }).map(x => x.textContent.trim() || x.id).join(', '); });
    await p.evaluate(() => __fnQuick({ sp: 's1', trusted: true })); await until(p, () => !document.getElementById('toast').hidden); let u = await under();
    ok(u === '', `üzenetsáv (${w} px): a gyors fogás pontjairól szóló üzenet a szerkesztő egyik gombját sem takarja`, u);
    await p.evaluate(() => __fnBack()); await p.tab('list'); await p.locator('.citem', { hasText: '52 cm' }).click(); await p.locator('#sheet .btn-main', { hasText: 'Szerkesztés' }).click(); await p.locator('#sheet .danger-link').click(); await p.locator('#sheet .confirm .yes').click(); await p.waitForTimeout(80);
    const n = (await p.log()).catches.length; await p.locator('.citem').first().click(); await p.waitForTimeout(150); u = await under();
    ok(await p.locator('#again').isVisible() && /Visszavonás$/.test(await p.toast()) && u === '', `üzenetsáv (${w} px): törlés után a következő fogás kártyáján minden gomb szabad`, [await p.toast(), u]);
    await p.act(); await p.waitForTimeout(80); ok((await p.log()).catches.length === n + 1 && await p.locator('#again').isVisible(), `üzenetsáv (${w} px): a „Visszavonás” a nyitott kártya fölül is visszahozza a törölt fogást`); await p.close();
  }

  // ---------- a lure is gone
  p = await open(log()); const plan = async () => { await p.tab('home'); return p.txt('#plan'); };
  ok((await plan()).includes('VIB 20 g'), 'elfogyott: a csali előtte az ajánlóban van');
  await p.tab('more'); await p.locator('#lureBoxSec .myrow', { hasText: 'VIB 20 g' }).locator('button').first().click(); await p.waitForTimeout(80);
  const nameBtn = p.locator('#lureBoxSec button', { hasText: /VIB 20 g/ }); if (await p.locator('.lure-gone').count() === 0) await nameBtn.first().click();
  await p.click('.lure-gone'); await p.waitForTimeout(100);
  ok((await p.log()).lures.find(l => l.id === 'l1').out === true && /Visszavonás$/.test(await p.toast()), 'elfogyott: a csali megmarad, jelölve, visszavonható', await p.toast());
  ok(/Beszerzendő \(1\)/.test(await p.txt('#lureBuy')) && (await p.txt('#lureBuy')).includes('VIB 20 g'), 'elfogyott: rákerül a „Beszerzendő” listára', await p.txt('#lureBuy'));
  ok((await p.log()).catches.filter(c => c.lure === 'VIB 20 g').length === CATCHES.filter(c => c.lure === 'VIB 20 g').length, 'elfogyott: a régi fogások csalija marad');
  const without = await plan(); ok(!without.includes('VIB 20 g') && !(await p.txt('#mire')).includes('VIB 20 g') && !(await p.txt('#dayTop')).replace(/Hasonló napok.*/s, '').includes('VIB 20 g'), 'elfogyott: egyik ajánló sem kínálja');
  await p.click('#fab'); await p.waitForTimeout(100); ok(!(await p.txt('#quick')).includes('VIB 20 g'), 'elfogyott: a gyors lapon sincs'); await p.evaluate(() => __fnBack());
  await p.tab('list'); await p.click('#addLater'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => [...document.querySelectorAll('#sheet .chips .chip')].map(x => x.textContent))).includes('VIB 20 g'), 'elfogyott: utólagos fogáshoz még kiválasztható'); await p.evaluate(() => __fnBack());
  await p.tab('more'); await p.locator('#lureBuy button', { hasText: 'Megvettem' }).click(); await p.waitForTimeout(100);
  ok((await p.log()).lures.find(l => l.id === 'l1').out === false && await p.evaluate(() => document.getElementById('lureBuy').hidden), 'elfogyott: a „Megvettem” után eltűnik a listáról');
  ok((await plan()).includes('VIB 20 g'), 'elfogyott: megvéve újra az ajánlóban van'); await p.close();
  // a merge: the mark of a new lure comes along, a lure that is here stays as it is
  p = await open(log());
  const ask = async d => { await p.tab('more'); await p.setInputFiles('#importFile', { name: 'm.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'fogasnaplo', version: 2, ...d })) }); await p.waitForTimeout(150); return p.txt('#importAsk'); };
  const asked = await ask({ species: SP, catches: [], lures: [{ ...LURES[0], out: true }, { id: 'x9', name: 'Popper 7', type: 'popper', out: true }], trips: [none(4, TAPE), { ...none(4, MAROS), id: 'n4b' }, { id: 't1', start: ago(60, 8).toISOString(), end: ago(60, 12).toISOString() }] });
  ok(/1 új csali/.test(asked) && /2 üres nap/.test(asked) && /1 horgászat/.test(asked), 'visszatöltés: az üres napot és a horgászatot külön írja', asked);
  await p.locator('#importAsk .btn-main').click(); await p.waitForTimeout(150); let L = await p.log();
  ok(L.lures.find(l => l.id === 'x9').out === true && !L.lures.find(l => l.id === 'l1').out, 'visszatöltés: az új csali „Elfogyott” jelölése átjön, a meglévő csali nem változik');
  await p.tab('list'); ok(L.trips.filter(t => t.none).length === 2 && await p.locator('.citem.blank').count() === 1, 'visszatöltés: két telefon ugyanarra a napra írt üres napja egynek számít', L.trips);
  await p.locator('.citem.blank .xbtn').click(); await p.waitForTimeout(80); ok(await p.locator('.citem.blank').count() === 0 && !(await p.log()).trips.some(t => t.none), 'visszatöltés: és együtt törlődik');
  await p.act(); await p.waitForTimeout(80); ok(await p.locator('.citem.blank').count() === 1 && (await p.log()).trips.filter(t => t.none).length === 2, 'üres nap: a törlés visszavonható'); await p.close();

  // ---------- a blank day
  p = await open(log()); await p.tab('list'); await p.waitForTimeout(400); const xp0 = await p.xp();
  const pick = d => p.evaluate(v => { const i = document.getElementById('blankDay'); i.value = v; i.dispatchEvent(new Event('change')); }, day(d));
  await p.click('#addBlank'); await p.waitForTimeout(80); ok(await p.inputValue('#blankDay') === day(NOW) && await p.locator('#quick .pill[aria-pressed=true]').count() === 0, 'üres nap: a mai nap áll be, hely nincs előre kiválasztva');
  await pick(ago(2)); await p.click('#quick .btn-main'); ok(await p.txt('#blankErr') === 'Ezen a napon van fogásod, ez nem üres nap.' && !(await p.log()).trips, 'üres nap: fogásos napra nem menthető, és megmondja, miért', await p.txt('#blankErr'));
  await pick(ago(-1)); await p.click('#quick .btn-main'); ok(/mait vagy egy korábbit/.test(await p.txt('#blankErr')), 'üres nap: a jövőre sem');
  await pick(ago(4)); await p.locator('#quick .pill', { hasText: TAPE.name }).click(); await p.click('#quick .btn-main'); await p.waitForTimeout(500);
  let t = ((await p.log()).trips || [])[0] || {};
  ok(t.none === true && day(new Date(t.start)) === day(ago(4)) && t.place.name === TAPE.name && /^Üres nap felvéve: dec\. 6\. \| Visszavonás$/.test(await p.toast()), 'üres nap: elmentve, a nap és a hely megvan', [t, await p.toast()]);
  ok(t.wx && t.wx.temp === 4 && t.wx.noon === true && t.water && t.water.k === 'flat', 'üres nap: az akkori időjárást és vízhozamot is megkapja', [t.wx, t.water]);
  ok(await p.locator('.citem.blank').count() === 1 && await p.evaluate(() => { const a = [...document.querySelectorAll('.citem')], i = a.findIndex(x => x.classList.contains('blank')); return i > 0 && i < a.length - 1; }), 'üres nap: a listában a helyén, a fogások között van');
  // the list redraws itself often: the blank day stays in its place, and only it is drawn again
  const rows = () => p.evaluate(() => [...document.querySelector('#catchList').children].map(x => x.matches('.blank') ? 'üres' : x.matches('.month') ? x.textContent : x.matches('.empty-card') ? 'kártya' : x.querySelector('.t2').textContent));
  await p.settled(); await p.tab('list'); const r1 = await rows(); await p.evaluate(() => { window.__row = document.querySelectorAll('#catchList .swipe')[8]; }); await p.tab('list'); const r2 = await rows();
  ok(r1.includes('üres') && r1.join() === r2.join() && await p.evaluate(() => window.__row === document.querySelectorAll('#catchList .swipe')[8]), 'üres nap: újrarajzolás után is a helyén van, a fogások sorai nem cserélődnek', [r1, r2]);
  await p.click('#addBlank'); await p.waitForTimeout(80); await pick(ago(4)); await p.click('#quick .btn-main'); ok(await p.txt('#blankErr') === 'Ezt a napot már felvetted.', 'üres nap: egy nap csak egyszer'); await p.evaluate(() => __fnBack()); await p.waitForTimeout(80);
  ok(await p.evaluate(() => document.getElementById('quickWrap').hidden), 'üres nap: a Vissza gomb bezárja a lapot');
  await p.fill('#catchSearch', 'VIB'); ok(await until(p, () => document.querySelectorAll('.citem').length > 0 && !document.querySelector('.citem.blank')), 'üres nap: keresésnél nem zavar'); await p.fill('#catchSearch', '');
  await p.waitForTimeout(1200); ok(await p.xp() === xp0, 'üres nap: nem ad pontot', [xp0, await p.xp()]);
  const days = new Set(CATCHES.map(c => c.at.slice(0, 10))).size; // all of them at daytime: the UTC day is the local one
  await p.tab('stats'); ok((await p.txt('.yc-facts')).includes('Horgásznapok' + (days + 1) + ' nap, ' + days + ' fogásos') || (await p.txt('.yc-facts')).includes((days + 1) + ' nap, ' + days + ' fogásos'), 'üres nap: az év kártyáján horgásznap', await p.txt('.yc-facts'));
  // a catch written in later for the same day: it was not blank after all
  await p.evaluate(at => { const d = JSON.parse(localStorage.getItem('fogasnaplo.v1')); d.rev++; d.catches.push({ id: 'z', sp: 's0', at, y: 2026, t: true }); localStorage.setItem('fogasnaplo.v1', JSON.stringify(d)); }, ago(4, 9).toISOString());
  await p.reload(); await p.waitForTimeout(500); await p.tab('list'); ok(await p.locator('.citem.blank').count() === 0, 'üres nap: ha kiderül, hogy volt fogás, már nem üres'); await p.close();
  // no catch yet this year, but a blank day: the message first, the day under it, after a redraw, too
  p = await open(log({ catches: [], trips: [none(4, TAPE)] })); await p.tab('list'); const e1 = await rows(); await p.tab('list'); const e2 = await rows();
  ok(e1.join() === 'kártya,2026. december,üres' && e2.join() === e1.join(), 'üres nap: fogás nélküli évben az üzenet alatt látszik', [e1, e2]); await p.close();
  // where and when it goes well: only with blank days
  p = await open(log({ trips: [none(4, TAPE), none(7, TAPE), none(11, MAROS)] })); await p.settled(); await p.tab('stats'); await p.click('[data-part=pat]'); await p.waitForTimeout(80);
  const good = await p.evaluate(() => document.querySelector('#patStats .pat').innerText.replace(/\s*\n\s*/g, ' '));
  const at = n => new Set(CATCHES.filter(c => c.place.name === n).map(c => c.at.slice(0, 10))).size;
  ok(good.includes(`Mikor jársz jól? · ${days + 3} horgásznapból ${days} fogásos`) && good.includes(`${at(TAPE.name)}/${at(TAPE.name) + 2} ${TAPE.name}`) && good.includes(`${at(MAROS.name)}/${at(MAROS.name) + 1} ${MAROS.name}`), 'mikor jársz jól: helyenként, a horgásznapokból hány volt fogásos', good);
  await p.tab('map'); await p.waitForTimeout(100); ok((await p.txt('#spots')).includes(`${at(TAPE.name) + 2} horgásznapból ${at(TAPE.name)} fogásos`), 'helyeim: a kártyán is ott van', (await p.txt('#spots')).slice(0, 200)); await p.close();

  // ---------- similar days
  p = await open(log({ trips: [none(4, TAPE), none(3)] })); await p.settled();
  let s = await p.txt('#dayTop .similar'); // the blank day 3 days ago was in the storm and has a catch, too: it does not count
  ok(s === 'Hasonló napok a naplódban: 11 ilyen napból 10 volt fogásos, 11 hal: 9 süllő, 2 balin. Legtöbbször alkonyatkor, ezzel: VIB 20 g.', 'hasonló napok: pontosan megszámolva (a viharos és az őszi nap nem számít, az egy eltérés igen)', s);
  const why = await p.evaluate(() => { const l = [...document.querySelectorAll('#dayTop details .flabel')].find(x => /Hasonló napok/.test(x.textContent)); return l && l.nextSibling.textContent; });
  ok(/évszak \(±6 hét\)/.test(why) && /Üres nap ilyen időben: 1/.test(why) && /sorrendjét és a pontokat ez nem változtatja/.test(why), 'hasonló napok: a „Miért ezt ajánlom?” megmondja, mit hasonlít össze', why);
  const shown = () => p.evaluate(() => [...document.querySelectorAll('#mire .best-item')].map(x => x.querySelector('.best-head').textContent)); const with11 = await shown(); await p.close();
  p = await open(log({ catches: CATCHES.slice(0, 9) })); await p.settled(); ok(await p.txt('#dayTop .similar') === null, 'hasonló napok: kevés adatból (9 fogás) nem mond semmit'); await p.close();
  p = await open(log(), { online: false }); await p.tab('list'); await p.tab('home'); ok(await p.txt('#dayTop .similar') === null, 'hasonló napok: előrejelzés nélkül nem jelenik meg'); await p.close();
  p = await open(log({ trips: [] })); await p.settled(); s = await p.txt('#dayTop .similar');
  ok(/^Hasonló napok a naplódban: 10 ilyen napon 11 hal/.test(s) && JSON.stringify(await shown()) === JSON.stringify(with11), 'hasonló napok: a halak sorrendje és szintje ettől nem változik', [s, with11]);
  await p.evaluate(() => document.querySelector('#dayTop details').open = true); ok((await p.txt('#dayTop details')).includes('Nélkülük ez csak azt mutatja, mikor fogtál'), 'hasonló napok: üres napok nélkül figyelmeztet, hogy ez mire nem válasz');

  // ---------- the measured water temperature
  const wt = () => p.txt('#mire .plan-water'), num = async () => +((await wt()).match(/kb\. ([\d,]+)/) || [])[1].replace(',', '.'); const est = await num();
  ok(/^Becsült vízhő/.test(await wt()), 'vízhő: mérés nélkül becslés', await wt());
  await p.click('#mire .wt-ask .linkbtn'); await p.fill('#wtIn', '88'); await p.click('#mire .wt-form .btn-main');
  ok(await p.txt('#wtErr') === '0 és 35 °C közötti számot írj be, például 4,5.' && await p.getAttribute('#wtIn', 'aria-invalid') === 'true' && await p.evaluate(() => localStorage.getItem('fogasnaplo.vizho')) === null, 'vízhő: lehetetlen értéket nem ment, és szövegben is megmondja');
  await p.fill('#wtIn', String(est + 3)); await p.evaluate(() => { document.activeElement.blur(); __fnGo('home'); }); ok(await p.inputValue('#wtIn') === String(est + 3), 'vízhő: a félig beírt mérést egy közben érkező adat (újrarajzolás) nem törli ki', await p.inputValue('#wtIn'));
  await p.click('#mire .wt-form .btn-main'); await p.waitForTimeout(100);
  ok(await num() === est + 3 && /a mérésed \(\d+(,5)? °C, ma\)/.test(await wt()) && /\(mért: /.test(await p.txt('#plan .plan-water')), 'vízhő: a mérés napján a mért érték számít, mindkét ajánlóban', [await wt(), await p.txt('#plan .plan-water')]);
  ok(/saját mérésedből/.test(await p.txt('#mire details.why-more')) && !/nem mért érték/.test(await p.txt('#mire')), 'vízhő: a magyarázat is mérést ír, nem becslést');
  await p.evaluate(() => { const j = JSON.parse(localStorage.getItem('fogasnaplo.vizho')); for (const k in j) j[k].at -= 5 * 864e5; localStorage.setItem('fogasnaplo.vizho', JSON.stringify(j)); }); await p.reload(); await p.waitForTimeout(500);
  ok(await num() === est + 1.5 && /5 napja/.test(await wt()), 'vízhő: 5 nap múlva a fele számít', [est, await wt()]);
  await p.evaluate(() => { const j = JSON.parse(localStorage.getItem('fogasnaplo.vizho')); for (const k in j) j[k].at -= 5.1 * 864e5; localStorage.setItem('fogasnaplo.vizho', JSON.stringify(j)); }); await p.reload(); await p.waitForTimeout(500);
  ok(await num() === est && /^Becsült vízhő/.test(await wt()), 'vízhő: 10 nap után újra a becslés', await wt());
  await p.click('#plan .wt-ask .linkbtn'); await p.locator('#wtIn').pressSequentially('4,5'); await p.click('#plan .wt-form .btn-main'); await p.waitForTimeout(80); ok(await num() === 4.5, 'vízhő: tizedesvesszővel is, a „Mivel horgássz?” alól is', await wt());
  await p.selectOption('#mire select', { label: 'Balaton' }); await p.waitForTimeout(300); ok(/^Becsült vízhő/.test(await wt()), 'vízhő: másik vízre nem vonatkozik', await wt());
  await p.selectOption('#mire select', { label: 'Tisza – Szeged' }); await p.waitForTimeout(300); await p.click('#mire .wt-ask .linkbtn'); await p.locator('#mire .wt-form .btn-ghost', { hasText: 'Mérés törlése' }).click(); await p.waitForTimeout(80);
  ok(await num() === est, 'vízhő: a mérés törölhető', await wt());
  await p.evaluate(() => localStorage.setItem('fogasnaplo.vizho', '["hibás"')); await p.reload(); await p.waitForTimeout(500); ok(await num() === est, 'vízhő: hibás tárolt érték → becslés');

  // ---------- the date of an old photo
  await p.tab('list'); await p.click('#addLater'); await p.waitForTimeout(100);
  const q = () => p.txt('#photoTime'), dt = () => p.evaluate(() => document.getElementById('edDate').value + ' ' + document.getElementById('edTime').value);
  const send = taken => p.evaluate(taken => { const g = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; __fnPhoto({ src: g + '#' + Math.random(), thumb: g, taken }); }, taken);
  for (const x of [undefined, '0000:00:00 00:00:00', '2024:13:40 10:00:00', '2099:01:01 10:00:00', 'ma']) await send(x);
  ok(await q() === null, 'régi fotó: dátum nélküli, hibás vagy jövőbeli dátumnál nem kérdez');
  await send('2024:06:12 05:20:33'); await send('2024:06:12 05:14:33'); const was = await dt();
  ok(/2024\. jún\. 12\. 05:14\. Ezt állítsam be\?/.test(await q()) && was.startsWith(day(NOW)), 'régi fotó: rákérdez a legkorábbi kép idejére, magától nem állítja át', [await q(), was]);
  await p.locator('#photoTime button', { hasText: 'Beállítom' }).click(); ok(await dt() === '2024-06-12 05:14' && await q() === null, 'régi fotó: a „Beállítom” a dátumot és az időt is átírja', await dt());
  await send('2024:06:12 05:19:00'); ok(await q() === null, 'régi fotó: pár perc eltérésnél nem kérdez');
  await send('2024:06:11 05:19:00'); await p.locator('#photoTime button', { hasText: 'Nem' }).click(); ok(await dt() === '2024-06-12 05:14' && await q() === null, 'régi fotó: a „Nem” után marad minden');
  await p.locator('#sheet .sheet-actions .btn-main').click(); await p.waitForTimeout(100); c = await p.last(); ok(c.at === new Date(2024, 5, 12, 5, 14).toISOString() && c.y === 2024 && c.t === true, 'régi fotó: a fogás a régi évbe kerül', c); await p.close();

  // ---------- "Régi fotókból": several pictures at once
  { const G = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', start = log({ catches: [put(1, 16, 's0', 'VIB 20 g', TAPE)] });
    const bulk = async (data, o) => { const p = await open(data, o);
      await p.evaluate(G => { window.__gone = []; window.__picks = []; window.__kept = ''; const A = window.FogasnaploAndroid; A.deletePhoto = u => window.__gone.push(u); A.pickPhoto = s => window.__picks.push(s); A.keepOpen = s => { window.__kept = s; };
        window.__pic = (n, taken, more, x) => __fnPhoto({ src: 'file:///data/photos/' + n + '.jpg', thumb: 'file:///data/thumbs/' + n + '.jpg', ...(taken ? { taken } : {}), more: !!more, ...x }); }, G);
      return Object.assign(p, { pic: (...a) => p.evaluate(a => window.__pic(...a), a), sheet: () => p.evaluate(() => { const x = document.getElementById('bulkWrap'); return x.hidden ? null : x.textContent; }),
        tap: async t => { await p.locator('#bulk button', { hasText: t }).first().click(); await p.waitForTimeout(40); }, gone: () => p.evaluate(() => window.__gone.filter(u => /photos/.test(u)).map(u => u.replace(/.*\/|\.jpg/g, '')).sort().join()) }); };
    const media = c => (c.media || []).map(m => m.src.replace(/.*\/|\.jpg/g, '')).join();

    p = await bulk(start); await p.tab('list'); await p.click('#addBulk');
    ok((await p.evaluate(() => window.__picks.join())) === 'photos' && /Várom a képeket/.test(await p.sheet()), 'régi fotókból: a gomb a fotóválasztót nyitja');
    await p.pic('d', '2024:07:01 19:00:00', true); await p.pic('a', '2023:06:12 05:14:33', true); ok(/2 kép átvéve/.test(await p.sheet()) && !(await p.locator('#bulk .pill').count()), 'régi fotókból: amíg a képek jönnek, nem lehet belekezdeni');
    await p.pic('v', null, true, { video: true }); await p.pic('b', '2023:06:12 05:17:00', true); await p.pic('x', '2024:01:01 12:00:00', true); await p.pic('n', null, false);
    ok(/1\. kép \/ 5/.test(await p.sheet()) && /2023\. jún\. 12\. 05:14/.test(await p.sheet()) && /videókat kihagytam/.test(await p.sheet()) && await p.gone() === 'v', 'régi fotókból: a legrégebbi képpel kezd, videót nem vesz át', await p.sheet());
    ok(!/Ugyanaz a hal/.test(await p.sheet()), 'régi fotókból: az első képnél nincs „ugyanaz a hal”');
    await p.fill('#bulkL', '46,4'); await p.tap('Balin'); ok(/2\. kép \/ 5/.test(await p.sheet()) && /mint előbb \(3 perc múlva\)/.test(await p.sheet()), 'régi fotókból: a hal gombja továbblép', await p.sheet());
    await p.tap('Ugyanaz a hal'); await p.tap('Kihagyom'); await p.tap('Süllő');
    ok(/5\. kép \/ 5/.test(await p.sheet()) && await p.locator('#bulkDay').count() === 1 && await p.locator('#bulkDay').inputValue() === '', 'régi fotókból: dátum nélküli képnél üres napmező, nem talál ki napot');
    await p.tap('Csuka'); ok(/Add meg a napot/.test(await p.sheet()) && /5\. kép/.test(await p.sheet()), 'régi fotókból: nap nélkül nem lép tovább');
    await p.fill('#bulkDay', '2022-05-07'); await p.tap('Csuka'); const sum = await p.sheet();
    ok(/4\. kép|3 fogás kerül a naplóba, 1 kép kimarad/.test(sum) && /Balin: 1 db/.test(sum) && /Csuka: 1 db/.test(sum), 'régi fotókból: összesítő a mentés előtt', sum);
    ok((await p.log()).catches.length === 1, 'régi fotókból: a „Mentés”-ig a napló nem változik');
    const w = await p.evaluate(() => { const s = localStorage.setItem; let n = 0; Storage.prototype.setItem = function (k, v) { if (k === 'fogasnaplo.v1') n++; return s.call(this, k, v); }; [...document.querySelectorAll('#bulk button')].find(b => /Mentés/.test(b.textContent)).click(); Storage.prototype.setItem = s; return n; }); await p.waitForTimeout(40); let L = await p.log(), n = L.catches.slice(1);
    ok(n.length === 3 && w === 1, 'régi fotókból: egy mentés, három fogás', [n.length, w]);
    const [c1, c2, c3] = n; ok(c1.sp === 's1' && c1.at === new Date(2023, 5, 12, 5, 14).toISOString() && c1.y === 2023 && c1.t === true && c1.l === 46 && media(c1) === 'a,b' && c1.photo.src.endsWith('/a.jpg'), 'régi fotókból: két kép egy fogás, a kép idejével és a hosszal', c1);
    ok(media(c2) === 'd' && c2.sp === 's0' && media(c3) === 'n' && c3.t === false && c3.at === new Date(2022, 4, 7, 12).toISOString() && c3.y === 2022, 'régi fotókból: dátum nélküli képnél a megadott nap, időpont nélkül', [c2, c3]);
    ok(n.every(c => !c.place && !c.gps && !c.lure && c.kept === undefined), 'régi fotókból: helyet, csalit, sorsot nem talál ki'); ok(await p.gone() === 'v,x', 'régi fotókból: a kihagyott kép fájlja törlődik, a többié nem', await p.gone());
    ok(await p.sheet() === null && await p.evaluate(() => window.__kept) === '' && /3 fogás a naplóba került \| Visszavonás/.test(await p.toast()), 'régi fotókból: mentés után a Napló, visszavonással', await p.toast());
    await p.act(); L = await p.log(); ok(L.catches.length === 1 && await p.gone() === 'a,b,d,n,v,x', 'régi fotókból: a visszavonás mindent visszavesz', L.catches.length); await p.close();

    // the first picture of a fish left out afterwards; the fish of the picture before must not get the rest
    p = await bulk(start); await p.tab('list'); await p.click('#addBulk'); for (const [k, m] of [['a', 10], ['b', 20], ['c', 21]]) await p.pic(k, '2024:06:12 05:' + m + ':00', k !== 'c');
    await p.tap('Csuka'); await p.tap('Süllő'); await p.tap('Ugyanaz a hal'); await p.tap('Vissza'); await p.tap('Vissza'); await p.tap('Kihagyom'); await p.tap('Tovább'); await p.tap('Mentés'); n = (await p.log()).catches.slice(1);
    ok(n.length === 2 && media(n[0]) === 'a' && n[0].sp === 's2' && media(n[1]) === 'c' && n[1].sp === 's0', 'régi fotókból: a hal első képe utólag kihagyva, a többi kép a saját halánál marad', n.map(c => [c.sp, media(c)])); await p.close();

    // back button, giving it up, pictures still on their way
    p = await bulk(start); await p.tab('list'); await p.click('#addBulk'); await p.pic('a', '2024:06:12 05:10:00', true); await p.evaluate(() => __fnBack()); ok(/Eldobod a kiválasztott képeket/.test(await p.sheet()), 'régi fotókból: a Vissza gomb rákérdez');
    await p.tap('Folytatom'); await p.evaluate(() => __fnBack()); await p.tap('Eldobom'); await p.pic('b', null, false); ok(await p.sheet() === null && await p.gone() === 'a,b' && (await p.log()).catches.length === 1, 'régi fotókból: eldobva a később érkező kép is törlődik', await p.gone());
    await p.click('#addBulk'); await p.evaluate(() => __fnPhoto({})); ok(await p.sheet() === null, 'régi fotókból: ha nem választott képet, bezárul');
    await p.click('#addBulk'); for (let k = 0; k < 31; k++) await p.pic('k' + k, '2024:06:12 05:10:' + p2(k), k < 30); ok(/1\. kép \/ 30/.test(await p.sheet()) && /Egyszerre 30 kép/.test(await p.sheet()) && /k30/.test(await p.gone()), 'régi fotókból: legfeljebb 30 kép');
    await p.tap('Balin'); for (let k = 0; k < 11; k++) await p.tap('Ugyanaz a hal'); ok(!/Ugyanaz a hal/.test(await p.sheet()) && /13\. kép/.test(await p.sheet()), 'régi fotókból: 12 képnél több nem kerül egy fogáshoz', await p.sheet()); await p.close();

    // a picture that is in the log already; an empty log
    p = await bulk(start); await p.tab('list'); await p.click('#addBulk'); await p.pic('a', '2026:12:09 16:10:20', false); ok(/már van fogásod: Süllő/.test(await p.sheet()), 'régi fotókból: szól, ha arra a percre már van fogás', await p.sheet()); await p.close();
    p = await bulk({ rev: 1, species: [], catches: [] }); await p.tab('list'); ok(await p.locator('#catchList button', { hasText: 'Régi fotókból' }).count() === 1, 'régi fotókból: a Napló üres kártyáján is ott van, halfaj nélkül is'); await p.tab('home'); await p.locator('#list button', { hasText: 'Régi fotókból' }).click(); await p.pic('a', '2024:06:12 05:10:00', false); await p.tap('Balin'); await p.tap('Mentés'); L = await p.log();
    ok(L.species.length === 1 && L.species[0].name === 'Balin' && L.catches[0].sp === L.species[0].id, 'régi fotókból: üres naplónál a Kezdőlapról is, a halfajt felveszi', L); await p.close(); }

  // ---------- "Papírjaim" (the made-up day is 10 December 2026)
  p = await open(log()); await p.evaluate(() => { window.__rem = []; const A = window.FogasnaploAndroid; A.setReminders = j => window.__rem.push(JSON.parse(j)); A.enableNotifications = () => window.__fnNotify({}); });
  const nudge = () => p.evaluate(() => { const x = document.getElementById('paperNudge'); return x.hidden ? null : x.textContent.trim(); }), pap = () => p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.papirok') || '[]')), rem = () => p.evaluate(() => (window.__rem[window.__rem.length - 1] || []).filter(e => /^Lejárat/.test(e.title)));
  const pb = t => p.locator('#paperBox button', { hasText: t }).first().click(), addP = async (k, name, until) => { await pb(/Papír felvétele|Új papír/); await p.selectOption('#paperKind', k); await p.fill('#paperName', name); await p.fill('#paperUntil', until); await pb('Mentés'); await p.waitForTimeout(60); };
  ok(await nudge() === null, 'papírok: üresen a Kezdőlapon semmi'); await p.tab('more'); await pb('Papír felvétele'); await pb('Mentés'); ok(/Add meg az utolsó érvényes napot/.test(await p.txt('#paperBox')) && !(await pap()).length, 'papírok: dátum nélkül nem ment');
  await p.fill('#paperName', 'Tisza'); await p.evaluate(() => { document.activeElement.blur(); window.__fnGo('home'); window.__fnGo('more'); }); ok(await p.inputValue('#paperName') === 'Tisza', 'papírok: a félig kitöltött űrlap túléli az újrarajzolást'); await pb('Mégse');
  await addP('teruleti', 'Tisza <b>', '2026-12-31'); await addP('allami', '', '2027-01-31'); let P = await pap();
  ok(P.length === 2 && P[0].name === 'Tisza <b>' && /Területi jegy, Tisza <b>2026\. dec\. 31\. · még 21 nap/.test(await p.txt('#paperBox')), 'papírok: felvétel, hátralévő napok, a név csak szöveg', await p.txt('#paperBox')); await p.tab('home'); ok(await nudge() === null, 'papírok: két hétnél távolabb nem szól');
  await p.tab('more'); await pb('Értesítések bekapcsolása'); await p.waitForTimeout(60); let ev = await rem(); const six = (m, d) => new Date(2026, m, d, 18).getTime();
  ok(ev.length === 4 && ev[0].at === six(11, 17) && ev[1].at === six(11, 30) && ev[1].end === new Date(2026, 11, 31, 23).getTime() && /^Lejárat dec\. 31\.: Területi jegy, Tisza/.test(ev[0].title), 'papírok: értesítés két héttel és egy nappal előtte 18 órakor', ev);
  await p.locator('#paperBox .paper button').first().click(); await p.fill('#paperUntil', '2026-12-11'); await pb('Mentés'); await p.tab('home'); ok(/Területi jegy, Tisza <b>: holnap jár le \(dec\. 11\.\)/.test(await nudge()), 'papírok: holnap lejáró a Kezdőlapon', await nudge());
  await p.locator('#paperNudge button', { hasText: 'Értem' }).click(); await p.tab('list'); await p.tab('home'); ok(await nudge() === null, 'papírok: „Értem” után csend');
  await p.clock.setSystemTime(new Date(2026, 11, 12, 9)); await p.evaluate(() => { window.__fnGo('list'); window.__fnGo('home'); }); ok(/lejárt/.test(await nudge()), 'papírok: amikor lejárt, újra szól', await nudge()); await p.clock.setSystemTime(NOW);
  await p.tab('more'); await p.locator('#paperBox .paper button', { hasText: 'Megújítottam' }).click(); await pb('Törlés'); ok((await pap()).length === 1, 'papírok: törlés'); await p.act(); ok((await pap()).length === 2, 'papírok: a törlés visszavonható');
  ok(!/papir/.test(JSON.stringify(Object.keys(await p.log()))), 'papírok: a naplóba nem kerül bele'); await p.evaluate(() => localStorage.setItem('fogasnaplo.papirok', '[{"id":"a","k":"allami","until":"2026-02-31"},null,7,{"id":"b","k":"kartya","until":"2026-12-12"}]')); await p.reload(); await p.waitForTimeout(500);
  ok(/^Horgászkártya: még 2 nap/.test(await nudge()), 'papírok: hibás tárolt elem kimarad', await nudge()); await p.close();

  // ---------- "Tavaly ilyenkor"
  const oldC = (y, m, d, sp, x) => { const at = new Date(y, m, d, 16); return { id: 'o' + y + m + d + sp, sp, at: at.toISOString(), y, t: true, ...x }; }, ly = () => p.evaluate(() => { const x = document.getElementById('lastYearSec'); return x.hidden ? null : x.textContent.trim(); });
  p = await open(log({ catches: [CATCHES[0], oldC(2025, 11, 7, 's0', { l: 62 }), oldC(2025, 11, 13, 's0', { l: 48 }), oldC(2025, 11, 10, 's2'), oldC(2025, 11, 6, 's1', { l: 70 }), oldC(2025, 11, 14, 's1'), oldC(2024, 11, 10, 's1')] }));
  ok(await ly() === 'Tavaly ilyenkor3 fogás, ebből 2 süllő (dec. 7. – dec. 13.). A legnagyobb: süllő, 62 cm.', 'tavaly ilyenkor: hét nap, a legtöbb és a legnagyobb hal', await ly());
  await p.click('.ly-card'); await p.waitForTimeout(100); ok(await p.locator('#catchList .citem').count() === 5 && await p.locator('#catchList').isVisible(), 'tavaly ilyenkor: a Napló tavaly decemberre nyílik', await p.locator('#catchList .citem').count()); await p.close();
  p = await open(log({ catches: [CATCHES[0], oldC(2023, 11, 10, 's1', { l: 55 })] })); ok(await ly() === '3 éve ilyenkor1 balin, 55 cm (dec. 7. – dec. 13.).', 'tavaly ilyenkor: ha tavaly nem volt, a legutóbbi év', await ly()); await p.close();
  p = await open(log()); ok(await ly() === null, 'tavaly ilyenkor: régi fogás nélkül nincs kártya', await ly()); await p.close();

  // ---------- small and normal phone: nothing wider than the screen
  for (const w of [320, 412]) { p = await open(log({ lures: LURES.map((l, i) => i ? l : { ...l, out: true }), trips: [none(4, TAPE), none(7, TAPE)] }), { w }); await p.waitForTimeout(400); const bad = [];
    for (const t of ['home', 'list', 'stats', 'map', 'more']) { await p.tab(t); if (await p.over() > 0) bad.push(t); }
    await p.tab('home'); await p.click('#mire .wt-ask .linkbtn'); if (await p.over() > 0) bad.push('vízhő'); await p.tab('list'); await p.click('#addBlank'); if (await p.over() > 0) bad.push('üres nap');
    ok(!bad.length, `elrendezés: ${w} px-en semmi nem lóg ki`, bad); await p.close(); }
  ok(!errs.length, 'nincs JS-hiba', errs); await b.close(); console.log(fails ? fails + ' HIBA' : 'MIND RENDBEN'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL a teszt megállt: ' + e.message); process.exit(1); });
