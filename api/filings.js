'use strict';

const sec = require('./_sec');
const store = require('./_store');
const editor = require('./_editorial');
const { reports } = require('./_snapshot');
const LABELS = {
  '10-K': 'Annual report', '10-K/A': 'Amended annual report', '10-Q': 'Quarterly report', '10-Q/A': 'Amended quarterly report',
  '8-K': 'Current report', '8-K/A': 'Amended current report', 'DEF 14A': 'Definitive proxy statement',
  'PRE 14A': 'Preliminary proxy statement', 'DEFA14A': 'Additional proxy materials',
  'S-3': 'Registration statement', '424B5': 'Prospectus supplement', 'SC 13G': 'Beneficial ownership report',
  'SC 13D': 'Beneficial ownership report', '3': 'Initial statement of ownership', '4': 'Statement of changes in ownership',
};
let previous;
function results(documents) {
  const periods = new Map();
  for (const doc of documents) {
    if (!sec.PERIODIC.test(doc.form) || !/^\d{4}-\d{2}-\d{2}$/.test(doc.period)) continue;
    const key = doc.form.slice(0, 4) + ' ' + doc.period;
    const entry = periods.get(key);
    if (!entry) periods.set(key, { ...doc, amendments: [] });
    else if (doc.form.endsWith('/A')) entry.amendments.push(doc);
    if (!entry || !entry.form.endsWith('/A') || doc.form.endsWith('/A')) continue;
    periods.set(key, { ...doc, amendments: [entry, ...entry.amendments] });
  }
  return Array.from(periods.values()).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 20);
}
function format(doc) {
  return { date: doc.date, form: doc.form, desc: LABELS[doc.form] || doc.desc || doc.form, period: doc.period, url: doc.url };
}
function applyEditor(snapshot) {
  const state = editor.read();
  const entries = [...Object.values(state.finance || {}), ...Object.values(state.filings || {})];
  if (!entries.length) return snapshot;
  // Preserve automatic reports beyond the public filings window and keep amendments.
  const base = new Map(snapshot.data.map(row => [row.url, row]));
  for (const report of snapshot.reports) {
    if (!base.has(report.url)) base.set(report.url, format(report));
    for (const amendment of report.amendments || []) if (!base.has(amendment.url)) base.set(amendment.url, format(amendment));
  }
  for (const item of entries) {
    const { date, form, period, url } = item;
    // Filed 10-K/A or 10-Q/A documents are distinct from the original report.
    if (/^10-[KQ]$/.test(form)) {
      for (const [href, row] of base) if (row.form === form && row.period === period) base.delete(href);
    }
    base.set(url, { date, form, period, url, desc: item.desc || LABELS[form] || form, manual: true });
  }
  const data = [...base.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { ...snapshot, data: data.slice(0, 80), reports: results(data), manual: true };
}

module.exports = async (_req, res) => {
  try {
    const { documents, ts } = await sec.submissions();
    const current = { ts, data: documents.slice(0, 80).map(format), reports: results(documents) };
    if (current.ts !== previous?.ts) {
      previous = current;
      try { store.writeJSON('sec-filings-cache.json', current); } catch (error) { console.warn('[filings] cache write failed', error.code); }
    }
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
    return res.status(200).json(applyEditor(current));
  } catch {
    const fallback = previous || store.readJSON('sec-filings-cache.json') || { ts: null, data: reports.map(format), reports };
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(200).json(applyEditor({ ...fallback, stale: true }));
  }
};
module.exports.results = results;
