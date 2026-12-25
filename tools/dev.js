'use strict';
/**
 * Local test server (sirf laptop par): node tools/dev.js  →  http://localhost:4400
 *   MOCK=1 by default: koi API, koi paisa nahi. Nakli AI/awaaz/clips; "robot chalao" seedha worker process chalata hai.
 *   REAL=1 node tools/dev.js  → asli keys (env) ke saath (dhyan se: paisa lagta hai)
 *   Password: APP_PASSWORD (default alvi-local — sirf laptop ke test ke liye)
 */
if (process.env.REAL !== '1') process.env.MOCK = '1';
if (process.env.PREVIEW_DETACHED === '1') process.on('SIGINT', () => {});
if (!process.env.APP_PASSWORD) process.env.APP_PASSWORD = 'alvi-local';

const http = require('http');
const fs = require('fs');
const path = require('path');
const handler = require('../api/index.js');

const PORT = Number(process.env.PORT) || 4400;
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FILES = path.join(ROOT, '.data', 'files');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.srt': 'text/plain; charset=utf-8', '.json': 'application/json', '.ico': 'image/x-icon' };

const inside = (root, rel) => {
  const file = path.resolve(root, '.' + path.sep + rel);
  return file === root || file.startsWith(root + path.sep) ? file : null;
};

function serveFile(req, res, file, download) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Nahi mila');
    }
    const headers = { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    if (download) headers['content-disposition'] = `attachment; filename="${path.basename(file).replace(/"/g, '')}"`;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      end = Math.min(end, st.size - 1);
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'content-range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'content-length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(u.pathname);
  if (p === '/api' || p.startsWith('/api/')) return handler(req, res);
  if (p.startsWith('/files/')) {
    const file = inside(FILES, p.slice('/files/'.length));
    return file ? serveFile(req, res, file, u.searchParams.has('download')) : res.writeHead(400).end();
  }
  const file = inside(PUBLIC, p === '/' ? 'index.html' : p.slice(1));
  if (!file) return res.writeHead(400).end();
  serveFile(req, res, file, false);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Studio: http://localhost:${PORT}  (${process.env.MOCK === '1' ? 'MOCK — koi API nahi' : 'REAL APIs'}) · password: ${process.env.APP_PASSWORD}`);
});
