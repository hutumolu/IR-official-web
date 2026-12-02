'use strict';

const fs = require('fs');
const path = require('path');
const store = require('./_store');
const editor = require('./_editorial');
module.exports = (_req, res) => {
  let data = null;
  try {
    const record = JSON.parse(fs.readFileSync(path.join(store.ROOT, 'ownership.json'), 'utf8'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(record.period) && Array.isArray(record.holders) && record.holders.length) data = record;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[ownership] snapshot unreadable');
  }
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  data = editor.ownershipOutput(data, Object.values(editor.read().ownership || {}));
  return res.status(200).json({ data });
};
