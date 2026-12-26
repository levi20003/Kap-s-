// The stand-in for the Supabase HTTP API (auth, PostgREST, storage) that the community tests talk to through page.route, and the small web server with the app's page.
// A test double only; the real permission rules are tested on PostgreSQL in tests/db.
const path = require('path'), fs = require('fs');
const ASSETS = path.resolve(__dirname, '../app/src/main/assets');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const serve = port => { require('http').createServer((q, r) => { const f = path.join(ASSETS, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ASSETS) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(port, '127.0.0.1').unref(); return `http://127.0.0.1:${port}/index.html` };
const SB = 'https://kapas-teszt.supabase.co', KEY = 'anon-publishable-key';
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

function backend() {
  const db = { users: [], profiles: [], posts: [], likes: [], comments: [], reports: [], members: [], uploads: [], calls: [], sessions: 0, saves: [], failDelete: 0, queue: [], roles: {}, notes: [], refresh: null, valid: null, busy: 0, signFail: 0, linkGen: 1, down: false,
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
    const grant = () => { db.valid = 'tok' + (++db.sessions); db.refresh = 'ref' + db.sessions; return reply(200, { access_token: db.valid, refresh_token: db.refresh, expires_in: 3600, user: db.users[0] }) };
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (db.down) return route.abort();
    if (u.pathname.startsWith('/storage/v1/object/sign/') && m === 'GET') return u.searchParams.get('token') === 't' + db.linkGen ? route.fulfill({ status: 200, contentType: 'image/jpeg', body: JPEG }) : reply(400, { statusCode: '400', error: 'InvalidJWT', message: '"exp" claim timestamp check failed' }); // a signed URL needs no key, and it expires
    if (h.apikey !== KEY) return reply(401, { message: 'no apikey' });
    const p = u.pathname;
    if (p === '/auth/v1/otp') return reply(200, {});
    if (p === '/auth/v1/verify') { const j = json(); if (j.token !== '123456') return reply(403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      if (!db.users.length) db.users.push({ id: '11111111-1111-1111-1111-111111111111', email: j.email });
      return grant() }
    // a refresh token works once: with a used one the real server ends the whole session (outside its short reuse interval)
    if (p === '/auth/v1/token') { if (db.busy > 0) { db.busy--; return reply(429, { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }) }
      const used = json().refresh_token; if (db.refresh && used !== db.refresh) { db.refresh = 'nincs'; db.valid = 'nincs'; return reply(400, { code: 400, error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' }) }
      await new Promise(r => setTimeout(r, 60)); return grant() }
    if (p === '/auth/v1/logout') return reply(204);
    if (!/^Bearer tok\d+$/.test(h.authorization || '') || (db.valid && h.authorization !== 'Bearer ' + db.valid)) return reply(401, { code: 'PGRST303', message: 'JWT expired' });
    if (p.startsWith('/storage/v1/object/sign/')) { const j = json(); return reply(200, j.paths.map(x => ({ path: x, signedURL: '/object/sign/post-images/' + x + '?token=t' + db.linkGen }))) }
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
    if (t === 'profiles' && m === 'POST') { const j = json(); if (db.profiles.some(x => x.username === j.username)) return reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_key"' });
      db.profiles.push({ role: 'user', fav_species: [], fav_lures: [], notify: {}, ...j }); return reply(201) }
    if (t === 'profiles' && m === 'PATCH') { Object.assign(db.profiles.find(x => x.id === uid()), json()); return reply(204) }
    if (t === 'community_members' && m === 'GET') { const sel = q.get('select') || '', cid = +(q.get('community_id') || '').replace('eq.', ''), g = groups.find(x => x.id === cid);
      if (sel === 'role') return reply(200, db.members.includes(cid) ? [{ role: g && g.created_by === uid() ? 'moderator' : 'member' }] : []);
      if (sel.includes('profile:') && !db.members.includes(cid)) return reply(200, []); // 0007: only for the members
      if (sel.includes('profile:')) return reply(200, [{ user_id: uid(), role: 'moderator', joined_at: '2026-12-01', profile: pick(db.profiles.find(x => x.id === uid()), PUBLIC) },
        { user_id: 'u-other', role: 'member', joined_at: '2026-12-02', profile: pick(db.profiles.find(x => x.id === 'u-other'), PUBLIC) }]);
      return reply(200, db.members.map(c => ({ community_id: c, role: db.roles[c] || 'member' }))) }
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
      if (q.get('id')) rows = rows.filter(r => 'eq.' + r.id === q.get('id'));
      const grp = and.match(/community_id\.eq\.(\d+)/); if (grp) rows = rows.filter(r => r.community_id === +grp[1]);
      if (and.includes('saved.is.true')) rows = rows.filter(r => db.saves.includes(r.id));
      if (sp) rows = rows.filter(r => r.catch && r.catch.species === sp[1]);
      return reply(200, rows.slice(0, +q.get('limit') || 20).map(feedRow));
    }
    if (t === 'posts' && m === 'POST') { const j = json(); if (/HIBA_TESZT/.test(j.body)) return reply(400, { code: 'P0001', message: 'A szöveg nem megengedett kifejezést tartalmaz.' }); const post = { id: 900 + db.posts.length, author_id: uid(), like_count: 0, comment_count: 0, created_at: new Date().toISOString(), record_verified: false, ...j };
      db.posts.push(post); return reply(201) }
    if (t === 'posts' && m === 'GET') return reply(200, db.posts.filter(x => x.author_id === uid()).map(x => ({ images: x.images })));
    if (t === 'likes' && m === 'POST') { db.likes.push({ post_id: json().post_id, user_id: uid() }); return reply(201) }
    if (t === 'likes' && m === 'DELETE') { db.likes = db.likes.filter(l => !(String(l.post_id) === q.get('post_id').replace('eq.', ''))); return reply(204) }
    if (t === 'comments' && m === 'GET') { const pid = +q.get('post_id').replace('eq.', ''); return reply(200, db.comments.filter(c => c.post_id === pid).map(c => ({ ...c, author: db.profiles.find(x => x.id === c.author_id) }))) }
    if (t === 'comments' && m === 'POST') { const j = json(); if (/^adatbázishiba$/.test(j.body)) return reply(400, { code: '22P02', message: 'invalid input syntax for type bigint' }); if (/fasz/.test(j.body)) return reply(400, { code: 'P0001', message: 'A szöveg nem megengedett kifejezést tartalmaz.' });
      db.comments.push({ id: db.comments.length + 1, author_id: uid(), created_at: new Date().toISOString(), ...j }); return reply(201) }
    if (t === 'comments' && m === 'DELETE') { const id = +q.get('id').replace('eq.', ''), c = db.comments.find(x => x.id === id); db.comments = db.comments.filter(x => x !== c); return reply(204) }
    if (t === 'rpc/moderate_post') { const j = json(), x = db.posts.find(y => y.id === j.pid); if (j.hide != null) { x.hidden = j.hide; x.hidden_by = j.hide ? 'group' : null } return reply(204) }
    if (t === 'notifications' && m === 'GET' && !h.range) return reply(200, db.notes.map(n => ({ ...n, actor: db.profiles.some(x => x.id === n.actor_id) ? pick(db.profiles.find(x => x.id === n.actor_id), ['username', 'display_name', 'avatar_path']) : null })));
    if (t === 'notifications' && m === 'PATCH') { db.notes.forEach(n => n.read_at = n.read_at || new Date().toISOString()); return reply(204) }
    if (t === 'follows' && m === 'GET' && (q.get('status') || '') === 'eq.pending') return reply(200, db.requests || []);
    if (t === 'reports' && m === 'POST') { const j = json(); if (db.reports.some(r => r.target_type === j.target_type && r.target_id === j.target_id)) return reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "reports_once_idx"' });
      db.reports.push(j); return reply(201) }
    if (t.startsWith('notifications') || t.startsWith('follows') || t.startsWith('blocks')) {
      if (h.range) return reply(200, [], { 'content-range': '0-0/0' }); return reply(200, []) }
    if (t === 'rpc/create_community') { const j = json(); if (groups.some(g => g.name.toLowerCase() === j.p_name.toLowerCase())) return reply(400, { code: 'P0001', message: 'Ilyen nevű csoport már van.' });
      const g = { id: 50 + groups.length, slug: 'g' + groups.length, name: j.p_name, description: j.p_description, is_official: false, member_count: 1, created_by: uid() }; groups.push(g); db.members.push(g.id); return reply(200, g.id) }
    if (t === 'rpc/delete_community') { const id = json().cid; groups = groups.filter(g => g.id !== id); return reply(204) }
    if (t === 'rpc/export_my_data') return reply(200, { profile: db.profiles.find(x => x.id === uid()), posts: db.posts.filter(x => x.author_id === uid()) });
    if (t === 'rpc/delete_my_account') { db.profiles = db.profiles.filter(x => x.id !== uid()); db.users = []; return reply(204) }
    return reply(404, { message: 'nincs ilyen végpont a tesztben: ' + m + ' ' + t });
  }
  return { db, handle };
}

module.exports = { serve, SB, KEY, JPEG, backend };
