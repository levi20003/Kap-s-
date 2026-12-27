// Runs the test files side by side (each has its own port and its own browser), the longest ones first, and prints each file's output in one piece.
// node run.js [file ...]; JOBS=1 runs them one after the other.
const { spawn } = require('child_process'), os = require('os');
const names = process.argv.length > 2 ? process.argv.slice(2) : ['browser', 'naplo', 'login', 'community', 'community2', 'drive', 'kinezet', 'horgasznap', 'rules', 'native', 'kozzetetel', 'halozat', 'zip'];
const todo = names.slice(), failed = [], t0 = Date.now(), since = t => Math.round((Date.now() - t) / 1000) + ' s';
const one = n => new Promise(done => { const t = Date.now(), p = spawn(process.execPath, [n + '.test.js'], { cwd: __dirname }); let out = '';
  for (const s of [p.stdout, p.stderr]) { s.setEncoding('utf8'); s.on('data', d => out += d); }
  p.on('close', c => { console.log(`\n===== ${n}.test.js: ${c === 0 ? 'rendben' : 'HIBA'} (${since(t)})\n` + out.trimEnd()); if (c !== 0) failed.push(n); done(); }); });
(async () => {
  await Promise.all(Array.from({ length: Math.max(1, +process.env.JOBS || Math.min(3, os.cpus().length)) }, async () => { let n; while ((n = todo.shift())) await one(n); }));
  console.log(failed.length ? `\nHIBA: ${failed.join(', ')} (${since(t0)})` : `\nMind a ${names.length} tesztfájl rendben (${since(t0)})`); process.exit(failed.length ? 1 : 0);
})();
