'use strict';
/**
 * core.js — sab jagah kaam aane wali chhoti cheezein: env, errors, fetch (retry ke saath), waqt (PKT), tmp folder.
 * Worker (GitHub Actions) aur dashboard API (Vercel) dono isi ko use karte hain.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ENV = process.env;
const MOCK = ENV.MOCK === '1';
// "internet par chal raha hai" (Vercel, ya Netlify: netlify/functions/api.mjs HOSTED_ON=netlify lagata hai) — password
// zaroori, cookie secure, robot GitHub par; laptop wala seedha worker process nahi
const ON_VERCEL = Boolean(ENV.VERCEL || ENV.HOSTED_ON);
const ON_ACTIONS = Boolean(ENV.GITHUB_ACTIONS);
const ROOT = path.resolve(__dirname, '..', '..');
const LOCAL_DIR = path.join(ROOT, '.data');
const TZ = 'Asia/Karachi';

/** Jo ghalti user ko seedhi dikhani ho (Roman Urdu mein) */
class UserError extends Error {
  constructor(msg, status = 400) {
    super(msg);
    this.status = status;
    this.user = true;
  }
}

const KEY_ENV = {
  gemini: 'GEMINI_API_KEY',
  eleven: 'ELEVENLABS_API_KEY',
  claude: 'ANTHROPIC_API_KEY',
  pexels: 'PEXELS_API_KEY',
  pixabay: 'PIXABAY_API_KEY',
  fal: 'FAL_KEY',
  aiimage: 'GEMINI_IMAGE_KEY',
  cfimage: 'CF_AI_TOKEN',
  ytkey: 'YT_API_KEY',
  ytoauth: 'YT_REFRESH_TOKEN',
  telegram: 'TELEGRAM_BOT_TOKEN',
  github: 'GH_TOKEN',
};
const KEY_LABEL = {
  gemini: 'Gemini (script, research, SEO)',
  eleven: 'ElevenLabs (awaaz)',
  claude: 'Claude (script likhne ke liye; na chale to Gemini)',
  pexels: 'Pexels (free clips)',
  pixabay: 'Pixabay (free clips)',
  fal: 'fal.ai (AI tasveer, optional)',
  aiimage: 'Google AI billing wali key (AI thumbnails, optional)',
  cfimage: 'Cloudflare Workers AI (AI tasveerein aur thumbnails; saath account ID)',
  ytkey: 'YouTube API key (trending + stats)',
  ytoauth: 'YouTube upload (OAuth)',
  telegram: 'Telegram (phone par message)',
  github: 'GitHub (robot chalana)',
};
const hasKey = (name) => MOCK || Boolean(ENV[KEY_ENV[name]]);
function needKey(name) {
  const v = ENV[KEY_ENV[name]];
  if (!v && !MOCK) throw new UserError(`${KEY_LABEL[name] || name} ki key nahi lagi — Settings → Keys mein lagayein (${KEY_ENV[name]}).`, 428);
  return v || 'mock';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GitHub ka job 150 minute par kat jata hai (run.yml timeout-minutes) — kaat par jo awaaz bani magar record par nahi
 * likhi gayi, us ke paise zaya. Paise wale kaam (awaaz ki nayi take, us ki files ka upload) is waqt tak khatam hone
 * chahiyen: job ke shuru (DX_T0, Unix seconds — run.yml ka pehla qadam likhta hai) se 140 minute, taake bachi hui
 * awaaz record par likhne ke 10 minute rahein (money review 2026-12-15, finding 2). DX_T0 na ho: GitHub par is process
 * ke shuru se 115 minute (npm install aur ffmpeg ka waqt pehle hi guzar chuka), laptop par koi had nahi (Infinity).
 * Har dafa ENV se parha jata hai (tools/check.js badal kar dekhta hai).
 */
const JOB_LIMIT = { ms: 140 * 60e3, fallback: 115 * 60e3 };
const STARTED_AT = Date.now();
function jobDeadline() {
  const t0 = Number(ENV.DX_T0);
  if (t0 > 0) return (t0 > 1e12 ? t0 : t0 * 1000) + JOB_LIMIT.ms;
  return ENV.GITHUB_ACTIONS ? STARTED_AT + JOB_LIMIT.fallback : Infinity;
}
/**
 * Kisi kaam ka intezar zyada se zyada `ms` tak; phir Error (`late: true`). Kaam roka nahi jata (har Gemini request apne
 * 200 s par khud khatam hoti hai, aur run ke aakhir mein process.exit), us ka baad mein aaya jawab ya ghalti kahin nahi
 * lagti. Sirf us sawal par jis ki nakami ka raasta pehle se ho (visuals askSubjects → mauzu script se, fx planFx → seedhe
 * qaide): Gemini ke bure ghante mein ek sawal 20–40 minute leta hai, aur awaaz ke baad aise teen chaar sawal GitHub ki
 * 150 minute ki had paar kar dete (2026-12-15 ki pre-flight jaanch). Clips ki chunai (aiPick) ki apni had hai.
 */
function within(ms, promise, what = 'kaam') {
  let timer = null;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${what}: ${Math.round(ms / 60e3)} minute mein jawab nahi aaya — intezar chhora`), { late: true })), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
const uid = (bytes = 4) => crypto.randomBytes(bytes).toString('hex');
const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const slug = (s) => String(s || 'video').toLowerCase().replace(/[^\w؀-ۿ -]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 50) || 'video';
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function log(...a) {
  const t = new Date().toISOString().slice(11, 19);
  console.log(`[${t}]`, ...a);
}

/* ------------------------------------------------------------- waqt (PKT) */

function pkParts(d = new Date()) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
  const o = {};
  for (const p of f.formatToParts(d)) o[p.type] = p.value;
  return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour === '24' ? 0 : o.hour), minute: Number(o.minute), weekday: o.weekday.toLowerCase().slice(0, 3) };
}
const todayPK = () => pkParts().date;
/** 'YYYY-MM-DD' + 'HH:MM' (PKT) -> Date (UTC) */
function pkDateTime(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = String(time || '00:00').split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh - 5, mm)); // PKT = UTC+5, koi DST nahi
}
function addDays(date, n) {
  const dt = pkDateTime(date, '12:00');
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}
const weekdayOf = (date) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][pkDateTime(date, '12:00').getUTCDay()];
/**
 * Us din ke Short ke waqt (2026-12-21, Deep Explorer se; malik: "9:30 kafi late hy … 9:30 wali shorts pr views ni arhy"):
 * jis din lambi video nahi (Settings → Schedule ke days mein nahi), ya jis jagah lambi video jati hi nahi (noLong:
 * Instagram, TikTok), wahan lambi video ke waqt ke BAAD wala Short ka waqt lambi video ke waqt par aa jata hai
 * (9:30 PM → 7 PM). Lambi video wale din YouTube / Facebook par waqt wahi (7 PM video, 9:30 PM Short).
 */
function dayShortTimes(settings, day, { noLong = false, longDay: forced = false } = {}) {
  const s = settings?.schedule || {};
  const ok = (t) => /^\d{1,2}:\d{2}$/.test(String(t || ''));
  const min = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    return h * 60 + m;
  };
  const vt = ok(s.video_time) ? s.video_time : '19:00';
  const longDay = !noLong && (forced || (s.days || []).includes(weekdayOf(day))); // forced: is din yeh lambi video khud ja rahi hai
  const times = (Array.isArray(s.short_times) ? s.short_times.filter(ok) : []).map((t) => (!longDay && min(t) > min(vt) ? vt : t));
  return [...new Set(times)].sort((a, b) => min(a) - min(b));
}
const fmtDate = (date) => pkDateTime(date, '12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/* ------------------------------------------------------------------ http */

async function fetchRetry(url, opts = {}, what = 'Server', tries = 3) {
  let lastErr;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), opts.timeout || 120e3);
      const res = await fetch(url, { ...opts, signal: ctl.signal }).finally(() => clearTimeout(timer));
      if ((res.status === 429 || res.status >= 500) && attempt < tries - 1) {
        await sleep(2500 * (attempt + 1) ** 2);
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error(`${what}: connection ka masla (${lastErr?.cause?.code || lastErr?.name || lastErr?.message})`);
}

async function errText(res) {
  const t = await res.text().catch(() => '');
  try {
    const j = JSON.parse(t);
    const e = j.error || j.detail || j;
    const msg = typeof e === 'string' ? e : Array.isArray(e) ? e.map((x) => x.msg || x.message).join('; ') : e.message || e.type || e.status;
    return `${res.status} ${String(msg || t).slice(0, 300)}`;
  } catch {
    return `${res.status} ${t.slice(0, 300)}`;
  }
}

async function getJson(url, opts, what) {
  const res = await fetchRetry(url, opts, what);
  if (!res.ok) throw new Error(`${what}: ${await errText(res)}`);
  return res.json();
}

function parseJsonLoose(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/[[{][\s\S]*[\]}]/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        /* neeche */
      }
    }
    throw new Error('AI ka jawab JSON shakal mein nahi tha. Dobara koshish karein.');
  }
}

/* ------------------------------------------------------------------- tmp */

async function withTmp(fn, keep = false) {
  const dir = keep ? path.join(ROOT, '.tmp', 'selftest') : await fsp.mkdtemp(path.join(os.tmpdir(), 'dx-'));
  await fsp.mkdir(dir, { recursive: true });
  try {
    return await fn(dir);
  } finally {
    if (!keep) await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Chhote kaam ek saath (n), lekin sab ka natija tarteeb se */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  });
  await Promise.all(workers);
  return out;
}

const escXml = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const unXml = (s) =>
  String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '').trim();

module.exports = {
  ENV, MOCK, ON_VERCEL, ON_ACTIONS, ROOT, LOCAL_DIR, TZ,
  UserError, KEY_ENV, KEY_LABEL, hasKey, needKey,
  sleep, within, uid, hash, norm, words, round2, clamp, slug, pick, log, JOB_LIMIT, jobDeadline,
  pkParts, todayPK, pkDateTime, addDays, weekdayOf, fmtDate, dayShortTimes,
  fetchRetry, errText, getJson, parseJsonLoose, withTmp, pool, escXml, unXml,
};
