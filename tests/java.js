// The app's plain Java classes compiled and run on a JDK (17+), without Android. org.json comes from Maven Central, pinned by sha256
// (JSON_JAR=/path/json.jar uses a local copy).
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const JSON_SHA = '3cf6cd6892e32e2b4c1c39e0f52f5248a2f5b37646fdfbb79a66b46b618414ed';
const JSON_URLS = ['https://repo1.maven.org/maven2', 'https://maven-central.storage-download.googleapis.com/maven2'].map(u => u + '/org/json/json/20240303/json-20240303.jar');

async function jsonJar() {
  if (process.env.JSON_JAR) return process.env.JSON_JAR;
  const to = path.join(__dirname, 'node_modules', '.cache', 'json-20240303.jar');
  const good = f => fs.existsSync(f) && crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === JSON_SHA;
  if (good(to)) return to;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  for (const u of JSON_URLS) { try { execFileSync('curl', ['-sSfL', '-m', '60', '-o', to, u]); if (good(to)) return to; } catch (e) {} }
  throw new Error('org.json nem tölthető le (JSON_JAR=… adhat helyi példányt)');
}
// compiles the files into `out` and returns run(mainClass, ...args): a started process
async function compile(files, out) {
  const jar = await jsonJar(); fs.mkdirSync(out, { recursive: true });
  execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-cp', jar, '-d', out, ...files], { stdio: ['ignore', 'ignore', 'pipe'] });
  return (main, ...args) => spawn('java', ['-Dsun.net.httpserver.nodelay=true', '-cp', out + path.delimiter + jar, main, ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
}
module.exports = { compile };
