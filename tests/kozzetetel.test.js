// tools/kozzetetel.sh, the script that puts a test build on the phones, against a made-up GitHub (a "gh", "aapt2" and "apksigner" of our own).
// The rule: whatever is wrong with the input or the build, nothing may be uploaded. Run: cd tests && node kozzetetel.test.js
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'kapas-kozz-')), SCRIPT = path.resolve(__dirname, '../tools/kozzetetel.sh');
let fails = 0; const ok = (c, m, more) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) { fails++; if (more) console.log(more); } };
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), KEY = 'a'.repeat(64), OTHER = 'b'.repeat(64), C = 'c'.repeat(40), REPO = 'valaki/app';
// a made-up APK is one line of text: package, versionCode, certificate
const apk = (code, key = KEY, pkg = 'hu.fogasnaplo.app.teszt') => `${pkg} ${code} ${key}\n`;
const ver = (code, more) => JSON.stringify({ versionCode: code, versionName: 'x', sha: C, cert: KEY, ...more });
const exe = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, { mode: 0o755 }); };
exe(path.join(T, 'sdk/build-tools/36.0.0/aapt2'), `#!/bin/bash\nread -r p c k < "$3"; echo "package: name='$p' versionCode='$c' versionName='x'"\n`);
exe(path.join(T, 'sdk/build-tools/36.0.0/apksigner'), `#!/bin/bash\nread -r p c k < "$3"; echo "Signer #1 certificate SHA-256 digest: $k"\n`);
// gh: answers come from files in $GHDIR through the real --jq programs (needs jq); every write is noted in "irt"
exe(path.join(T, 'bin/gh'), `#!/bin/bash
say() { [ -s "$GHDIR/$1" ] || exit 1; if [ -n "$q" ]; then jq -r "$q" "$GHDIR/$1"; else cat "$GHDIR/$1"; fi; }
if [ "$1 $2 $3" = "release upload teszt" ]; then n=$(basename "$4"); echo "$n" >> "$GHDIR/irt"; [ "$ROSSZ" = "$n" ] && exit 1
  if [ "$ELRONT" = "$n" ]; then echo mas > "$GHDIR/fent-$n"; else cp "$4" "$GHDIR/fent-$n"; fi; exit 0; fi
[ "$1" = api ] || { echo "ismeretlen: $*" >&2; exit 9; }
u=$2; q=; [ "$3" = --jq ] && q=$4
case "$u" in
  */actions/runs/*/artifacts) say artifacts.json ;; */actions/runs/*) say run.json ;; */compare/*) say compare.json ;;
  */actions/artifacts/7/zip) say csomag.zip ;; */releases/tags/teszt) say release.json ;;
  */releases/assets/1) say fent-Fogasnaplo-TESZT.apk ;; */releases/assets/2) say fent-version.json ;; *) echo "ismeretlen: $u" >&2; exit 9 ;;
esac\n`);

let n = 0;
// w: what differs from a good case. Returns what the two steps said and what reached the release
function run(w = {}) {
  const d = path.join(T, 'eset' + ++n); fs.mkdirSync(path.join(d, 'zip'), { recursive: true }); const put = (f, s) => fs.writeFileSync(path.join(d, f), typeof s === 'string' ? s : JSON.stringify(s));
  const good = w.apk || apk(1100), out = apk(1083);
  put('run.json', { event: 'push', path: '.github/workflows/ci.yml', conclusion: 'success', head_repository: { full_name: REPO }, head_sha: C, ...w.run });
  put('compare.json', { status: w.status || 'ahead' });
  put('artifacts.json', { artifacts: [{ id: 6, name: 'Fogasnaplo-TESZT-telefonra', expired: false }, { id: 7, name: 'kozzetetel', expired: !!w.expired }] });
  put('release.json', { assets: [{ id: 1, name: 'Fogasnaplo-TESZT.apk' }, { id: 2, name: 'version.json' }] });
  put('fent-Fogasnaplo-TESZT.apk', w.outApk || out); put('fent-version.json', ver(1083));
  put('zip/Fogasnaplo-TESZT.apk', good); put('zip/version.json', w.ver || ver(1100)); put('zip/elozo.apk', out);
  spawnSync('python3', ['-I', '-m', 'zipfile', '-c', '../csomag.zip', 'Fogasnaplo-TESZT.apk', 'version.json', 'elozo.apk'], { cwd: path.join(d, 'zip') });
  const env = { ...process.env, PATH: path.join(T, 'bin') + ':' + process.env.PATH, GHDIR: d, OUT: path.join(d, 'out'), ANDROID_HOME: path.join(T, 'sdk'), BUILD_TOOLS: '36.0.0',
    GH_REPO: REPO, GITHUB_REF: w.ref || 'refs/heads/fejlesztesek', GITHUB_SHA: 'd'.repeat(40), GITHUB_ACTIONS: '', ROSSZ: w.rossz || '', ELRONT: w.elront || '' };
  const sh = (...a) => spawnSync('bash', [SCRIPT, ...a], { env, encoding: 'utf8' }), want = w.sha === undefined ? sha(good) : w.sha;
  const read = f => { try { return fs.readFileSync(path.join(d, f), 'utf8'); } catch (e) { return ''; } };
  const a = sh('ellenoriz', w.id === undefined ? '99' : w.id, want, w.box === undefined ? 'true' : w.box), before = read('irt');
  if (w.between) w.between(d);
  const b = a.status === 0 ? sh('feltolt', want) : null; // as in the workflow: the second step runs only after a good first one
  return { a, b, before, irt: read('irt'), apk: read('fent-Fogasnaplo-TESZT.apk'), ver: read('fent-version.json'), old: read('out/elozo/Fogasnaplo-TESZT.apk') + read('out/elozo/version.json'), good, log: a.stdout + a.stderr + (b ? b.stdout + b.stderr : '') };
}

