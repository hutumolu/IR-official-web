'use strict';

const base = 'https://www.sec.gov/Archives/edgar/data/1473334/';
const reports = [
  ['2026-11-13', '2026-09-30', '10-Q', '000149315226051765/form10-q.htm'],
  ['2026-08-14', '2026-06-30', '10-Q', '000149315226038444/form10-q.htm'],
  ['2026-05-15', '2026-03-31', '10-Q', '000149315226023861/form10-q.htm'],
  ['2026-04-15', '2025-12-31', '10-K', '000149315226016828/form10-k.htm'],
].map(([date, period, form, path]) => ({ date, period, form, url: base + path }));

const financials = {
  quarters: [
    { y: 2025, q: 2, rev: 2.56, ni: -0.29 },
    { y: 2025, q: 3, rev: 9.76, ni: -1.13 },
    { y: 2025, q: 4, rev: 1.77, ni: -1.66, derived: true },
    { y: 2026, q: 1, rev: 1.78, ni: 0.19 },
    { y: 2026, q: 2, rev: 2.74, ni: 32.43 },
    { y: 2026, q: 3, rev: 6.42, ni: -8.98 },
  ],
  annual: [{ y: 2024, rev: 9.69, ni: -5.56, cash: 0.16, assets: 9.92 },
    { y: 2025, rev: 16.72, ni: -3.42, cash: 6.71, assets: 35.55 }],
  latest: { end: '2026-09-30', y: 2026, months: 9, rev: 10.94, revPrior: 14.95, ni: 23.64,
    cash: 10.63, cashPrevYE: 6.71, assets: 115.5, assetsPrevYE: 35.55, form: '10-Q', filed: reports[0].date,
    url: reports[0].url, mix: { total: 10942517, api: 5642044, furniture: 5300473, other: 0 } },
  issuer: { shares: 64875626, sharesDate: '2026-11-11', fiscalYearEnd: '1231', sharesByPeriod: { '2026-09-30': 64875627, '2025-12-31': 41885728 } },
};

module.exports = { financials, reports };
