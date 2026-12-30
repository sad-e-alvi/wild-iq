'use strict';
/**
 * db.js — database: Upstash Redis (Vercel Storage), warna local JSON files (.data/db) test ke liye.
 * Har cheez JSON ki shakal mein ek key par rakhi jati hai (dx:settings, dx:video:<id>, ...).
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ENV, LOCAL_DIR, fetchRetry, UserError } = require('./core');

const REDIS_URL = ENV.KV_REST_API_URL || ENV.UPSTASH_REDIS_REST_URL || '';
const REDIS_TOKEN = ENV.KV_REST_API_TOKEN || ENV.UPSTASH_REDIS_REST_TOKEN || '';
const USE_REDIS = Boolean(REDIS_URL && REDIS_TOKEN);
const P = 'dx:';
/**
 * Upstash Free ki hadd: 500,000 commands MAHINA (10,000 / second, 250 MB). commands = is process ne ab tak kitne Redis
 * commands bheje (local JSON par bhi wahi ginti — GET / SET / DEL / MGET ek, update = GET + SET, keys = har SCAN ek).
 * COST: ek /api/state, ek poori video (make) aur ek roz ka run ke commands — tools/check-flow.js (dbCost) ginta hai aur
 * yeh number us se kam nahi hone deta; Settings → System ka "Database usage" isi se andaza lagata hai.
 */
let commands = 0;
// 2026-12-18 ki ginti (MOCK, local): /api/state 13 (naya process; garam 12), video 306, roz ka run 28–30 — thori gunjaish ke saath
// state 15 → 18 (2026-12-19): social posting ke 3 sawal (social-auth, social:* keys, aaj ki rows)
// state 18 → 22 (2026-12-30): asal ginti 19 ho chuki thi, + Ideas page ki "Trending in the USA" fehrist
const COST = { month: 500000, state: 22, video: 650, daily: 50 }; // video: AI tasveeron ki yaad + neurons ka hisaab (package B) ke baad ~540

/**
 * Upstash ki parhai kabhi purani hoti hai (likhai pehle "primary" par jati hai, parhai kisi qareebi copy se aati hai).
 * 2026-12-22, pehli asli Wild IQ Short: visuals likhne ke foran baad ki parhai mein visuals nahi the, agli likhai
 * (parho → badlo → likho) ne purani copy wapas likh di — clips record se mit gayin aur poori video kaali bani.
 * Hal Upstash ka apna: har jawab ka "upstash-sync-token" agle sawal ke saath bhejo — tab parhai kam az kam hamari apni
 * aakhri likhai jitni taza hoti hai (read-your-writes). Header na aaye (purana database) to kuch nahi badalta.
 */
let syncToken = '';
async function redis(...cmd) {
  const headers = { authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' };
  if (syncToken) headers['upstash-sync-token'] = syncToken;
  const res = await fetchRetry(REDIS_URL, { method: 'POST', headers, body: JSON.stringify(cmd) }, 'Database');
  const tok = res.headers && typeof res.headers.get === 'function' ? res.headers.get('upstash-sync-token') : '';
  if (tok) syncToken = tok;
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(`Database: ${j.error || res.status}`);
  return j.result;
}

const localFile = (key) => path.join(LOCAL_DIR, 'db', `${key.replace(/[^\w-]+/g, '_')}.json`);
let queue = Promise.resolve();
const serial = (fn) => {
  const job = queue.then(fn);
  queue = job.catch(() => {});
  return job;
};

async function localRead(key) {
  try {
    return JSON.parse(await fsp.readFile(localFile(key), 'utf8'));
  } catch {
    return null;
  }
}
async function localWrite(key, val) {
  await fsp.mkdir(path.dirname(localFile(key)), { recursive: true });
  if (val === null) return fsp.unlink(localFile(key)).catch(() => {});
  await fsp.writeFile(localFile(key), JSON.stringify(val));
}

const db = {
  ready: () => USE_REDIS || !(ENV.VERCEL || ENV.HOSTED_ON), // HOSTED_ON: Netlify (netlify/functions/api.mjs)
  assert() {
    if (!this.ready()) throw new UserError('Database nahi juri: Upstash Redis ke KV_REST_API_URL aur KV_REST_API_TOKEN lagayein (Vercel ya Netlify env), phir Redeploy.', 503);
  },
  async get(key, def = null) {
    this.assert();
    commands++;
    if (!USE_REDIS) return (await serial(() => localRead(P + key))) ?? def;
    const v = await redis('GET', P + key);
    return v == null ? def : JSON.parse(v);
  },
  async set(key, val, ttlSec = 0) {
    this.assert();
    commands++;
    if (!USE_REDIS) return serial(() => localWrite(P + key, val));
    if (ttlSec) await redis('SET', P + key, JSON.stringify(val), 'EX', String(ttlSec));
    else await redis('SET', P + key, JSON.stringify(val));
  },
  async del(key) {
    commands++;
    if (!USE_REDIS) return serial(() => localWrite(P + key, null));
    await redis('DEL', P + key);
  },
  /**
   * parho → badlo → likho (ek worker hai, is liye kaafi hai).
   * fn ya to cur ko wahin badalta hai, ya nayi object / array lautata hai. Koi aur cheez record ki jagah kabhi nahi leti:
   * `(x) => (x.status = 'queued')` lafz "queued" lautata hai, aur 2026-12-08 ko isi ne ek video ka poora record mita diya tha.
   */
  async update(key, fn, def = {}) {
    const cur = (await this.get(key)) ?? JSON.parse(JSON.stringify(def));
    const out = await fn(cur);
    const next = out !== null && typeof out === 'object' ? out : cur;
    await this.set(key, next);
    return next;
  },
  async keys(prefix) {
    if (!USE_REDIS) {
      commands++;
      const dir = path.join(LOCAL_DIR, 'db');
      const files = await fsp.readdir(dir).catch(() => []);
      const want = (P + prefix).replace(/[^\w-]+/g, '_');
      return files.filter((f) => f.startsWith(want) && f.endsWith('.json')).map((f) => f.slice(P.length, -5).replace(/_/g, ':'));
    }
    const out = [];
    let cursor = '0';
    do {
      commands++;
      const [next, keys] = await redis('SCAN', cursor, 'MATCH', `${P}${prefix}*`, 'COUNT', '200');
      cursor = String(next);
      out.push(...keys.map((k) => k.slice(P.length)));
    } while (cursor !== '0');
    return out;
  },
  /** Kai keys ek saath (MGET) */
  async getMany(keys) {
    if (!keys.length) return [];
    this.assert();
    commands++;
    if (!USE_REDIS) return Promise.all(keys.map((k) => serial(() => localRead(P + k))));
    const vals = await redis('MGET', ...keys.map((k) => P + k));
    return vals.map((v) => (v == null ? null : JSON.parse(v)));
  },
  /** Ab tak ke commands (ginti ke liye: pehle aur baad ka farq) */
  commands: () => commands,
};

module.exports = { db, USE_REDIS, COST };
