'use strict';

const sec = require('./_sec');
const store = require('./_store');
const editor = require('./_editorial');
const { plain, attrs } = require('./_markup');
const { financials: baseline } = require('./_snapshot');

const REV = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet', 'SalesRevenueGoodsNet'];
const NI = ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'];
const CASH = ['CashAndCashEquivalentsAtCarryingValue', 'Cash'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const millions = value => value == null ? null : Math.round(value / 10000) / 100;
let current;
let pending;

function amount(text, attributes = {}) {
  const clean = plain(text).replace(/[\s,$]/g, '');
  if (/^[-–—]$/.test(clean)) return 0;
  const value = Number(clean.replace(/^\((.*)\)$/, '-$1'));
  if (!clean || !Number.isFinite(value)) return null;
  return (attributes.sign === '-' ? -Math.abs(value) : value) * 10 ** Number(attributes.scale || 0);
}

function readInline(html) {
  const contexts = new Map();
  for (const match of html.matchAll(/<(?:\w+:)?context\b([^>]*)>([^]*?)<\/(?:\w+:)?context>/gi)) {
    const id = attrs(match[1]).id;
    const field = name => plain(match[2].match(new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>([^<]*)<', 'i'))?.[1]);
    const members = Array.from(match[2].matchAll(/<(?:\w+:)?(?:explicitMember|typedMember)\b[^>]*>([^]*?)<\/(?:\w+:)?(?:explicitMember|typedMember)>/gi), m => plain(m[1]).split(':').pop());
    contexts.set(id, { start: field('startDate'), end: field('endDate') || field('instant'), members });
  }
  const fact = (markup, attributes) => {
    const context = contexts.get(attributes.contextref);
    const name = attributes.name?.split(':').pop();
    const val = amount(markup, attributes);
    return context && name && DATE.test(context.end) && val !== null ? { ...context, name, val } : null;
  };
  const numeric = markup => Array.from(markup.matchAll(/<ix:nonfraction\b([^>]*)>([^]*?)<\/ix:nonfraction>/gi),
    match => fact(match[2], attrs(match[1]))).filter(Boolean);
  const facts = numeric(html);
  const textTables = [];
  const revenueRows = [];
  for (const match of html.matchAll(/<tr\b[^>]*>([^]*?)<\/tr>/gi)) {
    const row = match[1];
    const label = plain(row.match(/<t[dh]\b[^>]*>([^]*?)<\/t[dh]>/i)?.[1]);
    if (!/^(?:sale of )?(?:residential|commercial|furniture|api[- ]based|api services|total (?:net )?(?:sales|revenues?))/i.test(label) || /(?:cost|fee)/i.test(label)) continue;
    revenueRows.push({ label, facts: numeric(row) });
  }
  // If the disaggregation table is present but the individual cells are not tagged,
  // accept the column only after it reconciles to the independently sourced total.
  for (const table of html.matchAll(/<table\b[^>]*>([^]*?)<\/table>/gi)) {
    const rows = Array.from(table[1].matchAll(/<tr\b[^>]*>([^]*?)<\/tr>/gi), row =>
      Array.from(row[1].matchAll(/<t[hd]\b[^>]*>([^]*?)<\/t[hd]>/gi), cell => plain(cell[1])));
    const get = pattern => rows.find(row => pattern.test(row.find(text => text.trim()) || ''));
    const total = get(/^total (?:net )?(?:sales|revenues?)$/i);
    const api = get(/^(?:sale of )?API[- ](?:based )?(?:services?|revenues?)$/i);
    const furniture = get(/^(?:sale of )?(?:residential|commercial|furniture)/i);
    if (!total || (!api && !furniture)) continue;
    const amounts = row => row?.slice(1).map(text => amount(text)).filter(value => value !== null) || [];
    textTables.push({ total: amounts(total), api: amounts(api), furniture: amounts(furniture) });
  }
  const cover = plain(html.slice(0, html.search(/<\/ix:header>/i) + 180000));
  const shareText = cover.match(/([0-9][\d,]+) shares of common stock outstanding as of ([A-Za-z]+\s+\d{1,2},\s+20\d{2})/i);
  if (shareText) {
    const val = Number(shareText[1].replace(/,/g, ''));
    const date = new Date(shareText[2] + ' UTC');
    if (Number.isSafeInteger(val) && !Number.isNaN(+date))
      facts.push({ name: 'EntityCommonStockSharesOutstanding', val, end: date.toISOString().slice(0, 10), members: [] });
  }
  return { facts, revenueRows, textTables };
}

function mixOf(inline, start, end, reportedTotal) {
  if (!inline || !Number.isFinite(reportedTotal) || reportedTotal <= 0) return null;
  const period = f => f.start === start && f.end === end;
  const isApi = name => /api(?:based|service|revenue)|applicationprogramminginterface/i.test(name.replace(/[ -]/g, ''));
  const isFurniture = name => /furniture/i.test(name);
  const get = (labels, isMember) => {
    for (const row of inline.revenueRows) {
      if (!labels.test(row.label)) continue;
      const fact = row.facts.find(f => period(f) && f.val >= 0);
      if (fact) return fact.val;
    }
    const tagged = inline.facts.find(f => period(f) && f.val >= 0 &&
      ((REV.includes(f.name) && f.members.some(isMember)) || (isMember(f.name) && /revenue|sales/i.test(f.name) && !/cost|fee/i.test(f.name))));
    return tagged?.val ?? null;
  };
  let api = get(/^(?:sale of )?API[- ](?:based )?(?:services?|revenues?)/i, isApi);
  let furniture = get(/^(?:sale of )?(?:residential|commercial|furniture)/i, isFurniture);
  if (api == null || furniture == null) {
    for (const table of inline.textTables) {
      const columns = table.total.map((total, i) => total === reportedTotal ? i : -1).filter(i => i >= 0);
      if (columns.length !== 1) continue;
      const i = columns[0];
      const aligned = row => row.length === table.total.length && row[i] >= 0 ? row[i] : null;
      const fallbackApi = aligned(table.api), fallbackFurniture = aligned(table.furniture);
      // A matching row total alone is insufficient if the extracted columns cannot reconcile.
      if (fallbackApi == null || fallbackFurniture == null || fallbackApi + fallbackFurniture !== reportedTotal) continue;
      api ??= fallbackApi;
      furniture ??= fallbackFurniture;
      break;
    }
  }
  if ((api == null && furniture == null) || (api || 0) + (furniture || 0) > reportedTotal + 2) return null;
  return { total: reportedTotal, api, furniture, other: Math.max(0, reportedTotal - (api || 0) - (furniture || 0)) };
}

function value(gaap, inline, names, end, start) {
  for (const name of names) {
    const tagged = inline?.facts.find(x => x.name === name && !x.members.length && x.end === end && (x.start || '') === (start || ''));
    if (tagged) return tagged.val;
    const data = (gaap[name]?.units?.USD || []).filter(x => x.end === end && (x.start || '') === (start || '') &&
      Number.isFinite(x.val) && /^10-[KQ](?:\/A)?$/.test(x.form || ''));
    data.sort((a, b) => String(b.filed).localeCompare(String(a.filed)));
    if (data.length) return data[0].val;
  }
  return null;
}

const quarterEnd = (year, q) => year + '-' + ['03-31', '06-30', '09-30', '12-31'][q - 1];
const quarterStart = (year, q) => year + '-' + ['01-01', '04-01', '07-01', '10-01'][q - 1];
function compile(gaap, dei, inline, report, fiscalYearEnd) {
  const end = report.period;
  const y = Number(end.slice(0, 4));
  const months = Number(end.slice(5, 7));
  const isAnnual = /^10-K/.test(report.form);
  const fiscalEnd = /^\d{4}$/.test(fiscalYearEnd) ? fiscalYearEnd : '1231';
  // XMax reports on a calendar year. If its year end changes, keep the filing and
  // cover-page values visible without assigning calendar-quarter labels to the new fiscal periods.
  const calendar = fiscalEnd === '1231';
  const start = y + '-01-01';
  const prior = (y - 1) + end.slice(4);
  const num = (names, e, s) => value(gaap, inline, names, e, s);
  const rawRev = calendar ? num(REV, end, start) : null;
  const years = Array.from({ length: 5 }, (_, i) => y - 4 + i);
  const quarters = [];
  const annual = [];
  for (const year of (calendar ? years : [])) {
    const ye = quarterEnd(year, 4);
    const fyStart = quarterStart(year, 1);
    const fyRev = ye <= end ? num(REV, ye, fyStart) : null;
    const fyNi = fyRev != null ? num(NI, ye, fyStart) : null;
    if (fyRev != null) annual.push({ y: year, rev: millions(fyRev), ni: millions(fyNi), cash: millions(num(CASH, ye)), assets: millions(num(['Assets'], ye)) });
    for (let q = 1; q <= 4; q++) {
      const e = quarterEnd(year, q), s = quarterStart(year, q);
      if (e > end) continue;
      let rev = num(REV, e, s), ni = num(NI, e, s), derived = false;
      if (q === 4 && (rev == null || ni == null) && fyRev != null) {
        const nineMonthRev = num(REV, quarterEnd(year, 3), fyStart);
        const nineMonthNi = num(NI, quarterEnd(year, 3), fyStart);
        if (rev == null && nineMonthRev != null) { rev = fyRev - nineMonthRev; derived = true; }
        if (ni == null && fyNi != null && nineMonthNi != null) { ni = fyNi - nineMonthNi; derived = true; }
      }
      if (rev != null) quarters.push({ y: year, q, rev: millions(rev), ni: millions(ni), derived });
    }
  }
  const shareFacts = [...(inline?.facts || []).filter(f => f.name === 'EntityCommonStockSharesOutstanding' && !f.members.length),
    ...(dei.EntityCommonStockSharesOutstanding?.units?.shares || [])]
    .filter(f => DATE.test(f.end) && Number.isSafeInteger(f.val) && f.val > 0 && f.end <= report.date);
  shareFacts.sort((a, b) => b.end.localeCompare(a.end) || String(b.filed || '').localeCompare(String(a.filed || '')));
  let mix = calendar ? mixOf(inline, start, end, rawRev) : null;
  // A temporary failure to fetch the filing must not erase verified figures for that same period.
  if (!mix && end === baseline.latest.end && report.date === baseline.latest.filed) mix = baseline.latest.mix;
  const latest = { end, y, months: calendar ? (isAnnual ? 12 : months) : null, rev: millions(rawRev),
    revPrior: calendar ? millions(num(REV, prior, (y - 1) + '-01-01')) : null,
    ni: calendar ? millions(num(NI, end, start)) : null,
    cash: millions(num(CASH, end)), assets: millions(num(['Assets'], end)),
    cashPrevYE: calendar ? millions(num(CASH, (y - 1) + '-12-31')) : null,
    assetsPrevYE: calendar ? millions(num(['Assets'], (y - 1) + '-12-31')) : null,
    form: report.form, filed: report.date, url: report.url, mix };
  return { quarters: quarters.slice(-6), annual: annual.slice(-2), latest, issuer: {
    shares: shareFacts[0]?.val ?? null, sharesDate: shareFacts[0]?.end ?? null, fiscalYearEnd: fiscalEnd,
    sharesByPeriod: periodShares(gaap, dei, inline, end),
  } };
}

function periodShares(gaap, dei, inline, end) {
  const byPeriod = {};
  const values = [...(dei.EntityCommonStockSharesOutstanding?.units?.shares || []),
    ...(gaap.CommonStockSharesOutstanding?.units?.shares || []),
    ...(inline?.facts || []).filter(f => f.name === 'CommonStockSharesOutstanding' && !f.members.length)];
  for (const f of values) {
    if (DATE.test(f.end) && f.end <= end && /-(?:03-31|06-30|09-30|12-31)$/.test(f.end) &&
        Number.isSafeInteger(f.val) && f.val > 0) byPeriod[f.end] = f.val;
  }
  return byPeriod;
}

async function refresh() {
  const { documents, fiscalYearEnd } = await sec.submissions();
  const report = documents.filter(d => sec.PERIODIC.test(d.form) && DATE.test(d.period) && d.period > '2000-01-01')
    .sort((a, b) => b.period.localeCompare(a.period) || Number(a.form.endsWith('/A')) - Number(b.form.endsWith('/A')))[0];
  if (!report) throw new Error('missing periodic report');
  const [factsResult, inlineResult] = await Promise.allSettled([sec.request(sec.COMPANY_FACTS), sec.request(report.url, 'text')]);
  const gaap = factsResult.value?.facts?.['us-gaap'] || {};
  const dei = factsResult.value?.facts?.dei || {};
  const inline = inlineResult.status === 'fulfilled' ? readInline(inlineResult.value) : null;
  const data = compile(gaap, dei, inline, report, fiscalYearEnd);
  if (!data.quarters.length && data.latest.cash == null && data.latest.assets == null) throw new Error('SEC financial data unavailable');
  if (data.latest.months && data.latest.rev == null) throw new Error('SEC financials do not yet include the newest filing');
  if (report.period === baseline.latest.end) {
    if (!data.issuer.shares) Object.assign(data.issuer, { shares: baseline.issuer.shares, sharesDate: baseline.issuer.sharesDate });
    data.issuer.sharesByPeriod = { ...baseline.issuer.sharesByPeriod, ...data.issuer.sharesByPeriod };
  }
  const old = current || store.readJSON('sec-financials-cache.json');
  if (old?.data.latest.end === data.latest.end && old.data.latest.filed === data.latest.filed) {
    if (!data.latest.mix && old.data.latest.mix) data.latest.mix = old.data.latest.mix;
    if (!data.issuer.shares && old.data.issuer.shares) Object.assign(data.issuer, { shares: old.data.issuer.shares, sharesDate: old.data.issuer.sharesDate });
    data.issuer.sharesByPeriod = { ...old.data.issuer.sharesByPeriod, ...data.issuer.sharesByPeriod };
  }
  if (factsResult.status === 'rejected' && (old?.data.quarters.length || 0) > data.quarters.length) {
    const quarterMap = new Map(old.data.quarters.concat(data.quarters).map(q => [q.y + ':' + q.q, q]));
    data.quarters = Array.from(quarterMap.values()).sort((a, b) => a.y - b.y || a.q - b.q).slice(-6);
    data.annual = Array.from(new Map(old.data.annual.concat(data.annual).map(a => [a.y, a])).values()).sort((a, b) => a.y - b.y).slice(-2);
  }
  current = { ts: Date.now(), data };
  try { store.writeJSON('sec-financials-cache.json', current); } catch (error) { console.warn('[financials] cache write failed', error.code); }
  return current;
}

module.exports = async (_req, res) => {
  let output = current;
  if (!output || Date.now() - output.ts >= 5 * 60 * 1000) {
    if (!pending) pending = refresh().finally(() => { pending = null; });
    try { output = await pending; }
    catch { output = { ...(current || store.readJSON('sec-financials-cache.json') || { ts: null, data: baseline }), stale: true }; }
  }
  res.setHeader('Cache-Control', output.stale ? 's-maxage=30, stale-while-revalidate=60' : 's-maxage=60, stale-while-revalidate=300');
  const data = editor.financialOutput(output.data, Object.values(editor.read().finance || {}));
  res.status(200).json({ ...output, data });
};
module.exports.readInline = readInline;
module.exports.compile = compile;
