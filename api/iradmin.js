'use strict';

const { timingSafeEqual } = require('node:crypto');
const store = require('./_store');
const editor = require('./_editorial');

function authorized(req) {
  const password = process.env.ADMIN_PASSWORD;
  const submitted = req.headers['x-admin-password'];
  if (!password || typeof submitted !== 'string') return false;
  const known = Buffer.from(password), provided = Buffer.from(submitted);
  return known.length === provided.length && timingSafeEqual(known, provided);
}

module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return res.status(401).json({ error: 'unauthorized' });
  const data = editor.read();
  if (req.method === 'GET') return res.status(200).json({ data });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (!store.writable()) return res.status(503).json({ error: 'storage_not_configured' });

  const { section, key, record, revision } = req.body || {};
  if (!editor.SECTIONS.includes(section) || typeof key !== 'string' || !/^[a-z0-9-]{1,48}$/.test(key) || (section === 'profile' && key !== 'main')) {
    return res.status(400).json({ error: '栏目或条目编号无效' });
  }
  if (revision !== data.revision) return res.status(409).json({ error: '其他窗口已更新。请先复制本次编辑，再重新加载后台。' });
  const entries = { ...data[section] };
  if (record === null) delete entries[key];
  else {
    try {
      const clean = editor.sanitize(section, record);
      if (['finance', 'ownership'].includes(section) && clean.period !== key) {
        return res.status(400).json({ error: '报告期与条目不一致' });
      }
      entries[key] = clean;
    } catch (error) { return res.status(400).json({ error: error.message }); }
  }
  if (Object.keys(entries).length > editor.LIMITS[section]) return res.status(413).json({ error: '该栏目已达到保存上限，请移除旧条目后再发布。' });
  const next = { ...data, [section]: entries, revision: data.revision + 1 };
  store.writeJSON(editor.FILE, next);
  return res.status(200).json({ ok: true, data: next });
};
