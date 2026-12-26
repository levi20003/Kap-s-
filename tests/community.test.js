// Community client tests (community.js) against a stand-in for the Supabase HTTP API (auth, PostgREST, storage), served by page.route.
// The stand-in is a test double only; the real permission rules are tested on PostgreSQL in tests/db. Run: cd tests && node community.test.js
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(__dirname, '../app/src/main/assets');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
require('http').createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(17829, '127.0.0.1').unref();
const PAGE = 'http://127.0.0.1:17829/index.html', SB = 'https://kapas-teszt.supabase.co', KEY = 'anon-publishable-key';
const SHOTS = process.env.SHOTS || ''; // a folder: screenshots of the community screens
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: SHOTS + '/' + n + '.png' }) };
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

// ---------- the stand-in backend ----------
function backend() {
  const db = { users: [], profiles: [], posts: [], likes: [], comments: [], reports: [], members: [], uploads: [], calls: [], sessions: 0, saves: [], failDelete: 0, queue: [],
    challenges: [{ id: 7, community_id: null, title: 'Téli csuka', description: 'A leghosszabb ellenőrzött csuka.', species: 'Csuka', metric: 'longest', target: null, starts_on: '2026-12-01', ends_on: '2099-01-31', created_by: 'u-mod' }] };
  let groups = [{ id: 1, slug: 'tisza', name: 'Tisza horgászai', description: 'Fogások a Tiszáról.', is_official: true, member_count: 12 }];
  const others = [{ id: 'u-other', username: 'tiszai_jani', display_name: 'Jani', is_private: false, avatar_path: 'u-other/avatar-a.jpg', fav_lures: ['Wobbler 9 cm'], notify: { like: true } }];
  // 0005: only the public columns are readable (select=* or a private column is refused like by PostgreSQL)
  const PUBLIC = ['id', 'username', 'display_name', 'bio', 'avatar_path', 'fav_method', 'fav_species', 'fav_lures', 'home_water', 'is_private', 'catches_public', 'role', 'created_at'];
  const pick = (o, cols) => Object.fromEntries(cols.filter(c => c in o).map(c => [c, o[c]]));
  db.profiles.push(...others);
  for (let i = 0; i < 25; i++) db.posts.push({ id: 100 + i, author_id: 'u-other', kind: i === 24 ? 'catch' : 'tip', community_id: null,
    body: i === 24 ? 'Hajnali balin' : i === 23 ? '<img src=x onerror="window.__pwned=1"><b>vastag</b>' : 'Tipp #' + i, images: i === 24 ? ['u-other/p.jpg'] : [],
    catch: i === 24 ? { species: 'Balin', length_cm: 61, method: 'pergetés' } : null, record_verified: i === 24, like_count: i, comment_count: 0,
    created_at: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString() });
  const uid = () => db.users[0] && db.users[0].id;
  const feedRow = p => { const a = db.profiles.find(x => x.id === p.author_id) || {}; return { ...p, username: a.username, display_name: a.display_name, avatar_path: null,
    liked: db.likes.some(l => l.post_id === p.id && l.user_id === uid()), saved: db.saves.includes(p.id), following: false } };
  async function handle(route) {
    const req = route.request(), u = new URL(req.url()), m = req.method(), h = req.headers(), body = req.postDataBuffer();
    const json = () => { try { return JSON.parse(body.toString()) } catch (e) { return null } };
    const reply = (status, data, headers) => route.fulfill({ status, contentType: 'application/json', headers: Object.assign({ 'access-control-allow-origin': '*' }, headers || {}), body: data === undefined ? '' : JSON.stringify(data) });
    db.calls.push({ m, path: u.pathname, q: decodeURIComponent(u.search), auth: h.authorization || '', apikey: h.apikey || '', body: body ? body.toString().slice(0, 2000) : '' });
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (u.pathname.startsWith('/storage/v1/object/sign/') && m === 'GET') return route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }); // a signed URL needs no key
    if (h.apikey !== KEY) return reply(401, { message: 'no apikey' });
    const p = u.pathname;
    if (p === '/auth/v1/otp') return reply(200, {});
    if (p === '/auth/v1/verify') { const j = json(); if (j.token !== '123456') return reply(403, { msg: 'A kód lejárt vagy hibás.' });
      if (!db.users.length) db.users.push({ id: '11111111-1111-1111-1111-111111111111', email: j.email });
      return reply(200, { access_token: 'tok' + (++db.sessions), refresh_token: 'ref' + db.sessions, expires_in: 3600, user: db.users[0] }) }
    if (p === '/auth/v1/token') return reply(200, { access_token: 'tok' + (++db.sessions), refresh_token: 'ref' + db.sessions, expires_in: 3600, user: db.users[0] });
    if (p === '/auth/v1/logout') return reply(204);
    if (!/^Bearer tok\d+$/.test(h.authorization || '')) return reply(401, { message: 'JWT missing' });
    if (p.startsWith('/storage/v1/object/sign/') && m === 'GET') return route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG });
    if (p.startsWith('/storage/v1/object/sign/')) { const j = json(); return reply(200, j.paths.map(x => ({ path: x, signedURL: '/object/sign/post-images/' + x + '?token=t' }))) }
    if (p.startsWith('/storage/v1/object/post-images/') && m === 'POST') { db.uploads.push({ path: p.slice('/storage/v1/object/post-images/'.length), type: h['content-type'], size: body.length }); return reply(200, { Key: p }) }
    if (p === '/storage/v1/object/post-images' && m === 'DELETE') { if (db.failDelete > 0) { db.failDelete--; return reply(500, { message: 'tároló hiba' }) }
      const gone = json().prefixes; db.uploads = db.uploads.filter(x => !gone.includes(x.path)); return reply(200, gone.map(name => ({ name }))) }
    if (p === '/storage/v1/object/list/post-images') { const pre = json().prefix + '/'; return reply(200, db.uploads.filter(x => x.path.startsWith(pre)).map(x => ({ name: x.path.slice(pre.length) }))) }
    const t = p.replace('/rest/v1/', ''), q = u.searchParams;
    if (t === 'profiles' && m === 'GET') { const id = (q.get('id') || '').replace('eq.', ''), cols = (q.get('select') || '*').split(',');
      if (cols.some(c => !PUBLIC.includes(c))) return reply(401, { code: '42501', message: 'permission denied for table profiles' });
      return reply(200, db.profiles.filter(x => x.id === id).map(x => pick(x, cols))) }
    if (t === 'rpc/my_settings') { const me = db.profiles.find(x => x.id === uid()); return reply(200, me ? { notify: me.notify || {}, banned_until: me.banned_until || null } : null) } // no profile yet: null, like the SQL function
    if (t === 'rpc/profile_stats') return reply(200, json().uid === 'u-other' ? { posts: 25, catches: 1, species: 1, verified: 1, released: 0, likes: 300, helpful: 12, months: 2, groups_founded: 0, best: { species: 'Balin', length_cm: 61 } } : { posts: 0 });
    if (t === 'rpc/mod_queue') return reply(200, db.queue);
    if (t === 'rpc/review_target') { const j = json(); db.queue = db.queue.filter(x => !(x.target_type === j.ttype && x.target_id === j.tid)); return reply(204) }
    if (t === 'saves' && m === 'POST') { db.saves.push(json().post_id); return reply(201) }
    if (t === 'saves' && m === 'DELETE') { const id = +q.get('post_id').replace('eq.', ''); db.saves = db.saves.filter(x => x !== id); return reply(204) }
    if (t === 'profiles' && m === 'POST') { const j = json(); if (db.profiles.some(x => x.username === j.username)) return reply(409, { message: 'duplicate key' });
      db.profiles.push({ role: 'user', fav_species: [], fav_lures: [], notify: {}, ...j }); return reply(201) }
    if (t === 'profiles' && m === 'PATCH') { Object.assign(db.profiles.find(x => x.id === uid()), json()); return reply(204) }
    if (t === 'community_members' && m === 'GET') { const sel = q.get('select') || '', cid = +(q.get('community_id') || '').replace('eq.', ''), g = groups.find(x => x.id === cid);
      if (sel === 'role') return reply(200, db.members.includes(cid) ? [{ role: g && g.created_by === uid() ? 'moderator' : 'member' }] : []);
      if (sel.includes('profile:')) return reply(200, [{ user_id: uid(), role: 'moderator', joined_at: '2026-12-01', profile: pick(db.profiles.find(x => x.id === uid()), PUBLIC) },
        { user_id: 'u-other', role: 'member', joined_at: '2026-12-02', profile: pick(db.profiles.find(x => x.id === 'u-other'), PUBLIC) }]);
      return reply(200, db.members.map(c => ({ community_id: c }))) }
    if (t === 'community_bans' && m === 'GET') return reply(200, []);
    if (t === 'challenges' && m === 'GET') { const c = q.get('community_id') || ''; return reply(200, db.challenges.filter(x => c === 'is.null' ? x.community_id === null : x.community_id === +c.replace('eq.', ''))) }
    if (t === 'rpc/create_challenge') { const j = json(); const id = 70 + db.challenges.length; db.challenges.push({ id, community_id: j.p_community, title: j.p_title, metric: j.p_metric, species: j.p_species, target: j.p_target, starts_on: j.p_starts, ends_on: j.p_ends, created_by: uid() }); return reply(200, id) }
    if (t === 'rpc/challenge_board') return reply(200, [{ pos: 1, author_id: 'u-other', username: 'tiszai_jani', value: 82, entries: 2, me: false }, { pos: 2, author_id: uid(), username: 'szegedi_balinos', value: 74, entries: 1, me: true }]);
    if (t === 'rpc/rank_board') { const rows = []; for (let i = 1; i <= 20; i++) rows.push({ pos: i, author_id: 'u' + i, username: 'horgasz' + i, length_cm: 100 - i, weight_kg: null, method: 'pergetés', caught_on: '2026-12-01', post_id: i, me: false });
      rows.push({ pos: 34, author_id: uid(), username: 'szegedi_balinos', length_cm: 61, weight_kg: 2.1, method: 'pergetés', caught_on: '2026-12-03', post_id: 99, me: true }); return reply(200, rows) }
    if (['rpc/update_community', 'rpc/set_member_role', 'rpc/remove_member', 'rpc/unban_member', 'rpc/delete_challenge'].includes(t)) return reply(204);
    if (t === 'community_members' && m === 'POST') { db.members.push(json().community_id); return reply(201) }
    if (t === 'communities') return reply(200, groups);
    if (t === 'feed') {
      let rows = db.posts.slice().sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
      const and = q.get('and') || '', cur = and.match(/created_at\.lt\.([^,)]+)/), sp = and.match(/catch->>species\.eq\.([^,)]+)/);
      if (cur) rows = rows.filter(r => r.created_at < cur[1]);
      if (and.includes('saved.is.true')) rows = rows.filter(r => db.saves.includes(r.id));
      if (sp) rows = rows.filter(r => r.catch && r.catch.species === sp[1]);
      return reply(200, rows.slice(0, +q.get('limit') || 20).map(feedRow));
    }
    if (t === 'posts' && m === 'POST') { const j = json(); if (/HIBA_TESZT/.test(j.body)) return reply(400, { message: 'A szöveg nem megengedett kifejezést tartalmaz.' }); const post = { id: 900 + db.posts.length, author_id: uid(), like_count: 0, comment_count: 0, created_at: new Date().toISOString(), record_verified: false, ...j };
      db.posts.push(post); return reply(201) }
    if (t === 'posts' && m === 'GET') return reply(200, db.posts.filter(x => x.author_id === uid()).map(x => ({ images: x.images })));
    if (t === 'likes' && m === 'POST') { db.likes.push({ post_id: json().post_id, user_id: uid() }); return reply(201) }
    if (t === 'likes' && m === 'DELETE') { db.likes = db.likes.filter(l => !(String(l.post_id) === q.get('post_id').replace('eq.', ''))); return reply(204) }
    if (t === 'comments' && m === 'GET') { const pid = +q.get('post_id').replace('eq.', ''); return reply(200, db.comments.filter(c => c.post_id === pid).map(c => ({ ...c, author: db.profiles.find(x => x.id === c.author_id) }))) }
    if (t === 'comments' && m === 'POST') { const j = json(); if (/fasz/.test(j.body)) return reply(400, { message: 'A szöveg nem megengedett kifejezést tartalmaz.' });
      db.comments.push({ id: db.comments.length + 1, author_id: uid(), created_at: new Date().toISOString(), ...j }); return reply(201) }
    if (t === 'reports' && m === 'POST') { const j = json(); if (db.reports.some(r => r.target_type === j.target_type && r.target_id === j.target_id)) return reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "reports_once_idx"' });
      db.reports.push(j); return reply(201) }
    if (t.startsWith('notifications') || t.startsWith('follows') || t.startsWith('blocks')) {
      if (h.range) return reply(200, [], { 'content-range': '0-0/0' }); return reply(200, []) }
    if (t === 'rpc/create_community') { const j = json(); if (groups.some(g => g.name.toLowerCase() === j.p_name.toLowerCase())) return reply(400, { message: 'Ilyen nevű csoport már van.' });
      const g = { id: 50 + groups.length, slug: 'g' + groups.length, name: j.p_name, description: j.p_description, is_official: false, member_count: 1, created_by: uid() }; groups.push(g); db.members.push(g.id); return reply(200, g.id) }
    if (t === 'rpc/delete_community') { const id = json().cid; groups = groups.filter(g => g.id !== id); return reply(204) }
    if (t === 'rpc/export_my_data') return reply(200, { profile: db.profiles.find(x => x.id === uid()), posts: db.posts.filter(x => x.author_id === uid()) });
    if (t === 'rpc/delete_my_account') { db.profiles = db.profiles.filter(x => x.id !== uid()); db.users = []; return reply(204) }
    return reply(404, { message: 'nincs ilyen végpont a tesztben: ' + m + ' ' + t });
  }
  return { db, handle };
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); // PW_CHROMIUM: a preinstalled Chromium instead of the pinned one
  const errs = [];
  // ---------- 1. without a configured server: the log never talks to Supabase ----------
  {
    const ctx = await b.newContext({ reducedMotion: 'reduce' }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    const hits = []; await p.route('**/*', r => { const u = r.request().url(); if (!u.startsWith('http://127.0.0.1')) { hits.push(u); return r.abort() } return r.continue() });
    await p.addInitScript(() => { localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }],
      catches: [{ id: 'c1', sp: 's1', at: '2026-11-10T06:00:00.000Z', y: 2026, l: 55, place: { name: 'Titkos hely', lat: 46.25, lng: 20.15 } }] })) });
    await p.goto(PAGE); await p.waitForTimeout(500);
    await p.locator('.tabbar button[data-tab="list"]').click(); await p.locator('.citem').first().click(); await p.waitForTimeout(200);
    ok(await p.locator('#shareCommunity').count() === 0, 'beállítatlan szervernél nincs „Megosztás a Közösségben” gomb');
    await p.evaluate(() => window.__fnBack()); await p.evaluate(() => window.__fnGo('community')); await p.waitForTimeout(400);
    ok(await p.locator('.tabbar button[data-tab="community"]').isHidden() && await p.locator('#tab-community').isHidden(), 'beállítatlan szervernél a Közösség fül rejtve, és nem is nyitható meg');
    ok(!hits.some(h => h.includes('supabase')), 'a napló és a Közösség fül beállítás nélkül semmit nem küld a szerverre');
    await ctx.close();
  }
  // ---------- 2. the full flow against the stand-in ----------
  const be = backend();
  const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, acceptDownloads: true }); const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.route(SB + '/**', r => be.handle(r));
  await p.route('https://**/*', r => r.request().url().startsWith(SB) ? r.fallback() : r.abort());
  await p.addInitScript(({ SB, KEY, JPEG }) => {
    window.__kapasCfg = { url: SB, key: KEY };
    if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
    localStorage.setItem('fogasnaplo.welcome', '1');
    localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }, { id: 's2', name: 'Süllő' }],
      catches: [{ id: 'c1', sp: 's1', at: '2026-11-10T06:00:00.000Z', y: 2026, t: true, l: 58, w: 2.1, lure: 'Wobbler 7 cm', kept: false,
        place: { name: 'Bertalan híd, titkos stég', lat: 46.2512, lng: 20.1554 }, gps: { lat: 46.25, lng: 20.15 }, note: 'privát megjegyzés',
        media: [{ src: 'data:image/jpeg;base64,' + JPEG, thumb: 'data:image/jpeg;base64,' + JPEG }], photo: { src: 'data:image/jpeg;base64,' + JPEG, thumb: 'data:image/jpeg;base64,' + JPEG } }] }));
  }, { SB, KEY, JPEG: JPEG.toString('base64') });
  await p.goto(PAGE); await p.waitForTimeout(400);
  const before = be.db.calls.length;
  await p.locator('.tabbar button[data-tab="list"]').click(); await p.waitForTimeout(200);
  ok(be.db.calls.length === before && before === 0, 'a napló használata közben semmi nem megy a szerverre (csak a Közösség fülön)');
  ok(await p.locator('.tabbar button:visible').count() === 5 && (await p.locator('.tabbar').innerText()).replace(/\s+/g, ' ').trim() === 'Kezdőlap Napló Közösség Térkép Profil',
    'beállított szerverrel öt fül, a Közösség is látszik');

  // sign-in with an e-mail code
  await p.locator('.tabbar button[data-tab="community"]').click(); await p.waitForTimeout(500);
  const box = p.locator('#community');
  ok((await box.innerText()).includes('Lépj be a Közösségbe'), 'Közösség: belépés e-mail-kóddal'); await shot(p, '1-belepes');
  await box.locator('input[type=email]').fill('nem-email'); await box.locator('button', { hasText: 'Kód küldése' }).click(); await p.waitForTimeout(150);
  ok((await p.locator('#toast').innerText()).includes('érvényes e-mail'), 'hibás e-mail-cím: üzenet, nincs kérés');
  await box.locator('input[type=email]').fill('horgasz@example.com'); await box.locator('button', { hasText: 'Kód küldése' }).click(); await p.waitForTimeout(300);
  ok(be.db.calls.some(c => c.path === '/auth/v1/otp' && c.body.includes('horgasz@example.com')) && await box.locator('input[autocomplete="one-time-code"]').isVisible(), 'kód elküldve, kódmező megjelent');
  await box.locator('input[autocomplete="one-time-code"]').fill('000000'); await box.locator('button', { hasText: 'Belépés' }).click(); await p.waitForTimeout(300);
  ok((await p.locator('#toast').innerText()).includes('lejárt vagy hibás'), 'hibás kód: a szerver üzenete látszik');
  await box.locator('input[autocomplete="one-time-code"]').fill('123456'); await box.locator('button', { hasText: 'Belépés' }).click(); await p.waitForTimeout(500);
  ok((await box.innerText()).includes('Hozd létre a profilod'), 'első belépés: profil létrehozása');
  ok(!(await p.evaluate(() => localStorage.getItem('fogasnaplo.kozosseg'))).includes('service_role'), 'a munkamenetben nincs titkos kulcs');
  await box.locator('input[maxlength="20"]').fill('Rossz Név!'); await box.locator('button', { hasText: 'Profil létrehozása' }).click(); await p.waitForTimeout(150);
  ok((await p.locator('#toast').innerText()).includes('3–20 karakter'), 'érvénytelen felhasználónév: üzenet');
  await box.locator('input[maxlength="20"]').fill('tiszai_jani'); await box.locator('button', { hasText: 'Profil létrehozása' }).click(); await p.waitForTimeout(400);
  ok((await p.locator('#toast').innerText()).includes('foglalt'), 'foglalt felhasználónév: üzenet');
  ok((await box.locator('select').inputValue()) === 'tisza-szeged' && (await box.locator('select option').count()) >= 10, 'profil létrehozása: a víz választható, alapból az app vize');
  await box.locator('select').selectOption('maros');
  await box.locator('input[maxlength="20"]').fill('szegedi_balinos'); await box.locator('button', { hasText: 'Profil létrehozása' }).click(); await p.waitForTimeout(900);
  ok(be.db.profiles.find(x => x.username === 'szegedi_balinos').home_water === 'maros' && await p.evaluate(() => localStorage.getItem('fogasnaplo.viz')) === 'maros'
    && await p.evaluate(() => localStorage.getItem('fogasnaplo.region')) === 'orszagos', 'profil létrehozása: a választott víz a profilba és az app Mire menj? kártyájába is');

  const pget = be.db.calls.filter(c => c.path === '/rest/v1/profiles' && c.m === 'GET');
  ok(pget.length && pget.every(c => !/select=\*/.test(c.q) && !/notify|banned_until/.test(c.q)) && be.db.calls.some(c => c.path === '/rest/v1/rpc/my_settings'),
    'profil: csak a nyilvános oszlopokat kéri, a saját beállítást a my_settings()-ből');
  // feed: 20 at a time, cursor, text never as HTML
  ok(await box.locator('.c-post').count() === 20 && (await box.locator('.c-feedtabs').innerText()).replace(/\s+/g, ' ').includes('Neked Követettek Népszerű Legújabb'), 'feed: 4 fül, az első 20 bejegyzés');
  await shot(p, '2-feed');
  const feed1 = be.db.calls.filter(c => c.path === '/rest/v1/feed').pop();
  ok(feed1.q.includes('limit=20') && feed1.q.includes('order=created_at.desc,id.desc'), 'feed: lapozott lekérés (limit 20, időrend)');
  ok(be.db.calls.filter(c => c.path.startsWith('/rest/')).every(c => c.apikey === KEY && /^Bearer tok/.test(c.auth)), 'minden adatkérés a publikus kulccsal és a felhasználó tokenjével megy');
  const xss = box.locator('.c-post', { hasText: 'vastag' });
  ok(await xss.count() === 1 && (await xss.locator('.c-body').textContent()).includes('<img src=x') && await xss.locator('.c-body img, .c-body b').count() === 0 &&
    await p.evaluate(() => window.__pwned === undefined), 'XSS: a más által írt HTML szövegként jelenik meg, nem fut le');
  const rec = box.locator('.c-post', { hasText: 'Hajnali balin' });
  ok(await rec.locator('.c-rec').count() === 1 && (await rec.innerText()).includes('61 cm') && (await rec.locator('.c-imgs img').getAttribute('src')).startsWith(SB + '/storage/v1/object/sign/'),
    'fogás-bejegyzés: ellenőrzött rekord jelvény, méret, aláírt (privát) képcím');
  await box.locator('.c-moreposts').scrollIntoViewIfNeeded(); await box.locator('.c-moreposts').click().catch(() => {}); await p.waitForTimeout(500);
  const feed2 = be.db.calls.filter(c => c.path === '/rest/v1/feed').pop();
  ok(await box.locator('.c-post').count() === 25 && feed2.q.includes('created_at.lt.'), 'feed: a következő oldal kurzorral (created_at, id), összesen 25');
  await box.locator('.c-post', { hasText: 'Hajnali balin' }).scrollIntoViewIfNeeded(); await shot(p, '3-feed-rekord'); await p.evaluate(() => scrollTo(0, 0));

  // like, comment, report
  const first = box.locator('.c-post').first(); const likeBtn = first.locator('.c-act').first(); const n0 = +(await likeBtn.innerText());
  await likeBtn.click(); await p.waitForTimeout(250);
  ok(+(await box.locator('.c-post').first().locator('.c-act').first().innerText()) === n0 + 1 && be.db.likes.length === 1, 'kedvelés: a számláló nő, a szerver megkapja');
  await box.locator('.c-post').first().locator('.c-act').nth(1).click(); await p.waitForTimeout(300);
  ok((await p.locator('#cSheetWrap').innerText()).includes('Légy az első'), 'hozzászólások: üres állapot');
  await p.locator('#cSheetWrap textarea').fill('te fasz'); await p.locator('#cSheetWrap .c-send').click(); await p.waitForTimeout(250);
  ok((await p.locator('#toast').innerText()).includes('nem megengedett'), 'trágár hozzászólás: a szerver elutasítja, az üzenet látszik');
  await p.locator('#cSheetWrap textarea').fill('Szép hal, gratulálok!'); await p.locator('#cSheetWrap .c-send').click(); await p.waitForTimeout(400);
  ok((await p.locator('#cSheetWrap').innerText()).includes('Szép hal, gratulálok!') && be.db.comments.length === 1, 'hozzászólás elküldve és megjelenik');
  ok(await p.evaluate(() => window.__fnBack()) && await p.locator('#cSheetWrap').count() === 0, 'a Vissza gomb bezárja a lapot');
  await box.locator('.c-post').nth(2).locator('.c-more').click(); await p.locator('#cSheetWrap button', { hasText: 'Jelentés' }).click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap button', { hasText: 'Jelentés küldése' }).click(); await p.waitForTimeout(150);
  ok((await p.locator('#toast').innerText()).includes('Válassz okot') && be.db.reports.length === 0, 'jelentés ok nélkül nem megy el');
  const bar = await p.evaluate(() => { const r = e => e.getBoundingClientRect(), t = r(document.getElementById('toast')); return [Math.round(t.top), [...document.querySelectorAll('#cSheetWrap .sheet button,#cSheetWrap textarea')].filter(b => { const x = r(b); return x.width && x.top < t.bottom && x.bottom > t.top && x.left < t.right && x.right > t.left; }).map(b => b.textContent)]; });
  ok(bar[0] < 40 && !bar[1].length, 'az üzenetsáv nyitott lapnál a képernyő tetején van, és egyik gombot sem takarja (' + bar[0] + ' px' + bar[1].map(t => ', ' + t).join('') + ')');
  await p.locator('#cSheetWrap .pill', { hasText: 'Hamis vagy ellenőrizhetetlen' }).click(); await p.locator('#cSheetWrap button', { hasText: 'Jelentés küldése' }).click(); await p.waitForTimeout(300);
  ok(be.db.reports.length === 1 && be.db.reports[0].reason === 'false_record' && be.db.reports[0].target_type === 'post', 'jelentés elküldve (ok, bejegyzés)');
  await box.locator('.c-post').nth(2).locator('.c-more').click(); await p.locator('#cSheetWrap button', { hasText: 'Jelentés' }).click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap .pill', { hasText: 'Kéretlen' }).click(); await p.locator('#cSheetWrap button', { hasText: 'Jelentés küldése' }).click(); await p.waitForTimeout(300);
  ok((await p.locator('#toast').innerText()).includes('már jelentetted') && be.db.reports.length === 1 && await p.locator('#cSheetWrap').count() === 1, 'jelentés: ugyanazt másodszor nem lehet, érthető üzenet');
  await p.evaluate(() => window.__fnBack());
  // saved posts and the species filter
  await box.locator('.c-post', { hasText: 'Tipp #20' }).locator('.c-act').nth(2).click(); await p.waitForTimeout(300);
  await box.locator('.c-feedtabs .pill', { hasText: 'Mentett' }).click(); await p.waitForTimeout(400);
  ok(be.db.calls.filter(c => c.path === '/rest/v1/feed').pop().q.includes('saved.is.true') && await box.locator('.c-post').count() === 1 && (await box.locator('.c-post').innerText()).includes('Tipp #20'), 'Mentett fül: a könyvjelzővel mentett bejegyzés');
  await box.locator('.c-feedtabs .pill', { hasText: 'Legújabb' }).click(); await p.waitForTimeout(300);
  await box.locator('select.c-spfilt').selectOption('Balin'); await p.waitForTimeout(400);
  ok(be.db.calls.filter(c => c.path === '/rest/v1/feed').pop().q.includes('catch->>species.eq.Balin') && await box.locator('.c-post').count() === 1 && (await box.innerText()).includes('Hajnali balin'), 'halfajszűrő: csak a balinos fogás-bejegyzések');
  // another angler's profile: picture, favourite lures, statistics and badges from what the viewer may see
  await box.locator('.c-post', { hasText: 'Hajnali balin' }).locator('.c-who').click(); await p.waitForTimeout(600);
  const prof = await box.innerText();
  ok(prof.includes('megosztott fogás') && prof.includes('Wobbler 9 cm') && prof.includes('Segítőkész') && prof.includes('Balin, 61 cm') && await box.locator('.c-prof .c-av img').count() === 1,
    'profiloldal: profilkép, kedvenc csalik, statisztika és jelvények');
  await p.evaluate(() => window.__kapasCommunity.back()); await p.waitForTimeout(300);
  await box.locator('select.c-spfilt').selectOption(''); await p.waitForTimeout(400);

  // sharing a catch from the log: only what is ticked; never coordinates, place name or note
  await p.locator('.tabbar button[data-tab="list"]').click(); await p.locator('.citem').first().click(); await p.waitForTimeout(200);
  await p.locator('#shareCommunity').click(); await p.waitForTimeout(500);
  const sh = p.locator('#cSheetWrap');
  ok((await sh.innerText()).includes('A pontos hely (GPS) soha nem kerül fel') && !(await sh.locator('input[placeholder^="csak a víz"]').isEnabled()), 'fogásmegosztás: a hely alapból ki, figyelmeztetés');
  await shot(p, '4-fogasmegosztas');
  await sh.locator('.c-pickrow', { hasText: 'Súly' }).locator('input').uncheck();
  await sh.locator('textarea').fill('Első közös fogásom!'); await sh.locator('button', { hasText: 'Megosztás a Közösségben' }).click(); await p.waitForTimeout(800);
  const post = JSON.parse(be.db.calls.filter(c => c.path === '/rest/v1/posts' && c.m === 'POST').pop().body);
  ok(post.kind === 'catch' && post.catch.species === 'Balin' && post.catch.length_cm === 58 && post.catch.released === true && post.catch.method === 'pergetés' && !('weight_kg' in post.catch),
    'fogásmegosztás: csak a bepipált adatok (' + JSON.stringify(post.catch) + ')');
  const raw = JSON.stringify(post);
  ok(!/lat|lng|46\.25|20\.15|Bertalan|titkos|gps|privát megjegyzés/i.test(raw) && !('water' in post.catch), 'fogásmegosztás: koordináta, helynév, megjegyzés nem kerül fel');
  ok(be.db.uploads.length === 1 && be.db.uploads[0].path.startsWith('11111111-1111-1111-1111-111111111111/') && be.db.uploads[0].type === 'image/jpeg' && post.images[0] === be.db.uploads[0].path,
    'fogásmegosztás: a fotó a saját mappába, JPEG-ként');
  ok(await p.locator('#tab-community').isVisible(), 'megosztás után a Közösség fülre vált');

  // a text post
  await box.locator('.c-new').click(); await p.locator('#cSheetWrap .pill', { hasText: 'Kérdés' }).click();
  await p.locator('#cSheetWrap textarea').fill('Milyen színű gumihal megy most a Marosban?'); await p.locator('#cSheetWrap button', { hasText: 'Közzététel' }).click(); await p.waitForTimeout(500);
  const q2 = JSON.parse(be.db.calls.filter(c => c.path === '/rest/v1/posts' && c.m === 'POST').pop().body);
  ok(q2.kind === 'question' && q2.body.includes('gumihal') && q2.images.length === 0, 'új bejegyzés (kérdés)');
  const pngF = require('path').join(require('os').tmpdir(), 'kapas-post.png');
  require('fs').writeFileSync(pngF, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEUlEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC', 'base64'));
  const up0 = be.db.uploads.length;
  await box.locator('.c-new').click(); await p.locator('#cSheetWrap input[type=file]').setInputFiles(pngF); await p.waitForTimeout(400);
  await p.locator('#cSheetWrap textarea').fill('HIBA_TESZT szöveg'); await p.locator('#cSheetWrap button', { hasText: 'Közzététel' }).click(); await p.waitForTimeout(600);
  ok((await p.locator('#toast').innerText()).includes('nem megengedett') && be.db.uploads.length === up0 && await p.locator('#cSheetWrap').count() === 1,
    'elutasított bejegyzés: a hozzá feltöltött kép törlődik, a szerkesztő nyitva marad');
  await p.evaluate(() => window.__fnBack());

  // groups and leaderboard views open
  await box.locator('.c-views button', { hasText: 'Csoportok' }).click(); await p.waitForTimeout(300);
  await box.locator('.c-group button', { hasText: 'Csatlakozás' }).click(); await p.waitForTimeout(300);
  ok(be.db.members.includes(1) && (await box.innerText()).includes('Kilépés'), 'csoporthoz csatlakozás'); await shot(p, '5-csoportok');
  ok(!(await box.locator('.c-group', { hasText: 'Tisza horgászai' }).innerText()).includes('Csoport törlése'), 'hivatalos csoportnál nincs törlés gomb');
  ok(await box.locator('.c-gtools input[type=search]').count() === 1 && await box.locator('.c-gtools select').count() === 1, 'csoportok: keresés és sorrend');
  await box.locator('button.c-newgroup').click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap input').fill('Maros-torkolati pergetők'); await p.locator('#cSheetWrap textarea').fill('Tavaszi balinozás a torkolatnál.');
  await p.locator('#cSheetWrap button', { hasText: 'Létrehozás' }).click(); await p.waitForTimeout(400);
  const cg = be.db.calls.filter(c => c.path === '/rest/v1/rpc/create_community').pop();
  const myG = box.locator('.c-group', { hasText: 'Maros-torkolati pergetők' });
  ok(cg && JSON.parse(cg.body).p_name === 'Maros-torkolati pergetők' && await myG.count() === 1 && (await myG.innerText()).includes('Kilépés'), 'új csoport: létrejön, és tagja vagy');
  await box.locator('.c-gtools input').fill('maros'); await p.waitForTimeout(100);
  ok(await box.locator('.c-group').count() === 1 && await box.locator('.c-gtools input').evaluate(e => e === document.activeElement), 'csoportok: keresés név szerint, a mező fókuszban marad');
  await box.locator('.c-gtools input').fill('nincs ilyen csoport'); await p.waitForTimeout(100);
  ok(await box.locator('.c-group').count() === 0 && (await box.innerText()).includes('Nincs ilyen csoport'), 'csoportok: üres találat');
  await box.locator('.c-gtools input').fill('');
  await myG.locator('button', { hasText: 'Megnyitás' }).click(); await p.waitForTimeout(500);
  const gh = box.locator('#cGroupHead');
  let ght = await gh.innerText();
  ok(ght.includes('Maros-torkolati pergetők') && ght.includes('Alapító vagy') && ght.includes('Csoportkihívások') && await gh.locator('button', { hasText: 'Új kihívás' }).count() === 1, 'csoportprofil: alapítóként a kezelőgombokkal');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'csoportprofil: nincs vízszintes túlcsordulás');
  await shot(p, '5b-csoportprofil');
  await gh.locator('button', { hasText: 'Szerkesztés' }).click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap select').selectOption('Tisza – Szeged'); await p.locator('#cSheetWrap button', { hasText: 'Mentés' }).click(); await p.waitForTimeout(300);
  const uc = be.db.calls.filter(c => c.path === '/rest/v1/rpc/update_community').pop();
  ok(uc && JSON.parse(uc.body).p_water === 'Tisza – Szeged' && (await gh.innerText()).includes('Tisza – Szeged'), 'csoport szerkesztése: víz és leírás (a név nem változtatható)');
  await gh.locator('button', { hasText: 'Tagok' }).click(); await p.waitForTimeout(400);
  const ms = p.locator('#cSheetWrap');
  ok((await ms.innerText()).includes('Alapító') && await ms.locator('.c-member').count() === 2, 'tagok: lista szerepekkel');
  ok(await ms.locator('.c-member', { hasText: 'szegedi_balinos' }).locator('button:not(.c-who)').count() === 0, 'tagok: magadat (az alapítót) nem lehet eltávolítani');
  await ms.locator('.c-member', { hasText: 'tiszai_jani' }).locator('button', { hasText: 'Moderátor legyen' }).click(); await p.waitForTimeout(300);
  const sr0 = be.db.calls.filter(c => c.path === '/rest/v1/rpc/set_member_role').pop();
  ok(sr0 && JSON.parse(sr0.body).uid === 'u-other' && JSON.parse(sr0.body).p_role === 'moderator', 'tagok: az alapító moderátort nevez ki');
  await ms.locator('.c-member', { hasText: 'tiszai_jani' }).locator('button', { hasText: 'Eltávolítás' }).click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap input[type=checkbox]').check(); await p.locator('#cSheetWrap button', { hasText: 'Eltávolítás' }).click(); await p.waitForTimeout(400);
  const rm = be.db.calls.filter(c => c.path === '/rest/v1/rpc/remove_member').pop();
  ok(rm && JSON.parse(rm.body).uid === 'u-other' && JSON.parse(rm.body).p_ban === true, 'tagok: eltávolítás kitiltással (megerősítés után)');
  await p.evaluate(() => window.__kapasCommunity.back()); await p.waitForTimeout(200);
  await gh.locator('button', { hasText: 'Új kihívás' }).click(); await p.waitForTimeout(150);
  const cs = p.locator('#cSheetWrap');
  await cs.locator('input[type=text]').first().fill('Decemberi csukák'); await cs.locator('select').first().selectOption('longest');
  await cs.locator('button', { hasText: 'Kihívás indítása' }).click(); await p.waitForTimeout(200);
  ok(!be.db.calls.some(c => c.path === '/rest/v1/rpc/create_challenge') && (await p.locator('#toast').innerText()).includes('halfajt'), 'új kihívás: a leghosszabb halhoz halfaj kell');
  await cs.locator('select').nth(1).selectOption('Csuka'); await cs.locator('button', { hasText: 'Kihívás indítása' }).click(); await p.waitForTimeout(400);
  const cc = be.db.calls.filter(c => c.path === '/rest/v1/rpc/create_challenge').pop(), ccb = cc && JSON.parse(cc.body);
  ok(ccb && ccb.p_community === 51 && ccb.p_metric === 'longest' && ccb.p_species === 'Csuka' && /^\d{4}-\d\d-\d\d$/.test(ccb.p_starts) && ccb.p_ends > ccb.p_starts, 'új kihívás: csoportkihívás indul (mai kezdéssel, legfeljebb 3 hónap)');
  ght = await gh.innerText();
  ok(ght.includes('Decemberi csukák') && ght.includes('A leghosszabb ellenőrzött hal · Csuka'), 'csoportkihívás: a kártyán a szabály');
  await gh.locator('.c-ch button', { hasText: 'Állás' }).click(); await p.waitForTimeout(400);
  const bt = await p.locator('#cSheetWrap').innerText();
  ok(bt.includes('Te: 2. hely, 74 cm') && await p.locator('#cSheetWrap .c-rank.me').count() === 1 && bt.includes('Mi számít?'), 'kihívás állása: saját hely kiemelve, átlátható szabály');
  await p.evaluate(() => window.__kapasCommunity.back()); await p.waitForTimeout(150);
  await gh.locator('button', { hasText: 'Csoport törlése' }).click(); await p.waitForTimeout(150);
  ok((await p.locator('#cSheetWrap').innerText()).includes('megmaradnak'), 'csoport törlése: megerősítést kér');
  await p.locator('#cSheetWrap button', { hasText: /^Törlés$/ }).click(); await p.waitForTimeout(400);
  ok(be.db.calls.some(c => c.path === '/rest/v1/rpc/delete_community') && await box.locator('.c-group', { hasText: 'Maros-torkolati pergetők' }).count() === 0, 'a saját csoport törölhető');
  await box.locator('.c-views button', { hasText: 'Ranglista' }).click(); await p.waitForTimeout(400);
  const lb = be.db.calls.filter(c => c.path === '/rest/v1/rpc/rank_board').pop(), lbb = lb && JSON.parse(lb.body);
  ok(lbb && lbb.p_species === 'Balin' && /^\d{4}-01-01$/.test(lbb.p_since) && (await box.textContent()).includes('ellenőrzött'), 'ranglista: faj és időszak szerint (idei szezon), csak ellenőrzött');
  ok(await box.locator('.c-rank').count() === 21 && await box.locator('.c-rgap').count() === 1 && (await box.locator('.c-rank.me').innerText()).includes('(te)'), 'ranglista: a top 20 után kihagyással a saját sorod, kiemelve');
  ok((await box.locator('.c-myline').innerText()).includes('Te: 34. hely (61 cm)'), 'ranglista: saját helyezés');
  ok((await box.locator('.c-how').innerText()).includes('Hogyan rangsorolunk?') && (await box.locator('.c-how').textContent()).includes('Horgászonként egy'), 'ranglista: átlátható szabály');
  await box.locator('.c-rfilt select').nth(1).selectOption('week'); await p.waitForTimeout(300);
  ok(JSON.parse(be.db.calls.filter(c => c.path === '/rest/v1/rpc/rank_board').pop().body).p_since !== lbb.p_since, 'ranglista: heti szűrés');
  await shot(p, '5c-ranglista');
  await box.locator('.c-rtabs button', { hasText: 'Kihívások' }).click(); await p.waitForTimeout(400);
  ok((await box.innerText()).includes('Téli csuka') && await box.locator('button', { hasText: 'Új közös kihívás' }).count() === 0, 'kihívások: közös kihívás listája; sima felhasználó nem indíthat közöset');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'kihívások: nincs vízszintes túlcsordulás');
  await box.locator('.c-rtabs button', { hasText: 'Ranglista' }).click(); await p.waitForTimeout(200);

  // the moderation queue (a moderator): one row per content, the decision closes all its reports
  const meRow = be.db.profiles.find(x => x.username === 'szegedi_balinos'); meRow.role = 'moderator';
  be.db.queue = [{ target_type: 'post', target_id: '120', reporters: 3, reasons: ['spam', 'offensive'], notes: ['Reklám'], first_at: new Date().toISOString(), hidden: true, preview: 'Vegyél csalit itt', author_id: 'u-other', author: 'tiszai_jani' }];
  await p.reload(); await p.waitForTimeout(400); await p.locator('.tabbar button[data-tab="more"]').click(); await p.waitForTimeout(800);
  await p.locator('#meSec button', { hasText: 'Moderálás' }).click(); await p.waitForTimeout(600);
  const mq = await box.innerText();
  ok(mq.includes('Moderációs sor') && mq.includes('3 jelentő') && mq.includes('most rejtve') && mq.includes('Vegyél csalit itt') && mq.includes('Reklám'), 'moderációs sor: tartalmanként, jelentőszámmal, előnézettel');
  await box.locator('.c-report button', { hasText: 'Rejtve marad' }).click(); await p.waitForTimeout(300);
  const rv = be.db.calls.filter(c => c.path === '/rest/v1/rpc/review_target').pop();
  ok(rv && JSON.parse(rv.body).tid === '120' && JSON.parse(rv.body).keep_hidden === true && (await box.innerText()).includes('Nincs nyitott jelentés'), 'moderációs döntés: elrejtve, a sor kiürül');
  meRow.role = 'user';

  // Profil tab: the community card, edit, export, account deletion
  await p.locator('.tabbar button[data-tab="more"]').click(); await p.waitForTimeout(700);
  const meSec = p.locator('#meSec');
  ok(await meSec.isVisible() && (await meSec.innerText()).includes('@szegedi_balinos'), 'Profil: a közösségi fiók kártyája'); await shot(p, '6-profil');
  const chTog = meSec.locator('label.g-opt', { hasText: 'Új kihívás' }).locator('input');
  ok(await chTog.count() === 1 && !(await chTog.isChecked()), 'értesítés: az új kihívásról szóló alapból kikapcsolva, és szabályozható');
  await meSec.locator('textarea').first().fill('Szegedi pergető, balin és süllő.');
  await p.evaluate(() => window.__fnGo('more')); await p.waitForTimeout(300);
  ok((await meSec.locator('textarea').first().inputValue()) === 'Szegedi pergető, balin és süllő.', 'profil szerkesztése: az app újrarajzolása nem törli a félig kitöltött űrlapot');
  await meSec.locator('button', { hasText: 'Mentés' }).first().click(); await p.waitForTimeout(300);
  ok(be.db.profiles.find(x => x.username === 'szegedi_balinos').bio === 'Szegedi pergető, balin és süllő.', 'profil szerkesztése mentve');
  // profile picture: a square JPEG into the own folder, shown in the avatar
  const png = require('path').join(require('os').tmpdir(), 'kapas-avatar.png');
  require('fs').writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEUlEQVR42mNk+M9QzwAEjDAGACCDAv8cI7IoAAAAAElFTkSuQmCC', 'base64'));
  await meSec.locator('input[type=file]').setInputFiles(png); await p.waitForTimeout(800);
  const av = be.db.uploads.filter(x => /avatar-/.test(x.path)).pop(), mine = be.db.profiles.find(x => x.username === 'szegedi_balinos');
  ok(av && /^11111111-1111-1111-1111-111111111111\/avatar-[a-z0-9]+\.jpg$/.test(av.path) && av.type === 'image/jpeg' && mine.avatar_path === av.path, 'profilkép: JPEG a saját mappába, a profil rá mutat');
  ok(await meSec.locator('.c-av img').count() === 1 && (await meSec.locator('.c-av img').getAttribute('src')).includes(av.path), 'profilkép: megjelenik');
  await meSec.locator('button', { hasText: 'Profilkép törlése' }).click(); await p.waitForTimeout(400);
  ok(mine.avatar_path === null && be.db.calls.some(c => c.path === '/storage/v1/object/post-images' && c.m === 'DELETE' && c.body.includes(av.path)), 'profilkép törlése: a fájl is törlődik');
  const dl = p.waitForEvent('download', { timeout: 3000 }).catch(() => null);
  await meSec.locator('button', { hasText: 'Adataim letöltése' }).click(); const d = await dl;
  ok(d && d.suggestedFilename() === 'kapas-kozosseg-adataim.json', 'adatexport: letölthető JSON');
  await meSec.locator('button', { hasText: 'Közösségi fiók törlése' }).click(); await p.waitForTimeout(150);
  await p.locator('#cSheetWrap input').fill('rossz'); await p.locator('#cSheetWrap button', { hasText: 'Végleges törlés' }).click(); await p.waitForTimeout(150);
  ok(!be.db.calls.some(c => c.path === '/rest/v1/rpc/delete_my_account'), 'fióktörlés: rossz megerősítésnél nem történik semmi');
  const ownBefore = be.db.uploads.filter(x => x.path.startsWith('11111111-1111-1111-1111-111111111111/')).map(x => x.path);
  be.db.failDelete = 1;
  await p.locator('#cSheetWrap input').fill('szegedi_balinos'); await p.locator('#cSheetWrap button', { hasText: 'Végleges törlés' }).click(); await p.waitForTimeout(600);
  ok(!be.db.calls.some(c => c.path === '/rest/v1/rpc/delete_my_account') && (await p.locator('#toast').innerText()).includes('nem sikerült'), 'fióktörlés: ha a képek törlése nem sikerül, a fiókot sem törli (nem marad gazdátlan kép)');
  await p.locator('#cSheetWrap button', { hasText: 'Végleges törlés' }).click(); await p.waitForTimeout(600);
  ok(ownBefore.length >= 1 && be.db.calls.some(c => c.path === '/storage/v1/object/list/post-images') && ownBefore.every(x => be.db.calls.some(c => c.m === 'DELETE' && c.path === '/storage/v1/object/post-images' && c.body.includes(x))),
    'fióktörlés: a saját mappa minden képe törlődik (' + ownBefore.length + ')');
  ok(be.db.calls.some(c => c.path === '/rest/v1/rpc/delete_my_account') && !(await p.evaluate(() => localStorage.getItem('fogasnaplo.kozosseg'))) &&
    (await p.evaluate(() => JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.length)) === 1, 'fióktörlés: a szerveren törölve, kijelentkezve, a napló megmaradt');

  // offline: a clear message, the log keeps working
  await p.evaluate(() => localStorage.setItem('fogasnaplo.kozosseg', JSON.stringify({ access: 'tok9', refresh: 'ref9', exp: Date.now() + 3e6, uid: 'x', email: 'a@b.c' })));
  await p.reload(); await p.waitForTimeout(500);
  // on the phone community.js is a local file; here it comes from the test server, so it is loaded before the network goes
  await p.evaluate(() => new Promise(r => { const sc = document.createElement('script'); sc.src = 'community.js'; sc.onload = r; document.head.append(sc) }));
  await ctx.setOffline(true); await p.unroute(SB + '/**'); await p.locator('.tabbar button[data-tab="community"]').click(); await p.waitForTimeout(800);
  ok(/Nincs internet|nem érhető el/.test(await p.locator('#community').innerText()) && await p.locator('#community button', { hasText: 'Újra' }).count() === 1, 'internet nélkül: érthető üzenet és „Újra” gomb');
  await p.locator('.tabbar button[data-tab="list"]').click();
  ok(await p.locator('.citem').count() === 1, 'internet nélkül a napló működik');
  await ctx.setOffline(false);
  // no horizontal overflow on the community screens at 320 px
  await p.setViewportSize({ width: 320, height: 700 });
  await p.evaluate(() => localStorage.removeItem('fogasnaplo.kozosseg')); await p.reload(); await p.waitForTimeout(400);
  await p.locator('.tabbar button[data-tab="community"]').click(); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320 px: a belépő képernyő nem lóg ki');
  // ---------- 3. phone notifications (Android bridge): opt-in, and the single-use refresh token passed both ways ----------
  {
    const be2 = backend(), U = '11111111-1111-1111-1111-111111111111';
    be2.db.users.push({ id: U, email: 'horgasz@example.com' }); be2.db.profiles.push({ id: U, username: 'szegedi_balinos', role: 'user', fav_species: [], notify: {} });
    const c3 = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }); const q = await c3.newPage(); q.on('pageerror', e => errs.push(e.message));
    await q.route(SB + '/**', r => be2.handle(r)); await q.route('https://**/*', r => r.request().url().startsWith(SB) ? r.fallback() : r.abort());
    await q.addInitScript(({ SB, KEY, U }) => {
      window.__kapasCfg = { url: SB, key: KEY }; window.__poll = [];
      window.FogasnaploAndroid = { setCommunityPoll(j) { window.__poll.push(JSON.parse(j)) }, communitySession() { return localStorage.getItem('__nat') || '{}' },
        canNotify() { return true }, saveThumb() { return '' }, cleanup() {}, setReminders() {}, getLocation() {} };
      if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1);
      localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [], lures: [{ id: 'l1', name: 'Wobbler 7 cm', type: 'wobbler' }, { id: 'l2', name: 'Gumihal 10 cm', type: 'gumi' }] }));
      localStorage.setItem('fogasnaplo.kozosseg', JSON.stringify({ access: 'tok1', refresh: 'refOLD', exp: Date.now() + 3e6, uid: U, email: 'horgasz@example.com', saved: 1000 }));
    }, { SB, KEY, U });
    await q.goto(PAGE); await q.waitForTimeout(300);
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(800);
    const tg = q.locator('#meSec label', { hasText: 'Értesítés a telefonra' });
    ok(await tg.count() === 1 && !(await tg.locator('input').isChecked()), 'telefonos értesítés: Androidon kapcsoló, alapból ki');
    await q.locator('#meSec .pill', { hasText: 'Gumihal 10 cm' }).click(); await q.locator('#meSec button', { hasText: /^Mentés$/ }).click(); await q.waitForTimeout(400);
    const pl = JSON.parse(be2.db.calls.filter(c => c.path === '/rest/v1/profiles' && c.m === 'PATCH').pop().body);
    ok(JSON.stringify(pl.fav_lures) === '["Gumihal 10 cm"]', 'kedvenc csalik: a Csalitárból választható, csak a név megy a profilba');
    await tg.locator('input').check(); await q.waitForTimeout(400);
    let last = (await q.evaluate(() => window.__poll)).pop();
    ok(last && last.on === true && last.url === SB && last.key === KEY && last.refresh === 'refOLD' && last.lastId === 0 && !JSON.stringify(last).includes('service_role'),
      'bekapcsolva: a natív rész a címet, a publikus kulcsot és a frissítő tokent kapja');
    // the native side renewed the session meanwhile: the page must use that token, never its own used one
    await q.evaluate(() => localStorage.setItem('__nat', JSON.stringify({ refresh: 'refNATIVE', saved: Date.now() })));
    await q.reload(); await q.waitForTimeout(300); await q.locator('.tabbar button[data-tab="community"]').click(); await q.waitForTimeout(800);
    const tok = be2.db.calls.filter(c => c.path === '/auth/v1/token');
    ok(tok.length >= 1 && tok[0].body.includes('refNATIVE') && !tok.some(c => c.body.includes('refOLD')), 'a natív oldal újabb tokenjét használja (a régit nem)');
    last = (await q.evaluate(() => window.__poll)).pop();
    ok(last && last.on && /^ref\d+$/.test(last.refresh) && last.refresh !== 'refNATIVE', 'a megújított tokent visszaadja a natív résznek');
    await q.locator('.tabbar button[data-tab="more"]').click(); await q.waitForTimeout(600);
    await q.locator('#meSec button', { hasText: 'Kijelentkezés' }).click(); await q.waitForTimeout(300);
    last = (await q.evaluate(() => window.__poll)).pop();
    ok(last && last.on === false && !(await q.evaluate(() => localStorage.getItem('fogasnaplo.kozpush'))), 'kijelentkezéskor a telefonos figyelés leáll');
    await c3.close();
  }
  ok(errs.length === 0, 'nincs JS-hiba' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
  console.log(fails ? fails + ' HIBA' : 'Közösség: MIND RENDBEN');
  process.exit(fails ? 1 : 0);
})();
