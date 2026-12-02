'use strict';

const REG = require('./_news');
const sec = require('./_sec');
const store = require('./_store');
const { attrs, decode, plain } = require('./_markup');
const CORP = 'https://xmax.com/list/3.html';
const TTL = 5 * 60 * 1000;
const SEED = {
  id: '3402979', date: '2026-11-13', cat: 'Results',
  title: 'XMax Inc. Announces Third Quarter 2026 Financial Results',
  zh: 'XMax 公布 2026 年第三季度财务业绩', zht: 'XMax 公布 2026 年第三季度財務業績',
  url: 'https://www.globenewswire.com/news-release/2026/11/13/3402979/37029/en/xmax-inc-announces-third-quarter-2026-financial-results.html',
  corporateUrl: 'https://xmax.com/article/229.html', source: 'company',
};
let lastRefresh = 0;
let pending;
let publicSources;
const byAccession = new Map();

function idFromUrl(u) {
  return /news-release\/\d{4}\/\d{2}\/\d{2}\/(\d+)\//i.exec(u || '')?.[1] || null;
}
function guessCat(title) {
  if (/(financial results|earnings|financial performance|财务业绩|財務業績)/i.test(title)) return 'Results';
  if (/(acqui|merger|收购|收購)/i.test(title)) return 'M&A';
  if (/\bAI\b|artificial intelligence|GPU|inference/i.test(title)) return 'AI';
  return 'Corporate';
}
function isoDate(input) {
  if (!input) return '';
  const normalized = String(input).replace(/([a-z]+\.?\s+\d{1,2})\.(?=\d{4})/gi, '$1, ');
  const date = new Date(normalized);
  return Number.isNaN(+date) ? '' : date.toISOString().slice(0, 10);
}
function publicationDate(text) {
  return isoDate(text.match(/\b([A-Z][a-z]+\.?\s+\d{1,2},\s+20\d{2})\s*\(\s*GLOBE\s*NEWSWIRE\s*\)/i)?.[1]);
}
function norm(title) {
  return title.normalize('NFKD').toLowerCase().replace(/^(?:xmax\s*)?(?:inc[.,]?\s*)?(?:announces?|reports?)\s+/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function sameRelease(a, b) {
  if (a.id === b.id || (a.url && a.url === b.url)) return true;
  if (Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 5 * 864e5) return false;
  const aa = norm(a.title), bb = norm(b.title);
  return aa.length >= 18 && aa === bb;
}
function companyArticles(html) {
  const items = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([^]*?)<\/a>/gi)) {
    const meta = attrs(match[1]);
    let url;
    try { url = new URL(meta.href, CORP); } catch { continue; }
    if (!/^https:$/.test(url.protocol) || !/^(?:www\.)?xmax\.com$/.test(url.hostname) || !/^\/article\/\d+\.html$/.test(url.pathname)) continue;
    const inner = match[2];
    const words = plain(inner);
    const date = publicationDate(words) || isoDate(words.match(/\b(?:[A-Z][a-z]+\.?\s+\d{1,2}[.,]\s*20\d{2}|20\d{2}-\d{2}-\d{2})\b/)?.[0]);
    const semantic = inner.match(/<h[2-6]\b[^>]*>([^]*?)<\/h[2-6]>/i)?.[1];
    const styled = Array.from(inner.matchAll(/<([a-z][a-z\d]*)\b([^>]*)>([^<]+)<\/\1>/gi)).find(el => /(?:^|[\s_-])(?:title|tit)(?:$|[\s_-])/i.test(attrs(el[2]).class || ''))?.[3];
    const stripped = words.replace(/^(?:[A-Za-z]+\.?\s+\d{1,2}[.,]\s*20\d{2}|20\d{2}-\d{2}-\d{2})\s*/i, '');
    const boundary = /\s(?=[A-Z][A-Z .-]+,\s+[A-Z][a-z]+\.?\s+\d{1,2},\s+20\d{2})/.exec(stripped);
    const title = plain(semantic || styled || meta.title || (boundary ? stripped.slice(0, boundary.index) : strippedTitle(inner, stripped)));
    if (!date || title.length < 18 || title.length > 320 || date > new Date(Date.now()).toISOString().slice(0, 10)) continue;
    const id = 'company-' + url.pathname.match(/\d+/)[0];
    items.push({ id, date, title, cat: guessCat(title), url: url.href, corporateUrl: url.href, source: 'company' });
  }
  return items;
}
function strippedTitle(markup, fallback) {
  const pieces = markup.split(/<\/(?:span|p|div|h[2-6])>/i).map(value => plain(value));
  const start = pieces.findIndex(part => /^[A-Za-z]+\.?\s+\d{1,2}[.,]\s*20\d{2}$|^20\d{2}-\d{2}-\d{2}$/.test(part));
  const candidate = pieces.slice(start + 1).find(part => part.length >= 18 && !/GLOBE\s*NEWSWIRE|^LOS ANGELES,/i.test(part));
  return candidate || fallback;
}
async function companyNews() {
  const r = await fetch(CORP, { headers: { 'User-Agent': 'XMax Investor Relations IR@XMax.com' }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error('Corporate newsroom HTTP ' + r.status);
  const items = companyArticles(await r.text());
  if (!items.length) throw new Error('Corporate newsroom returned no recognized posts');
  return items;
}
async function fromRss() {
  const feed = process.env.GNW_RSS;
  if (!feed) return [];
  const r = await fetch(feed, { headers: { 'User-Agent': 'XMax Investor Relations IR@XMax.com' }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error('Newswire RSS HTTP ' + r.status);
  const xml = await r.text();
  const output = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([^]*?)<\/item>|<entry(?:\s[^>]*)?>([^]*?)<\/entry>/gi)) {
    const item = m[1] || m[2];
    const get = name => decode((item.match(new RegExp('<' + name + '\\b[^>]*>([^]*?)<\\/' + name + '>', 'i'))?.[1] || '').replace(/^\s*<!\[CDATA\[([^]*?)\]\]>\s*$/, '$1')).trim();
    const link = get('link') || attrs(item.match(/<link\b([^>]+)>/i)?.[1]).href;
    const id = idFromUrl(link);
    const title = plain(get('title'));
    const date = isoDate(get('pubDate') || get('published') || get('updated'));
    if (id && title && date && /^https:\/\/(?:www\.)?globenewswire\.com\//i.test(link)) {
      output.push({ id, title, date, url: link, cat: guessCat(title), rss: get('content:encoded') || get('content') || get('description') || get('summary'), source: 'gnw' });
    }
  }
  return output;
}
function officialExhibits(html, doc) {
  const urls = [];
  for (const row of html.matchAll(/<tr\b[^>]*>([^]*?)<\/tr>/gi)) {
    const value = plain(row[1]);
    if (!/\bEX-99(?:\.\d+)?\b/i.test(value) || !/\b(?:press release|news release|ex-99\.1)\b/i.test(value)) continue;
    const a = row[1].match(/<a\b([^>]*)>/i);
    if (!a) continue;
    const href = attrs(a[1]).href || '';
    const local = href.match(/(?:^|\/)([\w.-]+\.html?)(?:$|[?#])/i)?.[1];
    if (local) urls.push(doc.base + local);
  }
  return [...new Set(urls)];
}
function headline(html) {
  const normalized = String(html).replace(/<!--[^]*?-->|<(script|style)\b[^]*?<\/\1>/gi, '');
  const all = plain(normalized);
  const end = all.search(/\b(?:GLOBE\s*NEWSWIRE|BUSINESS\s*WIRE|PR NEWSWIRE|today announced|today announces)\b/i);
  if (end < 0 || end > 1800) return null;
  for (const row of normalized.matchAll(/<(p|h[1-6]|div)\b[^>]*>([^]*?)<\/\1>/gi)) {
    const text = plain(row[2]);
    if (/^(?:XMax|Nova LifeStyle)\b.*\b(announces?|reports?|launches?|to acquire|added|completes?|expands?)\b/i.test(text) && text.length <= 300) return text;
  }
  const candidate = all.slice(0, end).replace(/^.*?\b(?:exhibit|ex)[\s-]*99[.\s-]*1\s*/i, '')
    .replace(/\s+[A-Z][A-Z .-]+[,—-]\s+[A-Za-z]+\.?\s+\d{1,2}.*$/, '').trim();
  return candidate.length >= 18 && candidate.length <= 300 ? candidate : null;
}
async function exhibits(doc) {
  let urls = [];
  try { urls = officialExhibits(await sec.request(doc.index, 'text'), doc); } catch { /* directory fallback */ }
  if (!urls.length) {
    const index = await sec.request(doc.base + 'index.json');
    urls = (index.directory?.item || []).map(x => x.name)
      .filter(n => /^[\w.-]+\.html?$/i.test(n) && /^ex(?:hibit)?[-_. ]?99(?:[-_.]?0?1)?\.html?$/i.test(n))
      .map(n => doc.base + n);
  }
  const output = [];
  for (const [i, url] of urls.entries()) {
    const html = await sec.request(url, 'text');
    const title = headline(html);
    if (title) output.push({ id: 'sec-' + doc.accession.replace(/-/g, '') + (i ? '-' + (i + 1) : ''),
      date: publicationDate(plain(html).slice(0, 2000)) || doc.date, url, title, cat: guessCat(title), source: 'sec' });
  }
  return output;
}
async function secNews() {
  const { documents } = await sec.submissions();
  const queue = documents.filter(x => /^8-K(?:\/A)?$/.test(x.form) && x.date >= '2026-10-09').slice(0, 24);
  const missing = queue.filter(x => !byAccession.has(x.accession)).slice(0, 6);
  for (let i = 0; i < missing.length; i += 2) {
    await Promise.allSettled(missing.slice(i, i + 2).map(async doc => {
      const items = await exhibits(doc);
      byAccession.set(doc.accession, items);
      for (const item of items) mergeItem(publicSources, item);
    }));
  }
  return [...byAccession.values()].flat();
}
function mergeItem(map, item) {
  const old = [...map.values()].find(it => sameRelease(it, item));
  if (!old) { map.set(item.id, { ...item }); return; }
  if (item.corporateUrl) old.corporateUrl = item.corporateUrl;

  if (item.source === 'sec' || item.secUrl) old.secUrl = item.secUrl || item.url;
  if (item.rss) old.rss = item.rss;
  old.aliases = [...new Set([...(old.aliases || []), item.id, ...(item.aliases || [])])].filter(id => id !== old.id);
}
function loadSavedNews() {
  if (!publicSources) {
    const persisted = store.readJSON('public-news-cache.json');
    publicSources = new Map((persisted?.items || []).map(item => [item.id, item]));
    for (const [id, entries] of Object.entries(persisted?.byAccession || {})) byAccession.set(id, entries);
  }
}
async function refresh() {
  // Let a responsive source appear even if another publisher times out. Preserve
  // aliases so a release remains reachable if a second source republishes it.
  const sources = await Promise.allSettled([secNews(), fromRss(), companyNews()].map(async (source) => {
    for (const item of await source) mergeItem(publicSources, item);
  }));
  for (const item of sources) if (item.status === 'rejected') console.warn('[news]', item.reason?.message || 'source unavailable');
  lastRefresh = Date.now();
  try {
    store.writeJSON('public-news-cache.json', { items: [...publicSources.values()].slice(-1200), byAccession: Object.fromEntries([...byAccession].slice(-250)) });
  } catch (error) { console.warn('[news] cache write failed', error.code); }
}

async function getList({ raw = false } = {}) {
  loadSavedNews();
  if (Date.now() - lastRefresh >= TTL) {
    if (!pending) pending = refresh().finally(() => { pending = null; });
    // News and article pages must remain responsive while slow sources catch up.
    let limit;
    await Promise.race([pending, new Promise(resolve => { limit = setTimeout(resolve, 4500); })]);
    clearTimeout(limit);
  }
  const byId = new Map(REG.map(x => [x.id, { ...x }]));
  mergeItem(byId, SEED);
  for (const x of publicSources.values()) mergeItem(byId, x);
  if (!raw) {
    const cms = store.readJSON('news.json');
    for (const c of cms?.items || []) {
      if (!c?.id || !c.date || !c.title?.en) continue;
      const item = { id: c.id, date: c.date, cat: c.cat || 'Corporate', url: c.url || '', title: c.title.en,
        zh: c.title.zhs || '', zht: c.title.zht || '', body: c.body || '', reportPeriod: c.reportPeriod || '', source: 'cms', aliases: [] };
      for (const [key, existing] of byId) {
        if (!sameRelease(existing, item)) continue;
        item.aliases.push(key, ...(existing.aliases || []));
        if (!item.corporateUrl) item.corporateUrl = existing.corporateUrl;
        if (!item.url) item.url = existing.url;
        byId.delete(key);
      }
      byId.set(item.id, item);
    }
    const overrides = cms?.overrides || {};
    for (const [id, item] of byId) {
      const override = overrides[id] || (item.aliases || []).map(alias => overrides[alias]).find(Boolean);
      if (!override) continue;
      if (override.hidden) { byId.delete(id); continue; }
      if (override.zhs) { item.zh = override.zhs; item.zht = override.zht || ''; }
      else if (override.zht) item.zht = override.zht;
      if (override.cat) item.cat = override.cat;
      if (override.reportPeriod) item.reportPeriod = override.reportPeriod;
    }
  }
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
}

module.exports = { getList, idFromUrl, companyArticles, headline, sameRelease, officialExhibits };
