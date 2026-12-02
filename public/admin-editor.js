const root = document.getElementById('ir-editor');
const q = selector => root.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
const translations = [['en', '英文'], ['zh', '简体中文'], ['zht', '繁体中文']];
const localized = (key, label, required = false, type = 'text') =>
  translations.map(([language, prefix]) => [key + '.' + language, prefix + label, type, required && language === 'en']);
const due = ['period', '报告期末', 'date', true];
const filed = ['filed', '正式披露日', 'date', true];
const source = ['url', '公开原件 HTTPS 链接，或上传文件', 'source', true];
const money = label => label + '（百万美元）';

const screens = {
  finance: {
    title: '财报和股本',
    hint: '按财报报告期填写。空白数值沿用同一期公开数据。全年选 10-K。保存后更新首页、收入构成、财务表和业绩链接。',
    autofill: true,
    fields: [
      due, ['form', '财报类型', 'select', true, [['10-Q', '10-Q 季报'], ['10-K', '10-K 年报']]], filed, source,
      ['rev', money('累计总收入'), 'decimal'], ['revPrior', money('去年同期总收入'), 'decimal'],
      ['ni', money('累计净利润'), 'decimal'], ['api', money('累计 API 服务收入'), 'decimal'],
      ['furniture', money('累计家具收入'), 'decimal'], ['quarterRev', money('单季总收入'), 'decimal'],
      ['quarterNi', money('单季净利润'), 'decimal'], ['cash', money('期末现金及现金等价物'), 'decimal'],
      ['cashPrevYE', money('上年末现金及现金等价物'), 'decimal'], ['assets', money('期末总资产'), 'decimal'],
      ['assetsPrevYE', money('上年末总资产'), 'decimal'], ['shares', '已发行在外股数', 'integer'],
      ['sharesDate', '已发行在外股数日期', 'date'], ['periodShares', '报告期末已发行在外股数（供持股比例使用）', 'integer'],
    ],
  },
  filings: {
    title: 'SEC 文件与公开公告',
    hint: '补录漏抓的 8-K、10-Q、10-K 或其他已公开文件。只补财报链接时可以用本栏，财务数字到「财报和股本」更新。',
    fields: [['form', '表格类型，例如 8-K、10-K 或 DEF 14A', 'text', true], ['filed', '提交或发布日期', 'date', true],
      ['period', '报告期末（10-Q / 10-K 必填）', 'date'], ['desc', '公告标题', 'text', true], source],
  },
  ownership: {
    title: '机构持股',
    hint: '从 Excel 复制同一报告期的持股表，按机构名称、股数、期末市值（美元，可空）、CIK（可空）四列粘贴。可含第一行表头。',
    autofill: true,
    fields: [due, ['source', '公开数据来源 HTTPS 链接', 'url', true], ['sharesAtPeriod', '报告期末已发行股数', 'integer'],
      ['holders', '机构持股明细（从 Excel 粘贴）', 'holdings', true]],
  },
  milestones: {
    title: '首页时间轴',
    hint: '补录已经公开的重要动态，与自动新闻和 SEC 文件一起按日期排列。',
    fields: [['date', '披露日期', 'date', true], ...localized('title', '标题', true), ['url', '公开原文链接', 'url']],
  },
  events: {
    title: '投资者活动',
    hint: '添加业绩会、路演或股东大会。活动日期过后会自动从即将举行的列表移除。',
    fields: [['date', '活动日期', 'date', true], ...localized('title', '标题', true), ['url', '活动或报名链接', 'url']],
  },
  faq: {
    title: '投资者问答',
    hint: '问答可随时新增、修改或下架。需要替换原站问答时，在「网站信息」勾选仅展示后台问答。',
    fields: [['cat', '分类', 'select', true, [['s', '股票'], ['b', '业务'], ['f', '财务'], ['c', '联系与信息披露']]],
      ...localized('title', '问题', true), ...localized('answer', '回答', true, 'textarea'), ['url', '出处链接', 'url']],
  },
  profile: {
    title: '网站信息',
    hint: '在这里修改首页介绍、指数归属和对外 IR 邮箱。留空沿用网站默认内容。',
    fields: [...localized('lead', '首页介绍', false, 'textarea'), ...localized('membership', '指数信息'),
      ['mail', 'IR 邮箱（多个地址用空格隔开）', 'text'], ['replaceFaq', '仅展示后台问答', 'checkbox']],
  },
};

