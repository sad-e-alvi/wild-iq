'use strict';
/**
 * keys.js — service ki keys EK jagah (malik ka brief, point 16): dashboard ka Settings → Keys page.
 *
 * Bunyadi keys sirf ek dafa lagti hain (GitHub Secrets: KV_REST_API_URL, KV_REST_API_TOKEN, KEYS_SECRET; Vercel env:
 * APP_PASSWORD, AUTH_SECRET, KEYS_SECRET, GH_TOKEN, GH_REPO, CRON_SECRET + Upstash wala joda). Baqi har service ki key
 * (Gemini, ElevenLabs, Cloudflare, Telegram, baad mein YouTube) malik Keys page par paste karta hai: woh database mein
 * TALE mein rehti hai — AES-256-GCM, chaabi KEYS_SECRET se (scrypt, pakka namak). db key "keys":
 *   { NAME: { iv, tag, data, last4, saved_at, by } }
 *
 * Qaide:
 *   - Key ki asal value kabhi browser ko nahi jati (status() mein sirf "set / not set", aakhri 4 harf, tareekh, kis ne).
 *   - KEYS_SECRET ghalat ya ghayab = har key "not set" (locked), kabhi crash nahi.
 *   - Robot har run ke shuru mein loadKeys(): har value ke liye pehle `::add-mask::<value>` (GitHub logs mein value
 *     ki jagah ***), PHIR process.env[NAME] — sirf jahan env mein pehle se value na ho (asli env hamesha jeet'ta hai).
 *   - Dashboard (Vercel) bhi loadKeys() karta hai (awaaz ka preview, Test button): sirf server par, mask ke baghair
 *     (Vercel ke logs mein mask ki line khud value hoti).
 *   - Har save / delete / test audit log mein naam ke saath (value kabhi nahi) — api/index.js likhta hai.
 */
const crypto = require('crypto');
const { ENV, ON_ACTIONS, UserError } = require('./core');
const { db } = require('./db');

const DB_KEY = 'keys';
const SALT = 'sad-e-alvi/keys/v1'; // pakka namak: chaabi sirf KEYS_SECRET se badalti hai
const SECRET_MIN = 16; // is se chhota KEYS_SECRET = "set nahi" (kamzor taala nahi lagate)

/**
 * Keys page ki fehrist. group = ek card (Cloudflare ke do khaane, Telegram ke do, YouTube ke teen); test = check.js ka
 * ping (worker/steps/check.js KEY_TESTS); secret: false = chhupane wali cheez nahi (chat id, account id) — phir bhi
 * value browser ko nahi jati. later = abhi zaroori nahi (YouTube: pehle haath se upload).
 */
const CATALOG = [
  { name: 'GEMINI_API_KEY', group: 'gemini', label: 'Gemini API key', test: 'gemini', secret: true },
  { name: 'ELEVENLABS_API_KEY', group: 'eleven', label: 'ElevenLabs API key', test: 'eleven', secret: true },
  { name: 'CF_ACCOUNT_ID', group: 'cloudflare', label: 'Cloudflare account ID', test: 'cloudflare', secret: false },
  { name: 'CF_AI_TOKEN', group: 'cloudflare', label: 'Cloudflare Workers AI token', test: 'cloudflare', secret: true },
  // chalti clips (2026-12-19, lib/clips.js): asli clips muft (Pexels, Pixabay), AI clips paid (fal.ai, mahana hadd ke saath)
  { name: 'PEXELS_API_KEY', group: 'pexels', label: 'Pexels API key', test: 'pexels', secret: true },
  { name: 'PIXABAY_API_KEY', group: 'pixabay', label: 'Pixabay API key', test: 'pixabay', secret: true },
  { name: 'FAL_KEY', group: 'fal', label: 'fal.ai API key', test: 'fal', secret: true },
  // Facebook / Instagram / TikTok par ek click (2026-12-19, lib/social.js): malik ki wohi Meta / TikTok apps jo Deep Explorer ki
  { name: 'META_APP_ID', group: 'meta', label: 'Meta App ID', test: 'meta', secret: false },
  { name: 'META_APP_SECRET', group: 'meta', label: 'Meta App secret', test: 'meta', secret: true },
  { name: 'META_CONFIG_ID', group: 'meta', label: 'Facebook Login for Business configuration ID', test: 'meta', secret: false },
  { name: 'TIKTOK_CLIENT_KEY', group: 'tiktok', label: 'TikTok client key', test: 'tiktok', secret: false },
  { name: 'TIKTOK_CLIENT_SECRET', group: 'tiktok', label: 'TikTok client secret', test: 'tiktok', secret: true },
  { name: 'TELEGRAM_BOT_TOKEN', group: 'telegram', label: 'Telegram bot token', test: 'telegram', secret: true },
  { name: 'TELEGRAM_CHAT_ID', group: 'telegram', label: 'Telegram chat ID', test: 'telegram', secret: false },
  { name: 'YT_CLIENT_ID', group: 'youtube', label: 'YouTube client ID', test: 'youtube', secret: false, later: true },
  { name: 'YT_CLIENT_SECRET', group: 'youtube', label: 'YouTube client secret', test: 'youtube', secret: true, later: true },
  { name: 'YT_REFRESH_TOKEN', group: 'youtube', label: 'YouTube refresh token', test: 'youtube', secret: true, later: true },
];
const NAMES = CATALOG.map((k) => k.name);
const GROUPS = [...new Set(CATALOG.map((k) => k.group))];
const known = (name) => NAMES.includes(name);

