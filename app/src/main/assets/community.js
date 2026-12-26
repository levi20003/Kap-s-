/* Kapás Közösség – the community tab. Talks to the owner's Supabase project over plain HTTPS (Auth, PostgREST, Storage); no SDK.
   Rules that keep the fishing log safe and private:
   - nothing from the log is uploaded unless the user shares one catch, and then only the fields they tick; never coordinates;
   - every text written by other people goes into the page with textContent (never as HTML);
   - the only key here is the public anon key; every permission is enforced by row level security on the server. */
(function () {
  "use strict";
  const K = window.__kapas, el = K.el, SES = "fogasnaplo.kozosseg", PAGE = 20;
  // the public card of a profile (0005: notify and banned_until are not readable by select; the own ones come from my_settings())
  const PCOLS = "id,username,display_name,bio,avatar_path,fav_method,fav_species,fav_lures,home_water,is_private,catches_public,role,created_at";
  const cfg = () => K.cfg();
  let ses = loadSes(), me = null, meLoaded = false;
  // view: feed | groups | group | ranks | notes | profile | mod | post (one post, from a notice)
  const ui = { view: "feed", feed: "foryou", sp: "", list: [], cursor: null, offset: 0, done: false, loading: false, err: null, group: null, profile: null, post: null,
    groups: null, myGroups: [], myMod: [], unread: 0, ranks: { sp: "Balin", period: "season", method: "" }, sheet: null };
  const signed = {}; // storage path -> {u: signed link, null when there is none; till: until when it holds}
  const urlOf = path => { const s = path && signed[path]; return s && s.till > Date.now() ? s.u : null };
  // what several parts of the page want at the same moment is asked for once, and they all wait for that
  const once = fn => { let p = null; return () => { if (!p) { p = fn(); const end = () => { p = null }; p.then(end, end) } return p } };

  /* ---------- session ---------- */
  function loadSes() { try { const s = JSON.parse(localStorage.getItem(SES) || "null"); return s && s.refresh ? pullNative(s) : null } catch (e) { return null } }
  function saveSes(s) { ses = s; try { s ? localStorage.setItem(SES, JSON.stringify(s)) : (localStorage.removeItem(SES), localStorage.removeItem("fogasnaplo.kozpush")) } catch (e) {} pushNative() }
  function setSession(r) {
    if (!r || !r.access_token || !r.user) throw new Error("A bejelentkezés nem sikerült.");
    saveSes({ access: r.access_token, refresh: r.refresh_token, exp: Date.now() + (r.expires_in || 3600) * 1000 - 60000, uid: r.user.id, email: r.user.email, saved: Date.now() });
  }
  /* phone notifications (Android, opt-in): the native side checks the server every ~3 hours while the app is closed, and renews
     the session itself then. A refresh token works only once, so the newest one is passed both ways: every new one goes to the
     native side, and before the page uses its own, it takes the native one if that is newer. */
  // function declarations: loadSes runs at the very top, before any const of this file exists
  function A() { return K.android() }
  function canPush() { const a = A(); return !!(a && a.setCommunityPoll && a.communitySession) }
  function pushOn() { try { return localStorage.getItem("fogasnaplo.kozpush") === "1" } catch (e) { return false } }
  function pullNative(s) {
    if (!s || !canPush() || !pushOn()) return s;
    try { const n = JSON.parse(A().communitySession() || "{}");
      if (n.refresh && n.saved > (s.saved || 0)) { s = Object.assign({}, s, { refresh: n.refresh, saved: n.saved, exp: 0 }); try { localStorage.setItem(SES, JSON.stringify(s)) } catch (e) {} } } catch (e) {}
    return s;
  }
  function pushNative(extra) {
    if (!canPush()) return;
    const c = cfg(), on = !!(ses && pushOn());
    try { A().setCommunityPoll(JSON.stringify(Object.assign(on ? { on, url: c.url, key: c.key, refresh: ses.refresh, saved: ses.saved || 0 } : { on: false }, extra || {}))) } catch (e) {}
  }
  async function setPush(on) {
    try { on ? localStorage.setItem("fogasnaplo.kozpush", "1") : localStorage.removeItem("fogasnaplo.kozpush") } catch (e) {}
    let lastId = 0;
    if (on) { // only what comes after switching it on
      try { const r = await rest("notifications?select=id&order=id.desc&limit=1"); lastId = r && r[0] ? r[0].id : 0 } catch (e) {}
      if (A().canNotify && !A().canNotify() && A().askNotifyPermission) try { A().askNotifyPermission() } catch (e) {}
    }
    pushNative(on ? { lastId } : null);
  }

  /* ---------- HTTP (15 s limit, one silent token refresh) ---------- */
  class ApiError extends Error { constructor(m, status) { super(m); this.status = status } }
  const ENDED = "Lejárt a bejelentkezés, lépj be újra.", NO_SIGNIN = "A belépés most nem érhető el. Próbáld később.", NO_TOKEN = "A szerver nem fogadta el a belépésedet. Próbáld újra, vagy lépj be újra.";
  // the server answers in English, except what our own functions say (P0001, and 42501 with their own words): here in words the user can do something with,
  // and for the rest its code, so that it can be reported
  const ERR = { otp_expired: "A kód hibás vagy lejárt. Kérj újat.", over_email_send_rate_limit: "Erre a címre túl sok kódot kértél. Várj egy kicsit.", email_address_invalid: "Ezt az e-mail-címet a szerver nem fogadja el.",
    user_banned: "Ez a fiók ki van tiltva.", signup_disabled: NO_SIGNIN, otp_disabled: NO_SIGNIN, email_address_not_authorized: NO_SIGNIN, PGRST301: NO_TOKEN, PGRST303: NO_TOKEN,
    42501: "Ez most nem lehetséges: nincs hozzá jogod, vagy a tartalom már nem érhető el.", 23505: "Ez már megvan.", 23503: "Ez a tartalom már nem érhető el.",
    23514: "Valamelyik adat nem megfelelő: túl hosszú, vagy olyat tartalmaz, ami nem tehető közzé." };
  function errText(status, j) {
    const code = String(j.error_code || j.code || ""), m = j.message || "";
    if (m && (code === "P0001" || (code === "42501" && !/^(new row|permission denied)/.test(m)))) return m;
    return ERR[code] || (status === 429 ? "Túl sok kérés rövid idő alatt. Várj egy kicsit." : status >= 500 ? "A szerver hibát jelzett. Próbáld újra később."
      : "A szerver nem fogadta el a kérést (" + status + (code && code !== String(status) ? ", " + code : "") + ").");
  }
  async function http(path, o) {
    o = o || {};
    const c = cfg(), h = Object.assign({ apikey: c.key }, o.headers || {}), auth = o.auth !== false && !!ses;
    if (o.json !== undefined) h["Content-Type"] = "application/json";
    if (auth && Date.now() > ses.exp) await refresh();
    if (auth && !ses) throw new ApiError(ENDED, 401); // signed out while waiting
    const used = auth ? ses.access : null; if (used) h.Authorization = "Bearer " + used;
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
    let r;
    try { r = await fetch(c.url + path, { method: o.method || "GET", headers: h, body: o.json !== undefined ? JSON.stringify(o.json) : o.body, signal: ac.signal }) }
    catch (e) { throw new ApiError(navigator.onLine === false ? "Nincs internet. A Közösséghez kapcsolat kell; a naplód internet nélkül is működik." : "A szerver nem érhető el. Próbáld újra.", 0) }
    finally { clearTimeout(t) }
    // refused: a new token, unless another request has got one since this one left
    if (r.status === 401 && used && ses && !o.retried) { if (ses.access === used) await refresh(); if (!ses) throw new ApiError(ENDED, 401); return http(path, Object.assign({}, o, { retried: true })) }
    if (!r.ok) { let j = null; try { j = await r.json() } catch (e) {} throw new ApiError(errText(r.status, j || {}), r.status) }
    if (o.raw) return r;
    if (r.status === 204) return null;
    const txt = await r.text(); return txt ? JSON.parse(txt) : null;
  }
  const rest = (path, o) => http("/rest/v1/" + path, o);
  const rpc = (fn, args) => rest("rpc/" + fn, { method: "POST", json: args || {} });
  /* A refresh token works once: when a used one comes back, the server ends the whole session. So every request that needs a new token waits for the
     same renewal. Only a refusal signs out; too many requests (429), a slow or a broken server does not. */
  const refresh = once(async () => {
    if (!ses) return;
    ses = pullNative(ses);
    try { setSession(await http("/auth/v1/token?grant_type=refresh_token", { method: "POST", json: { refresh_token: ses.refresh }, auth: false })) }
    catch (e) { if (![400, 401, 403].includes(e.status)) throw e; endSession(); setTimeout(ended, 0); throw new ApiError(ENDED, 401) }
  });
  // nothing of the account stays on the page: not its lists, its groups or the links of its pictures
  function endSession() {
    saveSes(null); me = null; meLoaded = true; Object.keys(signed).forEach(k => delete signed[k]);
    Object.assign(ui, { view: "feed", feed: "foryou", sp: "", gq: "", group: null, profile: null, post: null, groups: null, myGroups: [], myMod: [], unread: 0 }); resetFeed();
  }
  // the server has ended the session: the sign-in comes where the user is (an open sheet stays: what is written in it can still be copied)
  function ended() { render(); const m = document.getElementById("meSec"); if (m && m.classList.contains("c-me")) renderMe(m, true); K.toast(ENDED) }
  async function sendCode(email) { await http("/auth/v1/otp", { method: "POST", json: { email, create_user: true }, auth: false }) }
  async function verifyCode(email, token) { setSession(await http("/auth/v1/verify", { method: "POST", json: { type: "email", email, token }, auth: false })) }
  async function signOut() { // on this phone only: another one stays signed in
    try { await http("/auth/v1/logout?scope=local", { method: "POST", json: {} }) } catch (e) {}
    endSession();
  }
  const loadMe = once(async () => {
    if (!ses) { me = null; meLoaded = true; return }
    // three independent requests at once (on a slow connection each one costs a round trip)
    const [r, st, g] = await Promise.all([rest("profiles?id=eq." + ses.uid + "&select=" + PCOLS), rpc("my_settings"),
      rest("community_members?user_id=eq." + ses.uid + "&select=community_id,role")]);
    me = r && r[0] || null;
    if (me) { me.notify = (st && st.notify) || {}; me.banned_until = (st && st.banned_until) || null; ui.myGroups = (g || []).map(x => x.community_id); ui.myMod = (g || []).filter(x => x.role === "moderator").map(x => x.community_id) }
    meLoaded = true;
    // a new phone: the water saved in the profile becomes the app's water, unless one was already picked here
    const W = waters(); if (me && me.home_water && W && !W.chosen && W.list.some(w => w.id === me.home_water)) try { W.set(me.home_water) } catch (e) {}
  });

  /* ---------- small helpers ---------- */
  function waters() { try { return K.waters ? K.waters() : null } catch (e) { return null } }
  const waterName = id => { const W = waters(), w = W && W.list.find(x => x.id === id); return w ? w.name : null };
  // the water the user fishes most: the app's "Mire menj?" uses the same list; empty = not given
  function waterSelect(cur) {
    const s = el("select"), W = waters(); const o0 = el("option", null, "Nem adom meg"); o0.value = ""; s.append(o0);
    (W ? W.list : []).forEach(w => { const o = el("option", null, w.name); o.value = w.id; if (w.id === cur) o.selected = true; s.append(o) });
    return s;
  }
  const qv = v => encodeURIComponent(v);
  const KIND = { catch: "Fogás", tip: "Tipp", gear: "Felszerelés", question: "Kérdés", talk: "Beszélgetés" };
  const REASONS = [["spam", "Kéretlen tartalom (spam)"], ["offensive", "Sértő vagy trágár"], ["illegal_fishing", "Szabálytalan horgászat (tilalom, méret)"],
    ["false_record", "Hamis vagy ellenőrizhetetlen rekord"], ["privacy", "Személyes adat, pontos hely"], ["other", "Egyéb"]];
  function ago(iso) {
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return "most"; if (s < 3600) return Math.floor(s / 60) + " perce"; if (s < 86400) return Math.floor(s / 3600) + " órája";
    if (s < 7 * 86400) return Math.floor(s / 86400) + " napja"; return K.fmtDate(iso);
  }
  function btn(cls, label, fn, icon) { const b = el("button", cls); b.type = "button"; if (icon) b.append(K.mkIc(icon)); if (label != null) b.append(label); b.onclick = fn; return b }
  // the first letter of the name, and over it the profile picture (from the owner's own folder) when it has arrived
  function avatar(p, big) {
    const a = el("span", "c-av" + (big ? " big" : ""), ((p && (p.display_name || p.username)) || "?").charAt(0).toLocaleUpperCase("hu")); a.setAttribute("aria-hidden", "true");
    if (p && p.avatar_path) { const im = picture(p.avatar_path, "", () => { im.remove(); a.classList.remove("pic") }); im.onload = () => a.classList.add("pic"); a.append(im) }
    return a;
  }
  const nameOf = p => (p && (p.display_name || p.username)) || "Ismeretlen";
  function busy(b, on) { if (b) { b.disabled = on; b.classList.toggle("busy", on) } }
  async function act(b, fn, ok) { busy(b, true); try { await fn(); if (ok) K.toast(ok) } catch (e) { K.toast(e.message || "Hiba történt.") } finally { busy(b, false) } }
  // the links of the pictures hold for an hour
  async function signUrls(paths) {
    const need = [...new Set(paths)].filter(p => p && !(signed[p] && signed[p].till > Date.now())); if (!need.length) return;
    try { const r = await http("/storage/v1/object/sign/post-images", { method: "POST", json: { expiresIn: 3600, paths: need } }), got = {};
      (r || []).forEach(x => { if (x && x.signedURL && x.path) got[x.path] = cfg().url + "/storage/v1" + x.signedURL });
      need.forEach(p => { signed[p] = { u: got[p] || null, till: Date.now() + (got[p] ? 55 : 1) * 6e4 } }) } catch (e) {}
  }
  // links missing at about the same moment (a page left open for an hour) go in one request
  let batch = null;
  function signSoon(path) {
    if (!batch) { const paths = []; batch = { paths, done: new Promise(r => setTimeout(r, 30)).then(() => { batch = null; return signUrls(paths) }) } }
    batch.paths.push(path); return batch.done;
  }
  // a picture from the store. When its link does not work any more, it gets one new link; when there is none: gone(), so no broken picture stays
  function picture(path, alt, gone) {
    const im = document.createElement("img"), set = () => { const u = urlOf(path); if (u) im.src = u; else gone() }; im.alt = alt; im.loading = "lazy"; im.decoding = "async";
    im.onerror = () => { im.onerror = gone; delete signed[path]; signSoon(path).then(set) };
    if (urlOf(path)) set(); else signSoon(path).then(set);
    return im;
  }
  // a picture, made smaller (max 1600 px, JPEG, under 2 MB) before it leaves the phone
  async function toJpeg(src, square) {
    const img = await K.loadImg(src), cv = document.createElement("canvas");
    if (square) { // a profile picture: the middle square, 400 px
      const s = Math.min(img.width, img.height); cv.width = cv.height = Math.min(400, s);
      cv.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, cv.width, cv.height);
    } else { const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height) }
    for (const q of [0.82, 0.7, 0.55]) { const b = await new Promise(r => cv.toBlob(r, "image/jpeg", q)); if (b && b.size <= 2 * 1024 * 1024) return b }
    throw new Error("A kép túl nagy.");
  }
  // creates the post; when the server refuses it, the pictures just uploaded for it are deleted (and the refusal is shown)
  async function postWithImages(row) {
    try { await rest("posts", { method: "POST", json: row }) }
    catch (e) { if (row.images && row.images.length) await removeFiles(row.images).catch(() => K.toast("A feltöltött kép törlése sem sikerült; a Profilban a fiók törlése eltávolítja.")); throw e }
  }
  const removeFiles = paths => http("/storage/v1/object/post-images", { method: "DELETE", json: { prefixes: paths } });
  // every file in the user's own folder (post pictures, avatars, leftovers), for the account deletion
  async function ownFiles() {
    const out = [];
    for (let off = 0; ; off += 1000) {
      const r = await http("/storage/v1/object/list/post-images", { method: "POST", json: { prefix: ses.uid, limit: 1000, offset: off } }) || [];
      r.forEach(f => { if (f && f.name) out.push(ses.uid + "/" + f.name) }); if (r.length < 1000) return out;
    }
  }
  async function upload(blob, name) {
    const path = ses.uid + "/" + (name || (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2))) + ".jpg";
    await http("/storage/v1/object/post-images/" + path, { method: "POST", body: blob, headers: { "Content-Type": "image/jpeg", "x-upsert": "false" } });
    return path;
  }

  /* ---------- feed loading: cursor pagination on (created_at, id), 20 at a time ---------- */
  function feedQuery() {
    const q = "feed?select=*&limit=" + PAGE;
    if (ui.view === "post") return q + "&id=eq." + ui.post;
    const cur = ui.cursor ? "or(created_at.lt." + qv(ui.cursor.t) + ",and(created_at.eq." + qv(ui.cursor.t) + ",id.lt." + ui.cursor.id + "))" : null;
    if (ui.view === "feed" && ui.feed === "popular") {
      const since = new Date(Date.now() - 7 * 864e5).toISOString();
      return q + "&created_at=gte." + qv(since) + (ui.sp ? "&kind=eq.catch&catch->>species=eq." + qv(ui.sp) : "") + "&order=like_count.desc,created_at.desc,id.desc&offset=" + ui.offset;
    }
    const parts = [];
    if (ui.view === "group" && ui.group) parts.push("community_id.eq." + ui.group.id);
    else if (ui.view === "profile" && ui.profile) parts.push("author_id.eq." + ui.profile.id);
    else if (ui.feed === "following") parts.push("or(following.is.true,author_id.eq." + ses.uid + ")");
    else if (ui.feed === "saved") parts.push("saved.is.true");
    else if (ui.feed === "foryou") {
      const g = ui.myGroups.length ? ",community_id.in.(" + ui.myGroups.join(",") + ")" : "";
      parts.push("or(following.is.true,author_id.eq." + ses.uid + g + ",like_count.gte.3,record_verified.is.true)");
    }
    if (ui.sp && ui.view === "feed") parts.push("kind.eq.catch", "catch->>species.eq." + qv(ui.sp));
    if (cur) parts.push(cur);
    return q + (parts.length ? "&and=(" + parts.join(",") + ")" : "") + "&order=created_at.desc,id.desc";
  }
  // a page that arrives after the feed was switched (tab, filter, group) belongs to the old list: it is dropped
  async function loadMore() {
    if (ui.loading || ui.done) return;
    const gen = ui.gen; ui.loading = true; ui.err = null; drawList();
    try {
      const rows = await rest(feedQuery()) || [];
      await signUrls(rows.flatMap(r => (r.images || []).concat(r.avatar_path || [])));
      if (gen !== ui.gen) return;
      ui.list = ui.list.concat(rows); ui.offset += rows.length;
      if (rows.length) { const l = rows[rows.length - 1]; ui.cursor = { t: l.created_at, id: l.id } }
      if (rows.length < PAGE) ui.done = true;
    } catch (e) { if (gen !== ui.gen) return; ui.err = e.message }
    ui.loading = false; drawList();
  }
  function resetFeed() { ui.gen = (ui.gen || 0) + 1; ui.list = []; ui.cursor = null; ui.offset = 0; ui.done = false; ui.err = null; ui.loading = false }

  /* ---------- the post card ---------- */
  const HIDDEN_BY = { staff: "a Kapás moderátora elrejtette", group: "a csoport moderátora elrejtette", reports: "több horgász jelentette, a moderátorok döntéséig nem látszik" };
  function postCard(p) {
    const c = el("article", "c-post"); c.dataset.id = p.id;
    const hd = el("div", "c-head");
    const who = btn("c-who", null, () => openProfile(p.author_id, p.username));
    const nm = el("span", "c-name"); nm.append(el("b", null, nameOf(p)), el("span", null, "@" + p.username + " · " + ago(p.created_at)));
    who.append(avatar(p), nm); hd.append(who, el("span", "c-kind k-" + p.kind, KIND[p.kind] || ""));
    hd.append(btn("c-more", null, () => postMenu(p), "dots")); hd.lastChild.setAttribute("aria-label", "További műveletek");
    c.append(hd);
    if (p.hidden) c.append(el("div", "c-hiddenp", "Rejtve: " + (HIDDEN_BY[p.hidden_by] || HIDDEN_BY.staff) + "." +
      (p.author_id === ses.uid ? " A többi horgász nem látja. Ha tévedésnek tartod, írd meg: Profil → Az appról → Visszajelzés küldése." : "")));
    if (p.record_verified) c.append(el("div", "c-rec", "Ellenőrzött rekord"));
    if (p.body) c.append(el("p", "c-body", p.body));
    if (p.catch) {
      const f = el("div", "c-facts"), x = p.catch, add = t => f.append(el("span", "spec", t));
      if (x.species) add(x.species); if (x.length_cm) add(x.length_cm + " cm"); if (x.weight_kg) add(String(x.weight_kg).replace(".", ",") + " kg");
      if (x.date) add(K.fmtDate(x.date)); if (x.lure) add("Csali: " + x.lure); if (x.method) add(x.method); if (x.water) add(x.water); if (x.region) add(x.region);
      if (x.released) add("Visszaengedve");
      c.append(f);
    }
    if (p.images && p.images.length) {
      const g = el("div", "c-imgs n" + Math.min(p.images.length, 4));
      p.images.forEach(path => { const im = picture(path, "Fotó", () => { im.remove(); if (!g.childElementCount) g.remove() }); g.append(im) });
      c.append(g);
    }
    const ab = el("div", "c-acts");
    const like = btn("c-act" + (p.liked ? " on" : ""), String(p.like_count || 0), () => toggleLike(p, like), "heart");
    like.setAttribute("aria-pressed", String(!!p.liked)); like.setAttribute("aria-label", "Kedvelés, " + (p.like_count || 0));
    const com = btn("c-act", String(p.comment_count || 0), () => openComments(p), "message"); com.setAttribute("aria-label", "Hozzászólások, " + (p.comment_count || 0));
    const sav = btn("c-act" + (p.saved ? " on" : ""), null, () => toggleSave(p, sav), "bookmark"); sav.setAttribute("aria-label", p.saved ? "Mentve" : "Mentés"); sav.setAttribute("aria-pressed", String(!!p.saved));
    const sh = btn("c-act", null, () => sharePost(p), "share"); sh.setAttribute("aria-label", "Megosztás");
    ab.append(like, com, sav, sh); c.append(ab);
    return c;
  }
  async function toggleLike(p, b) {
    const on = !p.liked; p.liked = on; p.like_count = Math.max(0, (p.like_count || 0) + (on ? 1 : -1)); redrawPost(p); if (on) K.buzz("tap");
    try { if (on) await rest("likes", { method: "POST", json: { post_id: p.id } }); else await rest("likes?post_id=eq." + p.id + "&user_id=eq." + ses.uid, { method: "DELETE" }) }
    catch (e) { p.liked = !on; p.like_count = Math.max(0, p.like_count + (on ? -1 : 1)); redrawPost(p); K.toast(e.message) }
  }
  async function toggleSave(p) {
    const on = !p.saved; p.saved = on; redrawPost(p);
    try { if (on) await rest("saves", { method: "POST", json: { post_id: p.id } }); else await rest("saves?post_id=eq." + p.id + "&user_id=eq." + ses.uid, { method: "DELETE" }); K.toast(on ? "Elmentve" : "Mentés törölve") }
    catch (e) { p.saved = !on; redrawPost(p); K.toast(e.message) }
  }
  function redrawPost(p) { const old = document.querySelector('.c-post[data-id="' + p.id + '"]'); if (old) old.replaceWith(postCard(p)) }
  function sharePost(p) {
    const t = nameOf(p) + " (@" + p.username + "): " + (p.body || (p.catch && p.catch.species) || "") + " #Kapás";
    const A = K.android();
    if (A && A.copyText) { try { A.copyText(t); K.toast("A bejegyzés szövege a vágólapra került.") } catch (e) {} return }
    if (navigator.share) { navigator.share({ text: t }).catch(() => {}); return }
    try { navigator.clipboard.writeText(t); K.toast("A bejegyzés szövege a vágólapra került.") } catch (e) {}
  }

  /* ---------- sheets (one at a time, the Back button closes) ---------- */
  function sheet(title, build) {
    closeSheet();
    const wrap = el("div", "overlay c-overlay"); wrap.id = "cSheetWrap";
    const sh = el("div", "sheet c-sheet"); sh.setAttribute("role", "dialog"); sh.setAttribute("aria-modal", "true"); sh.setAttribute("aria-label", title);
    const x = btn("xbtn", "×", closeSheet); x.setAttribute("aria-label", "Bezárás");
    sh.append(x, el("h3", null, title)); wrap.append(sh); wrap.addEventListener("click", e => { if (e.target === wrap) closeSheet() });
    document.getElementById("toast").before(wrap); K.lockScroll(true); // before the message bar: while a sheet is open, that one is at the top of the screen
    ui.sheet = wrap; build(sh); return sh;
  }
  function confirmSheet(title, text, label, fn, ok) {
    sheet(title, sh => { sh.append(el("p", null, text)); const row = el("div", "btnrow");
      row.append(btn("no", label, e => act(e.currentTarget, async () => { await fn(); closeSheet() }, ok)), btn("btn-ghost", "Mégse", closeSheet)); sh.append(row) });
  }
  function closeSheet() { if (ui.sheet) { ui.sheet.remove(); ui.sheet = null; K.lockScroll(false) } }
  function field(label, input, hint) { const w = el("label", "c-field"); w.append(el("span", "flabel", label), input); if (hint) w.append(el("small", "hint", hint)); return w }
  function textInput(v, max, ph, multi) { const i = el(multi ? "textarea" : "input"); if (!multi) i.type = "text"; i.value = v || ""; i.maxLength = max; if (ph) i.placeholder = ph; return i }

  function postMenu(p) {
    sheet("Bejegyzés", sh => {
      const own = p.author_id === ses.uid, staff = me && (me.role === "moderator" || me.role === "admin"), list = el("div", "c-menu");
      if (!own) {
        list.append(btn("btn-ghost", "Jelentés", () => reportSheet("post", String(p.id))));
        list.append(btn("btn-ghost", p.following ? "Követés leállítása" : "@" + p.username + " követése", () => { closeSheet(); follow(p.author_id, !p.following) }));
        list.append(btn("btn-ghost", "@" + p.username + " letiltása", () => block(p.author_id, p.username)));
      }
      if (own) list.append(btn("no", "Bejegyzés törlése", b => act(b.currentTarget, async () => {
        await rest("posts?id=eq." + p.id, { method: "DELETE" });
        if (p.images && p.images.length) try { await http("/storage/v1/object/post-images", { method: "DELETE", json: { prefixes: p.images } }) } catch (e) {}
        ui.list = ui.list.filter(x => x.id !== p.id); closeSheet(); drawList();
      }, "Bejegyzés törölve")));
      // a group's moderator hides in the own group, and brings back only what a group moderator hid (0007); the Kapás moderators do both everywhere
      const inGroup = !!p.community_id && ui.myMod.includes(p.community_id);
      const hide = on => e => act(e.currentTarget, async () => { await rpc("moderate_post", { pid: p.id, hide: on }); p.hidden = on; p.hidden_by = on ? staff ? "staff" : "group" : null; closeSheet(); redrawPost(p) }, on ? "Elrejtve" : "Visszaállítva");
      if (!p.hidden && (staff || inGroup)) list.append(btn("btn-ghost", staff ? "Elrejtés (moderálás)" : "Elrejtés a csoportban", hide(true)));
      if (p.hidden && (staff || (inGroup && p.hidden_by === "group"))) list.append(btn("btn-ghost", "Visszaállítás", hide(false)));
      if (staff && p.kind === "catch" && !p.record_verified) list.append(btn("btn-ghost", "Rekord ellenőrizve (fotó és méret rendben)", b => act(b.currentTarget, async () => { await rpc("moderate_post", { pid: p.id, hide: null, verify: true }); p.record_verified = true; closeSheet(); redrawPost(p) }, "Ellenőrzöttnek jelölve")));
      sh.append(list);
    });
  }
  function reportSheet(type, id) {
    sheet("Jelentés", sh => {
      sh.append(el("p", "hint", "A moderátorok átnézik. A jelentő személyét a bejelentett nem látja."));
      let reason = null; const pills = el("div", "chips c-reasons");
      REASONS.forEach(([k, l]) => { const b = btn("pill", l, () => { reason = k; pills.querySelectorAll(".pill").forEach(x => x.classList.toggle("on", x === b)) }); pills.append(b) });
      const note = textInput("", 500, "Megjegyzés (nem kötelező)", true);
      sh.append(pills, field("Részletek", note));
      const go = btn("btn-main", "Jelentés küldése", e => { if (!reason) { K.toast("Válassz okot."); return }
        act(e.currentTarget, async () => {
          try { await rest("reports", { method: "POST", json: { target_type: type, target_id: id, reason, note: note.value.trim() || null } }) }
          catch (err) { throw new Error(err.status === 409 ? "Ezt már jelentetted; a moderátorok átnézik." : err.message) }
          closeSheet() }, "Köszönjük, a jelentést elküldtük.") });
      sh.append(go);
    });
  }
  async function follow(uid, on) {
    try {
      if (on) { const r = await rest("profiles?id=eq." + uid + "&select=is_private"); const priv = r && r[0] && r[0].is_private;
        await rest("follows", { method: "POST", json: { followee_id: uid, status: priv ? "pending" : "accepted" } }); K.toast(priv ? "Követési kérelem elküldve" : "Követed") }
      else { await rest("follows?follower_id=eq." + ses.uid + "&followee_id=eq." + uid, { method: "DELETE" }); K.toast("Nem követed tovább") }
      ui.list.forEach(p => { if (p.author_id === uid) p.following = on && true }); if (ui.view === "profile") openProfile(uid); else drawList();
    } catch (e) { K.toast(e.message) }
  }
  function block(uid, name) {
    sheet("@" + name + " letiltása", sh => {
      sh.append(el("p", null, "Nem látjátok egymás bejegyzéseit és profilját, és a követések megszűnnek. Bármikor feloldhatod a Profil fülön."));
      sh.append(btn("btn-main", "Letiltom", e => act(e.currentTarget, async () => {
        await rest("blocks", { method: "POST", json: { blocked_id: uid } }); ui.list = ui.list.filter(p => p.author_id !== uid); closeSheet(); go("feed");
      }, "Letiltva")));
    });
  }

  /* ---------- comments ---------- */
  function openComments(p) {
    sheet("Hozzászólások", async sh => {
      const list = el("div", "c-comments"); list.append(el("p", "hint", "Betöltés…")); sh.append(list);
      const inp = textInput("", 1000, "Írj hozzászólást…", true); inp.rows = 2;
      const send = btn("btn-main c-send", "Küldés", e => { const t = inp.value.trim(); if (!t) return;
        act(e.currentTarget, async () => { await rest("comments", { method: "POST", json: { post_id: p.id, body: t } }); inp.value = ""; p.comment_count++; redrawPost(p); await load() }) });
      const row = el("div", "c-compose"); row.append(inp, send); sh.append(row);
      async function load() {
        try {
          const r = await rest("comments?post_id=eq." + p.id + "&select=id,body,created_at,author_id,author:profiles(username,display_name,avatar_path)&order=created_at.asc&limit=200") || [];
          await signUrls(r.map(c => c.author && c.author.avatar_path).filter(Boolean));
          list.replaceChildren();
          if (!r.length) list.append(el("p", "hint", "Még nincs hozzászólás. Légy az első!"));
          r.forEach(c => { const it = el("div", "c-comment"); it.append(avatar(c.author));
            const tx = el("div"); const hd = el("div", "c-chead"); hd.append(el("b", null, nameOf(c.author)), el("span", null, ago(c.created_at)));
            tx.append(hd, el("p", null, c.body)); it.append(tx);
            if (c.author_id === ses.uid) { // asked once more in place: a sheet of its own would close the comments
              const row = el("div", "c-cacts"), first = () => row.replaceChildren(btn("btn-ghost", "Törlés", sure)), sure = () => row.replaceChildren(btn("no", "Igen, törlöm", e => act(e.currentTarget, async () => {
                await rest("comments?id=eq." + c.id, { method: "DELETE" }); p.comment_count = Math.max(0, p.comment_count - 1); redrawPost(p); await load() }, "Hozzászólás törölve")), btn("btn-ghost", "Mégse", first));
              first(); tx.append(row) }
            if (c.author_id !== ses.uid) { const rp = btn("c-more", null, () => reportSheet("comment", String(c.id)), "flag"); rp.setAttribute("aria-label", "Hozzászólás jelentése"); it.append(rp) }
            list.append(it) });
        } catch (e) { list.replaceChildren(el("p", "hint err", e.message)) }
      }
      load();
    });
  }

  /* ---------- writing a post ---------- */
  function compose(groupId) {
    sheet("Új bejegyzés", sh => {
      let kind = "tip"; const kinds = el("div", "chips");
      [["tip", "Tipp"], ["question", "Kérdés"], ["gear", "Felszerelés"], ["talk", "Beszélgetés"]].forEach(([k, l]) => {
        const b = btn("pill" + (k === kind ? " on" : ""), l, () => { kind = k; kinds.querySelectorAll(".pill").forEach(x => x.classList.toggle("on", x === b)) }); kinds.append(b) });
      const body = textInput("", 2000, "Mit osztanál meg a többiekkel?", true); body.rows = 5;
      const pics = []; const pv = el("div", "c-pv");
      const file = el("input"); file.type = "file"; file.accept = "image/jpeg,image/png,image/webp"; file.multiple = true; file.className = "vh";
      file.onchange = async () => { for (const f of [...file.files].slice(0, 4 - pics.length)) { try { const u = URL.createObjectURL(f); const b = await toJpeg(u); URL.revokeObjectURL(u); pics.push(b);
        const im = document.createElement("img"); im.alt = ""; im.src = URL.createObjectURL(b); pv.append(im) } catch (e) { K.toast(e.message) } } file.value = "" };
      const add = btn("btn-ghost", "Kép hozzáadása (max. 4)", () => file.click(), "image");
      const grp = groupSelect(groupId);
      sh.append(el("div", "flabel", "Témája"), kinds, field("Szöveg", body), add, file, pv); if (grp) sh.append(grp.wrap);
      sh.append(btn("btn-main", "Közzététel", e => { const t = body.value.trim(); if (!t && !pics.length) { K.toast("Írj valamit, vagy adj hozzá képet."); return }
        act(e.currentTarget, async () => { const images = []; for (const b of pics) images.push(await upload(b));
          await postWithImages({ kind, body: t, images, community_id: grp ? grp.value() : groupId || null }); closeSheet(); K.buzz("success"); resetFeed(); render() }, "Közzétéve") }));
    });
  }
  function groupSelect(pre) {
    const mine = (ui.groups || []).filter(g => ui.myGroups.includes(g.id)); if (!mine.length) return null;
    const s = el("select"); s.append(new Option("Mindenkinek (nem csoportba)", ""));
    mine.forEach(g => s.append(new Option(g.name, String(g.id)))); if (pre) s.value = String(pre);
    return { wrap: field("Hová", s), value: () => s.value ? +s.value : null };
  }

  /* ---------- sharing a catch from the log: the user picks what becomes public; never coordinates ---------- */
  async function shareCatch(id) {
    const c = K.catches().find(x => x.id === id); if (!c) return;
    K.closeViewer(); K.go("community"); // the tab shows what is missing: signing in, the profile, or the connection (with "Újra")
    try { if (ses && !meLoaded) await loadMe(); if (me && !ui.groups) await loadGroups().catch(() => {}) } catch (e) { return }
    if (!ses) { K.toast("A megosztáshoz lépj be a Közösségbe."); return }
    if (!me) { K.toast("A megosztáshoz előbb hozd létre a profilod."); return }
    if (!onTab()) return; // gone somewhere else while it was loading
    sheet("Fogás megosztása", sh => {
      const sp = K.spName(c.sp), photo = K.mediaData(c);
      const opts = [["length_cm", "Hossz", c.l ? c.l + " cm" : null, true], ["weight_kg", "Súly", c.w ? String(c.w).replace(".", ",") + " kg" : null, true],
        ["date", "Dátum", K.fmtDate(c.at), true], ["lure", "Csali", c.lure || null, true], ["released", "Visszaengedtem", c.kept === false ? "igen" : null, true],
        ["photo", "Fotó", photo ? "az első fotó" : null, true]].filter(o => o[2]);
      sh.append(el("p", "hint", "Csak az kerül fel, amit bepipálsz. A pontos hely (GPS) soha nem kerül fel."));
      const box = el("div", "c-pick"), on = {};
      box.append(el("div", "c-pickrow c-fixedrow", sp + " · halfaj"));
      opts.forEach(([k, l, v, d]) => { const lab = el("label", "c-pickrow"), cb = el("input"); cb.type = "checkbox"; cb.checked = d; on[k] = d; cb.onchange = () => { on[k] = cb.checked };
        lab.append(cb, el("span", null, l + ": " + v)); box.append(lab) });
      sh.append(box);
      const method = textInput("pergetés", 40, "pl. pergetés"); sh.append(field("Módszer", method));
      const wlab = el("label", "c-pickrow"), wcb = el("input"); wcb.type = "checkbox"; wcb.checked = false;
      const water = textInput("", 40, "csak a víz neve, pl. Tisza"); water.disabled = true; wcb.onchange = () => { water.disabled = !wcb.checked; if (wcb.checked) water.focus() };
      wlab.append(wcb, el("span", null, "Vízterület (alapból ki): csak a víz neve, a pontos hely nem")); sh.append(wlab, water);
      const body = textInput("", 2000, "Pár szó a fogásról (nem kötelező)", true); body.rows = 3; sh.append(field("Leírás", body));
      const grp = groupSelect(null); if (grp) sh.append(grp.wrap);
      sh.append(btn("btn-main", "Megosztás a Közösségben", e => act(e.currentTarget, async () => {
        const x = { species: sp };
        if (on.length_cm && c.l) x.length_cm = c.l; if (on.weight_kg && c.w) x.weight_kg = c.w; if (on.date) x.date = String(c.at).slice(0, 10);
        if (on.lure && c.lure) x.lure = String(c.lure).slice(0, 60); if (on.released && c.kept === false) x.released = true;
        const m = method.value.trim(); if (m) x.method = m.slice(0, 40);
        const w = wcb.checked && water.value.trim(); if (w) x.water = w.slice(0, 40);
        const images = []; if (on.photo && photo) images.push(await upload(await toJpeg(photo)));
        await postWithImages({ kind: "catch", body: body.value.trim(), images, catch: x, community_id: grp ? grp.value() : null });
        closeSheet(); K.buzz("success"); resetFeed(); ui.view = "feed"; ui.feed = "latest"; render();
      }, "Megosztva a Közösségben")));
    });
  }

  /* ---------- profile pages ---------- */
  async function count(path) { const r = await rest(path, { raw: true, headers: { Prefer: "count=exact", Range: "0-0" } }); const cr = r.headers.get("content-range") || ""; return +(cr.split("/")[1] || 0) }
  async function openProfile(uid) {
    ui.view = "profile"; ui.profile = { id: uid, loading: true }; resetFeed(); render();
    try {
      const r = await rest("profiles?id=eq." + uid + "&select=" + PCOLS);
      if (!r || !r[0]) throw new Error("Ez a profil nem érhető el.");
      const [fol, fing, rel, stats] = await Promise.all([count("follows?followee_id=eq." + uid + "&status=eq.accepted&select=follower_id"),
        count("follows?follower_id=eq." + uid + "&status=eq.accepted&select=followee_id"), rest("follows?follower_id=eq." + ses.uid + "&followee_id=eq." + uid + "&select=status"), rpc("profile_stats", { uid })]);
      ui.profile = Object.assign(r[0], { followers: fol, following: fing, rel: rel && rel[0] ? rel[0].status : null, stats: stats || null });
    } catch (e) { ui.profile = { id: uid, err: e.message } }
    render(); loadMore();
  }
  function drawProfile(box) {
    const P = ui.profile, card = el("section", "c-prof");
    box.append(btn("btn-ghost c-back", "← Vissza", () => go("feed")));
    if (P.loading) { card.append(el("p", "hint", "Betöltés…")); box.append(card); return }
    if (P.err) { card.append(el("p", "hint err", P.err)); box.append(card); return }
    const top = el("div", "c-proftop"); top.append(avatar(P, true)); const nm = el("div"); nm.append(el("h2", null, nameOf(P)), el("span", "hint", "@" + P.username)); top.append(nm); card.append(top);
    if (P.bio) card.append(el("p", "c-body", P.bio));
    const f = el("div", "c-facts"); if (waterName(P.home_water)) f.append(el("span", "spec", waterName(P.home_water))); if (P.fav_method) f.append(el("span", "spec", P.fav_method)); (P.fav_species || []).forEach(s => f.append(el("span", "spec", s))); if (f.childElementCount) card.append(f);
    if ((P.fav_lures || []).length) { const fl = el("div", "c-facts"); fl.append(el("span", "hint", "Kedvenc csalik:")); P.fav_lures.forEach(x => fl.append(el("span", "spec", x))); card.append(fl) }
    const n = el("div", "c-counts"); n.append(el("span", null, P.followers + " követő"), el("span", null, P.following + " követett")); card.append(n);
    const S = P.stats;
    if (S && S.posts) { // only what this viewer may see (the server counts with the viewer's rights)
      const g = el("div", "c-pstats"), cell = (v, l) => { const d = el("div"); d.append(el("b", null, String(v)), el("span", null, l)); g.append(d) };
      cell(S.catches || 0, "megosztott fogás"); cell(S.species || 0, "halfaj"); cell(S.verified || 0, "ellenőrzött rekord"); cell(S.released || 0, "visszaengedve");
      card.append(g);
      if (S.best && S.best.species) card.append(el("p", "hint", "Legnagyobb megosztott hala: " + S.best.species + ", " + String(S.best.length_cm).replace(".", ",") + " cm"));
      const bd = [];
      if ((S.verified || 0) >= 1) bd.push("Ellenőrzött rekorder"); if ((S.released || 0) >= 5) bd.push("Fogd és engedd"); if ((S.helpful || 0) >= 10) bd.push("Segítőkész (10+ kedvelt tipp)");
      if ((S.months || 0) >= 6) bd.push("Hűséges (6 hónap)"); if ((S.groups_founded || 0) >= 1) bd.push("Közösségépítő");
      if (bd.length) { const b = el("div", "c-facts"); bd.forEach(x => b.append(el("span", "spec on", x))); card.append(b) }
    }
    if (P.id !== ses.uid) {
      const row = el("div", "btnrow");
      row.append(btn(P.rel ? "btn-ghost" : "btn-main", P.rel === "accepted" ? "Követed" : P.rel === "pending" ? "Kérelem elküldve" : "Követés", () => follow(P.id, !P.rel)));
      row.append(btn("btn-ghost", "Jelentés", () => reportSheet("profile", P.id)));
      card.append(row);
    }
    if (P.is_private && P.rel !== "accepted" && P.id !== ses.uid) card.append(el("p", "hint", "Privát profil: a bejegyzései a követés elfogadása után látszanak."));
    box.append(card);
  }

  /* ---------- the Profil tab's community card (sign-in, own profile, settings, export, account deletion) ---------- */
  async function renderMe(box, force) {
    // the app re-renders the Profil tab often (every save, timer, theme change): keep a form the user is editing
    if (!force && box.__dirty && box.isConnected && box.querySelector(".c-mepanel")) { box.__requests(); return }
    if (!force && ses && !meLoaded && Date.now() - (box.__failed || 0) < 3e4) return; // it has just failed: "Újra" asks again, not every redraw of the app
    const gen = box.__gen = (box.__gen || 0) + 1; // the number of this drawing: when a newer one has begun, this one stops
    box.__dirty = false; box.replaceChildren(); box.className = "c-me";
    const head = el("div", "sechead"); const h2 = el("h2"); h2.append(K.mkIc("users"), "Közösségi fiók"); head.append(h2); box.append(head);
    if (!ses) { box.append(el("p", "hint", "Nem vagy bejelentkezve. A Közösség fülön léphetsz be e-mail-kóddal."), btn("btn-main", "Belépés", () => K.go("community"))); return }
    if (!meLoaded) {
      const p = el("p", "hint", "Betöltés…"); box.append(p);
      try { await loadMe() } catch (e) { if (gen === box.__gen && ses) { box.__failed = Date.now(); p.textContent = e.message; p.classList.add("err"); box.append(btn("btn-ghost", "Újra", () => renderMe(box, true))) } return }
      if (gen === box.__gen) renderMe(box, true); return }
    if (!me) { box.append(el("p", "hint", "Bejelentkeztél (" + ses.email + "), de még nincs profilod."), btn("btn-main", "Profil létrehozása", () => K.go("community")), btn("no", "Kijelentkezés", async () => { await signOut(); renderMe(box, true) })); return }
    const p = el("div", "panel c-mepanel");
    const top = el("div", "c-proftop"); top.append(avatar(me, true)); const nm = el("div"); nm.append(el("h2", null, nameOf(me)), el("span", "hint", "@" + me.username + " · " + ses.email)); top.append(nm); p.append(top);
    // profile picture: cut to a square, 400 px, into the own folder; the old one is deleted
    const pic = el("input"); pic.type = "file"; pic.accept = "image/jpeg,image/png,image/webp"; pic.className = "vh";
    const setAvatar = async path => { const old = me.avatar_path; await rest("profiles?id=eq." + ses.uid, { method: "PATCH", json: { avatar_path: path } }); me.avatar_path = path;
      if (old && old !== path) try { await http("/storage/v1/object/post-images", { method: "DELETE", json: { prefixes: [old] } }) } catch (e) {} };
    const picBtn = btn("btn-ghost", me.avatar_path ? "Profilkép cseréje" : "Profilkép", () => pic.click(), "image");
    pic.onchange = () => { const f = pic.files[0]; pic.value = ""; if (!f) return;
      act(picBtn, async () => { const u = URL.createObjectURL(f); let b; try { b = await toJpeg(u, true) } finally { URL.revokeObjectURL(u) }
        await setAvatar(await upload(b, "avatar-" + Date.now().toString(36))); renderMe(box, true) }, "Profilkép mentve") };
    const prow = el("div", "btnrow"); prow.append(picBtn, pic);
    if (me.avatar_path) prow.append(btn("btn-ghost", "Profilkép törlése", e => act(e.currentTarget, async () => { await setAvatar(null); renderMe(box, true) }, "Profilkép törölve")));
    p.append(prow);
    const dn = textInput(me.display_name, 40, "Megjelenő név"), bio = textInput(me.bio, 300, "Pár szó magadról", true), fm = textInput(me.fav_method, 40, "pl. pergetés");
    const favs = new Set(me.fav_species || []), chips = el("div", "chips"), hw = waterSelect(me.home_water || "");
    K.species().forEach(s => { const b = btn("pill" + (favs.has(s.name) ? " on" : ""), s.name, () => { if (favs.has(s.name)) favs.delete(s.name); else if (favs.size < 5) favs.add(s.name); b.classList.toggle("on", favs.has(s.name)); box.__dirty = true }); chips.append(b) });
    const tog = (label, v) => { const l = el("label", "g-opt"), cb = el("input"); cb.type = "checkbox"; cb.checked = v; l.append(cb, el("span", null, label)); return { l, cb } };
    const priv = tog("Privát profil (a követést nekem kell elfogadnom)", me.is_private), cpub = tog("A fogás-bejegyzéseimet nem követők is láthatják", me.catches_public);
    const nt = Object.assign({ follow: true, like: true, comment: true, followed_post: false, invite: true, moderation: true, challenge: false }, me.notify || {});
    const nts = [["follow", "Új követő, kérelem"], ["like", "Kedvelés"], ["comment", "Hozzászólás"], ["followed_post", "Követett horgász új bejegyzése"], ["invite", "Közösségi meghívás"],
      ["challenge", "Új kihívás a csoportjaimban (alapból ki)"], ["moderation", "Moderációs értesítés"]].map(([k, l]) => [k, tog(l, nt[k])]);
    // favourite lures: from the own lure box (names only), at most 5
    const fl = new Set(me.fav_lures || []), flc = el("div", "chips"), myL = (K.lures ? K.lures() : []).map(x => x.name);
    [...new Set(myL.concat([...fl]))].forEach(n => { const b = btn("pill" + (fl.has(n) ? " on" : ""), n, () => { if (fl.has(n)) fl.delete(n); else if (fl.size < 5) fl.add(n); b.classList.toggle("on", fl.has(n)); box.__dirty = true }); flc.append(b) });
    p.append(field("Megjelenő név", dn), field("Bemutatkozás", bio));
    if (waters()) p.append(field("Vized, vízszakaszod", hw));
    p.append(field("Kedvenc módszer", fm), el("div", "flabel", "Kedvenc halfajok (max. 5)"), chips);
    if (flc.childElementCount) p.append(el("div", "flabel", "Kedvenc csalik (max. 5, a Csalitáradból)"), flc);
    p.append(priv.l, cpub.l, el("div", "flabel", "Értesítések"));
    nts.forEach(([, t]) => p.append(t.l));
    if (canPush()) { const ph = tog("Értesítés a telefonra (kb. 3 óránként megnézi, amikor az app zárva van)", pushOn());
      ph.cb.onchange = () => setPush(ph.cb.checked).then(() => K.toast(ph.cb.checked ? "A Közösség értesítései a telefonra is jönnek." : "Telefonos értesítés kikapcsolva."));
      p.append(ph.l, el("small", "hint", "Csak a fenti, bekapcsolt értesítéstípusok jönnek. A naplódból semmi nem megy a szerverre.")) }
    p.append(btn("btn-main", "Mentés", e => act(e.currentTarget, async () => {
      const patch = { display_name: dn.value.trim() || null, bio: bio.value.trim() || null, fav_method: fm.value.trim() || null, fav_species: [...favs].slice(0, 5),
        fav_lures: [...fl].map(x => String(x).slice(0, 40)).slice(0, 5), home_water: hw.value || null,
        is_private: priv.cb.checked, catches_public: cpub.cb.checked, notify: Object.fromEntries(nts.map(([k, t]) => [k, t.cb.checked])) };
      await rest("profiles?id=eq." + ses.uid, { method: "PATCH", json: patch }); Object.assign(me, patch); box.__dirty = false;
      const W = waters(); if (patch.home_water && W && patch.home_water !== W.cur) try { W.set(patch.home_water) } catch (e) {}
    }, "Profil mentve")));
    p.addEventListener("input", () => { box.__dirty = true }); p.addEventListener("change", () => { box.__dirty = true });
    // what waits for an answer comes first: the follow requests
    const part = (path, title, line) => { const w = el("div", "panel"); w.hidden = true;
      return [w, async () => { try { const r = await rest(path) || []; w.replaceChildren(el("div", "flabel", title), ...r.map(line)); w.hidden = !r.length } catch (e) {} }] };
    const [rq, requests] = part("follows?followee_id=eq." + ses.uid + "&status=eq.pending&select=follower_id,who:profiles!follower_id(username,display_name)", "Követési kérelmek", r => {
      const row = el("div", "c-req c-ask"), own = "follows?follower_id=eq." + r.follower_id + "&followee_id=eq." + ses.uid; row.append(avatar(r.who), el("span", null, nameOf(r.who) + " (@" + r.who.username + ")"));
      row.append(btn("btn-main", "Elfogadom", e => act(e.currentTarget, async () => { await rest(own, { method: "PATCH", json: { status: "accepted" } }); await requests() }, "Elfogadva")),
        btn("btn-ghost", "Elutasítom", e => act(e.currentTarget, async () => { await rest(own, { method: "DELETE" }); await requests() }))); return row });
    const [bl, blocked] = part("blocks?select=blocked_id,who:profiles!blocked_id(username)", "Letiltottak", r => { const row = el("div", "c-req");
      row.append(el("span", null, "@" + (r.who ? r.who.username : "?")), btn("btn-ghost", "Feloldás", e => act(e.currentTarget, async () => { await rest("blocks?blocked_id=eq." + r.blocked_id, { method: "DELETE" }); await blocked() }, "Feloldva"))); return row });
    box.append(rq, p, bl); box.__requests = requests; requests(); blocked();
    const row = el("div", "btnrow c-merow");
    if (me.role === "moderator" || me.role === "admin") row.append(btn("btn-ghost", "Moderálás", () => { K.go("community"); go("mod") }));
    row.append(btn("btn-ghost", "Adataim letöltése", e => act(e.currentTarget, async () => { const d = await rpc("export_my_data"); saveJson(JSON.stringify(d, null, 2)) })));
    row.append(btn("btn-ghost", "Kijelentkezés", async () => { await signOut(); renderMe(box, true); K.toast("Kijelentkeztél a Közösségből. A naplód megmaradt.") }));
    row.append(btn("no", "Közösségi fiók törlése", () => deleteAccount(box)));
    box.append(row);
    box.append(el("p", "hint", "A közösségi fiók törlése a profilt, a bejegyzéseidet, hozzászólásaidat és képeidet törli a szerverről. A telefonon lévő naplód ettől nem változik."));
  }
  function saveJson(txt) {
    const A = K.android(), name = "kapas-kozosseg-adataim.json";
    if (A && A.saveBackup) { try { A.saveBackup(txt, name) } catch (e) {} return } // the phone asks where to save it, and says when it is done
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "application/json" })); a.download = name; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000);
  }
  function deleteAccount(box) {
    sheet("Közösségi fiók törlése", sh => {
      sh.append(el("p", null, "Végleges: a profilod, bejegyzéseid, hozzászólásaid, kedveléseid és képeid törlődnek a szerverről. A telefonon lévő fogásnaplód megmarad."));
      const conf = textInput("", 20, me.username); sh.append(field("Írd be a felhasználóneved: " + me.username, conf));
      sh.append(btn("no", "Végleges törlés", e => { if (conf.value.trim().toLowerCase() !== me.username) { K.toast("A felhasználónév nem egyezik."); return }
        act(e.currentTarget, async () => {
          const mine = await rest("posts?author_id=eq." + ses.uid + "&select=images") || [];
          const paths = [...new Set(mine.flatMap(p => p.images || []).concat(await ownFiles(), me.avatar_path || []))];
          if (paths.length) try { await removeFiles(paths) } catch (err) { throw new Error("A képeid törlése nem sikerült (" + err.message + "), ezért a fiókot még nem töröltük. Próbáld újra.") }
          await rpc("delete_my_account"); endSession(); closeSheet(); renderMe(box, true);
        }, "A közösségi fiókod törölve.") }));
    });
  }

  /* ---------- groups, leaderboard, notifications, moderation ---------- */
  const loadGroups = once(async () => { ui.groups = await rest("communities?select=*&order=is_official.desc,member_count.desc,name.asc") || [] });
  const modOf = (id, on) => { ui.myMod = ui.myMod.filter(x => x !== id).concat(on ? id : []) };
  const isStaff = () => !!me && (me.role === "moderator" || me.role === "admin");
  const myWaterName = () => me && me.home_water ? waterName(me.home_water) : null;
  // discovering groups: search by name and description, order by size / newest / "for you" (the group's water = my water, then my groups)
  function sortedGroups() {
    const q = K.norm ? K.norm(ui.gq || "") : String(ui.gq || "").toLowerCase(), mw = myWaterName();
    const hit = g => !q || (g.name + " " + (g.description || "") + " " + (g.water || "")).toLocaleLowerCase("hu").includes(q.toLocaleLowerCase("hu"));
    const list = (ui.groups || []).filter(hit), by = ui.gsort || "foryou";
    const score = g => (mw && g.water === mw ? 4 : 0) + (ui.myGroups.includes(g.id) ? 2 : 0) + (g.is_official ? 1 : 0);
    return list.slice().sort((a, b) => by === "new" ? String(b.created_at).localeCompare(String(a.created_at))
      : by === "big" ? b.member_count - a.member_count || a.name.localeCompare(b.name, "hu")
      : score(b) - score(a) || b.member_count - a.member_count || a.name.localeCompare(b.name, "hu"));
  }
  async function joinLeave(g, b) {
    const member = ui.myGroups.includes(g.id);
    await act(b, async () => {
      if (member) { await rest("community_members?community_id=eq." + g.id + "&user_id=eq." + ses.uid, { method: "DELETE" }); ui.myGroups = ui.myGroups.filter(x => x !== g.id); modOf(g.id, false); g.member_count--; g.myRole = null }
      else { try { await rest("community_members", { method: "POST", json: { community_id: g.id } }) } catch (e) { throw new Error(e.status === 403 ? "Ebbe a csoportba nem léphetsz be (a moderátor eltávolított)." : e.message) }
        ui.myGroups.push(g.id); g.member_count++; g.myRole = "member" }
      render() }, member ? "Kiléptél" : "Csatlakoztál");
  }
  function groupCard(g) {
    const c = el("div", "c-group"), member = ui.myGroups.includes(g.id), mw = myWaterName();
    const t = btn("c-gtitle", null, () => openGroup(g)); t.append(el("b", null, g.name), el("span", null, g.member_count + " tag" + (g.is_official ? " · hivatalos" : "")));
    c.append(t); if (g.description) c.append(el("p", "hint c-gdesc", g.description));
    const tags = el("div", "c-gtags"); if (g.water) tags.append(el("span", "spec" + (mw && g.water === mw ? " on" : ""), (mw && g.water === mw ? "A te vized: " : "") + g.water));
    if (member) tags.append(el("span", "spec", "Tag vagy")); if (tags.childElementCount) c.append(tags);
    const row = el("div", "btnrow"); row.append(btn(member ? "btn-ghost" : "btn-main", member ? "Kilépés" : "Csatlakozás", e => joinLeave(g, e.currentTarget)), btn("btn-ghost", "Megnyitás", () => openGroup(g)));
    c.append(row); return c;
  }
  async function drawGroups(box) {
    if (!ui.groups) { box.append(el("p", "hint", "Betöltés…")); try { await loadGroups() } catch (e) { box.replaceChildren(el("p", "hint err", e.message)); return } render(); return }
    const mine = ui.groups.filter(g => !g.is_official && g.created_by === ses.uid).length;
    box.append(btn("btn-main c-newgroup", "Új csoport", () => mine >= 3 ? K.toast("Legfeljebb 3 saját csoportod lehet.") : newGroupSheet(), "users"));
    const tools = el("div", "c-gtools"), q = el("input"); q.type = "search"; q.placeholder = "Csoport keresése (név, víz, téma)"; q.value = ui.gq || ""; q.setAttribute("aria-label", "Csoport keresése"); q.maxLength = 60;
    const s = el("select"); s.setAttribute("aria-label", "Sorrend"); [["foryou", "Neked ajánlott"], ["big", "Legtöbb tag"], ["new", "Legújabb"]].forEach(([k, l]) => s.append(new Option(l, k))); s.value = ui.gsort || "foryou";
    const l = el("div", "c-groups"), fill = () => { l.replaceChildren(); const gs = sortedGroups(); gs.forEach(g => l.append(groupCard(g)));
      if (!gs.length) l.append(el("p", "hint", ui.gq ? "Nincs ilyen csoport. Indíts egyet!" : "Még nincs csoport.")) };
    q.oninput = () => { ui.gq = q.value; fill() }; s.onchange = () => { ui.gsort = s.value; fill() };
    tools.append(q, s); box.append(tools);
    if ((ui.gsort || "foryou") === "foryou") box.append(el("p", "hint", myWaterName() ? "Elöl azok a csoportok, amelyek a te vizedhez (" + myWaterName() + ") tartoznak, aztán a tieid." : "Add meg a vizedet a profilodban (Profil → Közösségi fiók), és elöl a hozzá tartozó csoportok lesznek."));
    fill(); box.append(l, el("p", "hint", "Saját csoportot bárki indíthat (legfeljebb hármat); te leszel az alapítója és moderátora. A hivatalos csoportokat a Kapás moderátorai kezelik."));
  }
  // a group's page: profile, members, challenges, posts. The role is fetched each time (it may have changed).
  async function openGroup(g) {
    ui.view = "group"; ui.group = g; g.chs = null; resetFeed(); render(); loadMore();
    try {
      const [r, chs] = await Promise.all([rest("community_members?community_id=eq." + g.id + "&user_id=eq." + ses.uid + "&select=role"),
        rest("challenges?community_id=eq." + g.id + "&ends_on=gte." + isoDay(-14) + "&order=ends_on.asc&limit=10").catch(() => [])]);
      g.myRole = r && r[0] ? r[0].role : null; modOf(g.id, g.myRole === "moderator"); g.chs = chs || [];
    } catch (e) { g.chs = [] }
    if (ui.view === "group" && ui.group === g) drawGroupHead();
  }
  const isoDay = d => { const x = new Date(); x.setDate(x.getDate() + (d || 0)); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0") };
  const groupMod = g => isStaff() || g.myRole === "moderator";
  const groupOwner = g => isStaff() || (!!g.created_by && g.created_by === ses.uid);
  function drawGroupHead() {
    const h = document.getElementById("cGroupHead"), g = ui.group; if (!h || !g) return; h.replaceChildren();
    h.append(el("h2", null, g.name));
    const tags = el("div", "c-gtags"); tags.append(el("span", "spec", g.member_count + " tag"));
    if (g.is_official) tags.append(el("span", "spec", "Hivatalos")); if (g.water) tags.append(el("span", "spec", g.water));
    if (g.created_at) tags.append(el("span", "spec", "Indult: " + K.fmtDate(g.created_at))); if (g.myRole) tags.append(el("span", "spec on", g.created_by === ses.uid ? "Alapító vagy" : g.myRole === "moderator" ? "Moderátor vagy" : "Tag vagy"));
    h.append(tags); if (g.description) h.append(el("p", "hint", g.description));
    const row = el("div", "btnrow c-gacts"), member = ui.myGroups.includes(g.id);
    if (g.created_by !== ses.uid) row.append(btn(member ? "btn-ghost" : "btn-main", member ? "Kilépés" : "Csatlakozás", e => joinLeave(g, e.currentTarget)));
    row.append(btn("btn-ghost", "Tagok", () => membersSheet(g), "users"));
    if (groupMod(g) && (!g.is_official || isStaff())) row.append(btn("btn-ghost", "Szerkesztés", () => editGroupSheet(g)));
    if (!g.is_official && g.created_by === ses.uid) row.append(btn("no", "Csoport törlése", () => confirmSheet("Csoport törlése: " + g.name, "A csoport megszűnik; a benne írt bejegyzések megmaradnak, csoport nélkül.", "Törlés", async () => {
      await rpc("delete_community", { cid: g.id }); ui.groups = (ui.groups || []).filter(x => x.id !== g.id); ui.myGroups = ui.myGroups.filter(x => x !== g.id); go("groups") }, "A csoport törölve.")));
    h.append(row);
    // group challenges
    const cs = el("div", "c-chs"); cs.append(el("h3", "c-h3", "Csoportkihívások"));
    if (g.chs === null) cs.append(el("p", "hint", "Betöltés…"));
    else { if (!g.chs.length) cs.append(el("p", "hint", groupMod(g) ? "Még nincs kihívás. Indíts egyet a csoportnak (pl. a hónap legtöbb fotós süllője)." : "Most nincs futó kihívás ebben a csoportban."));
      g.chs.forEach(c => cs.append(challengeCard(c, groupMod(g) || c.created_by === ses.uid, () => { g.chs = g.chs.filter(x => x.id !== c.id); drawGroupHead() }))) }
    if (groupMod(g) && g.chs !== null) cs.append(btn("btn-ghost", "Új kihívás", () => newChallengeSheet(g.id, c => { g.chs.push(c); drawGroupHead() }), "target"));
    h.append(cs);
  }
  function editGroupSheet(g) {
    sheet("Csoport szerkesztése", sh => {
      const ds = textInput(g.description || "", 500, "Miről szól a csoport?", true); ds.rows = 4;
      const W = waters(), ws = el("select"); ws.append(new Option("Nincs megadva", "")); (W ? W.list : []).forEach(w => ws.append(new Option(w.name, w.name))); ws.value = g.water || "";
      sh.append(el("p", "hint", "A csoport neve nem változtatható (így senki nem adhatja ki magát egy másik csoportnak)."), field("Leírás", ds), field("Víz (nem kötelező)", ws, "Ez alapján ajánljuk a csoportot az ezen a vízen horgászóknak."));
      sh.append(btn("btn-main", "Mentés", e => act(e.currentTarget, async () => {
        await rpc("update_community", { cid: g.id, p_description: ds.value.trim() || null, p_water: ws.value || null });
        g.description = ds.value.trim() || null; g.water = ws.value || null; closeSheet(); drawGroupHead() }, "Mentve")));
    });
  }
  // members: roles shown; the founder (or staff) gives / takes the moderator role, moderators remove (and may ban) members
  function membersSheet(g) {
    sheet("Tagok · " + g.name, async sh => {
      const l = el("div", "c-members"); l.append(el("p", "hint", "Betöltés…")); sh.append(l);
      const draw = async () => {
        let rows = [], bans = [];
        try { rows = await rest("community_members?community_id=eq." + g.id + "&select=user_id,role,joined_at,profile:profiles(id,username,display_name,avatar_path)&order=role.desc,joined_at.asc&limit=200") || [];
          if (groupMod(g)) bans = await rest("community_bans?community_id=eq." + g.id + "&select=user_id,created_at,profile:profiles!user_id(username,display_name)").catch(() => []) || [] }
        catch (e) { l.replaceChildren(el("p", "hint err", e.message)); return }
        await signUrls(rows.map(r => r.profile && r.profile.avatar_path).filter(Boolean));
        // the names are for the members (0007); a member does not see who is private or blocked, but the number is right
        const inside = isStaff() || ui.myGroups.includes(g.id), n = Math.max(g.member_count, rows.length), away = n - rows.length;
        l.replaceChildren(el("p", "hint", n + " tag" + (!inside ? ". A névsort csak a csoport tagjai látják." : rows.length >= 200 ? " (az első 200 látszik)" : away ? ", ebből " + away + " nem látszik neked (privát profil vagy letiltás)" : "")));
        rows.forEach(m => { const r = el("div", "c-frow c-member"), p = m.profile || { username: "?" };
          const who = btn("c-who", null, () => { closeSheet(); openProfile(m.user_id) }); who.append(avatar(p), el("b", null, nameOf(p)), el("span", null, "@" + p.username)); r.append(who);
          const founder = m.user_id === g.created_by;
          r.append(el("span", "spec" + (m.role === "moderator" ? " on" : ""), founder ? "Alapító" : m.role === "moderator" ? "Moderátor" : "Tag"));
          const acts = el("div", "c-macts");
          if (!founder && m.user_id !== ses.uid && groupOwner(g)) acts.append(btn("btn-ghost", m.role === "moderator" ? "Moderátori jog el" : "Moderátor legyen", e => act(e.currentTarget, async () => {
            await rpc("set_member_role", { cid: g.id, uid: m.user_id, p_role: m.role === "moderator" ? "member" : "moderator" }); await draw() }, "Szerep módosítva")));
          if (!founder && m.user_id !== ses.uid && groupMod(g) && (m.role !== "moderator" || groupOwner(g))) acts.append(btn("no", "Eltávolítás", () => removeSheet(g, m, p, draw)));
          if (acts.childElementCount) r.append(acts);
          l.append(r) });
        if (bans.length) { l.append(el("div", "flabel", "Kitiltva (nem léphetnek be újra)"));
          bans.forEach(bn => { const r = el("div", "c-frow"); r.append(el("span", null, "@" + ((bn.profile && bn.profile.username) || "?")), btn("btn-ghost", "Feloldás", e => act(e.currentTarget, async () => { await rpc("unban_member", { cid: g.id, uid: bn.user_id }); await draw() }, "Feloldva"))); l.append(r) }) }
        l.append(el("p", "hint", "Az alapító ad és vesz el moderátori jogot; a moderátorok eltávolíthatnak tagot, kezelhetik a csoport bejegyzéseit és kihívásait. Az alapító nem távolítható el."));
      };
      await draw();
    });
  }
  function removeSheet(g, m, p, after) {
    sheet("Eltávolítás: @" + p.username, sh => {
      const lab = el("label", "g-opt"), cb = el("input"); cb.type = "checkbox"; lab.append(cb, el("span", null, "Ne léphessen be újra (kitiltás ebből a csoportból)"));
      sh.append(el("p", "hint", "Kikerül a csoportból, és értesítést kap róla. A bejegyzései megmaradnak; ha szabályt sértettek, jelentsd vagy rejtsd el őket."), lab);
      sh.append(btn("no", "Eltávolítás", e => act(e.currentTarget, async () => { await rpc("remove_member", { cid: g.id, uid: m.user_id, p_ban: cb.checked });
        g.member_count = Math.max(0, g.member_count - 1); closeSheet(); membersSheet(g) }, "Eltávolítva")));
    });
  }
  function newGroupSheet() {
    sheet("Új csoport", sh => {
      const nm = textInput("", 60, "pl. Szegedi éjszakai süllőzők"), ds = textInput("", 500, "Miről szól? (nem kötelező)", true);
      sh.append(field("Neve", nm, "3–60 karakter"), field("Leírás", ds), el("p", "hint", "A csoport nyilvános: bárki láthatja és csatlakozhat. Pontos horgászhelyet itt se adj meg."));
      sh.append(btn("btn-main", "Létrehozás", e => { const n = nm.value.trim(); if (n.length < 3) { K.toast("A név legalább 3 karakter legyen."); return }
        act(e.currentTarget, async () => { const id = await rpc("create_community", { p_name: n, p_description: ds.value.trim() || null }); ui.myGroups.push(id); modOf(id, true); await loadGroups(); closeSheet(); render() }, "Csoport létrehozva") }));
    });
  }

  /* ---------- challenges (0006): global ones by the Kapás moderators, group ones by the group's moderators ---------- */
  const METRIC = { catches: "Fotós fogások száma", species: "Különböző halfajok száma", longest: "A leghosszabb ellenőrzött hal" };
  const CH_RULES = "Csak a kihívás ideje alatt feltöltött, fotós, nem elrejtett fogás-bejegyzés számít, amelynek a fogási napja is a kihívásba esik (régi fogás nem). " +
    "Horgászonként naponta legfeljebb 3 fogás számít. A leghosszabb halnál csak a moderátor által ellenőrzött, mért fogás. Csoportkihívásnál csak a csoportban megosztott fogás. " +
    "Holtversenyben azonos a helyezés. Csak az látszik és számít, amit te is láthatsz (privát fiók, letiltás). Hamis vagy ellenőrizhetetlen fogást jelents.";
  const fmtVal = (c, v) => c.metric === "longest" ? String(v).replace(".", ",") + " cm" : c.metric === "species" ? v + " faj" : v + " fogás";
  function challengeCard(c, canDelete, onDelete) {
    const w = el("div", "c-ch"), today = isoDay(0), over = c.ends_on < today, soon = c.starts_on > today;
    const top = el("div", "c-chtop"); top.append(el("b", null, c.title), el("span", "spec" + (over ? "" : " on"), over ? "Lezárult" : soon ? "Kezdés: " + K.fmtDate(c.starts_on) : "Fut · " + K.fmtDate(c.ends_on) + "-ig")); w.append(top);
    w.append(el("span", "hint", METRIC[c.metric] + (c.species ? " · " + c.species : "") + (c.target ? " · cél: " + fmtVal(c, c.target) : "") + " · " + K.fmtDate(c.starts_on) + " – " + K.fmtDate(c.ends_on)));
    if (c.description) w.append(el("p", "hint", c.description));
    const row = el("div", "btnrow"); row.append(btn("btn-ghost", "Állás", () => boardSheet(c), "trophy"));
    if (canDelete) row.append(btn("no", "Törlés", () => confirmSheet("Kihívás törlése: " + c.title, "A kihívás és az állása eltűnik; a bejegyzések megmaradnak.", "Törlés", async () => { await rpc("delete_challenge", { chid: c.id }); onDelete() }, "Kihívás törölve")));
    w.append(row); return w;
  }
  function boardSheet(c) {
    sheet(c.title, async sh => {
      sh.append(el("p", "hint", METRIC[c.metric] + (c.species ? " · " + c.species : "") + " · " + K.fmtDate(c.starts_on) + " – " + K.fmtDate(c.ends_on)));
      const l = el("ol", "c-ranks"); l.append(el("li", "hint", "Betöltés…")); sh.append(l);
      const d = el("details", "c-how"); d.append(el("summary", null, "Mi számít?"), el("p", "hint", CH_RULES)); sh.append(d);
      try {
        const rows = await rpc("challenge_board", { chid: c.id }) || []; l.replaceChildren();
        if (!rows.length) l.append(el("li", "hint", "Még senki nem szerzett pontot. Oszd meg a fotós fogásod" + (c.community_id ? " a csoportban!" : "!")));
        rankRows(l, rows, r => fmtVal(c, r.value) + (c.target ? (r.value >= c.target ? " · teljesítve" : " · " + Math.round(r.value / c.target * 100) + "%") : ""), r => r.entries + " számított bejegyzés");
        const mine = rows.find(r => r.me); sh.append(el("p", "hint c-myline", mine ? "Te: " + mine.pos + ". hely, " + fmtVal(c, mine.value) + "." : "Még nincs számított fogásod ebben a kihívásban."));
      } catch (e) { l.replaceChildren(el("li", "hint err", e.message)) }
    });
  }
  // a list of places: ties share a place; the caller's row is marked, and shown under a gap when it is outside the top
  function rankRows(list, rows, val, sub) {
    let prev = 0;
    rows.forEach((r, i) => {
      if (i && r.pos > prev + 1 && r.me && rows.slice(0, i).every(x => !x.me) && r.pos > 20) list.append(el("li", "c-rgap", "…"));
      prev = r.pos;
      const li = el("li", "c-rank" + (r.pos <= 3 ? " top" + r.pos : "") + (r.me ? " me" : "")); li.append(el("span", "c-rpos", String(r.pos)));
      const t = btn("c-who", null, () => { closeSheet(); openProfile(r.author_id) }); t.append(el("b", null, "@" + r.username + (r.me ? " (te)" : "")), el("span", null, sub(r))); li.append(t);
      li.append(el("span", "c-rsize", val(r))); if (r.me) li.setAttribute("aria-current", "true"); list.append(li) });
  }
  function newChallengeSheet(cid, done) {
    sheet(cid ? "Új csoportkihívás" : "Új közös kihívás", sh => {
      const tt = textInput("", 80, "pl. Decemberi süllők"), ds = textInput("", 300, "Pár szó: mire figyeljenek (méretkorlát, kíméletes bánásmód)", true); ds.rows = 3;
      const mt = el("select"); Object.entries(METRIC).forEach(([k, l]) => mt.append(new Option(l, k)));
      const sp = el("select"); sp.append(new Option("Bármely halfaj", "")); [...new Set(RANK_SP.concat(K.species().map(x => x.name)))].sort((a, b) => a.localeCompare(b, "hu")).forEach(x => sp.append(new Option(x, x)));
      const tg = el("input"); tg.type = "number"; tg.min = "1"; tg.max = "500"; tg.inputMode = "numeric"; tg.placeholder = "nem kötelező";
      const du = el("select"); [[7, "1 hét"], [14, "2 hét"], [30, "1 hónap"], [60, "2 hónap"], [90, "3 hónap"]].forEach(([k, l]) => du.append(new Option(l, String(k)))); du.value = "30";
      sh.append(field("Cím", tt, "3–80 karakter"), field("Mi számít?", mt), field("Halfaj", sp, "A leghosszabb halnál kötelező."), field("Cél (nem kötelező)", tg, "pl. 5 fogás vagy 60 cm; elérve „teljesítve” jelölést kap."), field("Időtartam (ma kezdődik)", du), field("Leírás", ds));
      sh.append(el("p", "hint", "Ne a mennyiségre, hanem a minőségre hívj ki (fotó, mért hal, faj). " + CH_RULES));
      sh.append(btn("btn-main", "Kihívás indítása", e => { const t = tt.value.trim(); if (t.length < 3) { K.toast("A cím legalább 3 karakter legyen."); return }
        if (mt.value === "longest" && !sp.value) { K.toast("A leghosszabb hal kihívásához válassz halfajt."); return }
        act(e.currentTarget, async () => {
          const args = { p_community: cid || null, p_title: t, p_description: ds.value.trim() || null, p_species: sp.value || null, p_metric: mt.value,
            p_target: tg.value ? Math.min(500, Math.max(1, +tg.value)) : null, p_starts: isoDay(0), p_ends: isoDay(+du.value) };
          const id = await rpc("create_challenge", args); closeSheet();
          done({ id, community_id: cid || null, title: t, description: args.p_description, species: args.p_species, metric: args.p_metric, target: args.p_target, starts_on: args.p_starts, ends_on: args.p_ends, created_by: ses.uid });
        }, "Kihívás elindítva") }));
    });
  }
  const RANK_SP = ["Balin", "Süllő", "Csuka", "Ponty", "Harcsa", "Sügér", "Domolykó", "Kősüllő"];
  async function drawRanks(box) {
    const R = ui.ranks, tabs = el("div", "seg c-rtabs");
    [["records", "Ranglista"], ["challenges", "Kihívások"]].forEach(([k, l]) => { const b = btn(null, l, () => { R.tab = k; render() }); b.setAttribute("aria-pressed", String((R.tab || "records") === k)); tabs.append(b) });
    box.append(tabs);
    if (R.tab === "challenges") { await drawChallenges(box); return }
    const f = el("div", "c-rfilt");
    const sel = (opts, v, on) => { const s = el("select"); opts.forEach(([k, l]) => s.append(new Option(l, k))); s.value = v; s.onchange = () => { on(s.value); render() }; return s };
    f.append(field("Halfaj", sel(RANK_SP.map(x => [x, x]), R.sp, v => R.sp = v)),
      field("Időszak", sel([["week", "Ez a hét"], ["month", "Ez a hónap"], ["season", "Idei szezon (jan. 1-től)"], ["all", "Minden idők"]], R.period, v => R.period = v)),
      field("Módszer", sel([["", "Mind"], ["pergetés", "Pergetés"], ["feeder", "Feeder"], ["úszós", "Úszós"], ["fenekező", "Fenekező"], ["műlégy", "Műlégy"]], R.method, v => R.method = v)));
    box.append(f);
    const how = el("details", "c-how"); how.append(el("summary", null, "Hogyan rangsorolunk?"), el("p", "hint",
      "Horgászonként egy, a legjobb fogás számít. Csak a moderátor által ellenőrzött, fotós, mért fogás-bejegyzés kerül fel; sorrend: hossz, aztán súly, azonos méretnél azonos a helyezés. " +
      "Egy időszak listáján csak az a fogás szerepel, amelyet abban az időszakban fogtak és töltöttek fel; a feltöltés napjánál későbbi fogási dátum nem számít. " +
      "Elrejtett (jelentett) bejegyzés, letiltott vagy privát horgász fogása nem látszik. Tartsd be a méretkorlátot és a tilalmi időt; a visszaengedett hal is számít. Hamis rekordot jelents."));
    box.append(how);
    const list = el("ol", "c-ranks"); list.append(el("li", "hint", "Betöltés…")); box.append(list);
    const mine = el("p", "hint c-myline"); box.append(mine);
    const d = new Date(), since = R.period === "week" ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)) : R.period === "month" ? new Date(d.getFullYear(), d.getMonth(), 1) : R.period === "season" ? new Date(d.getFullYear(), 0, 1) : null;
    const sinceIso = since ? since.getFullYear() + "-" + String(since.getMonth() + 1).padStart(2, "0") + "-" + String(since.getDate()).padStart(2, "0") : null;
    try {
      const rows = await rpc("rank_board", { p_species: R.sp, p_since: sinceIso, p_method: R.method || null }) || [];
      list.replaceChildren(); if (!rows.length) list.append(el("li", "hint", "Ebben a szűrésben még nincs ellenőrzött fogás."));
      rankRows(list, rows, r => r.length_cm + " cm" + (r.weight_kg ? " · " + String(r.weight_kg).replace(".", ",") + " kg" : ""), r => K.fmtDate(r.caught_on) + (r.method ? " · " + r.method : ""));
      const m = rows.find(r => r.me);
      mine.textContent = m ? "Te: " + m.pos + ". hely (" + m.length_cm + " cm)." : "Még nincs ellenőrzött fogásod ebben a szűrésben. Oszd meg a mért, fotós fogásod; a moderátor ellenőrzi.";
    } catch (e) { list.replaceChildren(el("li", "hint err", e.message)) }
  }
  async function drawChallenges(box) {
    box.append(el("p", "hint", "Közös kihívások mindenkinek. A csoportok saját kihívásai a csoport oldalán vannak. Nem kell részt venni: ha megosztod a fotós fogásaidat, magától számít."));
    const l = el("div", "c-chs"); l.append(el("p", "hint", "Betöltés…")); box.append(l);
    if (isStaff()) box.append(btn("btn-ghost", "Új közös kihívás", () => newChallengeSheet(null, () => render()), "target"));
    const d = el("details", "c-how"); d.append(el("summary", null, "Mi számít?"), el("p", "hint", CH_RULES)); box.append(d);
    try {
      const rows = await rest("challenges?community_id=is.null&ends_on=gte." + isoDay(-14) + "&order=ends_on.asc&limit=20") || [];
      l.replaceChildren(); if (!rows.length) l.append(el("p", "hint", "Most nincs közös kihívás. Nézz be a csoportjaid oldalára, vagy a Statisztika fülön a saját heti kihívásodra."));
      rows.forEach(c => l.append(challengeCard(c, isStaff(), () => render())));
    } catch (e) { l.replaceChildren(el("p", "hint err", e.status === 404 ? "A kihívások még nincsenek bekapcsolva a szerveren." : e.message)) }
  }
  const NOTE_TXT = { follow: "követni kezdett", follow_request: "követni szeretne", like: "kedvelte a bejegyzésed", comment: "hozzászólt a bejegyzésedhez",
    followed_post: "új bejegyzést tett közzé", invite: "meghívott egy közösségbe", moderation: "", challenge: "" };
  async function loadUnread() { try { ui.unread = await count("notifications?read_at=is.null&select=id"); const b = document.querySelector(".c-bell b"); if (b) { b.textContent = ui.unread || ""; b.hidden = !ui.unread } } catch (e) {} }
  function openNote(n) {
    if (n.kind === "follow_request") return () => K.go("more"); // answered on the own profile
    if (n.post_id) return () => openPost(n.post_id, n.kind === "comment");
    if (n.community_id) return () => openGroupId(n.community_id);
    return n.actor ? () => openProfile(n.actor_id) : null;
  }
  async function openGroupId(id) {
    try { if (!ui.groups) await loadGroups() } catch (e) { K.toast(e.message); return }
    const g = ui.groups.find(x => x.id === id); if (g) openGroup(g); else K.toast("Ez a csoport már nem létezik.");
  }
  // one post by itself; a notice about a comment opens the comments, too
  async function openPost(id, comments) {
    ui.view = "post"; ui.post = id; resetFeed(); const loaded = loadMore(); render(); await loaded;
    if (comments && ui.view === "post" && ui.post === id && ui.list[0] && onTab()) openComments(ui.list[0]);
  }
  async function drawNotes(box) {
    box.append(btn("btn-ghost c-back", "← Vissza", () => go("feed")));
    const l = el("div", "c-notes"); l.append(el("p", "hint", "Betöltés…")); box.append(l);
    try {
      const r = await rest("notifications?select=*,actor:profiles!actor_id(username,display_name,avatar_path)&order=created_at.desc&limit=40") || [];
      await signUrls(r.map(n => n.actor && n.actor.avatar_path).filter(Boolean));
      l.replaceChildren(); if (!r.length) l.append(el("p", "hint", "Még nincs értesítésed."));
      r.forEach(n => { const open = openNote(n), it = open ? btn("c-note", null, open) : el("div", "c-note"); if (!n.read_at) it.classList.add("new");
        let who = avatar(n.actor); if (!n.actor_id) { who = el("span", "c-av"); who.append(K.mkIc("shield")) } // a moderator's decision comes without a name
        const txt = n.text || NOTE_TXT[n.kind] || "", whole = /^[A-ZÁÉÍÓÖŐÚÜŰ]/.test(txt); // a text that begins with a capital is a sentence of its own
        it.append(who, el("span", null, (whole ? "" : (n.actor ? nameOf(n.actor) : "Valaki") + " ") + txt), el("small", "hint", ago(n.created_at)));
        l.append(it) });
      if (r.some(n => !n.read_at)) { await rest("notifications?read_at=is.null&user_id=eq." + ses.uid, { method: "PATCH", json: { read_at: new Date().toISOString() } }); ui.unread = 0;
        const b = document.querySelector(".c-bell b"); if (b) b.hidden = true }
    } catch (e) { l.replaceChildren(el("p", "hint err", e.message)) }
  }
  // the moderation queue (0005): one row per reported content, with the number of different reporters; 3 reporters hide it until a decision
  async function drawMod(box) {
    box.append(btn("btn-ghost c-back", "← Vissza", () => go("feed")), el("h2", "c-h2", "Moderációs sor"),
      el("p", "hint", "Tartalmanként összevonva. Amit 3 különböző horgász jelentett, az a döntésig magától rejtve van."));
    const l = el("div", "c-mod"); l.append(el("p", "hint", "Betöltés…")); box.append(l);
    try {
      const r = await rpc("mod_queue") || [];
      l.replaceChildren(); if (!r.length) l.append(el("p", "hint", "Nincs nyitott jelentés."));
      r.forEach(x => { const c = el("div", "panel c-report");
        const why = (x.reasons || []).map(k => (REASONS.find(y => y[0] === k) || ["", k])[1]).join(", ");
        c.append(el("b", null, why), el("span", "hint", { post: "Bejegyzés", comment: "Hozzászólás", profile: "Profil" }[x.target_type] + " · @" + (x.author || "?") + " · "
          + x.reporters + " jelentő · " + ago(x.first_at) + (x.hidden ? " · most rejtve" : "")));
        if (x.preview) c.append(el("p", "c-body", x.preview));
        (x.notes || []).forEach(t => c.append(el("p", "hint", "„" + t + "”")));
        const row = el("div", "btnrow"), done = () => { c.remove(); if (!l.querySelector(".c-report")) l.append(el("p", "hint", "Nincs nyitott jelentés.")) };
        if (x.target_type !== "profile") {
          row.append(btn("btn-main", "Rejtve marad", e => act(e.currentTarget, async () => { await rpc("review_target", { ttype: x.target_type, tid: x.target_id, keep_hidden: true }); done() }, "Elrejtve")));
          row.append(btn("btn-ghost", "Rendben van, visszaállítom", e => act(e.currentTarget, async () => { await rpc("review_target", { ttype: x.target_type, tid: x.target_id, keep_hidden: false }); done() }, "Lezárva")));
        } else {
          row.append(btn("btn-main", "Kitiltás 7 napra", e => act(e.currentTarget, async () => { await rpc("ban_user", { uid: x.target_id, until: new Date(Date.now() + 7 * 864e5).toISOString() });
            await rpc("review_target", { ttype: "profile", tid: x.target_id, keep_hidden: true }); done() }, "Kitiltva")));
          row.append(btn("btn-ghost", "Elutasítás", e => act(e.currentTarget, async () => { await rpc("review_target", { ttype: "profile", tid: x.target_id, keep_hidden: false }); done() }, "Lezárva")));
        }
        c.append(row); l.append(c) });
    } catch (e) { l.replaceChildren(el("p", "hint err", e.message)) }
  }

  /* ---------- the community tab ---------- */
  function go(view) { ui.view = view; if (view === "feed") { ui.group = null; ui.profile = null; resetFeed() } render(); if (view === "feed") loadMore() }
  function drawList() {
    const l = document.getElementById("cFeed"); if (!l) return; l.replaceChildren();
    ui.list.forEach(p => l.append(postCard(p)));
    if (!ui.loading && !ui.err && !ui.list.length && ui.done) l.append(el("div", "empty", ui.view === "post" ? "Ez a bejegyzés már nem érhető el: törölték, elrejtették, vagy a szerzője privát lett." : ui.sp && ui.view === "feed" ? "Ebben a szűrésben nincs bejegyzés. Válaszd a „Minden bejegyzés” szűrőt." :
      ui.feed === "saved" && ui.view === "feed" ? "Még nincs mentett bejegyzésed. A könyvjelző gombbal mentheted el, amit később újra elolvasnál." :
      ui.feed === "following" && ui.view === "feed" ? "A követett horgászaid még nem posztoltak. Nézz körül a Népszerű vagy a Legújabb fülön!" : "Még nincs bejegyzés. Oszd meg az első fogásod vagy tipped!"));
    if (ui.err) l.append(el("p", "hint err", ui.err), btn("btn-ghost", "Újra", () => loadMore()));
    if (ui.loading) l.append(el("p", "hint c-loading", "Betöltés…"));
    if (!ui.done && !ui.loading && !ui.err && ui.list.length) {
      const more = btn("btn-ghost c-moreposts", "Továbbiak", () => loadMore()); l.append(more);
      if ("IntersectionObserver" in window) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); loadMore() } }); io.observe(more) }
    }
  }
  function signInView(box) {
    const p = el("div", "panel c-auth");
    p.append(el("h2", "c-h2", "Lépj be a Közösségbe"), el("p", "hint", "Egy e-mail-címmel, jelszó nélkül: küldünk egy 6 jegyű kódot. A naplód ettől nem kerül fel sehová, csak az, amit kifejezetten megosztasz."));
    const email = el("input"); email.type = "email"; email.autocomplete = "email"; email.placeholder = "nev@pelda.hu"; email.maxLength = 120;
    const code = el("input"); code.type = "text"; code.inputMode = "numeric"; code.autocomplete = "one-time-code"; code.placeholder = "6 jegyű kód"; code.maxLength = 10;
    const step2 = el("div", "c-step2"); step2.hidden = true;
    const send = btn("btn-main", "Kód küldése", e => { const v = email.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { K.toast("Adj meg egy érvényes e-mail-címet."); return }
      act(e.currentTarget, async () => { await sendCode(v); step2.hidden = false; code.focus() }, "Elküldtük a kódot. Nézd meg a leveleidet (a spamet is).") });
    const ok = btn("btn-main", "Belépés", e => { const v = code.value.replace(/\s/g, ""); if (!/^\d{6,10}$/.test(v)) { K.toast("Írd be a levélben kapott kódot."); return }
      act(e.currentTarget, async () => { await verifyCode(email.value.trim(), v); meLoaded = false; await loadMe(); render() }) });
    step2.append(field("Kód", code), ok);
    p.append(field("E-mail-cím", email), send, step2,
      el("p", "hint", "A belépéssel elfogadod a Felhasználási feltételeket és az Adatkezelési tájékoztatót (Profil → Az appról). 16 év alatt csak szülői hozzájárulással."));
    box.append(p);
  }
  function createProfileView(box) {
    const p = el("div", "panel c-auth");
    p.append(el("h2", "c-h2", "Hozd létre a profilod"), el("p", "hint", "A felhasználóneved mások is látják. 3–20 karakter: kisbetű, szám, pont, aláhúzás."));
    const u = el("input"); u.type = "text"; u.maxLength = 20; u.placeholder = "pl. tiszai_balinos"; u.autocapitalize = "none";
    const dn = textInput("", 40, "Megjelenő név (nem kötelező)"), W0 = waters(), hw = waterSelect(W0 ? W0.cur : "");
    p.append(field("Felhasználónév", u), field("Megjelenő név", dn));
    if (W0) p.append(field("Vized, vízszakaszod (ehhez ajánl halat, időt és csalit)", hw));
    p.append(btn("btn-main", "Profil létrehozása", e => {
      const v = u.value.trim().toLowerCase(); if (!/^[a-z0-9_.]{3,20}$/.test(v)) { K.toast("A felhasználónév 3–20 karakter: kisbetű, szám, pont, aláhúzás."); return }
      act(e.currentTarget, async () => {
        try { await rest("profiles", { method: "POST", json: { id: ses.uid, username: v, display_name: dn.value.trim() || null, home_water: hw.value || null } }) }
        catch (err) { throw new Error(err.status === 409 ? "Ez a felhasználónév foglalt." : err.message) }
        if (hw.value && W0 && hw.value !== W0.cur) try { W0.set(hw.value) } catch (e) {}
        await loadMe(); go("feed");
      }, "Kész, üdv a Közösségben!") }));
    p.append(btn("no", "Kijelentkezés", async () => { await signOut(); render() }));
    box.append(p);
  }
  async function render() {
    const box = document.getElementById("community"); if (!box) return; box.replaceChildren();
    if (!cfg().url || !cfg().key) {
      const p = el("div", "panel c-off"); p.append(el("h2", "c-h2", "A Közösség hamarosan indul"),
        el("p", null, "Itt láthatod majd más horgászok fogásait, tippjeit és kérdéseit, követheted őket, csatlakozhatsz csoportokhoz, és megnézheted a ranglistákat."),
        el("p", "hint", "A szerver még nincs bekapcsolva ebben a verzióban. A naplód addig is (és utána is) teljesen a telefonodon marad, internet nélkül is működik."));
      box.append(p); return;
    }
    if (!ses) { signInView(box); return }
    if (!meLoaded) { box.append(el("p", "hint", "Betöltés…")); try { await loadMe() } catch (e) { box.replaceChildren(el("p", "hint err", e.message), btn("btn-ghost", "Újra", () => render())); return } render(); return }
    if (!me) { createProfileView(box); return }
    // top bar: views + notifications + new post
    const bar = el("div", "c-bar"), views = el("div", "seg c-views");
    [["feed", "Feed"], ["groups", "Csoportok"], ["ranks", "Ranglista"]].forEach(([k, l]) => { const b = btn(null, l, () => go(k)); b.setAttribute("aria-pressed", String(ui.view === k || (k === "groups" && ui.view === "group"))); views.append(b) });
    const bell = btn("c-bell", null, () => go("notes"), "bell"); bell.setAttribute("aria-label", "Értesítések"); const bn = el("b", null, ui.unread ? String(ui.unread) : ""); bn.hidden = !ui.unread; bell.append(bn);
    bar.append(views, bell); box.append(bar);
    if (me.banned_until && new Date(me.banned_until) > new Date()) box.append(el("p", "hint err c-banned", "A fiókod ki van tiltva eddig: " + K.fmtDate(me.banned_until) + ". Addig olvashatsz, de nem írhatsz."));
    if (ui.view === "groups") { await drawGroups(box); return }
    if (ui.view === "ranks") { await drawRanks(box); return }
    if (ui.view === "notes") { await drawNotes(box); return }
    if (ui.view === "mod") { await drawMod(box); return }
    if (ui.view === "profile") drawProfile(box);
    else if (ui.view === "post") box.append(btn("btn-ghost c-back", "← Értesítések", () => go("notes")));
    else if (ui.view === "group") { box.append(btn("btn-ghost c-back", "← Csoportok", () => go("groups"))); const h = el("section", "c-prof c-ghead"); h.id = "cGroupHead"; box.append(h); drawGroupHead() }
    else {
      const tabs = el("div", "chips c-feedtabs");
      [["foryou", "Neked"], ["following", "Követettek"], ["popular", "Népszerű"], ["latest", "Legújabb"], ["saved", "Mentett"]].forEach(([k, l]) => { const b = btn("pill" + (ui.feed === k ? " on" : ""), l, () => { ui.feed = k; resetFeed(); render(); loadMore() });
        b.setAttribute("aria-pressed", String(ui.feed === k)); tabs.append(b) });
      const fs = el("select", "c-spfilt"); fs.setAttribute("aria-label", "Szűrés halfajra"); fs.append(new Option("Minden bejegyzés", ""));
      [...new Set(RANK_SP.concat(K.species().map(x => x.name)))].sort((a, b) => a.localeCompare(b, "hu")).forEach(x => fs.append(new Option(x + " fogásai", x)));
      fs.value = ui.sp; fs.onchange = () => { ui.sp = fs.value; resetFeed(); render(); loadMore() };
      box.append(tabs, fs);
    }
    if (ui.view !== "post" && (ui.view !== "profile" || ui.profile.id === ses.uid)) box.append(btn("btn-main c-new", "Új bejegyzés", () => compose(ui.view === "group" ? ui.group.id : null), "plus"));
    const l = el("div", "c-feed"); l.id = "cFeed"; box.append(l); drawList();
    if (!ui.list.length && !ui.loading && !ui.done && !ui.err) loadMore();
    if (!ui.groups) loadGroups().catch(() => {});
    loadUnread();
  }
  // Back: the open sheet, then a sub-view, then nothing (the app handles the rest)
  function onTab() { const t = document.getElementById("tab-community"); return !!t && !t.hidden }
  function back() {
    if (ui.sheet) { closeSheet(); return true }
    if (onTab() && ["profile", "group", "notes", "mod", "groups", "ranks", "post"].includes(ui.view)) { go(ui.view === "group" ? "groups" : ui.view === "post" ? "notes" : "feed"); return true }
    return false;
  }
  window.__kapasCommunity = { render, renderMe, shareCatch, back, openNotes: () => { if (ses) go("notes") }, _ui: ui };
})();
