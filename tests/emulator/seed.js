// 16 made-up catches, saved the way the page saves its log (localStorage and the app's own file)
(() => {
  const now = Date.now(), species = ['Csuka', 'Süllő', 'Balin'].map((name, i) => ({ id: 's' + (i + 1), name, created: new Date(now - 9e9).toISOString() }));
  const catches = Array.from({ length: 16 }, (_, k) => { const at = new Date(now - k * 3 * 864e5 - 36e5); return { id: 't' + k, sp: species[k % 3].id, at: at.toISOString(), t: true, y: at.getFullYear(), l: 45 + k, lure: 'Gumihal', kept: k % 2 === 0 }; });
  const log = JSON.stringify({ species, catches, lures: [{ id: 'l1', name: 'Gumihal 10 cm', type: 'gumi', size: 10 }], rev: now });
  localStorage.setItem('fogasnaplo.welcome', '1'); localStorage.setItem('fogasnaplo.v1', log); FogasnaploAndroid.writeLog(log);
  return catches.length;
})()
