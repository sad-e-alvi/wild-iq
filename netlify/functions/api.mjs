/**
 * Netlify par dashboard ka server (2026-12-21: Vercel ne naya account rok diya, Render ne card maanga).
 * Yeh "translator" hai: Netlify ka Request → wohi Node req/res jo api/index.js (Vercel wala) samajhta hai → Netlify ka Response.
 * api/index.js mein koi tabdeeli nahi. /api/* aur /gh/* yahan aate hain (neeche config.path); baqi public/ se (netlify.toml).
 * Had: aik jawab 10 second (Netlify free). Lamba kaam (video, AI) GitHub Actions par chalta hai.
 */
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

process.env.HOSTED_ON = process.env.HOSTED_ON || 'netlify'; // core.js: ON_VERCEL = true (password, secure cookie, robot GitHub par)
const require = createRequire(import.meta.url);
const handler = require('../../api/index.js');

export default async (request) => {
  const url = new URL(request.url);
  if (url.pathname === '/healthz') return new Response('ok', { headers: { 'content-type': 'text/plain' } }); // GitHub cron isay jagata hai
  const body = ['GET', 'HEAD'].includes(request.method) ? Buffer.alloc(0) : Buffer.from(await request.arrayBuffer());

  // Node ka IncomingMessage jaisa: stream (readRaw ke liye) + method, url, headers
  const req = Readable.from(body.length ? [body] : []);
  req.method = request.method;
  req.url = url.pathname + url.search;
  req.headers = Object.fromEntries(request.headers);
  req.headers['x-forwarded-proto'] = req.headers['x-forwarded-proto'] || url.protocol.replace(':', '');
  req.socket = req.connection = { remoteAddress: request.headers.get('x-nf-client-connection-ip') || '' };

  // Node ka ServerResponse jaisa: statusCode, setHeader, writeHead, write, end
  const headers = {};
  const chunks = [];
  let done;
  const finished = new Promise((r) => (done = r));
  const res = {
    statusCode: 200,
    headersSent: false,
    setHeader(k, v) { headers[String(k).toLowerCase()] = v; return res; },
    getHeader(k) { return headers[String(k).toLowerCase()]; },
    hasHeader(k) { return String(k).toLowerCase() in headers; },
    removeHeader(k) { delete headers[String(k).toLowerCase()]; },
    writeHead(st, a, b) {
      res.statusCode = st;
      const h = typeof a === 'object' && a ? a : b;
      if (h) for (const [k, v] of Object.entries(h)) res.setHeader(k, v);
      return res;
    },
    write(c) { if (c != null) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); return true; },
    end(c) {
      if (typeof c === 'function') c = null;
      res.write(c);
      res.headersSent = true;
      done();
      return res;
    },
    on() { return res; },
    once() { return res; },
  };

  await handler(req, res);
  if (!res.headersSent) await Promise.race([finished, new Promise((r) => setTimeout(r, 2000))]);

  const out = new Headers();
  for (const [k, v] of Object.entries(headers)) {
    if (Array.isArray(v)) v.forEach((x) => out.append(k, String(x)));
    else if (v != null) out.set(k, String(v));
  }
  const noBody = request.method === 'HEAD' || [204, 304].includes(res.statusCode) || (res.statusCode >= 300 && res.statusCode < 400 && !chunks.length);
  return new Response(noBody ? null : Buffer.concat(chunks), { status: res.statusCode, headers: out });
};

export const config = { path: ['/api', '/api/*', '/gh/*', '/healthz'] };
