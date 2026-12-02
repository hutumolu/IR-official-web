// One-time migration: copy admin content and uploaded files from the old deployment to this server.
// Usage (on the server, in the app folder):  node tools/migrate.js https://<old-site-address> [--force]
// Reads STORAGE_DIR from .env (or the environment). Old file links are downloaded into STORAGE_DIR/files
// and rewritten to /files/... ; other links (SEC, xmax.com, GlobeNewswire...) are kept as they are.
'use strict';
const fs = require('fs');
const path = require('path');
(function loadEnv() {
  const f = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();
const store = require('../api/_store.js');
const OLD = (process.argv[2] || '').replace(/\/+$/, '');
const FORCE = process.argv.includes('--force');
const FILE_HOST = process.env.MIGRATE_FILE_HOST || '.blob.vercel-storage.com';   // where the old uploads live

async function getJSON(u) {
  const r = await fetch(u, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(u + ' -> HTTP ' + r.status);
  return r.json();
}
function isOldFile(u) { try { return new URL(u).host.endsWith(FILE_HOST) || (FILE_HOST.includes('/') && u.includes(FILE_HOST)); } catch (e) { return false; } }
async function copyFile(u, stats) {
  const url = new URL(u);
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '').replace(/^__blob\//, '');
  rel = rel.split('/').map((s) => store.cleanSegment(s)).join('/');
  if (!rel.startsWith('docs/')) rel = 'docs/migrated/' + rel;
  const dest = path.join(store.FILES, rel);
  if (!dest.startsWith(store.FILES + path.sep)) throw new Error('unsafe path: ' + u);
  const r = await fetch(u);
  if (!r.ok) throw new Error('download failed (' + r.status + '): ' + u);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 100) console.warn('  WARNING: very small file (' + buf.length + ' bytes), check it: ' + rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  stats.files++; stats.bytes += buf.length;
  console.log('  copied ' + rel + ' (' + (buf.length / 1048576).toFixed(2) + ' MB)');
  return store.urlFor(rel);
}

(async () => {
  if (!/^https?:\/\//.test(OLD)) { console.error('Usage: node tools/migrate.js https://<old-site-address> [--force]'); process.exit(1); }
  if (!store.writable()) { console.error('STORAGE_DIR is not writable: ' + store.ROOT); process.exit(1); }
  if (!FORCE && (store.readJSON('docs.json') || store.readJSON('news.json'))) {
    console.error('This server already has admin content in ' + store.CMS + '. Run with --force to overwrite it.'); process.exit(1);
  }
  const stats = { files: 0, bytes: 0 };
  console.log('Reading documents and presentations...');
  const docs = (await getJSON(OLD + '/api/docs?fresh=1')).data;
  for (const list of [docs.governance || [], docs.presentations || []]) for (const x of list) if (x.url && isOldFile(x.url)) x.url = await copyFile(x.url, stats);
  docs.trash = [];
  docs.updated = new Date().toISOString();
  console.log('Reading news...');
  const news = (await getJSON(OLD + '/api/newscms?fresh=1')).data || { items: [], overrides: {} };
  for (const x of news.items || []) if (x.url && isOldFile(x.url)) x.url = await copyFile(x.url, stats);
  store.writeJSON('docs.json', docs);
  store.writeJSON('news.json', { updated: new Date().toISOString(), items: news.items || [], overrides: news.overrides || {} });
  console.log('Done: ' + (docs.governance || []).length + ' governance documents, ' + (docs.presentations || []).length + ' presentations, ' +
    (news.items || []).length + ' admin news items, ' + Object.keys(news.overrides || {}).length + ' news settings, ' + stats.files + ' files (' + (stats.bytes / 1048576).toFixed(2) + ' MB).');
  console.log('Storage: ' + store.ROOT);
})().catch((e) => { console.error('Migration failed: ' + (e && e.message || e)); process.exit(1); });