function fieldsHTML(field) {
  const [id, label, type, required, options] = field;
  const name = 'name="' + id + '"' + (required ? ' required' : '');
  const title = escape(label) + (required ? ' *' : '');
  if (type === 'checkbox') return '<label class="edit-check"><input type="checkbox" ' + name + '> ' + title + '</label>';
  if (type === 'select') {
    return '<label>' + title + '<select ' + name + '><option value="">请选择</option>' +
      options.map(([value, caption]) => '<option value="' + value + '">' + escape(caption) + '</option>').join('') + '</select></label>';
  }
  if (type === 'textarea' || type === 'holdings') {
    return '<label class="edit-wide">' + title + '<textarea ' + name + (type === 'holdings' ? ' rows="8" spellcheck="false"' : '') + '></textarea></label>';
  }
  if (type === 'source') {
    return '<div class="edit-wide"><label>' + title + '<input type="text" ' + name + ' placeholder="https://..."></label>' +
      '<label>上传公开 PDF 或演示材料<input type="file" class="edit-upload" accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"></label></div>';
  }
  const numeric = type === 'decimal' || type === 'integer';
  return '<label>' + title + '<input type="' + (numeric ? 'number' : type) + '" ' + name +
    (numeric ? ' step="' + (type === 'decimal' ? '0.000001' : '1') + '"' : '') + '></label>';
}
function holdingsText(rows = []) {
  return rows.map(row => [row.name, row.shares, row.value ?? '', /^\d+$/.test(row.cik || '') ? row.cik : ''].join('\t')).join('\n');
}
export function readHoldings(text) {
  const normalize = value => value.trim().replace(/[,，$\s]/g, '');
  return text.trim().split(/\r?\n/).filter(row => row.trim()).flatMap((row, index) => {
    const cols = row.split('\t');
    if (index === 0 && /^(机构|持有人|manager|institution|holder|name)/i.test(cols[0].trim()) && !/^\d+$/.test(normalize(cols[1] || ''))) return [];
    const [name, shares = '', marketValue = '', cik = ''] = cols;
    if (cols.length < 2 || cols.length > 4 || !/^\d+$/.test(normalize(shares)) ||
        (marketValue.trim() && !/^\d+(?:\.\d{1,2})?$/.test(normalize(marketValue))) || (cik.trim() && !/^\d{1,10}$/.test(cik.trim()))) {
      throw new Error('第 ' + (index + 1) + ' 行格式无效。请从 Excel 复制按制表符分列的数据。');
    }
    return [{ name: name.trim(), shares: Number(normalize(shares)), value: marketValue.trim() ? Number(normalize(marketValue)) : null, cik: cik.trim() }];
  });
}
function populate(section, form, record) {
  for (const [id, , type] of screens[section].fields) {
    const parts = id.split('.'), field = form.elements.namedItem(id);
    const value = id === 'filed' ? record?.date : parts.reduce((obj, key) => obj?.[key], record);
    if (type === 'checkbox') field.checked = value === true;
    else if (type === 'holdings') field.value = holdingsText(value);
    else if (id === 'mail') field.value = Array.isArray(value) ? value.join(' ') : value || '';
    else field.value = value ?? '';
  }
}
function collect(section, form) {
  const data = {};
  for (const [id, , type] of screens[section].fields) {
    const input = form.elements.namedItem(id);
    let value = input.value.trim();
    if (type === 'checkbox') value = input.checked;
    if (type === 'holdings') value = readHoldings(value);
    if (type === 'decimal' || type === 'integer') value = value === '' ? null : Number(value);
    const [group, language] = id.split('.');
    if (language) (data[group] ||= {})[language] = value;
    else data[id] = value;
  }
  return data;
}

