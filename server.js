'use strict';
/**
 * server.js — dashboard ko Vercel ke baghair chalane ke liye (Render.com free web service, 2026-12-20: Vercel ne naya
 * account verification par rok diya). Wohi kaam jo vercel.json karta hai:
 *   /api/*  → api/index.js
 *   /gh/*   → api/index.js (route=gh/…, GitHub Releases ki files)
 *   baqi    → public/ ki files (index.html, app.js, style.css …)
 * Vercel ke roz ke cron (/api/cron, /api/social-tick/*) yahan GitHub Actions chalata hai: .github/workflows/dashboard-cron.yml
 * (sirf tab jab GitHub Secret CRON_URL laga ho).
 * Start: node server.js (PORT env se; Render khud deta hai).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const handler = require('./api/index.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

/** public/ ke andar ki file (bahar nikalne wala rasta "../" kabhi nahi) */
const inside = (rel) => {
  const file = path.resolve(PUBLIC, '.' + path.sep + rel);
  return file === PUBLIC || file.startsWith(PUBLIC + path.sep) ? file : null;
};

function serveStatic(req, res, p) {
  let file = inside(p === '/' ? 'index.html' : p.slice(1));
  if (!file) return res.writeHead(400).end();
  // "/privacy" → privacy.html (Vercel jaisa)
  if (!path.extname(file) && fs.existsSync(`${file}.html`)) file = `${file}.html`;
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': /\.html$/.test(file) ? 'no-cache' : 'public, max-age=300' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http
  .createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    let p;
    try {
      p = decodeURIComponent(u.pathname);
    } catch {
      return res.writeHead(400).end();
    }
    if (p === '/healthz') return res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    if (p === '/api' || p.startsWith('/api/')) return handler(req, res);
    if (p.startsWith('/gh/')) {
      req.url = `/api/index?route=${encodeURIComponent(p.slice(1))}${u.search ? `&${u.search.slice(1)}` : ''}`;
      return handler(req, res);
    }
    return serveStatic(req, res, p);
  })
  .listen(PORT, '0.0.0.0', () => console.log(`Wild IQ Studio: port ${PORT}`));
