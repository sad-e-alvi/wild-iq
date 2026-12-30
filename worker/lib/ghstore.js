'use strict';
/**
 * ghstore.js — files GitHub Releases mein, isi (private) repo ke andar.
 *
 * Kyun: 2026-12-14 ko Vercel ne muft Blob store band kar diya (muft hadd 1 GB jagah / 10 GB data mahina; teen videos
 * mein bhar gaya, 30 din ka taala). GitHub Releases: har file 2 GiB tak, kul jagah aur data ki koi hadd nahi, na naya
 * account na card.
 *
 * Shakal:
 *   - har video ka apna release (tag "dx-<videoId>"), baqi sab (brand, previews, checks) "dx-files" mein. Ek release
 *     mein 1000 files ki hadd hai; ek video 80–130 files rakhti hai.
 *   - release ke andar file ka naam: raste ke "/" ki jagah "__"   (videos/<id>/audio/L7.mp3 → audio__L7.mp3)
 *   - link: /gh/<assetId>.<dastakhat>/<rasta>. Repo private hai, browser file seedha nahi khol sakta: dashboard ka
 *     /gh/ rasta (api/index.js) GitHub se 5 minute ka dastakhat wala link le kar wahan bhej deta hai (302), is liye
 *     video ka data Vercel se nahi guzarta. Dastakhat ke baghair link nahi khulta.
 *   - robot (Actions) apne GITHUB_TOKEN se likhta aur parhta hai (run.yml: contents: write). Dashboard (Vercel)
 *     GH_TOKEN se: "Contents: Read" ho to files chalti hain; logo upload, awaaz ka namoona aur Storage page se delete
 *     ke liye token ko "Contents: Read and write" chahiye.
 */
const crypto = require('crypto');
const { ENV, MOCK, fetchRetry, errText, sleep, pool, UserError } = require('./core');

const API = 'https://api.github.com';
const UPLOADS = 'https://uploads.github.com';
const repo = () => ENV.GH_REPO || ENV.GITHUB_REPOSITORY || '';
const token = () => ENV.GH_STORE_TOKEN || ENV.GH_RUN_TOKEN || ENV.GH_TOKEN || '';
/**
 * FILES_STORE=blob | local se wapas purane tareeqe par. MOCK (selftest, laptop) mein local files — siwaye
 * FILES_STORE=github ke: us se selftest (nakli AI, asli render, muft) apni files asli GitHub storage mein rakhta hai,
 * yani poora raasta (awaaz ki files, video, Shorts, thumbnails) baghair awaaz ke kharch ke azmaya ja sakta hai.
 */
const FORCED = ENV.FILES_STORE === 'github';
const ON = Boolean(repo() && token()) && (FORCED || (!MOCK && !['blob', 'local'].includes(ENV.FILES_STORE || '')));
const head = (extra = {}) => ({ authorization: `Bearer ${token()}`, accept: 'application/vnd.github+json', 'user-agent': 'sad-e-alvi', 'x-github-api-version': '2022-11-28', ...extra });

const NEED_READ = 'GitHub → Settings → Developer settings → Fine-grained tokens → apna token → Repository permissions → Contents: "Read and write" → Save.';
const NEED_WRITE ='GitHub token ko likhne ki ijazat nahi. GitHub → Settings → Developer settings → Fine-grained tokens → apna token → Repository permissions → Contents: "Read and write" → Save.';

/* ------------------------------------------------------------------ link */

