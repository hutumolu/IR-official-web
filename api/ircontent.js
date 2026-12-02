'use strict';
const { read, publicContent } = require('./_editorial');
module.exports = (_req, res) => {
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=300');
  return res.status(200).json({ data: publicContent(read()) });
};
