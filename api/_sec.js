'use strict';

const CIK = '0001473334';
const BASE = 'https://www.sec.gov/Archives/edgar/data/1473334/';
const SUBMISSIONS = 'https://data.sec.gov/submissions/CIK' + CIK + '.json';
const COMPANY_FACTS = 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + CIK + '.json';
const PERIODIC = /^10-[QK](?:\/A)?$/;
const TTL = 5 * 60 * 1000;
let saved;
let pending;

function headers() {
  return { 'User-Agent': process.env.SEC_UA || 'XMax Inc. Investor Relations IR@XMax.com', Accept: '*/*' };
}

async function request(url, type = 'json') {
  const response = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('SEC HTTP ' + response.status);
  return response[type]();
}

function rows(f) {
  return (f.form || []).flatMap((form, i) => {
    const accession = String(f.accessionNumber?.[i] || '');
    const document = String(f.primaryDocument?.[i] || '');
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^[\w.-]+\.html?$/i.test(document)) return [];
    const base = BASE + accession.replace(/-/g, '') + '/';
    return [{
      form, accession, base, url: base + document, index: base + accession + '-index.htm',
      date: f.filingDate?.[i] || '', period: f.reportDate?.[i] || '',
      desc: f.primaryDocDescription?.[i] || '',
    }];
  });
}

async function submissions() {
  if (saved && Date.now() - saved.ts < TTL) return saved;
  if (!pending) {
    pending = request(SUBMISSIONS).then(data => {
      const documents = rows(data?.filings?.recent || {});
      if (!documents.length) throw new Error('SEC submissions missing filing records');
      saved = { ts: Date.now(), documents, fiscalYearEnd: data.fiscalYearEnd || '' };
      return saved;
    }).finally(() => { pending = null; });
  }
  return pending;
}

module.exports = { COMPANY_FACTS, PERIODIC, request, submissions };
