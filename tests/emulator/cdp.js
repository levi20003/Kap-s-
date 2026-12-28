// Runs a piece of JavaScript in the app's page on the emulator, through the WebView's DevTools: node cdp.js <package> <expression> [all]
// Prints the value; exit code 2: no answer (the caller tries again). The visible page is asked when there are more; with „all” every page, one line each.
const { execFileSync } = require('child_process'), http = require('http');
const [, , pkg, expression, all] = process.argv, PORT = +(process.env.CDP_PORT || 9333);
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 20000 });
const get = url => new Promise((ok, no) => { const r = http.get(url, { timeout: 15000 }, x => { let s = ''; x.on('data', d => s += d); x.on('end', () => ok(s)); }); r.on('error', no); r.on('timeout', () => r.destroy(new Error('timeout'))); });
const seen = t => { try { return JSON.parse(t.description).visible === true; } catch (e) { return false; } };
const fail = m => { console.error(m); process.exit(2); };
setTimeout(() => fail('nincs válasz'), +(process.env.T || 12000));
(async () => {
  const pid = adb('shell', 'pidof', pkg).trim().split(/\s+/)[0]; if (!pid) throw new Error('nem fut');
  adb('forward', 'tcp:' + PORT, 'localabstract:webview_devtools_remote_' + pid);
  const pages = JSON.parse(await get(`http://127.0.0.1:${PORT}/json`)).filter(t => t.type === 'page' && t.url.includes('index.html')); if (!pages.length) throw new Error('nincs lap');
  if (expression === 'pages') { console.log(pages.length); process.exit(0); }
  const run = page => new Promise(done => {
    const ws = new WebSocket(page.webSocketDebuggerUrl.replace(/ws:\/\/[^/]*/, 'ws://127.0.0.1:' + PORT));
    ws.onerror = () => fail('a kapcsolat megszakadt');
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id !== 1) return; const r = d.result || {};
      if (r.exceptionDetails || !r.result) { console.log('HIBA ' + JSON.stringify(r.exceptionDetails || d.error).slice(0, 400)); process.exit(1); }
      const v = r.result.value; console.log(typeof v === 'string' ? v : JSON.stringify(v)); ws.close(); done(); };
  });
  for (const page of all ? pages : [pages.find(seen) || pages[0]]) await run(page);
  process.exit(0);
})().catch(e => fail(e.message));
