// Performance and weak-network checks (not part of `npm test`, run: cd tests && npm run perf).
// 1. A big log (2000 catches, photos, places) on a 4x slowed CPU: start-up, tab switches, filtering, JS heap.
// 2. The community tab on a slow (1.5 s per request) and on a hanging connection: requests per screen, no duplicate page loads,
//    a clear message and "Újra" after the 15 s limit.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(__dirname, '../app/src/main/assets');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
require('http').createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(17831, '127.0.0.1').unref();
const PAGE = 'http://127.0.0.1:17831/index.html', SB = 'https://kapas-perf.supabase.co', KEY = 'anon-key';
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const ms = t => Math.round(t) + ' ms';

function bigLog(n) {
  const sp = ['Balin', 'Süllő', 'Csuka', 'Harcsa', 'Sügér', 'Ponty', 'Domolykó', 'Kősüllő'].map((name, i) => ({ id: 's' + i, name }));
  const lures = ['Wobbler 7 cm', 'Gumihal 10 cm', 'Támolygó kanál', 'Twister', 'Popper'];
  const catches = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 11, 18, 6) - i * 9 * 3600e3);
    catches.push({ id: 'c' + i, sp: 's' + (i % sp.length), at: d.toISOString(), y: d.getUTCFullYear(), l: 30 + (i * 7) % 60, w: i % 3 ? null : 1 + (i % 50) / 10,
      lure: lures[i % lures.length], kept: i % 4 === 0 ? true : i % 4 === 1 ? false : undefined,
      place: i % 5 ? { name: 'Hely ' + (i % 12), lat: 46.2 + (i % 12) / 100, lng: 20.1 + (i % 7) / 100 } : undefined,
      media: i % 6 ? [] : [{ src: 'file:///data/photos/p' + i + '.jpg', thumb: 'file:///data/thumbs/p' + i + '.jpg' }], note: i % 9 ? '' : 'Megjegyzés ' + i });
  }
  return { species: sp, catches };
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const errs = [];
  // ---------- 1. a big log on a slow CPU ----------
  {
    const N = 2000, log = JSON.stringify(bigLog(N));
    const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.route('https://**/*', r => r.abort());
    await p.addInitScript(log => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1); localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', log) }, log);
    const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const t0 = Date.now(); await p.goto(PAGE); await p.waitForSelector('#tab-home:not([hidden])'); await p.waitForFunction(() => document.querySelector('#tab-home').innerText.length > 50);
    const start = Date.now() - t0;
    console.log('     induláskor ' + (log.length / 1024 | 0) + ' kB napló, ' + N + ' fogás');
    ok(start < 6000, 'nagy napló: indulás 4× lassított CPU-val ' + ms(start) + ' (határ 6 s)');
    const times = {};
    for (const tab of ['list', 'stats', 'map', 'more', 'home', 'list']) {
      const t = Date.now();
      await p.evaluate(t => window.__fnGo(t), tab); await p.waitForTimeout(0); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
      times[tab] = Date.now() - t;
    }
    console.log('     fülváltás: ' + Object.entries(times).map(([k, v]) => k + ' ' + ms(v)).join(', '));
    ok(Object.values(times).every(v => v < 2500), 'nagy napló: minden fülváltás 2,5 s alatt (4× lassított CPU)');
    const rows = await p.locator('#tab-list .citem').count();
    ok(rows >= 1, 'nagy napló: a Fogások lista kirajzol (' + rows + ' sor a DOM-ban)');
    const search = p.locator('#tab-list input[type=search]').first();
    if (await search.count()) {
      const t = Date.now(); await search.fill('Csuka');
      await p.waitForFunction(() => /\(\d+/.test(document.getElementById('listTitle').textContent) && !/\(937/.test(document.getElementById('listTitle').textContent), null, { timeout: 8000 });
      await p.evaluate(() => new Promise(r => requestAnimationFrame(() => r()))); const dt = Date.now() - t;
      ok(dt < 3000, 'nagy napló: keresés eredménye ' + ms(dt) + ' alatt, 4× lassított CPU-n (benne a 180 ms-os gépelési szünet; határ 3 s)');
      await search.fill('');
    }
    const heap = await cdp.send('Runtime.getHeapUsage');
    console.log('     JS heap: ' + (heap.usedSize / 1048576).toFixed(1) + ' MB');
    ok(heap.usedSize < 150 * 1048576, 'nagy napló: JS-memória ' + (heap.usedSize / 1048576).toFixed(1) + ' MB (határ 150 MB)');
    await ctx.close();
  }
  // ---------- 2. community on a slow and on a hanging connection ----------
  {
    const U = '11111111-1111-1111-1111-111111111111', calls = []; let hang = false;
    const posts = []; for (let i = 0; i < 45; i++) posts.push({ id: 500 - i, author_id: 'u2', kind: 'tip', body: 'Tipp ' + i, images: i % 3 ? [] : ['u2/k' + i + '.jpg'], catch: null, record_verified: false,
      like_count: i, comment_count: 0, created_at: new Date(Date.UTC(2026, 11, 18, 12) - i * 60e3).toISOString(), username: 'jani', display_name: 'Jani', avatar_path: 'u2/avatar-a.jpg', liked: false, saved: false, following: false, hidden: false });
    const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await p.route(SB + '/**', async r => {
      const u = new URL(r.request().url()), t = u.pathname; calls.push({ t, q: decodeURIComponent(u.search), m: r.request().method() });
      if (hang) return; // never answers: the client must give up after 15 s
      await new Promise(res => setTimeout(res, 1500));
      const json = (d, h) => r.fulfill({ status: 200, contentType: 'application/json', headers: Object.assign({ 'access-control-allow-origin': '*' }, h || {}), body: JSON.stringify(d) }).catch(() => {});
      if (t === '/rest/v1/profiles') return json([{ id: U, username: 'perf', role: 'user', fav_species: [], fav_lures: [] }]);
      if (t === '/rest/v1/rpc/my_settings') return json({ notify: {}, banned_until: null });
      if (t === '/rest/v1/feed') { const cur = (u.searchParams.get('and') || '').match(/created_at\.lt\.([^,)]+)/); let rows = posts; if (cur) rows = rows.filter(x => x.created_at < cur[1]); return json(rows.slice(0, 20)) }
      if (t.startsWith('/storage/v1/object/sign/') && r.request().method() === 'GET') return r.fulfill({ status: 404, body: '' }).catch(() => {});
      if (t.startsWith('/storage/v1/object/sign/')) { const j = JSON.parse(r.request().postData()); return json(j.paths.map(x => ({ path: x, signedURL: '/object/sign/post-images/' + x + '?token=t' }))) }
      if (t.startsWith('/rest/v1/notifications')) return json([], { 'content-range': '0-0/0' });
      return json([]);
    });
    await p.route('https://**/*', r => r.request().url().startsWith(SB) ? r.fallback() : r.abort());
    await p.addInitScript(({ SB, KEY, U }) => { window.__kapasCfg = { url: SB, key: KEY }; if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
      localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [] }));
      localStorage.setItem('fogasnaplo.kozosseg', JSON.stringify({ access: 'tok1', refresh: 'ref1', exp: Date.now() + 3e6, uid: U, email: 'p@example.com', saved: 1 })) }, { SB, KEY, U });
    await p.goto(PAGE); await p.waitForTimeout(300);
    const t0 = Date.now(); await p.locator('.tabbar button[data-tab="community"]').click();
    ok(await p.waitForFunction(() => document.getElementById('community').innerText.includes('Betöltés'), null, { timeout: 700 }).then(() => true, () => false), 'lassú hálózat: azonnal (0,7 s-on belül) „Betöltés…” jelzés');
    await p.waitForSelector('#community .c-post', { timeout: 20000 }); const first = Date.now() - t0;
    await p.waitForTimeout(2000);
    const api = calls.filter(c => c.m !== 'GET' || !c.t.startsWith('/storage/v1/object/sign/')), open = api.length; // signed picture downloads are not API calls
    const feeds = () => calls.filter(c => c.t === '/rest/v1/feed').length, signs = calls.filter(c => c.t.startsWith('/storage/v1/object/sign/') && c.m === 'POST').length;
    console.log('     első bejegyzések ' + ms(first) + ' alatt (1,5 s/kérés), kérések a fül megnyitásakor: ' + open + ' (' + [...new Set(api.map(c => c.t))].join(', ') + ')');
    ok(open <= 9 && feeds() === 1 && signs === 1, 'feed: a fül megnyitása legfeljebb 9 kérés, 1 feed-lekérés és 1 közös képaláírás (' + open + ', ' + feeds() + ', ' + signs + ')');
    // "Továbbiak" pressed many times while the next page is still loading: only one request
    const more = p.locator('#community .c-moreposts');
    await more.scrollIntoViewIfNeeded(); for (let i = 0; i < 4; i++) await more.click({ timeout: 1000 }).catch(() => {});
    await p.waitForTimeout(2500);
    await p.waitForTimeout(2000);
    const pages = calls.filter(c => c.t === '/rest/v1/feed').map(c => c.q);
    ok(new Set(pages).size === pages.length && await p.locator('#community .c-post').count() === 45, 'lassú hálózat: ismételt koppintásra sincs kétszer lekért oldal (' + pages.length + ' különböző lekérés, 45 bejegyzés)');
    // switching the tab while a page is loading: the old page must not end up in the new list
    await p.locator('#community .c-feedtabs .pill', { hasText: 'Népszerű' }).click(); await p.waitForTimeout(300);
    await p.locator('#community .c-feedtabs .pill', { hasText: 'Neked' }).click(); await p.waitForTimeout(4000);
    ok(await p.locator('#community .c-post').count() === 20 && !(await p.locator('#community .c-loading').count()), 'fülváltás töltés közben: a régi fül oldala nem keveredik az újba, az új betölt (20)');
    // a hanging connection: a clear message and "Újra" after the 15 s limit, the log keeps working
    hang = true; await p.locator('#community .c-feedtabs .pill', { hasText: 'Legújabb' }).click();
    await p.waitForTimeout(16500);
    ok(/nem érhető el|Nincs internet/.test(await p.locator('#community').innerText()) && await p.locator('#community button', { hasText: 'Újra' }).count() === 1, 'akadozó hálózat: 15 mp után érthető üzenet és „Újra”');
    await p.locator('.tabbar button[data-tab="list"]').click(); await p.waitForTimeout(200);
    ok(await p.locator('#tab-list').isVisible(), 'akadozó hálózat: a napló közben is használható');
    await ctx.close();
  }
  ok(errs.length === 0, 'nincs JS-hiba' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
  console.log(fails ? fails + ' HIBA' : 'Teljesítmény: MIND RENDBEN');
  process.exit(fails ? 1 : 0);
})();