let r = run();
ok(r.a.status === 0 && r.before === '', 'jó bemenet: az ellenőrzés rendben, és még semmit nem írt a GitHubra', r.log);
ok(r.b && r.b.status === 0 && r.apk === r.good && r.ver === ver(1100), 'jó bemenet: pontosan a tesztelt APK és a hozzá tartozó version.json került ki', r.log);
ok(r.irt === 'Fogasnaplo-TESZT.apk\nversion.json\n', 'előbb az APK, utána a version.json', r.irt);
ok(r.old === apk(1083) + ver(1083), 'az előző build megmarad az out/elozo mappában');
ok(run({ status: 'identical' }).b?.status === 0, 'jó: a build commitja maga az ág teteje');

const bad = (m, w, why) => { const x = run(w); ok(x.a.status === 1 && !x.b && x.irt === '' && x.log.includes(why) && x.log.includes('Nem került ki semmi.'), 'megáll, semmi nem kerül ki: ' + m, x.log); };
bad('nincs bejelölve a négyzet', { box: 'false' }, 'Nincs bejelölve');
bad('üres négyzet', { box: '' }, 'Nincs bejelölve');
bad('másik ágról indították', { ref: 'refs/heads/csomagok' }, 'csak a fejlesztesek ágról');
bad('a futás azonosítója nem szám', { id: '99/../5' }, 'csak szám lehet');
bad('nincs megadva SHA-256', { sha: '' }, 'SHA-256');
bad('csonka SHA-256', { sha: sha(apk(1100)).slice(0, 63) }, 'SHA-256');
bad('más APK SHA-256 értéke', { sha: sha('mas') }, 'Nem a tesztelt APK');
bad('pull request futása', { run: { event: 'pull_request' } }, 'pushra indult');
bad('idegen repó futása', { run: { head_repository: { full_name: 'mas/app' } } }, 'pushra indult');
bad('másik workflow futása', { run: { path: '.github/workflows/kiadas.yml' } }, 'pushra indult');
bad('sikertelen CI-futás', { run: { conclusion: 'failure' } }, 'nem sikeres');
bad('még futó CI', { run: { conclusion: null } }, 'nem sikeres');
bad('a commit nincs a fejlesztesek ágban', { status: 'diverged' }, 'nincs benne');
bad('a commit újabb, mint az ág', { status: 'behind' }, 'nincs benne');
bad('lejárt csomag', { expired: true }, 'lejárt');
bad('nem a tesztapp csomagja', { apk: apk(1100, KEY, 'hu.fogasnaplo.app') }, 'Nem a tesztapp');
bad('más kulccsal aláírt APK', { apk: apk(1100, OTHER) }, 'Más kulccsal');
bad('ugyanaz a verzió van kint', { apk: apk(1083), ver: ver(1083) }, 'Nem újabb');
bad('régebbi build', { apk: apk(1082), ver: ver(1082) }, 'Nem újabb');
bad('a version.json más APK-hoz tartozik', { ver: ver(1101) }, 'nem ehhez az APK-hoz');
bad('a version.json más commitból való', { ver: ver(1100, { sha: 'e'.repeat(40) }) }, 'nem ehhez az APK-hoz');
bad('a kint lévő APK és version.json nem egyezik', { outApk: apk(1090) }, 'nem egyezik');

r = run({ between: d => fs.writeFileSync(path.join(d, 'fent-version.json'), ver(1105)) });
ok(r.b.status === 1 && r.irt === '', 'megáll, semmi nem kerül ki: az ellenőrzés óta más build került ki', r.log);
r = run({ between: d => fs.writeFileSync(path.join(d, 'out/jelolt/Fogasnaplo-TESZT.apk'), 'mas') });
ok(r.b.status === 1 && r.irt === '', 'megáll, semmi nem kerül ki: az ellenőrzés után kicserélt APK', r.log);
r = run({ rossz: 'Fogasnaplo-TESZT.apk' });
ok(r.b.status === 1 && r.ver === ver(1083) && !r.log.includes('Nem került ki semmi'), 'megszakadt APK-feltöltés: a version.json a régi marad, és ezt írja is', r.log);
r = run({ elront: 'Fogasnaplo-TESZT.apk' });
ok(r.b.status === 1 && r.ver === ver(1083), 'sérült feltöltés: a version.json a régi marad, a telefonok nem frissülnek', r.log);
r = run({ rossz: 'version.json' });
ok(r.b.status === 1 && r.ver === ver(1083) && r.log.includes('kézzel kell megnézni'), 'a version.json feltöltése nem sikerült: hibát jelez', r.log);

const yml = f => fs.readFileSync(path.resolve(__dirname, '../.github/workflows', f), 'utf8');
ok(!/contents: write|release (upload|create|edit|delete)|workflow_dispatch/.test(yml('ci.yml')), 'a ci.yml nem tud a kiadásba írni, és kézzel sem indítható');
const k = yml('kozzetetel.yml');
ok(/^on:\n  workflow_dispatch:\n/m.test(k) && !/^  (push|pull_request|schedule|workflow_run|workflow_call):/m.test(k) && /jovahagyva:[\s\S]*?default: false/.test(k), 'a közzététel csak kézzel indítható, a négyzet alapból üres');
ok(!/run:.*\$\{\{/.test(k) && !/build\.sh/.test(k), 'a közzététel nem épít, és a bemenet nem kerül közvetlenül parancsba');
fs.rmSync(T, { recursive: true, force: true });
console.log(fails ? `\n${fails} HIBA` : '\nMinden közzétételi teszt rendben'); process.exit(fails ? 1 : 0);