/* ------------------------------------------------------------- chaabi */
let cache = { secret: null, key: null };
/** 'ok' | 'missing' | 'short' */
const secretState = () => {
  const s = String(ENV.KEYS_SECRET || '');
  return !s ? 'missing' : s.length < SECRET_MIN ? 'short' : 'ok';
};
/** KEYS_SECRET se 32 byte ki chaabi (scrypt, ek dafa banti hai); theek KEYS_SECRET na ho to null */
function masterKey() {
  if (secretState() !== 'ok') return null;
  const s = String(ENV.KEYS_SECRET);
  if (cache.secret !== s) cache = { secret: s, key: crypto.scryptSync(s, SALT, 32) };
  return cache.key;
}
function seal(key, name, value) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(name)); // ek naam ki tale wali value doosre naam par chipkayi jaye to nahi khulti
  const data = Buffer.concat([c.update(String(value), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
/** Khol do; na khule (ghalat KEYS_SECRET, chhera hua record) to null — kabhi throw nahi */
function open(key, name, rec) {
  if (!key || !rec || typeof rec !== 'object' || !rec.iv || !rec.tag || !rec.data) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(rec.iv, 'base64'));
    d.setAAD(Buffer.from(name));
    d.setAuthTag(Buffer.from(rec.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(rec.data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------- store */
const readStore = async () => {
  const m = await db.get(DB_KEY).catch(() => null);
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
};

/** Paste ki hui value saaf karo: aage peeche ki jagah, aur "NAME=value" ki shakal mein chipki ho to sirf value */
function cleanValue(name, raw) {
  let v = String(raw ?? '').trim();
  if (v.startsWith(`${name}=`)) v = v.slice(name.length + 1).trim();
  v = v.replace(/^["']|["']$/g, '');
  return v;
}

/**
 * Key tale mein rakho. by = kis ne (audit ke liye). Wapas: us key ka status (value nahi).
 * Inkaar (UserError): naam fehrist mein nahi, value khaali / chhoti / bohat lambi / beech mein jagah ya nayi line,
 * ya KEYS_SECRET theek nahi (taala hi nahi lag sakta).
 */
async function saveKey(name, raw, by = '') {
  if (!known(name)) throw new UserError('Yeh key is page par nahi lagti.', 400);
  const value = cleanValue(name, raw);
  if (value.length < 4) throw new UserError('Key bohat chhoti hai — poori key paste karein.', 400);
  if (value.length > 4096) throw new UserError('Key bohat lambi hai — sirf key paste karein.', 400);
  if (/\s/.test(value)) throw new UserError('Key ke beech mein jagah ya nayi line hai — sirf key paste karein.', 400);
  const key = masterKey();
  if (!key) throw new UserError(secretState() === 'short' ? `KEYS_SECRET bohat chhota hai (kam az kam ${SECRET_MIN} harf). Vercel aur GitHub mein lamba KEYS_SECRET lagayein.` : 'KEYS_SECRET set nahi: pehle Vercel aur GitHub Secrets mein KEYS_SECRET lagayein (docs/SETUP.md).', 503);
  const rec = { ...seal(key, name, value), last4: value.slice(-4), saved_at: new Date().toISOString(), by: String(by || '').slice(0, 40) };
  await db.update(DB_KEY, (m) => ({ ...(m && typeof m === 'object' && !Array.isArray(m) ? m : {}), [name]: rec }), {});
  return statusOf(name, rec, value);
}

/** Key hatao. Wapas: { removed: true | false } */
async function deleteKey(name) {
  if (!known(name)) throw new UserError('Yeh key is page par nahi lagti.', 400);
  let removed = false;
  await db.update(DB_KEY, (m) => {
    const next = { ...(m && typeof m === 'object' && !Array.isArray(m) ? m : {}) };
    removed = Boolean(next[name]);
    delete next[name];
    return next;
  }, {});
  // isi process ne yeh value env mein rakhi thi (dashboard): ab nahi
  if (fromStore.has(name)) {
    if (ENV[name] === fromStore.get(name)) delete ENV[name];
    fromStore.delete(name);
  }
  return { removed };
}

/* --------------------------------------------------------------- env */
// is process ne kaunsi value khud store se env mein rakhi (asli env aur store wali alag pehchani jati hain)
const fromStore = new Map();
/** env mein value hai jo store se NAHI aayi (GitHub Secret / Vercel env): yahi jeet'ti hai */
const realEnv = (name) => Boolean(ENV[name]) && !(fromStore.has(name) && fromStore.get(name) === ENV[name]);

function statusOf(name, rec, value) {
  const c = CATALOG.find((k) => k.name === name);
  return {
    name, group: c.group, label: c.label, test: c.test, later: Boolean(c.later),
    set: Boolean(value), // store mein hai aur khulti hai
    locked: Boolean(rec) && !value, // store mein hai magar is KEYS_SECRET se nahi khulti
    env: realEnv(name), // asli env mein bhi hai — wahi chalti hai, store wali nahi
    last4: value ? rec.last4 || value.slice(-4) : '',
    saved_at: rec?.saved_at || '',
    by: rec?.by || '',
  };
}

/** Keys page ke liye: { secret: 'ok'|'missing'|'short', keys: [...] } — kabhi koi value nahi */
async function status() {
  const store = await readStore();
  const key = masterKey();
  return { secret: secretState(), keys: CATALOG.map((c) => statusOf(c.name, store[c.name], open(key, c.name, store[c.name]))) };
}

let loadedAt = 0;
let savedAt = {}; // naam → kab save hui (aakhri loadKeys se; value nahi)
/**
 * Store ki keys env mein. Har value ke liye PEHLE `::add-mask::` (mask: GitHub Actions par khud), PHIR env — sirf jahan
 * asli env khaali ho. Is process ne pehle jo value rakhi thi aur ab store mein nahi / badal gayi, woh hat'ti / badalti
 * hai (dashboard ka garam process). maxAge: itne ms ke andar dobara bulaya jaye to db nahi parhta (dashboard har
 * request par bulata hai). Kabhi throw nahi: db na mile to { error }.
 * Wapas: { secret, set: [naam], env: [naam], locked: [naam], error }
 */
async function loadKeys({ mask = ON_ACTIONS, print = (line) => process.stdout.write(`${line}\n`), maxAge = 0 } = {}) {
  const out = { secret: secretState(), set: [], env: [], locked: [], error: '' };
  if (maxAge && Date.now() - loadedAt < maxAge) return { ...out, cached: true };
  let store;
  try {
    store = await db.get(DB_KEY);
    store = store && typeof store === 'object' && !Array.isArray(store) ? store : {};
  } catch (e) {
    out.error = String(e.message || e).slice(0, 120);
    return out;
  }
  loadedAt = Date.now();
  savedAt = Object.fromEntries(NAMES.map((n) => [n, store[n]?.saved_at || '']));
  const key = masterKey();
  for (const name of NAMES) {
    const rec = store[name];
    const value = open(key, name, rec);
    if (rec && !value) out.locked.push(name);
    // mask sab se pehle — env wali jeete tab bhi (value is process ki yaad mein hai)
    if (value && mask) for (const piece of value.split(/\r?\n/)) if (piece.trim()) print(`::add-mask::${piece}`);
    if (realEnv(name)) {
      out.env.push(name);
      continue;
    }
    if (value) {
      ENV[name] = value;
      fromStore.set(name, value);
      out.set.push(name);
    } else if (fromStore.has(name)) {
      if (ENV[name] === fromStore.get(name)) delete ENV[name];
      fromStore.delete(name);
    }
  }
  return out;
}
/** Agla loadKeys db se dobara parhe (save / delete ke baad) */
const forget = () => {
  loadedAt = 0;
};

/** Robot ki log line: kitni keys kahan se (kabhi value nahi) */
const loadNote = (r) => `keys: store se ${r.set.length}${r.set.length ? ` (${r.set.join(', ')})` : ''} · env se ${r.env.length} · KEYS_SECRET ${r.secret}${r.locked.length ? ` · ${r.locked.length} nahi khulin (KEYS_SECRET alag hai?): ${r.locked.join(', ')}` : ''}${r.error ? ` · db: ${r.error}` : ''}`;

// Jawab mein kabhi koi raaz na jaye (aakhri hifazat: kisi service ki ghalti ke jumle mein key / URL aa jaye)
const SCRUB_EXTRA = ['GH_TOKEN', 'GH_RUN_TOKEN', 'GH_STORE_TOKEN', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN', 'KEYS_SECRET', 'AUTH_SECRET', 'CRON_SECRET', 'BLOB_READ_WRITE_TOKEN', 'ANTHROPIC_API_KEY', 'GEMINI_IMAGE_KEY', 'PEXELS_API_KEY', 'PIXABAY_API_KEY', 'FAL_KEY', 'YT_API_KEY'];
/** text mein jahan bhi koi key ki value (8+ harf) ho, wahan •••• */
function scrub(text) {
  let s = String(text ?? '');
  const values = new Set([...fromStore.values(), ...[...CATALOG.filter((c) => c.secret).map((c) => c.name), ...SCRUB_EXTRA].map((n) => ENV[n])].filter((v) => typeof v === 'string' && v.length >= 8));
  for (const v of values) if (s.includes(v)) s = s.split(v).join('••••');
  return s;
}

/** Laptop / test: store aur is process ki yaad saaf */
const _reset = () => {
  fromStore.clear();
  loadedAt = 0;
  cache = { secret: null, key: null };
};

module.exports = { savedAtOf: (name) => savedAt[name] || '', CATALOG, NAMES, GROUPS, DB_KEY, SECRET_MIN, known, secretState, saveKey, deleteKey, status, loadKeys, loadNote, forget, scrub, cleanValue, _reset };
