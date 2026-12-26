// Community client tests, second part: a user who is already signed in: the one-time refresh token, expired picture links, notices, moderation in a group, own comments,
// no internet. Each case has its own stand-in server and page, two run at a time; ONLY=<part of the name>: just those. Run: cd tests && node community2.test.js
const { chromium } = require('playwright'), { serve, SB, KEY, JPEG, backend } = require('./alszerver');
const PAGE = serve(17881);
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'OK   ' : 'FAIL ') + m + (c || x === undefined ? '' : ' | ' + JSON.stringify(x))); if (!c) fails++; };

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), errs = [];
  const U = '11111111-1111-1111-1111-111111111111';
  const start = async (o = {}) => { // a fresh page of a signed-in user; o.exp: the access token has run out, o.native: with the Android bridge
    const be = backend(); be.db.users.push({ id: U, email: 'horgasz@example.com' }); be.db.profiles.push({ id: U, username: 'szegedi_balinos', role: 'user', fav_species: [], fav_lures: [], notify: {}, ...(o.profile || {}) });
    be.db.sessions = 1; be.db.valid = o.exp ? 'lejárt' : 'tok1'; be.db.refresh = 'ref1'; if (o.setup) o.setup(be.db);
    const c = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } }), q = await c.newPage(); q.setDefaultTimeout(4000); q.on('pageerror', e => errs.push(e.message));
    await q.route(SB + '/**', r => be.handle(r)); await q.route('https://**/*', r => r.request().url().startsWith(SB) ? r.fallback() : r.abort());
    await q.addInitScript(({ SB, KEY, U, o, JPEG }) => { window.__kapasCfg = { url: SB, key: KEY }; window.__saved = [];
      if (o.native) window.FogasnaploAndroid = { saveBackup(j, n) { window.__saved.push([n, j]) }, copyText(t) { window.__copied = t }, saveThumb() { return '' }, cleanup() {}, setReminders() {}, getLocation() {}, deviceId() { return sessionStorage.getItem('telefon') || 'egyik' }, setCommunityPoll(j) { window.__poll = j } };
      if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', 1); localStorage.setItem('fogasnaplo.welcome', '1');
      localStorage.setItem('fogasnaplo.v1', JSON.stringify({ species: [{ id: 's1', name: 'Balin' }], catches: [{ id: 'c1', sp: 's1', at: '2026-11-10T06:00:00.000Z', y: 2026, t: true, l: 58, lure: 'Wobbler 7 cm' }] }));
      if (!o.out) localStorage.setItem('fogasnaplo.kozosseg', JSON.stringify({ access: 'tok1', refresh: 'ref1', exp: Date.now() + (o.exp ? -1000 : 3e6), uid: U, email: 'horgasz@example.com', saved: 1000 }));
    }, { SB, KEY, U, o: { exp: o.exp, native: o.native, out: o.out }, JPEG: JPEG.toString('base64') });
    await q.goto(PAGE); await q.waitForTimeout(300);
    const tab = async (n, ms = 700) => { await q.locator('.tabbar button[data-tab="' + n + '"]').click(); await q.waitForTimeout(ms) }, box = q.locator('#community'), sheet = q.locator('#cSheetWrap');
    const calls = (path, m) => be.db.calls.filter(x => x.path === path && (!m || x.m === m)), signedIn = () => q.evaluate(() => !!localStorage.getItem('fogasnaplo.kozosseg'));
    return { be, db: be.db, c, q, tab, box, sheet, calls, signedIn, toast: () => q.locator('#toast').innerText(), end: () => c.close() };
  };
  const parts = [], part = (name, f) => { if (!process.env.ONLY || name.includes(process.env.ONLY)) parts.push(async () => { try { await f() } catch (e) { ok(false, name + ' megszakadt: ' + e.message.split('\n')[0]) } }) };
  const later = min => { const D = Date.now.bind(Date); Date.now = () => D() + min * 60000 }; // the page's clock jumps ahead

  part('lejárt belépés', async () => { const x = await start({ exp: true }); await x.tab('community', 900);
    ok(x.calls('/auth/v1/token').length === 1 && await x.signedIn() && await x.box.locator('.c-post').count() === 20, 'lejárt belépés: a párhuzamos kérések egyetlen közös megújítást használnak, a felhasználó bent marad (' + x.calls('/auth/v1/token').length + ')'); await x.end() });
  part('menet közben', async () => { const x = await start(); await x.tab('community', 700); x.db.valid = 'más'; // refused in the middle, by several requests at once
    await x.box.locator('.c-views button', { hasText: 'Csoportok' }).click(); await x.box.locator('.c-views button', { hasText: 'Feed' }).click(); await x.q.waitForTimeout(900);
    ok(x.calls('/auth/v1/token').length === 1 && await x.signedIn() && await x.box.locator('.c-post').count() === 20, 'menet közben lejárt belépés: egy megújítás, a kérések megismétlődnek (' + x.calls('/auth/v1/token').length + ')'); await x.end() });
  part('túl sok kérés', async () => { const x = await start({ exp: true, setup: d => { d.busy = 1 } }); await x.tab('community', 900);
    const said = await x.box.innerText(); ok(await x.signedIn() && said.includes('Túl sok kérés'), 'túl sok kérés (429) a megújításnál: üzenet, de nem lépteti ki');
    await x.box.locator('button', { hasText: 'Újra' }).first().click(); await x.q.waitForTimeout(900); ok(await x.box.locator('.c-post').count() === 20, 'az „Újra” gomb után megy tovább'); await x.end() });
  part('visszavont belépés', async () => { const x = await start({ exp: true, setup: d => { d.refresh = 'másik' } }); await x.tab('community', 900);
    ok(!(await x.signedIn()) && (await x.box.innerText()).includes('Lépj be a Közösségbe') && (await x.toast()).includes('Lejárt a bejelentkezés'), 'visszavont belépés: kilép, és rögtön a belépő képernyő jön, magyarázattal'); await x.end() });
  part('képcímek', async () => { const x = await start(); await x.tab('community', 900); const pic = x.box.locator('.c-post', { hasText: 'Hajnali balin' }).locator('.c-imgs img');
    const shown = () => pic.evaluate(e => e.complete && e.naturalWidth > 0).catch(() => false); await pic.scrollIntoViewIfNeeded(); await x.q.waitForTimeout(300); const first = await shown();
    x.db.linkGen = 2; await x.q.evaluate(later, 61); await x.box.locator('.c-views button', { hasText: 'Csoportok' }).click(); await x.q.waitForTimeout(300); await x.box.locator('.c-views button', { hasText: 'Feed' }).click(); await x.q.waitForTimeout(900);
    await pic.scrollIntoViewIfNeeded().catch(() => {}); await x.q.waitForTimeout(400);
    ok(first && await shown() && (await pic.getAttribute('src')).includes('token=t2'), 'egy óra múlva: a lejárt képcím helyett újat kér, a fotó látszik');
    x.db.linkGen = 3; const n0 = x.calls('/storage/v1/object/sign/post-images', 'POST').length; await pic.evaluate(e => { e.src = e.src + '&x=1' }); await x.q.waitForTimeout(700);
    ok(await shown() && (await pic.getAttribute('src')).includes('token=t3') && x.calls('/storage/v1/object/sign/post-images', 'POST').length === n0 + 1, 'be nem töltődő kép: egyszer új címet kér, és azzal megjelenik'); await x.end() });
  part('megosztás', async () => { const x = await start(); await x.tab('list', 200); await x.q.locator('.citem').first().click(); await x.q.waitForTimeout(200); await x.q.locator('#shareCommunity').click(); await x.q.waitForTimeout(1200);
    ok(await x.sheet.count() === 1 && (await x.sheet.innerText()).includes('Fogás megosztása'), 'megosztás a naplóból a Közösség megnyitása előtt: nem kér újra belépést, a megosztó lap jön'); await x.end() });
  part('megosztás profil nélkül', async () => { const x = await start({ setup: d => { d.profiles = d.profiles.filter(y => y.username !== 'szegedi_balinos') } }); await x.tab('list', 200); await x.q.locator('.citem').first().click(); await x.q.waitForTimeout(200); await x.q.locator('#shareCommunity').click(); await x.q.waitForTimeout(1000);
    ok((await x.toast()).includes('hozd létre a profilod') && (await x.box.innerText()).includes('Hozd létre a profilod'), 'megosztás profil nélkül: azt kéri, ami hiányzik'); await x.end() });
  part('adatkivitel', async () => { const x = await start({ native: true }); await x.tab('more', 900); await x.q.locator('#meSec button', { hasText: 'Adataim letöltése' }).click(); await x.q.waitForTimeout(400);
    const s = await x.q.evaluate(() => [window.__saved, window.__copied]); ok(s[0].length === 1 && s[0][0][0] === 'kapas-kozosseg-adataim.json' && JSON.parse(s[0][0][1]).profile && !s[1], 'adataim letöltése Androidon: fájlba menthető (mentés másként), nem a vágólapra megy'); await x.end() });
  part('profil net nélkül', async () => { // offline on the Profil tab: a message and a button, not an endless row of requests
    const x = await start({ setup: d => { d.down = true } }); await x.tab('more', 900); const me = x.q.locator('#meSec'), n1 = x.calls('/rest/v1/profiles').length, text = await me.innerText();
    await x.q.waitForTimeout(700); const n2 = x.calls('/rest/v1/profiles').length;
    ok(n1 <= 3 && n2 === n1 && /nem érhető el|Nincs internet/.test(text) && !text.includes('Betöltés'), 'Profil internet nélkül: üzenet, és nem kérdez a végtelenségig (' + n1 + ', majd ' + n2 + ' kérés)');
    x.db.down = false; await me.locator('button', { hasText: 'Újra' }).click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(900); ok((await me.innerText()).includes('@szegedi_balinos'), 'az „Újra” gombbal a fiók megjelenik'); await x.end() });
  part('hozzászólás törlése', async () => { // own comment, somebody else's under the own post
    const x = await start({ setup: d => { d.comments = [{ id: 1, post_id: 124, author_id: 'u-other', body: 'Szép balin!', created_at: '2026-12-01T08:00:00Z' }, { id: 2, post_id: 124, author_id: U, body: 'Elgépelt hozzászólás', created_at: '2026-12-01T09:00:00Z' }]; d.posts.find(y => y.id === 124).comment_count = 2 } });
    await x.tab('community', 900); const card = x.box.locator('.c-post', { hasText: 'Hajnali balin' }); await card.locator('.c-act').nth(1).click(); await x.q.waitForTimeout(500);
    const mine = x.sheet.locator('.c-comment', { hasText: 'Elgépelt' }), his = x.sheet.locator('.c-comment', { hasText: 'Szép balin' }); const only = await mine.locator('button', { hasText: 'Törlés' }).count() === 1 && await his.locator('button', { hasText: 'Törlés' }).count() === 0;
    await mine.locator('button', { hasText: 'Törlés' }).click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(100); const asked = x.calls('/rest/v1/comments', 'DELETE').length === 0; await mine.locator('button', { hasText: 'Igen, törlöm' }).click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(500);
    ok(only && asked && x.db.comments.length === 1 && await x.sheet.locator('.c-comment').count() === 1 && (await card.locator('.c-act').nth(1).innerText()).trim() === '1', 'saját hozzászólás: megerősítés után törölhető, a számláló csökken; a másé nem');
    await x.sheet.locator('.c-compose textarea').fill('adatbázishiba'); await x.sheet.locator('.c-send').click(); await x.q.waitForTimeout(400); const said = await x.toast();
    ok(said === 'A szerver nem fogadta el a kérést (400, 22P02).', 'váratlan szerverhiba: magyarul, a kódjával, nem az adatbázis angol szövege', said); await x.end() });
  part('értesítések', async () => { // notices lead to what they are about
    const note = (id, o) => ({ id, user_id: U, kind: 'like', actor_id: 'u-other', post_id: null, community_id: null, text: null, read_at: null, created_at: '2026-12-02T08:00:00Z', ...o });
    const x = await start({ setup: d => { d.notes = [note(1, { kind: 'comment', post_id: 124 }), note(2, { post_id: 777 }), note(3, { kind: 'invite', community_id: 1 }), note(4, { kind: 'follow', text: 'elfogadta a követési kérelmedet' }), note(5, { kind: 'moderation', actor_id: null, post_id: 124, text: 'Egy bejegyzésedet a moderátor elrejtette.' }), note(6, { kind: 'follow_request' }), note(7, { kind: 'challenge', community_id: 1, text: 'Új kihívás: Decemberi süllők' }), note(8, { kind: 'like', actor_id: 'u-rejtett', post_id: 124 })];
      d.comments = [{ id: 1, post_id: 124, author_id: 'u-other', body: 'Szép balin!', created_at: '2026-12-01T08:00:00Z' }]; d.requests = [{ follower_id: 'u-other', who: { username: 'tiszai_jani', display_name: 'Jani' } }] } });
    await x.tab('community', 900); const notes = async () => { await x.box.locator('.c-bell').click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(500) }, row = n => x.box.locator('.c-note').nth(n); await notes();
    const txt = await x.box.locator('.c-notes').innerText(); ok(txt.includes('Jani elfogadta a követési kérelmedet') && /(^|\n)Egy bejegyzésedet a moderátor elrejtette/.test(txt) && /(^|\n)Új kihívás: Decemberi/.test(txt) && /(^|\n)Valaki kedvelte a bejegyzésed/.test(txt), 'értesítések: ki és mit; a moderátoré és a kihívásé név nélkül, akié nem látszik, az „Valaki”', txt);
    await row(0).click(); await x.q.waitForTimeout(700);
    ok(await x.box.locator('.c-post').count() === 1 && (await x.box.locator('.c-post').innerText()).includes('Hajnali balin') && await x.sheet.count() === 1 && (await x.sheet.innerText()).includes('Szép balin!'), 'hozzászólásról szóló értesítés: a bejegyzés és a hozzászólásai nyílnak meg');
    await x.q.evaluate(() => window.__fnBack()); await x.q.evaluate(() => window.__fnBack()); await x.q.waitForTimeout(500); ok(await x.box.locator('.c-note').count() === 8, 'a Vissza gomb az értesítésekhez visz vissza');
    await row(1).click(); await x.q.waitForTimeout(600); ok(await x.box.locator('.c-post').count() === 0 && (await x.box.innerText()).includes('már nem érhető el'), 'értesítés törölt bejegyzésről: érthető üzenet, nem üres oldal'); await x.q.evaluate(() => window.__fnBack()); await x.q.waitForTimeout(500);
    await row(2).click(); await x.q.waitForTimeout(600); ok((await x.box.locator('#cGroupHead').innerText().catch(() => '')).includes('Tisza horgászai'), 'csoportról szóló értesítés: a csoport nyílik meg'); await notes();
    await row(5).click(); await x.q.waitForTimeout(900); ok(await x.q.locator('#tab-more').isVisible() && /követési kérelmek/i.test(await x.q.locator('#meSec').innerText()), 'követési kérelem: oda visz, ahol elfogadható'); await x.end() });
  part('csoportmoderátor', async () => { // a group's moderator hides and brings back in the own group; what the Kapás moderators hid is not theirs to bring back
    const x = await start({ setup: d => { d.members = [1]; d.roles = { 1: 'moderator' }; d.posts.push({ id: 201, author_id: 'u-other', kind: 'talk', community_id: 1, body: 'Csoportos beszélgetés', images: [], catch: null, like_count: 0, comment_count: 0, created_at: '2026-12-03T08:00:00Z' },
      { id: 202, author_id: 'u-other', kind: 'talk', community_id: 1, body: 'Az üzemeltető rejtette el', images: [], catch: null, like_count: 0, comment_count: 0, created_at: '2026-12-02T08:00:00Z', hidden: true, hidden_by: 'staff' },
      { id: 203, author_id: U, kind: 'talk', community_id: null, body: 'A saját, jelentett bejegyzésem', images: [], catch: null, like_count: 0, comment_count: 0, created_at: '2026-12-02T07:00:00Z', hidden: true, hidden_by: 'reports' }) } });
    await x.tab('community', 900); const card = t => x.box.locator('.c-post', { hasText: t }), menu = async t => { await card(t).locator('.c-more').click(); await x.q.waitForTimeout(150); return x.sheet.innerText() }, shut = () => x.q.evaluate(() => window.__fnBack());
    const m1 = await menu('Csoportos beszélgetés'); await x.sheet.locator('button', { hasText: 'Elrejtés a csoportban' }).click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(400); const hid = await card('Csoportos beszélgetés').innerText();
    ok(m1.includes('Elrejtés a csoportban') && !m1.includes('Rekord') && x.db.posts.find(y => y.id === 201).hidden === true && hid.includes('a csoport moderátora'), 'csoportmoderátor: a saját csoportjában elrejthet, a kártya kiírja, ki rejtette el');
    await menu('Csoportos beszélgetés'); await x.sheet.locator('button', { hasText: 'Visszaállítás' }).click({ timeout: 2000 }).catch(() => {}); await x.q.waitForTimeout(400); ok(x.db.posts.find(y => y.id === 201).hidden === false && !(await card('Csoportos beszélgetés').innerText()).includes('Rejtve'), 'csoportmoderátor: amit ő rejtett el, vissza is hozhatja');
    const m2 = await menu('Az üzemeltető rejtette el'); ok(!m2.includes('Visszaállítás') && !m2.includes('Elrejtés') && (await card('Az üzemeltető rejtette el').innerText()).includes('a Kapás moderátora'), 'amit a Kapás moderátora rejtett el, azt a csoportmoderátor nem hozhatja vissza'); await shut();
    const m3 = await menu('Tipp #20'); ok(!m3.includes('Elrejtés'), 'csoporton kívüli bejegyzésnél nincs moderátori gomb'); await shut();
    const own = await card('A saját, jelentett').innerText(); ok(own.includes('több horgász jelentette') && own.includes('Visszajelzés'), 'saját elrejtett bejegyzés: látja, miért, és hová írhat'); await x.end() });
  part('tagok kívülről', async () => { // outside the group: the number, not the names
    const x = await start(); await x.tab('community', 700); await x.box.locator('.c-views button', { hasText: 'Csoportok' }).click(); await x.q.waitForTimeout(400); await x.box.locator('.c-group button', { hasText: 'Megnyitás' }).first().click(); await x.q.waitForTimeout(500);
    await x.box.locator('#cGroupHead button', { hasText: 'Tagok' }).click(); await x.q.waitForTimeout(500); const s = await x.sheet.innerText(); ok(s.includes('12 tag') && s.includes('csak a csoport tagjai látják') && !s.includes('0 tag'), 'tagok a csoporton kívülről: a létszám látszik, a nevek helyett magyarázat'); await x.end() });
  part('kijelentkezés', async () => { // signing out leaves nothing of the old account on the page
    const x = await start({ setup: d => { d.members = [1] } }); await x.tab('community', 900); await x.tab('more', 900); await x.q.locator('#meSec button', { hasText: 'Kijelentkezés' }).click(); await x.q.waitForTimeout(400);
    ok(await x.q.evaluate(() => { const u = window.__kapasCommunity._ui; return !u.list.length && !u.myGroups.length && !u.groups && u.view === 'feed' }), 'kijelentkezés: az előző fiók listái nem maradnak a lapon'); await x.end() });
  part('két lista', async () => { // the lists of a group and of a profile do not depend on the tab chosen in the feed; signing out is for this phone only; two drawings of the card do not mix
    const x = await start(); await x.tab('community', 700); await x.box.locator('.c-feedtabs .pill', { hasText: 'Népszerű' }).click(); await x.q.waitForTimeout(400); await x.box.locator('.c-views button', { hasText: 'Csoportok' }).click(); await x.q.waitForTimeout(400);
    await x.box.locator('.c-group button', { hasText: 'Megnyitás' }).first().click(); await x.q.waitForTimeout(600); const last = x.calls('/rest/v1/feed').pop().q; ok(/community_id\.eq\.1/.test(last) && !/like_count\.desc/.test(last), 'csoport oldala a „Népszerű” fül után is a csoport bejegyzéseit kéri');
    await x.tab('more', 900); await x.q.evaluate(() => { const m = document.getElementById('meSec'), C = window.__kapasCommunity; C.renderMe(m, true); C.renderMe(m, true) }); await x.q.waitForTimeout(700);
    ok(await x.q.locator('#meSec button', { hasText: 'Kijelentkezés' }).count() === 1 && await x.q.locator('#meSec .c-mepanel').count() === 1, 'közösségi fiók: két egymásba érő rajzolás nem kettőzi meg');
    await x.q.locator('#meSec button', { hasText: 'Kijelentkezés' }).click(); await x.q.waitForTimeout(400); ok((x.calls('/auth/v1/logout')[0] || {}).q === '?scope=local', 'kijelentkezés: csak ezen a telefonon, a másikon marad a belépés'); await x.end() });
  part('félig kitöltött profil', async () => { // the form being filled in stays, the requests arrive above it
    const x = await start({ setup: d => { d.requests = [] } }); await x.tab('more', 900); const bio = x.q.locator('#meSec textarea').first(); await bio.fill('Félig írt bemutatkozás');
    x.db.requests = [{ follower_id: 'u-other', who: { username: 'tiszai_jani', display_name: 'Jani' } }]; await x.q.evaluate(() => window.__kapasCommunity.renderMe(document.getElementById('meSec'))); await x.q.waitForTimeout(400); const me = (await x.q.locator('#meSec').innerText()).toLowerCase();
    ok(await bio.inputValue() === 'Félig írt bemutatkozás' && me.indexOf('követési kérelmek') > 0 && me.indexOf('követési kérelmek') < me.indexOf('megjelenő név'), 'félig kitöltött profil megmarad, a követési kérelem fölötte megjelenik');
    x.db.requests = []; await x.q.locator('#meSec button', { hasText: 'Elfogadom' }).click(); await x.q.waitForTimeout(400); ok(x.calls('/rest/v1/follows', 'PATCH').length === 1 && !/követési kérelmek/i.test(await x.q.locator('#meSec').innerText()), 'követési kérelem elfogadása: eltűnik a listából'); await x.end() });
  part('másik telefon', async () => { // the storage came over to a new phone with the system's backup, the sign-in included
    const x = await start({ native: true }); await x.q.reload(); await x.q.waitForTimeout(300); const same = await x.signedIn();
    await x.q.evaluate(() => { localStorage.setItem('fogasnaplo.kozpush', '1'); sessionStorage.setItem('telefon', 'másik') }); await x.q.reload(); await x.q.waitForTimeout(300); await x.tab('community', 600);
    const st = await x.q.evaluate(() => [localStorage.getItem('fogasnaplo.kozosseg'), localStorage.getItem('fogasnaplo.kozpush'), localStorage.getItem('fogasnaplo.eszkoz'), window.__poll, JSON.parse(localStorage.getItem('fogasnaplo.v1')).catches.length]);
    ok(same && st[0] === null && st[1] === null && st[2] === 'másik' && /"on":false/.test(st[3]) && x.calls('/auth/v1/token').length === 0 && (await x.box.innerText()).includes('Lépj be a Közösségbe'),
      'mentésből áttelepített másik telefon: nem használja a régi egyszer használatos belépését, újra kell belépni; ugyanazon a telefonon megmarad', st); ok(st[4] === 1, 'áttelepítés: a napló ettől nem változik'); await x.end() });
  await Promise.all([0, 1].map(async () => { let f; while ((f = parts.shift())) await f() }));
  ok(errs.length === 0, 'nincs JS-hiba' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
  console.log(fails ? fails + ' HIBA' : 'Közösség, 2. rész: MIND RENDBEN');
  process.exit(fails ? 1 : 0);
})();
