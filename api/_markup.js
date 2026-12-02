'use strict';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function decode(html) {
  return String(html || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
    const name = key.toLowerCase();
    if (name[0] !== '#') return ENTITIES[name] ?? all;
    const point = name[1] === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : all;
  });
}
function plain(html, separator = ' ') {
  return decode(String(html || '').replace(/<!--[^]*?-->/g, '').replace(/<(script|style)\b[^]*?<\/\1>/gi, '').replace(/<[^>]+>/g, separator)).replace(/\s+/g, ' ').trim();
}
function attrs(text) {
  return Object.fromEntries(Array.from(String(text || '').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+))/g),
    match => [match[1].toLowerCase(), decode(match[2] ?? match[3] ?? match[4])]));
}
module.exports = { attrs, decode, plain };
