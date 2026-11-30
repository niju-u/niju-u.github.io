/* Builds assets/Jestin-Villegas-Portfolio.pdf from index.html.

     node tools/pdf/build.mjs           build if the site changed since the last build
     node tools/pdf/build.mjs --force   always build

   No dependencies: needs Node 22+ and Chrome or Edge (set CHROME_PATH if it is
   installed somewhere unusual), plus a connection for Google Fonts. */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'assets/Jestin-Villegas-Portfolio.pdf');
const TIMEOUT = 90_000;

/* ---------- Is the PDF already up to date? ----------
   A fingerprint of everything the PDF is made from is stored after its end marker,
   where PDF readers ignore it. Line endings are normalised so Windows and CI agree. */
function fingerprint() {
  const known = /\.(html|css|m?js|svg|webp|jpe?g|png)$/;
  const list = (dir) => readdirSync(join(ROOT, dir)).filter((f) => known.test(f)).map((f) => `${dir}/${f}`);
  const files = ['index.html', 'assets/css/styles.css', ...list('assets/img'), ...list('tools/pdf')].sort();
  const hash = createHash('sha256');
  for (const f of files) {
    const data = readFileSync(join(ROOT, f));
    hash.update(f).update(/\.(html|css|m?js|svg)$/.test(f) ? data.toString('utf8').replace(/\r\n/g, '\n') : data);
  }
  return `% portfolio-source ${hash.digest('hex')}`;
}

const stamp = fingerprint();
if (!process.argv.includes('--force') && existsSync(OUT) && readFileSync(OUT).subarray(-200).includes(stamp)) {
  console.log('Portfolio PDF is already up to date.');
  process.exit(0);
}

const chrome = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome or Edge not found. Set CHROME_PATH to its location.');

/* ---------- Serve the site locally ---------- */
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = createServer((req, res) => {
  try {
    const file = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!file.startsWith(ROOT)) throw new Error('outside site');
    const data = readFileSync(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' }).end(data);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

/* ---------- Render in headless Chrome over the DevTools protocol ---------- */
const profile = mkdtempSync(join(tmpdir(), 'portfolio-pdf-'));
const proc = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const exited = new Promise((ok) => { proc.once('exit', ok); proc.once('error', ok); });
const deadline = setTimeout(() => {
  console.error('Timed out building the portfolio PDF.');
  proc.kill();
  process.exit(1);
}, TIMEOUT);

try {
  const endpoint = await new Promise((ok, fail) => {
    let log = '';
    proc.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/DevTools listening on (ws:\S+)/);
      if (m) ok(m[1]);
    });
    proc.once('error', fail);
    proc.once('exit', () => fail(new Error(`Chrome did not start:\n${log}`)));
  });

  const ws = new WebSocket(endpoint);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('Could not connect to Chrome')); });
  const pending = new Map();
  let onLoad = () => {};
  let nextId = 0;
  let sessionId;
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Page.loadEventFired') onLoad();
    const call = pending.get(msg.id);
    if (!call) return;
    pending.delete(msg.id);
    if (msg.error) call.fail(new Error(msg.error.message)); else call.ok(msg.result);
  };
  const send = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++nextId;
    pending.set(id, { ok, fail });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Page.enable');
  // Google Fonts serves static TrueType files to an unknown browser. Chrome embeds those
  // as real fonts; the variable ones it gets by default become Type 3 glyph drawings.
  await send('Network.setUserAgentOverride', { userAgent: 'portfolio-pdf' });
  const loaded = new Promise((ok) => { onLoad = ok; });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/tools/pdf/portfolio.html` });
  await loaded;

  // The page exposes a promise that settles once layout and images are finished.
  const ready = await send('Runtime.evaluate', { expression: 'window.portfolioReady', awaitPromise: true, returnByValue: true });
  if (ready.exceptionDetails) throw new Error(ready.exceptionDetails.exception?.description || ready.exceptionDetails.text);

  const { data } = await send('Page.printToPDF', {
    printBackground: true, preferCSSPageSize: true, generateTaggedPDF: true, generateDocumentOutline: true,
  });
  const pdf = Buffer.from(data, 'base64');
  const printed = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;
  if (!printed || printed !== ready.result.value) throw new Error(`Expected ${ready.result.value} pages but Chrome printed ${printed}`);

  writeFileSync(OUT, Buffer.concat([pdf, Buffer.from(`\n${stamp}\n`)]));
  console.log(`Built ${OUT}: ${printed} pages, ${Math.round(pdf.length / 1024)} KB`);
} finally {
  clearTimeout(deadline);
  proc.kill();
  await exited;
  server.close();
  server.closeAllConnections();
  // A locked temp profile is harmless; don't fail the build over it.
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* ignored */ }
}