// Dastakhat ki chabi: dono taraf (Vercel aur robot) ek hi database token hai, is liye alag secret nahi chahiye
const key = () => crypto.createHash('sha256').update(`dx-files|${ENV.KV_REST_API_TOKEN || ENV.UPSTASH_REDIS_REST_TOKEN || ''}`).digest();
const sigOf = (id) => crypto.createHmac('sha256', key()).update(String(id)).digest('base64url').slice(0, 16);
const urlOf = (id, name) => `/gh/${id}.${sigOf(id)}/${name}`;
/** "/gh/123.abc/videos/x/final.mp4?v=1" (ya poore pate ke saath) → { id, sig, path } ya null */
function parse(u) {
  const m = /(?:^|\/\/[^/]+)\/gh\/(\d+)\.([\w-]+)\/([^?#]+)/.exec(String(u || ''));
  if (!m) return null;
  let p = m[3];
  try {
    p = decodeURIComponent(p);
  } catch {
    /* jaisa hai */
  }
  return { id: m[1], sig: m[2], path: p };
}
const isUrl = (u) => Boolean(parse(u));
function goodSig(id, sig) {
  const a = Buffer.from(String(sig || ''));
  const b = Buffer.from(sigOf(id));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Rasta → kis release mein, kis naam se */
function place(name) {
  const clean = String(name || '').replace(/^\/+/, '');
  const safe = (s) => s.replace(/\//g, '__').replace(/[^\w.-]+/g, '_');
  const vm = /^videos\/([\w-]+)\/(.+)$/.exec(clean);
  return vm ? { tag: `dx-${vm[1]}`, asset: safe(vm[2]), path: clean } : { tag: 'dx-files', asset: safe(clean), path: clean };
}
const pathFrom = (tag, asset) => (tag === 'dx-files' ? '' : `videos/${tag.slice(3)}/`) + String(asset).replace(/__/g, '/');

/* ------------------------------------------------------------------ http */

/** GitHub ki raftaar ki hadd (429, ya 403 "rate limit") par intezar kar ke dobara */
async function gh(method, url, { body, headers = {}, what = 'GitHub', timeout = 60e3, redirect = 'follow', tries = 5 } = {}) {
  let last = '';
  for (let i = 0; i < tries; i++) {
    const res = await fetchRetry(url, { method, headers: head(headers), body, timeout, redirect }, what);
    let limited = res.status === 429;
    if (res.status === 403) {
      const text = await res.clone().text().catch(() => '');
      limited = Boolean(res.headers.get('retry-after')) || res.headers.get('x-ratelimit-remaining') === '0' || /rate limit|abuse/i.test(text);
    }
    if (!limited || i === tries - 1) return res;
    const after = Number(res.headers.get('retry-after')) || 0;
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
    const wait = Math.max(5e3, Math.min(120e3, after ? after * 1000 : reset > 0 && res.headers.get('x-ratelimit-remaining') === '0' ? reset : 30e3 * (i + 1)));
    last = String(res.status);
    await sleep(wait);
  }
  throw new Error(`${what}: GitHub ki raftaar ki hadd (${last})`);
}

// Likhne wale kaam (upload, delete, release banana) ek ek kar ke aur 0.8 sec ke faasle se: GitHub ek minute mein 80 se
// zyada likhai par rok deta hai, aur ek video ki awaaz ki ~100 files ek saath jati hain.
let chain = Promise.resolve();
let lastWrite = 0;
function slow(fn) {
  const run = chain.then(async () => {
    const gap = 800 - (Date.now() - lastWrite);
    if (gap > 0) await sleep(gap);
    try {
      return await fn();
    } finally {
      lastWrite = Date.now();
    }
  });
  chain = run.catch(() => {});
  return run;
}

async function fail(res, what) {
  const text = await errText(res);
  if (res.status === 401) throw new UserError(`GitHub token ghalat hai ya expire ho gaya (Netlify: GH_TOKEN). [${text.slice(0, 120)}]`, 401);
  if (res.status === 403) throw new UserError(`${NEED_WRITE} [${text.slice(0, 120)}]`, 403);
  throw new Error(`${what}: ${text}`);
}

/* --------------------------------------------------------------- releases */

const rels = new Map(); // tag → Promise<release id>
function release(tag) {
  if (!rels.has(tag)) {
    rels.set(
      tag,
      findOrMake(tag).catch((e) => {
        rels.delete(tag);
        throw e;
      })
    );
  }
  return rels.get(tag);
}
async function findOrMake(tag) {
  const byTag = () => gh('GET', `${API}/repos/${repo()}/releases/tags/${tag}`);
  let res = await byTag();
  if (res.ok) return (await res.json()).id;
  if (res.status !== 404) await fail(res, 'GitHub storage');
  const body = JSON.stringify({
    tag_name: tag,
    name: tag === 'dx-files' ? 'Channel files' : `Video ${tag.slice(3)}`,
    body: 'Channel robot ki files (video, Shorts, awaaz, thumbnails). Haath se na hatayein: dashboard ka Storage page istemal karein.',
    prerelease: true,
  });
  res = await slow(() => gh('POST', `${API}/repos/${repo()}/releases`, { body, headers: { 'content-type': 'application/json' } }));
  if (res.status === 422) {
    // usi lamhe kisi aur ne bana diya
    const again = await byTag();
    if (again.ok) return (await again.json()).id;
  }
  if (!res.ok) await fail(res, 'GitHub storage (release)');
  return (await res.json()).id;
}

async function assetsOf(rid) {
  const out = [];
  for (let page = 1; page <= 12; page++) {
    const res = await gh('GET', `${API}/repos/${repo()}/releases/${rid}/assets?per_page=100&page=${page}`);
    if (!res.ok) await fail(res, 'GitHub storage (list)');
    const j = await res.json();
    out.push(...j);
    if (j.length < 100) break;
  }
  return out;
}

/* ------------------------------------------------------------------ kaam */

/**
 * Ek upload ki ek koshish kitni dair (ms): 90 s + har 20 KB par 1 s (20 KB/s se dheemi raftaar hi rukti hai), zyada se
 * zyada 15 min (16 MB se bari files: video, pehle jaisa). Likhai ek waqt mein ek hoti hai (slow), to chhoti file (awaaz
 * ki ek line, ~100 KB) ki latki hui koshish ab ~1.6 min mein chhoot jati hai — pehle woh 15 min tak (fetchRetry ki teen
 * koshishon mein 45 min tak) baqi sab files ko qataar mein rok kar rakhti thi (pre-flight jaanch 2026-12-15).
 */
const putWait = (bytes) => Math.min(15 * 60e3, 90e3 + Math.round((Number(bytes) || 0) / 20));

/** File rakho (usi naam ki purani file ki jagah). Wapas: link "/gh/<id>.<sig>/<rasta>" */
async function put(name, data, type) {
  const { tag, asset, path } = place(name);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  if (!buf.length) throw new Error(`GitHub storage: khaali file nahi rakhi ja sakti (${path})`);
  const send = async () => {
    const rid = await release(tag);
    const res = await slow(() => gh('POST', `${UPLOADS}/repos/${repo()}/releases/${rid}/assets?name=${encodeURIComponent(asset)}`, { body: buf, headers: { 'content-type': type || 'application/octet-stream', 'content-length': String(buf.length) }, timeout: putWait(buf.length), what: 'GitHub upload' }));
    return { res, rid };
  };
  let { res, rid } = await send();
  if (res.status === 404) {
    // yaad wala release hat chuka (Storage page se): naya banao
    rels.delete(tag);
    ({ res, rid } = await send());
  }
  if (res.status === 422) {
    // usi naam ki file pehle se hai (dobara bani video, ya adhoora upload): pehle woh hatao
    const old = (await assetsOf(rid)).find((a) => a.name === asset);
    if (old) await slow(() => gh('DELETE', `${API}/repos/${repo()}/releases/assets/${old.id}`));
    ({ res } = await send());
  }
  if (!res.ok) await fail(res, `GitHub upload (${path})`);
  const a = await res.json();
  return urlOf(a.id, path);
}

/**
 * Ek file ka link us ke raste se ("videos/<id>/audio/partial.json"), poori storage ki list ke baghair: us video ka
 * release (naya nahi banta) aur us ki files. Wapas: link, ya '' (release ya file nahi). steps/voice.js isi se woh
 * awaaz ki fehrist dhoondta hai jo record par likhi na ja saki.
 */
async function find(name) {
  const { tag, asset, path } = place(name);
  const res = await gh('GET', `${API}/repos/${repo()}/releases/tags/${tag}`);
  if (res.status === 404) return '';
  if (!res.ok) await fail(res, 'GitHub storage');
  const a = (await assetsOf((await res.json()).id)).find((x) => x.name === asset);
  return a ? urlOf(a.id, path) : '';
}

/** File kholo (robot ke liye): Response jis ka body file hai */
async function open(url) {
  const p = parse(url);
  if (!p) throw new Error(`GitHub storage: link ghalat (${String(url).slice(0, 60)})`);
  return gh('GET', `${API}/repos/${repo()}/releases/assets/${p.id}`, { headers: { accept: 'application/octet-stream' }, timeout: 10 * 60e3, what: 'File' });
}

/**
 * Browser ke liye: 5 minute ka dastakhat wala link. GitHub file ko "attachment / octet-stream" kehta hai; link ke
 * response-content-* hisse se asli qism (video/mp4) aur "inline" milta hai, to naye tab mein video chalti hai.
 * download: naam do to browser file save karta hai.
 */
async function signedUrl(id, { type = '', download = '' } = {}) {
  const res = await gh('GET', `${API}/repos/${repo()}/releases/assets/${id}`, { headers: { accept: 'application/octet-stream' }, redirect: 'manual', tries: 2 });
  const loc = res.headers.get('location');
  // gh = GitHub ka apna jawab (401 token ghalat, 403 ijazat nahi, 404 file nahi / repo nazar nahi aata)
  if (!loc) return { status: res.status === 404 ? 404 : 502, url: '', gh: res.status, need: res.headers.get('x-accepted-github-permissions') || '' };
  const u = new URL(loc);
  if (type) u.searchParams.set('response-content-type', type);
  u.searchParams.set('response-content-disposition', download ? `attachment; filename=${String(download).replace(/[^\w.-]+/g, '_')}` : 'inline');
  return { status: 302, url: u.href };
}

/**
 * Yeh token files khol sakta hai? { ok: true | false | null (pata nahi chala), status }. Dashboard har 5 second mein
 * poochta hai, is liye jawab yaad rehta hai: theek ho to 10 minute, na ho to 30 second (ijazat milte hi pata chale).
 * 2026-12-14: Vercel wale token ke paas "Contents" ki ijazat thi hi nahi — robot files rakh raha tha aur dashboard
 * par har video 403 thi, kisi ko wajah nazar nahi aati thi.
 */
let canMemo = null;
async function canRead() {
  if (canMemo && Date.now() < canMemo.until) return canMemo.v;
  let v;
  try {
    const res = await gh('GET', `${API}/repos/${repo()}/releases?per_page=1`, { tries: 1, timeout: 8e3, what: 'GitHub storage' });
    v = { ok: res.ok ? true : [401, 403, 404].includes(res.status) ? false : null, status: res.status };
  } catch {
    v = { ok: null, status: 0 };
  }
  canMemo = { v, until: Date.now() + (v.ok ? 600e3 : 30e3) };
  return v;
}

/** Sab files: [{ path, size, at, url }] */
async function list(prefix = '') {
  const found = [];
  for (let page = 1; page <= 20; page++) {
    const res = await gh('GET', `${API}/repos/${repo()}/releases?per_page=100&page=${page}`);
    if (!res.ok) await fail(res, 'GitHub storage (list)');
    const j = await res.json();
    found.push(...j.filter((r) => /^dx-/.test(r.tag_name || '')));
    if (j.length < 100) break;
  }
  const out = [];
  await pool(found, 6, async (r) => {
    for (const a of await assetsOf(r.id)) {
      const path = pathFrom(r.tag_name, a.name);
      if (path.startsWith(prefix)) out.push({ path, size: a.size || 0, at: a.created_at || a.updated_at || '', url: urlOf(a.id, path) });
    }
  });
  return out;
}

/** Links wali files hatao. Ijazat na ho to UserError (chup chaap "ho gaya" nahi). */
async function del(urls) {
  const ids = [...new Set((urls || []).map(parse).filter(Boolean).map((p) => p.id))];
  for (const id of ids) {
    const res = await slow(() => gh('DELETE', `${API}/repos/${repo()}/releases/assets/${id}`));
    if (!res.ok && res.status !== 404) await fail(res, 'GitHub storage (delete)');
  }
  return ids.length;
}

/** <prefix> ke neeche <days> din se purani files (match(path) sach ho) hatao. Wapas: hate hue raste */
async function cleanup(prefix, days, match = () => true) {
  const cutoff = Date.now() - days * 864e5;
  const old = (await list(prefix)).filter((f) => f.at && new Date(f.at).getTime() < cutoff && match(f.path));
  if (old.length) await del(old.map((f) => f.url));
  return old.map((f) => f.path);
}

module.exports = { ON, put, putWait, find, open, signedUrl, canRead, list, del, cleanup, isUrl, parse, place, pathFrom, urlOf, sigOf, goodSig, NEED_WRITE, NEED_READ };
