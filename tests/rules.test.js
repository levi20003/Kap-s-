// Closed seasons computed by index.html, checked against published dates.  Run: cd tests && npm test
const fs = require('fs'), path = require('path');
const SRC = fs.readFileSync(path.resolve(__dirname, '../app/src/main/assets/index.html'), 'utf8');
const cut = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const RULES = eval('(' + cut(SRC, 'const RULES=', 'const OVERRIDES').replace('const RULES=', '').trim().replace(/;$/, '') + ')');
const api = new Function(cut(SRC, '/* ---------- calendar', '  const endLabel') + '; return {closedSpans, easter, holidays};')();
const f = d => (d.getMonth() + 1) + '-' + d.getDate();
const span = (k, y) => { const s = api.closedSpans(RULES[k].closed[0], true, y); const x = s[s.length - 1]; return f(x.a) + '..' + f(x.b); };
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails++; };

// the hand-made 2026 table of version 1.4 (taken from the published 2026 dates)
const Y2026 = { 'csuka': '2-2..3-31', 'balin': '3-2..4-30', 'sügér': '3-2..4-30', 'fogassüllő': '3-2..4-30', 'kősüllő': '3-2..6-30',
  'domolykó': '4-15..5-29', 'jászkeszeg': '4-15..5-29', 'garda': '4-15..5-29', 'márna': '4-15..5-29', 'paduc': '4-15..5-29',
  'szilvaorrú keszeg': '4-15..5-29', 'ponty': '5-4..5-29', 'compó': '5-4..6-15', 'harcsa': '5-4..6-15', 'sebes pisztráng': '10-1..3-31' };
for (const [k, v] of Object.entries(Y2026)) ok(span(k, 2026) === v, `2026 ${k}: ${span(k, 2026)}`);
// 2027, worked out by hand from the decree's base dates and the calendar (1 May is a Saturday, 2 May a Sunday, 31 May a Monday)
const Y2027 = { 'csuka': '2-1..3-31', 'balin': '3-1..4-30', 'sügér': '3-1..4-30', 'fogassüllő': '3-1..4-30', 'kősüllő': '3-1..6-30',
  'domolykó': '4-15..5-31', 'jászkeszeg': '4-15..5-31', 'garda': '4-15..5-31', 'márna': '4-15..5-31', 'paduc': '4-15..5-31',
  'szilvaorrú keszeg': '4-15..5-31', 'ponty': '5-3..5-31', 'compó': '5-3..6-15', 'harcsa': '5-3..6-15', 'sebes pisztráng': '10-1..3-31' };
for (const [k, v] of Object.entries(Y2027)) ok(span(k, 2027) === v, `2027 ${k}: ${span(k, 2027)}`);
ok(api.holidays(2027).has('12-24') && !api.holidays(2025).has('1-2') && api.holidays(2026).has('1-2'), 'december 24. munkaszüneti nap (2027-től), az áthelyezett pihenőnapok évenként');
ok(span('csuka', 2025) === '2-3..3-31', '2025 csuka 02.03. (febr. 1. szombat)');
// endings after a year and after a fish or lure name, the article before a number or a name
const say = new Function(cut(SRC, '  const inYear=', '\n  function').slice(0) + '\n' + cut(SRC, '  function onTo(', '\n') + '; return {inYear, onTo, az, Az};')();
ok([1, 2, 5, 10, 15, 50, 100, 500, 1000, 2026, 'Effzett 3', 'Spintail', 'ősz', '3-as körforgó'].map(say.az).join() ===
  'az 1,a 2,az 5,a 10,a 15,az 50,a 100,az 500,az 1000,a 2026,az Effzett 3,a Spintail,az ősz,a 3-as körforgó' && say.Az(5) === 'Az 5' && say.Az(4) === 'A 4', 'névelő: az 5 hetes, a 4 hetes, az Effzett');
ok([2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028, 2029, 2030, 2040].map(say.inYear).join() === '2020-ban,2021-ben,2022-ben,2023-ban,2024-ben,2025-ben,2026-ban,2027-ben,2028-ban,2029-ben,2030-ban,2040-ben', 'évszám ragja: 2026-ban, 2027-ben');
ok(['Balin', 'Süllő', 'Csuka', 'Harcsa', 'Sügér', 'Domolykó', 'Ponty', 'Kősüllő', 'Márna', 'Garda', 'Paduc', 'Compó', 'Jászkeszeg', 'Sebes pisztráng'].map(say.onTo).join() ===
  'Balinra,Süllőre,Csukára,Harcsára,Sügérre,Domolykóra,Pontyra,Kősüllőre,Márnára,Gardára,Paducra,Compóra,Jászkeszegre,Sebes pisztrángra', 'halnév ragja: Süllőre, Csukára, Balinra');
ok(span('ponty', 2025) === '5-5..5-30', '2025 ponty 05.05–05.30 (máj. 2. hídnap, máj. 31. szombat)');
ok(span('ponty', 2027) === '5-3..5-31', '2027 ponty 05.03–05.31 (máj. 2. vasárnap)');
ok([2025, 2026, 2027].map(y => f(api.easter(y))).join() === '4-20,4-5,3-28', 'húsvét 2025–2027');
const tr = api.closedSpans([10, 1, 3, 31], true, 2027), jan = new Date(2027, 0, 15);
ok(tr.some(s => s.a <= jan && jan <= s.b), 'évhatáron átnyúló tilalom (sebes pisztráng, 2027.01.15.)');
// the moved rest days are typed in by hand once a year: say so (on the workflow's page too) while they are missing
const now = new Date(), listed = y => new RegExp('BRIDGE_DAYS=\\{[^}]*\\b' + y + ':').test(SRC);
for (const y of [now.getFullYear(), now.getFullYear() + 1].slice(0, now.getMonth() === 11 ? 2 : 1))
  if (!listed(y)) console.log(`::warning title=Hídnapok::A BRIDGE_DAYS táblából hiányzik ${y}: ha a rendelet áthelyez pihenőnapot, egy tilalom kezdete vagy vége egy-két napot tévedhet.`);
console.log(fails ? fails + ' HIBA' : 'MIND RENDBEN'); process.exit(fails ? 1 : 0);
