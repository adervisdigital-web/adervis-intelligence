// Снимок КП-страницы без кнопки в Hub: тот же kpShareData, что у «Опубликовать».
// node kp-snap.mjs <brief.json> <rates.json> <out.json>  (подменённый сервер, как в ui.test.mjs)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const src = fs.readFileSync(path.join(HERE, 'ui.test.mjs'), 'utf8');
const fakeSrc = src.slice(src.indexOf('const fake = (seedData) =>'), src.indexOf('const browser = await chromium.launch()'));
const fake = new Function('return ' + fakeSrc.replace('const fake = ', '').trim().replace(/;$/, ''))();
const seed = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'seed.json'), 'utf8'));
const [, , briefFile, ratesFile, outFile] = process.argv;
const { lead, brief } = JSON.parse(fs.readFileSync(briefFile, 'utf8'));
const rates = JSON.parse(fs.readFileSync(ratesFile, 'utf8').replace(/^﻿/, ''));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end(); return; }
    // app.js — внутри (() => {...})(): выносим нужные функции наружу перед закрытием
    if (path.basename(file) === 'app.js') {
      const s = buf.toString('utf8'), at = s.lastIndexOf('})();');
      buf = Buffer.from(s.slice(0, at) + 'window.__KP__ = { db: () => db, kpShareData, kpSnapHash, briefAudit, kpChecks };\n' + s.slice(at), 'utf8');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(buf);
  });
});
await new Promise(r => server.listen(0, r));
const browser = await chromium.launch();
const ctx = await browser.newContext();
await ctx.addInitScript(fake, seed);
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:' + server.address().port + '/');
await page.fill('#gate-email', 'artem@adervis.ru');
await page.fill('#gate-pass', 'secret');
await page.click('#gatebtn');
await page.waitForSelector('#shell:not([hidden])');
const out = await page.evaluate(([l, b, rates]) => {
  const { kpShareData, kpSnapHash, briefAudit, kpChecks } = window.__KP__, db = window.__KP__.db();
  db.studio_rates.splice(0, db.studio_rates.length, ...rates);
  db.leads.push(l); db.briefs.push(b);
  const br = db.briefs.find(x => x.id === b.id);
  const data = kpShareData(br);
  return { data, hash: kpSnapHash(data), audit: briefAudit(br).filter(x => x.lvl !== 'ok').map(x => x.lvl + ': ' + x.text), checks: kpChecks(br).map(x => (x.ok ? 'ok: ' : 'нет: ') + x.text) };
}, [lead, brief, rates]);
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log(out.hash, '\n' + out.audit.join('\n'), '\n' + out.checks.join('\n'), '\nbase', out.data.estimate.base, 'full', out.data.estimate.full);
await browser.close();
server.close();
