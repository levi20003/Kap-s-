// The backup file: written, read back, and what happens when it is cut short, damaged, not ours, or the phone is full. The real ZipLog.java on a real JVM
// (17+, see java.js), and what the page says about each. Run: cd tests && node zip.test.js
const { compile } = require('./java'), { chromium } = require('playwright'), serve = require('./alszerver').serve;
const fs = require('fs'), os = require('os'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kapas-zip-')), APP = path.resolve(__dirname, '../app/src/main/java/hu/fogasnaplo/app');
let fails = 0; const ok = (c, m, got) => { console.log((c ? 'OK   ' : 'FAIL ') + m + (c || got === undefined ? '' : ': ' + JSON.stringify(got))); if (!c) fails++; };
fs.writeFileSync(path.join(TMP, 'Zip.java'), `package hu.fogasnaplo.app;
import java.io.*; import java.nio.charset.StandardCharsets; import java.nio.file.*; import org.json.*;
public class Zip { public static void main(String[] a) throws Exception {
  JSONObject r = new JSONObject(); File files = new File(a[1]); Path f = Paths.get(a[2]);
  if (a.length > 4) { long[] left = {Long.parseLong(a[4])}; ZipLog.space = d -> left[0]-- > 0 ? 1L << 40 : 1 << 20; } // room for this many looks, then none
  try {
    if (a[0].equals("write")) { try (OutputStream o = Files.newOutputStream(f)) { ZipLog.Written w = ZipLog.write(o, Files.readString(Paths.get(a[3])), files); r.put("photos", w.photos).put("missing", w.missing).put("entries", w.entries); } }
    if (a[0].equals("whole")) r.put("whole", ZipLog.whole(Files.newInputStream(f), Files.readString(Paths.get(a[3])), files.listFiles() == null ? 0 : Integer.parseInt(files.getName().substring(1))));
    if (a[0].equals("read")) r = ZipLog.read(Files.newInputStream(f), files);
  } catch (Throwable t) { r.put("error", ZipLog.full(t) ? "full" : "bad"); }
  r.put("wrapped", ZipLog.full(new IOException("x", new Exception("write failed: ENOSPC (No space left on device)"))) && !ZipLog.full(new IOException("EIO")));
  System.out.write(r.toString().getBytes(StandardCharsets.UTF_8)); System.out.flush(); } }`);
(async () => {
  const start = await compile([path.join(TMP, 'Zip.java'), path.join(APP, 'ZipLog.java'), path.join(APP, 'LogStore.java')], path.join(TMP, 'out'));
  const run = (...a) => new Promise((done, bad) => { const p = start('hu.fogasnaplo.app.Zip', ...a.map(String)); let o = ''; p.stdout.setEncoding('utf8'); p.stdout.on('data', d => o += d); p.on('close', c => c === 0 ? done(JSON.parse(o)) : bad(new Error('java ' + c))); });
  let n = 0; const dir = () => { const d = path.join(TMP, 'd' + ++n); fs.mkdirSync(d); return d; }, ls = d => ['photos', 'thumbs'].flatMap(k => fs.existsSync(path.join(d, k)) ? fs.readdirSync(path.join(d, k)).map(x => k + '/' + x) : []).sort();
  const whole = (zip, entries) => { const d = path.join(TMP, 'n' + entries); fs.mkdirSync(d, { recursive: true }); return run('whole', d, zip, LOG); };
  // three catches with pictures (one of the files is gone), a clip, and a picture of a deleted catch
  const src = dir(), rnd = k => require('crypto').createHash('shake256', { outputLength: k }).update('kapas' + k).digest(), put = (p, k) => { fs.mkdirSync(path.dirname(path.join(src, p)), { recursive: true }); fs.writeFileSync(path.join(src, p), rnd(k)); };
  put('photos/a1.jpg', 300000); put('photos/b2.mp4', 3500000); put('photos/torolt.jpg', 1000); put('thumbs/a1t.jpg', 9000);
  const u = p => 'file:///data/user/0/hu.fogasnaplo.app/files/' + p, log = { app: 'fogasnaplo', version: 2, species: [{ id: 's1', name: 'Süllő' }], lures: [], trips: [], catches: [
    { id: 'k1', sp: 's1', at: '2026-06-01T05:00:00.000Z', y: 2026, note: 'árvíztűrő "idézet"', photo: { src: u('photos/a1.jpg'), thumb: u('thumbs/a1t.jpg') } },
    { id: 'k2', sp: 's1', at: '2026-06-02T05:00:00.000Z', y: 2026, media: [{ src: u('photos/b2.mp4'), thumb: '', video: true }] }, { id: 'k3', sp: 's1', at: '2026-06-03T05:00:00.000Z', y: 2026, photo: { src: u('photos/nincs-meg.jpg'), thumb: '' } }] };
  const LOG = path.join(TMP, 'log.json'), zip = path.join(TMP, 'mentes.zip'); fs.writeFileSync(LOG, JSON.stringify(log));

  const w = await run('write', src, zip, LOG); ok(w.photos === 2 && w.missing === 1 && w.entries === 4, 'mentés: a naplóban lévő képek és videók kerülnek bele, a hiányzó fájlt megszámolja', w); ok(w.wrapped, 'a megtelt tárhelyet a becsomagolt hibából is felismeri');
  const good = await whole(zip, 4), less = await whole(zip, 5); ok(good.whole === true && less.whole === false, 'ellenőrzés: a hibátlan mentés jó, a fájlhiányos nem', [good, less]);
  const to = dir(), back = await run('read', to, zip, ''); ok(back.json === JSON.stringify(log) && !back.part && ls(to).join() === 'photos/a1.jpg,photos/b2.mp4,thumbs/a1t.jpg' && ls(to).every(p => fs.readFileSync(path.join(to, p)).equals(fs.readFileSync(path.join(src, p)))), 'visszaállítás: a napló és minden fájl bájtra azonos', ls(to));
  fs.writeFileSync(path.join(to, 'photos/a1.jpg'), 'saját'); await run('read', to, zip, ''); ok(fs.readFileSync(path.join(to, 'photos/a1.jpg'), 'utf8') === 'saját', 'visszaállítás: a telefonon lévő azonos nevű fotót nem írja felül');

  const bytes = fs.readFileSync(zip), bad = path.join(TMP, 'rossz.zip');
  for (const part of [.05, .5, .95]) { fs.writeFileSync(bad, bytes.subarray(0, Math.floor(bytes.length * part))); const d = dir(), v = await whole(bad, 4), r = await run('read', d, bad, '');
    ok(v.whole === false && r.json === JSON.stringify(log) && r.part === true && ls(d).every(p => fs.readFileSync(path.join(d, p)).equals(fs.readFileSync(path.join(src, p)))), `${part * 100}%-nál elvágott mentés: az ellenőrzés elkapja, a naplót visszaadja, félkész fotó nem marad`, [v, r.error, r.part, ls(d)]); }
  const flip = Buffer.from(bytes); flip[Math.floor(bytes.length / 2)] ^= 1; fs.writeFileSync(bad, flip); ok((await whole(bad, 4)).whole === false, 'ellenőrzés: egyetlen hibás bitet is észrevesz');
  fs.writeFileSync(bad, bytes.subarray(0, 60)); let d = dir(), r = await run('read', d, bad, ''); ok(r.error === 'bad' && !ls(d).length, 'a napló közepén elvágott mentés: hiba, semmi nem kerül a telefonra', r);

  d = dir(); fs.mkdirSync(path.join(d, 'photos')); fs.writeFileSync(path.join(d, 'photos/regi.jpg'), 'x'); r = await run('read', d, zip, '', 3);
  ok(r.error === 'full' && ls(d).join() === 'photos/regi.jpg', 'megtelő telefon: megáll, amit kibontott, azt visszatörli, a régi fotók maradnak', [r, ls(d)]);

  // not ours, and names that point out of the folder
  const evil = path.join(TMP, 'idegen'); fs.mkdirSync(path.join(evil, 'photos'), { recursive: true }); fs.writeFileSync(path.join(evil, 'photos/kep.txt'), 'x'); fs.writeFileSync(path.join(evil, 'masik.json'), '{}');
  require('child_process').execFileSync('jar', ['--create', '--no-manifest', '--file', bad, '-C', evil, '.']); d = dir(); r = await run('read', d, bad, ''); ok(r.json === '' && !ls(d).length, 'idegen ZIP: nincs benne napló, és semmit nem bont ki', [r, ls(d)]);

  // --- what the page says
  const PAGE = serve(17883), b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), errs = [];
  const open = async (mb, folder = '') => { const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 320, height: 800 } }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); await ctx.route('https://**/*', r => r.abort());
    await p.addInitScript(({ log, mb, folder }) => { localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', JSON.stringify(log)); localStorage.setItem('fogasnaplo.autobackup', JSON.stringify({ ts: Date.now(), name: 'x', photos: 0 })); window.__mb = mb;
      window.FogasnaploAndroid = { saveThumb() { return ''; }, cleanup() {}, getLocation() {}, saveZip() {}, restoreZip() {}, zipToFolder() {}, backupFolder() { return folder; }, freeMb() { return window.__mb; } }; }, { log, mb, folder });
    await p.goto(PAGE); await p.waitForTimeout(400); return { ctx, p }; };
  let { ctx, p } = await open(90); const L = p.locator('#lowSpace');
  ok(await L.isVisible() && (await L.innerText()).includes('90 MB'), 'kevés hely: figyelmeztet, és kiírja, mennyi maradt'); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'kevés hely: belefér 320 px-en');
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/hely.png' });
  await p.evaluate(() => { window.__mb = 4000; document.dispatchEvent(new Event('visibilitychange')); }); await p.waitForTimeout(200); ok(await L.isHidden(), 'kevés hely: ha felszabadult, visszatéréskor eltűnik'); await ctx.close();
  ({ ctx, p } = await open(4000)); ok(await p.locator('#lowSpace').isHidden(), 'elég hely: nincs figyelmeztetés'); await p.evaluate(() => window.__fnGo('more')); const M = p.locator('#backupMsg');
  await p.evaluate(() => window.__fnZipDone({ ok: true, photos: 2, missing: 1, auto: false })); ok(/ellenőrizve.*2 fotó.*Az 1 kép vagy videó fájlja már nincs meg/s.test(await M.innerText()), 'mentés: szól, ha egy fotó fájlja hiányzik', await M.innerText());
  await p.evaluate(() => window.__fnZipDone({ error: 'A mentés nem sikerült: a kiválasztott helyen nincs elég hely.' })); ok((await M.innerText()).includes('nincs elég hely'), 'mentés: a hiba oka a lapon is ott marad', await M.innerText());
  await p.evaluate(log => window.__fnZipIn({ json: JSON.stringify(log), part: true, photos: 'file:///x/photos/', thumbs: 'file:///x/thumbs/' }), log); ok((await p.locator('#toast').innerText()).includes('hiányos'), 'visszaállítás: a hiányos mentésnél szól'); await ctx.close();
  ok(!errs.length, 'nincs JS-hiba', errs); await b.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `\n${fails} hiba` : '\nMinden rendben'); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