export function createEditor(getPassword) {
  let data = null;
  let section = 'finance';
  let key = '';
  let dirty = false;
  let busy = false;
  const htmlForm = q('#edit-form');
  const message = (text, type = '') => {
    const status = q('#edit-status');
    status.className = 'msg ' + type;
    status.textContent = text;
  };
  function setBusy(value) {
    busy = value;
    q('#edit-form').querySelectorAll('button').forEach(button => { button.disabled = value; });
  }
  function canLeave() {
    return !busy && (!dirty || confirm('当前编辑还没有发布，确定离开？'));
  }
  async function call(url, input) {
    const headers = { 'x-admin-password': getPassword() };
    if (input) headers['content-type'] = 'application/json';
    const response = await fetch(url, { method: input ? 'POST' : 'GET', cache: 'no-store', headers, body: input ? JSON.stringify(input) : undefined });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error === 'unauthorized' ? '登录已失效，请重新登录' : result.error || ('HTTP ' + response.status));
    return result;
  }
  function showList() {
    const entries = Object.entries(data?.[section] || {}).sort((a, b) => {
      const one = a[1].period || a[1].date || '', two = b[1].period || b[1].date || '';
      return two.localeCompare(one);
    });
    q('#edit-list').innerHTML = entries.length ? entries.map(([id, record]) => {
      const title = ({ profile: '网站信息', ownership: '机构持股', finance: record.form })[section] || record.title?.zh || record.title?.en || record.desc;
      return '<div class="item"><div><b>' + escape(title) + '</b><div class="muted">' + escape(record.period || record.date || '') +
        '</div></div><button type="button" class="btn s" data-edit-key="' + escape(id) + '">编辑</button></div>';
    }).join('') : '<p class="muted">暂无后台记录。</p>';
  }
  function open(id = '', supplied) {
    key = id;
    dirty = false;
    message('');
    const current = supplied || data?.[section]?.[id] || {};
    const screen = screens[section];
    q('#edit-title').textContent = screen.title;
    q('#edit-hint').textContent = screen.hint;
    q('#edit-fields').innerHTML = screen.fields.map(fieldsHTML).join('');
    q('#edit-load-current').hidden = !screen.autofill;
    q('#edit-remove').hidden = !data?.[section]?.[id];
    q('#edit-new').hidden = section === 'profile';
    populate(section, htmlForm, current);
    const period = htmlForm.elements.namedItem('period');
    if (period && id && ['finance', 'ownership'].includes(section)) period.readOnly = true;
    showList();
  }
  async function load() {
    message('读取中…');
    try {
      data = (await call('/api/iradmin')).data;
      q('#edit-content').hidden = false;
      open(section === 'profile' ? 'main' : key);
    } catch (error) { q('#edit-content').hidden = true; message(error.message, 'err'); }
  }
  function select(next) {
    if (next === section || !canLeave()) return;
    section = next;
    root.querySelectorAll('[data-edit-section]').forEach(button => button.setAttribute('aria-pressed', button.dataset.editSection === section));
    open(section === 'profile' ? 'main' : '');
  }
  root.querySelectorAll('[data-edit-section]').forEach(button => {
    button.onclick = () => select(button.dataset.editSection);
  });
  q('#edit-list').addEventListener('click', event => {
    const id = event.target.closest('[data-edit-key]')?.dataset.editKey;
    if (id && canLeave()) open(id);
  });
  q('#edit-new').onclick = () => { if (canLeave()) open(); };
  q('#edit-reload').onclick = () => { if (canLeave()) load(); };
  htmlForm.addEventListener('input', () => { dirty = true; });
  htmlForm.addEventListener('change', async event => {
    if (!event.target.classList.contains('edit-upload')) return;
    const file = event.target.files[0];
    if (!file || busy) return;
    setBusy(true);
    message('上传中…');
    try {
      const response = await fetch('/api/upload?name=' + encodeURIComponent(file.name), {
        method: 'POST', headers: { 'x-admin-password': getPassword(), 'content-type': file.type || 'application/octet-stream' }, body: file,
      });
      const output = await response.json();
      if (!response.ok || !output.url) throw new Error(output.error || ('HTTP ' + response.status));
      htmlForm.elements.namedItem('url').value = output.url;
      dirty = true;
      message('文件已上传。发布后会显示在官网。', 'ok');
    } catch (error) { message('上传失败 ' + error.message, 'err'); }
    finally { event.target.value = ''; setBusy(false); }
  });
  async function save(remove) {
    if (busy || !data) return;
    if (!remove && !htmlForm.reportValidity()) return;
    if (remove && !confirm('确定撤回这条后台更新？该期间如有自动数据会恢复显示。')) return;
    try {
      const record = remove ? null : collect(section, htmlForm);
      const id = key || (['finance', 'ownership'].includes(section) ? record.period : section === 'profile' ? 'main' : crypto.randomUUID());
      setBusy(true);
      const output = await call('/api/iradmin', { section, key: id, record, revision: data.revision });
      data = output.data;
      open(remove ? (section === 'profile' ? 'main' : '') : id);
      message(remove ? '已撤回' : '已发布。刷新官网即可查看。', 'ok');
    } catch (error) { message(error.message, 'err'); }
    finally { setBusy(false); }
  }
  htmlForm.addEventListener('submit', event => { event.preventDefault(); save(false); });
  q('#edit-remove').onclick = () => save(true);
  q('#edit-load-current').onclick = async () => {
    if (!canLeave()) return;
    setBusy(true);
    try {
      const result = (await call(section === 'finance' ? '/api/financials' : '/api/ownership')).data;
      if (!result?.latest && !result?.period) throw new Error('官网目前没有可带入的记录');
      if (section === 'finance') {
        const current = result.latest;
        const quarter = result.quarters.find(row => row.y === current.y && row.q === Math.ceil(current.months / 3));
        const mix = current.mix;
        open(data.finance?.[current.end] ? current.end : '', { ...current, period: current.end, date: current.filed, form: current.form?.slice(0, 4),
          rev: mix?.total != null ? mix.total / 1e6 : current.rev,
          api: mix?.api == null ? '' : mix.api / 1e6, furniture: mix?.furniture == null ? '' : mix.furniture / 1e6,
          quarterRev: quarter?.rev, quarterNi: quarter?.ni, shares: result.issuer?.shares, sharesDate: result.issuer?.sharesDate,
          periodShares: result.issuer?.sharesByPeriod?.[current.end] });
      } else open(data.ownership?.[result.period] ? result.period : '', result);
      dirty = true;
      message('当前数据已带入。核对后再发布。', 'ok');
    } catch (error) { message(error.message, 'err'); }
    finally { setBusy(false); }
  };
  addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
  return { load: () => data ? undefined : load(), canLeave, leave: () => { if (dirty) open(key); } };
}
