// The parts of the native code that have no Android in them, the real classes on a real JVM: Reminders.java (what a phone does with the list the page
// gives it) and PlacePick.java (which position belongs to the catch). Needs a JDK (17+), see java.js. Run: cd tests && node native.test.js
const { compile } = require('./java');
const fs = require('fs'), os = require('os'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kapas-native-')), APP = path.resolve(__dirname, '../app/src/main/java/hu/fogasnaplo/app');
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };
const main = (name, body) => { const f = path.join(TMP, name + '.java'); fs.writeFileSync(f, `package hu.fogasnaplo.app;
import org.json.*; import java.util.*; import java.nio.charset.StandardCharsets;
public class ${name} { public static void main(String[] a) throws Exception {
  JSONArray in = new JSONArray(new String(System.in.readAllBytes(), StandardCharsets.UTF_8)), res = new JSONArray();
  for (int i = 0; i < in.length(); i++) {
${body}
  }
  System.out.write(res.toString().getBytes(StandardCharsets.UTF_8)); System.out.flush(); } }`); return f; };

(async () => {
  const start = await compile([
    main('Remind', `    JSONObject q = in.getJSONObject(i); long now = q.getLong("now"); List<JSONObject> due = new ArrayList<>(); JSONArray later = new JSONArray(), d = new JSONArray();
    Reminders.split(q.getJSONArray("list"), now, q.optLong("early", 60000), due, later);
    for (JSONObject r : due) d.put(new JSONObject().put("id", Reminders.id(r)).put("title", Reminders.title(r, now)).put("channel", Reminders.channel(r)[0]));
    long n = Reminders.next(q.getJSONArray("list"), now); res.put(new JSONObject().put("due", d).put("later", later).put("next", n == Long.MAX_VALUE ? 0 : n));`),
    // positions as {t: arrives after ms, acc: metres, age: measured before that, ms}; asked at each one and at 8 and 20 s, like MainActivity.startLocation
    main('Place', `    JSONArray L = in.getJSONArray(i); PlacePick p = new PlacePick(); long end = -1; int k = 0;
    TreeSet<Long> when = new TreeSet<>(Arrays.asList(0L, PlacePick.SOON, PlacePick.LAST)); for (int j = 0; j < L.length(); j++) when.add(L.getJSONObject(j).getLong("t"));
    for (long t : when) { while (k < L.length() && L.getJSONObject(k).getLong("t") <= t) { JSONObject o = L.getJSONObject(k); p.offer(k++, 0, (float) o.getDouble("acc"), o.optLong("age")); }
      if (p.enough(t)) { end = t; break; } }
    res.put(new JSONObject().put("t", end).put("n", p.any() ? (int) p.lat : -1).put("acc", p.any() ? Math.round(p.acc) : -1));`),
    path.join(APP, 'Reminders.java'), path.join(APP, 'PlacePick.java')], path.join(TMP, 'out'));
  const run = (cls, qs) => new Promise((done, bad) => { const p = start('hu.fogasnaplo.app.' + cls); let out = ''; p.stdout.setEncoding('utf8'); p.stdout.on('data', d => out += d);
    p.on('close', c => c === 0 ? done(JSON.parse(out)) : bad(new Error(cls + ' ' + c))); p.stdin.end(JSON.stringify(qs)); });

  // --- reminders
  const H = 36e5, at = new Date(2027, 0, 31, 18).getTime();
  const close = { at, k: 'tilalom', end: at + 72 * H, late: 'Tilalom kezdődött: Csuka', lateAt: at + 6 * H, title: 'Holnaptól tilalom: Csuka', text: 'x' };
  const tip = { at, k: 'ido', end: at + 3 * H, title: 'Ma este kiváló horgászidő · Szeged', text: 'y' }, week = { at, k: 'kihivas', title: 'Új heti kihívás', text: 'w' }, old = { at, title: 'Régi formátum', text: 'z' };
  const [same, late, gone, wait, off, broken] = await run('Remind', [
    { now: at, list: [close, tip, week] }, { now: at + 10 * H, list: [close, tip, old] }, { now: at + 13 * H, list: [tip, old, week] },
    { now: at - H, list: [tip, close] }, { now: at - 3e4, early: 0, list: [close] }, { now: at, list: [null, {}, 5, { title: 'x' }, close] }]);
  ok(same.due.length === 3 && new Set(same.due.map(d => d.id)).size === 3, 'emlékeztetők: ami ugyanarra a percre esik (tilalom, horgászidő, kihívás), nem írja felül egymást');
  ok(same.due.map(d => d.channel).join() === 'tilalom,horgaszido,kihivas', 'emlékeztetők: a három fajta külön csatornán jön, a telefonon külön kapcsolható');
  ok(late.due.length === 2 && late.due[0].title === 'Tilalom kezdődött: Csuka' && late.due[1].title === 'Régi formátum', 'emlékeztetők: ha a telefon ki volt kapcsolva, a tilalom másnap is szól, a mához illő szöveggel; az esti tipp már nem');
  ok(gone.due.length === 0 && gone.later.length === 0, 'emlékeztetők: 12 óránál régebbit, lejártat nem mutat');
  ok(wait.due.length === 0 && wait.later.length === 2 && wait.next === at, 'emlékeztetők: ami még odébb van, megmarad, és a legközelebbire ébred');
  ok(off.due.length === 0 && off.later.length === 1, 'emlékeztetők: új lista átvételekor csak a már esedékeset mutatja, a fél perc múlva jövőt nem duplázza');
  ok(broken.due.length === 1, 'emlékeztetők: hibás bejegyzés nem akasztja meg a többit');

  // --- which position
  const min = 6e4, is = (r, n, t) => r.n === n && r.t === t;
  const [walk, fair, poor, home, near, moved, none, coarse, unknown] = await run('Place', [
    [{ t: 700, acc: 900 }, { t: 3000, acc: 60 }, { t: 5200, acc: 12 }], [{ t: 900, acc: 1400 }, { t: 4000, acc: 70 }, { t: 7000, acc: 45 }], [{ t: 900, acc: 1400 }, { t: 15000, acc: 300 }],
    [{ t: 0, acc: 8, age: 180 * min }], [{ t: 0, acc: 10, age: 5000 }], [{ t: 0, acc: 10, age: 5 * min }, { t: 6000, acc: 20 }], [], [{ t: 1200, acc: 2000 }], [{ t: 1000, acc: 0 }, { t: 2000, acc: 500 }]]);
  ok(is(walk, 2, 5200), 'hely: nem az első, pontatlan választ fogadja el, hanem megvárja a jót');
  ok(is(fair, 2, 8000), 'hely: 8 másodperc után a legjobb elfogadhatóval beéri');
  ok(is(poor, 1, 20000) && poor.acc === 300, 'hely: ha csak pontatlan van, 20 másodpercig vár, a legjobbat adja, és megmondja, mennyire pontatlan');
  ok(is(home, -1, 20000), 'hely: három órával korábbi (otthoni) helyet nem ír a fogáshoz');
  ok(is(near, 0, 0), 'hely: az imént mért pontos helyet azonnal használja');
  ok(is(moved, 1, 6000), 'hely: öt perccel korábbinál jobb a friss mérés');
  ok(is(none, -1, 20000) && is(coarse, 0, 20000), 'hely: hely nélkül nincs találgatás; csak hozzávetőleges engedéllyel a hozzávetőleges hely jön');
  ok(is(unknown, 1, 20000), 'hely: ha a telefon nem tudja a pontosságot, azt pontatlannak veszi');
  console.log(fails ? fails + ' HIBA' : 'MIND RENDBEN'); process.exit(fails ? 1 : 0);
})();
