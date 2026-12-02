'use strict';

const store = require('./_store');
const FILE = 'ir-editorial.json';
const SECTIONS = ['finance', 'filings', 'ownership', 'milestones', 'events', 'faq', 'profile'];
const FINANCIAL_FIELDS = ['rev', 'revPrior', 'ni', 'cash', 'cashPrevYE', 'assets', 'assetsPrevYE', 'api', 'furniture', 'quarterRev', 'quarterNi'];
const NONNEGATIVE = new Set(['cash', 'cashPrevYE', 'assets', 'assetsPrevYE', 'api', 'furniture']);
const LIMITS = { finance: 32, filings: 150, ownership: 12, milestones: 80, events: 80, faq: 80, profile: 1 };

function read() {
  const saved = store.readJSON(FILE);
  if (!saved) return { revision: 0, ...Object.fromEntries(SECTIONS.map(section => [section, {}])) };
  return saved;
}

function fail(message) { throw new Error(message); }
function text(value, label, limit = 200, required = false) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) fail('请填写' + label);
  if (result.length > limit) fail(label + '最多 ' + limit + ' 字符');
  return result;
}
function date(value, label, required = true) {
  const trimmed = text(value, label, 10, required);
  if (!trimmed) return '';
  const time = Date.parse(trimmed + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed) || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== trimmed) fail(label + '日期无效');
  return trimmed;
}
function url(value, label, required = true, allowUpload = false) {
  const trimmed = text(value, label, 1600, required);
  if (!trimmed) return '';
  if (allowUpload && /^\/files\/[^\s]+$/.test(trimmed) && store.filePathFromUrl(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return parsed.href;
  } catch { /* Use the same validation message for malformed and unsupported URLs. */ }
  fail(label + (allowUpload ? '需填写 HTTPS 链接或上传文件' : '需填写有效的 HTTPS 链接'));
}
function number(value, label, { min = -1e9, max = 1e9, integer = false, required = false } = {}) {
  if (value === '' || value == null) {
    if (required) fail('请填写' + label);
    return null;
  }
  const result = typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(result) || result < min || result > max || (integer && !Number.isSafeInteger(result))) fail(label + '数值无效');
  return result;
}
function language(value = {}, label, limit = 200, required = false) {
  return {
    en: text(value.en, '英文' + label, limit, required),
    zh: text(value.zh, '简体中文' + label, limit),
    zht: text(value.zht, '繁体中文' + label, limit),
  };
}
function closeOfQuarter(value) {
  const period = date(value, '报告期末');
  if (!/-(?:03-31|06-30|09-30|12-31)$/.test(period)) fail('报告期末需为 3 月 31 日、6 月 30 日、9 月 30 日或 12 月 31 日');
  return period;
}
function financialRecord(input) {
  const period = closeOfQuarter(input.period);
  const form = input.form;
  if (!['10-Q', '10-K'].includes(form) || (form === '10-K') !== period.endsWith('-12-31')) fail('全年请选择 10-K，前三个季度请选择 10-Q');
  const filed = date(input.filed, '正式披露日');
  if (filed < period) fail('正式披露日不能早于报告期末');
  const numbers = Object.fromEntries(FINANCIAL_FIELDS.map(key => [key, number(input[key], fieldNames[key], { min: NONNEGATIVE.has(key) ? 0 : -1e9 })]));
  const shares = number(input.shares, '已发行在外股数', { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true });
  const periodShares = number(input.periodShares, '报告期末已发行股数', { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true });
  const sharesDate = date(input.sharesDate, '已发行在外股数日期', shares !== null);
  if (shares === null && sharesDate) fail('股数和股数日期请同时填写');
  if (sharesDate && sharesDate > filed) fail('股数日期不能晚于披露日');
  if (numbers.rev == null && numbers.api != null && numbers.furniture != null) fail('同时填写两个收入分项时，请提供对应的累计总收入');
  if (numbers.rev != null && (numbers.api ?? 0) + (numbers.furniture ?? 0) > numbers.rev + 0.000001) fail('API 与家具分项合计不能超过同期总收入');
  return { period, form, date: filed, url: url(input.url, '公开财报链接', true, true), ...numbers, shares, periodShares, sharesDate };
}
const fieldNames = {
  rev: '累计总收入', revPrior: '去年同期总收入', ni: '累计净利润', cash: '期末现金', cashPrevYE: '上年末现金',
  assets: '期末总资产', assetsPrevYE: '上年末总资产', api: '累计 API 服务收入', furniture: '累计家具收入',
  quarterRev: '单季收入', quarterNi: '单季净利润',
};
function filingRecord(input) {
  const form = text(input.form, '文件类型', 20, true).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 /-]+$/.test(form)) fail('文件类型格式无效');
  const period = date(input.period, '报告期末', /^10-[KQ](?:\/A)?$/.test(form));
  const filed = date(input.filed, '提交或发布日期');
  if (period && filed < period) fail('提交或发布日期不能早于报告期末');
  return { form, period, date: filed, desc: text(input.desc, '公告标题', 250, true), url: url(input.url, '公开原件链接', true, true) };
}
function ownershipRecord(input) {
  const period = closeOfQuarter(input.period);
  if (!Array.isArray(input.holders) || !input.holders.length || input.holders.length > 1200) fail('请填写 1 到 1200 家机构的持股数据');
  const ids = new Set();
  const holders = input.holders.map((item, i) => {
    const label = '第 ' + (i + 1) + ' 行';
    const name = text(item.name, label + '机构名称', 160, true);
    const rawCik = typeof item.cik === 'string' && item.cik.startsWith('name:') ? '' : text(item.cik, label + ' CIK', 10);
    if (rawCik && !/^\d{1,10}$/.test(rawCik)) fail(label + ' CIK 为最多十位数字');
    const cik = rawCik ? rawCik.replace(/^0+(?=\d)/, '') : 'name:' + name.toLowerCase().replace(/[^\p{L}\d]/gu, '');
    if (ids.has(cik)) fail(label + '机构重复');
    ids.add(cik);
    return {
      cik, name,
      shares: number(item.shares, label + '股数', { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true, required: true }),
      value: number(item.value, label + '期末市值', { min: 0, max: Number.MAX_SAFE_INTEGER }),
    };
  }).sort((a, b) => b.shares - a.shares);
  return { period, holders, source: url(input.source, '公开数据来源'), sharesAtPeriod: number(input.sharesAtPeriod, '期末已发行股数', { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true }) };
}
function profileRecord(input) {
  const contacts = text(input.mail, 'IR 邮箱', 250);
  const mail = contacts.split(/[\s,，;；]+/).filter(Boolean);
  if (mail.length > 4 || mail.some(address => !/^[a-z0-9._+%-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address))) fail('IR 邮箱格式无效，最多填写四个地址');
  return { mail, membership: language(input.membership, '指数信息'), lead: language(input.lead, '首页介绍', 600), replaceFaq: input.replaceFaq === true };
}
function sanitize(section, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) fail('数据格式无效');
  if (section === 'finance') return financialRecord(record);
  if (section === 'filings') return filingRecord(record);
  if (section === 'ownership') return ownershipRecord(record);
  if (section === 'profile') return profileRecord(record);
  const title = language(record.title, section === 'faq' ? '问题' : '标题', 250, true);
  const source = url(record.url, '链接', false);
  if (section === 'faq') {
    if (!['s', 'b', 'f', 'c'].includes(record.cat)) fail('请选择问答分类');
    return { title, answer: language(record.answer, '回答', 4000, true), url: source, cat: record.cat };
  }
  return { title, date: date(record.date, section === 'events' ? '活动日期' : '披露日期'), url: source };
}

function quarterNumber(period) { return Math.ceil(Number(period.slice(5, 7)) / 3); }
function financialOutput(data, records) {
  if (!records.length) return data;
  const quarters = new Map(data.quarters.map(row => [row.y + ':' + row.q, row]));
  const annual = new Map(data.annual.map(row => [row.y, row]));
  const issuer = { ...data.issuer, sharesByPeriod: { ...data.issuer?.sharesByPeriod } };
  let latest = data.latest;
  for (const record of records.sort((a, b) => a.period.localeCompare(b.period))) {
    const year = Number(record.period.slice(0, 4));
    const q = quarterNumber(record.period);
    const fy = record.form === '10-K';
    if (record.periodShares != null) issuer.sharesByPeriod[record.period] = record.periodShares;
    if (record.shares != null && record.sharesDate >= (issuer.sharesDate || '')) {
      issuer.shares = record.shares;
      issuer.sharesDate = record.sharesDate;
    }
    if (fy && (annual.has(year) || record.rev != null)) {
      const old = annual.get(year) || {};
      annual.set(year, { ...old, y: year, rev: record.rev ?? old.rev ?? null, ni: record.ni ?? old.ni ?? null,
        cash: record.cash ?? old.cash ?? null, assets: record.assets ?? old.assets ?? null });
    }
    const key = year + ':' + q, old = quarters.get(key);
    const preceding = latest.y === year && latest.months === (q - 1) * 3 ? latest : null;
    const quarterly = (value, cumulative, before) => {
      if (value != null) return { value, derived: false };
      if (q === 1) return { value: cumulative, derived: false };
      if (cumulative != null && before != null) return { value: Math.round((cumulative - before) * 1e6) / 1e6, derived: true };
      return { value: null, derived: false };
    };
    const revenue = quarterly(record.quarterRev, record.rev, preceding?.rev);
    const income = quarterly(record.quarterNi, record.ni, preceding?.ni);
    if (revenue.value != null || (old && income.value != null)) {
      quarters.set(key, { y: year, q, rev: revenue.value ?? old.rev, ni: income.value ?? old?.ni ?? null,
        derived: revenue.derived || income.derived || (revenue.value == null && !!old?.derived) });
    }
    if (record.period < latest.end) continue;
    const samePeriod = record.period === latest.end;
    const current = samePeriod ? latest : {};
    const values = Object.fromEntries(FINANCIAL_FIELDS.slice(0, 7).map(key => [key, record[key] ?? current[key] ?? null]));
    const existing = current.mix;
    const total = existing && (record.rev == null || record.rev === current.rev) ? existing.total :
      values.rev == null ? null : Math.round(values.rev * 1e6);
    let api = record.api != null ? Math.round(record.api * 1e6) : existing?.api ?? null;
    let furniture = record.furniture != null ? Math.round(record.furniture * 1e6) : existing?.furniture ?? null;
    // A new figure can invalidate a carried-over breakdown. Keep only parts that still reconcile.
    if (total > 0 && (api || 0) + (furniture || 0) > total) {
      if (record.api == null) api = null;
      if (record.furniture == null) furniture = null;
    }
    const remainder = total == null ? null : total - (api || 0) - (furniture || 0);
    const mix = total > 0 && (api != null || furniture != null) && remainder >= 0 ? { total, api, furniture, other: remainder } : null;
    latest = { ...current, ...values, mix, y: year, months: q * 3, end: record.period, filed: record.date,
      url: record.url, form: record.form, manual: true };
  }
  return {
    latest, issuer,
    quarters: [...quarters.values()].sort((a, b) => a.y - b.y || a.q - b.q).slice(-6),
    annual: [...annual.values()].sort((a, b) => a.y - b.y).slice(-2),
  };
}

function ownershipOutput(auto, records) {
  if (!records.length) return auto;
  const snapshots = new Map(records.map(x => [x.period, { ...x, manual: true }]));
  if (auto?.previousPeriod && Array.isArray(auto.previous) && !snapshots.has(auto.previousPeriod)) {
    snapshots.set(auto.previousPeriod, { period: auto.previousPeriod, holders: auto.previous, source: auto.source });
  }
  if (auto?.period && !snapshots.has(auto.period)) snapshots.set(auto.period, auto);
  const [latest, possible] = [...snapshots.values()].sort((a, b) => b.period.localeCompare(a.period));
  const quarter = period => Number(period.slice(0, 4)) * 4 + quarterNumber(period);
  const previous = possible && quarter(latest.period) - quarter(possible.period) === 1 ? possible : null;
  return { ...latest, previousPeriod: previous?.period ?? null, previous: previous?.holders ?? [] };
}

function publicContent(data) {
  return {
    milestones: Object.values(data.milestones || {}),
    events: Object.values(data.events || {}),
    faq: Object.values(data.faq || {}),
    profile: data.profile?.main || {},
  };
}

module.exports = { FILE, LIMITS, SECTIONS, read, date, sanitize, financialOutput, ownershipOutput, publicContent };
