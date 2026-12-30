'use strict';
/**
 * worker/lib/social.js — Facebook, Instagram aur TikTok par video ek click se. Deep Explorer TV se copy (us ke commits
 * 34787a7, 9ae3069, 146295b, dbd8a39; 2026-12-19 malik: "social media wala copy kro, time bachyga, koi issue aya dono
 * side krleingy"). Wahan ki asal baat: "aik click krun dashboard sy youtube k elawa baki jaga video upload hoi jye".
 *
 * Sab kaam dashboard (Vercel, api/index.js) karta hai: robot (GitHub Actions) ke minute nahi lagte.
 *   Facebook   long video + har Short (Reel): click par hi Facebook ke andar schedule — Facebook khud theek waqt par post
 *              karta hai (10 minute se kam baqi ho to abhi post).
 *   Instagram  har Short (Reel): Instagram pehle se schedule nahi karne deta. Waqt se 20 ghante pehle tak "container"
 *              banta hai (Instagram video khud utha kar tayyar karta hai; container 24 ghante chalta hai), waqt par
 *              Vercel cron (social-tick, ghante ke andar kabhi bhi) use publish karta hai.
 *   TikTok     har Short: waqt par TikTok app ke inbox (drafts) mein; malik phone par "Post" dabata hai. TikTok ki shart:
 *              audit ke baghair app khud public post nahi kar sakti (Direct Post sirf private) — inbox wala rasta wohi hai.
 *
 * Waqt (Settings → Schedule): long video aaj video_time par (10 minute se kam baqi / guzar gaya = abhi), Shorts us ke
 * baad short_times par (din mein shorts_per_day) — wohi tarteeb jo YouTube guide (uploadkit) deti hai. Akeli Short: agla
 * short_times waqt.
 *
 * Data: db "social:<videoId>" = plan { v, at, by, rows[] } — video record se ALAG (robot record ko poora likhta hai; yahan
 * ka haal kabhi na mite). Har row: { id, platform, piece: long|short, index, at, status, note, error, link, ext, tries }.
 * status: waiting → (working) → scheduled (Facebook mein laga) | prepared (Instagram container tayyar) → posted |
 * draft (TikTok inbox) → done (malik ne "Done" dabaya) | failed | cancelled.
 * db "social-auth" = tokens. Yeh kabhi dashboard ko nahi jate (accountsOf sirf naam deta hai).
 * Keys (Settings → Keys, lib/keys.js; Vercel env ho to woh): META_APP_ID, META_APP_SECRET (+ META_CONFIG_ID jab app
 * "Facebook Login for Business" wali ho), TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET. Malik ki wohi Meta / TikTok apps jo Deep
 * Explorer ki hain (sirf naye redirect links aur is channel ke accounts). APP_URL Vercel env se (na ho to request ka host).
 * Captions: #Shorts nahi, Instagram 5 hashtag tak, music nahi to music ka credit bhi nahi. Test: tools/check-social.js.
 */
const crypto = require('crypto');
const { ENV, MOCK, UserError, log, pkParts, pkDateTime, addDays, dayShortTimes, sleep } = require('./core');
const { db } = require('./db');

const V = 1;
const AUTH = 'social-auth';
const KEY = (id) => `social:${id}`;
const GRAPH = 'https://graph.facebook.com';
const TT = 'https://open.tiktokapis.com';
const SOON = 45 * 60e3; // cron ghante mein kabhi bhi chalta hai (Vercel Hobby, ±59 min): waqt se itna pehle tak "aa gaya"
const PREP = 20 * 3600e3; // Instagram container waqt se itna pehle tak banta hai (container 24 ghante chalta hai)
const STALE = 23 * 3600e3; // is se purana container dobara banta hai
const FB_MIN = 12 * 60e3; // Facebook schedule kam az kam 10 minute aage maangta hai
const FB_MAX_REEL = 28 * 864e5; // Reel: 29 din tak
const FB_MAX_VIDEO = 150 * 864e5; // video: 6 mahine tak
const LOCK = 4 * 60e3; // "working" row itni der kisi aur ke haath nahi lagti (do cron / click ek saath)
const TAGS = { facebook: 3, instagram: 5, tiktok: 5 }; // Instagram: 5 se zyada hashtag nahi (Dec 2025)
const NAMES = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' };
const ORDER = ['facebook', 'instagram', 'tiktok'];
const FINAL = new Set(['scheduled', 'posted', 'draft', 'done', 'cancelled']);
// read_insights / instagram_manage_insights / video.list: views (2026-12-19, malik: "pta chaly social sy itny view ayen hyn")
// comments + reply (2026-12-20, malik: "comment bhi mujhe show ho jywn mai yahi sy rely kiya krun")
const META_SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management,read_insights,instagram_manage_insights,pages_read_user_content,pages_manage_engagement,instagram_manage_comments';
const TT_SCOPES = 'user.info.basic,video.upload,video.list';

/* ------------------------------------------------------------ network */
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
let mockN = 0;
/** Laptop (MOCK): Meta / TikTok ke nakli jawab — dashboard ka poora rasta bina internet ke */
async function mockFetch(url, opts = {}) {
  const u = String(url);
  const m = (opts.method || 'GET').toUpperCase();
  const n = ++mockN;
  if (u.includes('/oauth/access_token')) return reply(200, { access_token: `mock-user-${n}` });
  if (u.includes('/me/accounts')) return reply(200, { data: [{ id: 'p1', name: 'Hacky Tips', access_token: 'mock-page', instagram_business_account: { id: 'ig1', username: 'sadaa_e_alvi' } }] });
  if (u.includes('/video_reels')) return reply(200, /upload_phase=start/.test(String(opts.body || '')) ? { video_id: `r${n}`, upload_url: `https://rupload.facebook.com/video-upload/v0/r${n}` } : { success: true });
  if (u.includes('rupload.facebook.com')) return reply(200, { success: true });
  if (/\/videos(\?|$)/.test(u)) return reply(200, { id: `v${n}` });
  if (u.includes('/media_publish')) return reply(200, { id: `m${n}` });
  if (/\/media(\?|$)/.test(u)) return reply(200, { id: `c${n}` });
  if (u.includes('fields=status_code')) return reply(200, { status_code: 'FINISHED' });
  if (u.includes('fields=permalink')) return reply(200, { permalink: 'https://www.instagram.com/reel/mock/' });
  if (u.includes('/video_insights')) return reply(200, { data: [{ name: new URL(u).searchParams.get('metric'), values: [{ value: 1200 + n }] }] });
  if (u.includes('/insights')) return reply(200, { data: [{ name: 'views', total_value: { value: 900 + n } }] });
  if (u.includes('/v2/video/list/')) return reply(200, { data: { videos: [] }, error: { code: 'ok' } });
  if (m === 'GET' && /\/comments(\?|$)/.test(u)) return reply(200, { data: [{ id: `fc${n}`, message: 'Kya yeh sach hai?', from: { id: 'u1', name: 'Ali Khan' }, created_time: new Date().toISOString(), comments: { data: [] } }] });
  if (/\/(comments|replies)(\?|$)/.test(u)) return reply(200, { id: `rp${n}` });
  if (u.includes('/v2/oauth/token/')) return reply(200, { access_token: `tt-${n}`, refresh_token: `ttr-${n}`, open_id: 'tt1', expires_in: 86400, refresh_expires_in: 31536000, scope: TT_SCOPES });
  if (u.includes('/v2/user/info/')) return reply(200, { data: { user: { open_id: 'tt1', display_name: 'Hacky Tips' } }, error: { code: 'ok' } });
  if (u.includes('/inbox/video/init/')) return reply(200, { data: { publish_id: `pub${n}`, upload_url: 'https://open-upload.tiktokapis.com/mock' }, error: { code: 'ok' } });
  if (m === 'PUT') return reply(201, {});
  if (m === 'DELETE') return reply(200, { success: true });
  return reply(404, { error: { message: `mock: ${u}` } });
}
const net = { fetch: MOCK ? mockFetch : (...a) => fetch(...a) }; // tools/check-social.js ise badalta hai
const wait = { sleep }; // check: intezar ke baghair

function metaError(e = {}, status = 0) {
  const code = Number(e?.code) || 0;
  const msg = String(e?.error_user_msg || e?.message || `HTTP ${status}`).replace(/\s+/g, ' ').slice(0, 220);
  const text =
    code === 190 ? 'Facebook ka connection khatam ho gaya — Settings → Publishing mein dobara "Connect" dabayein.'
      : code === 10 || code === 3 || (code >= 200 && code < 300) ? `Facebook ne ijazat nahi di — Settings → Publishing mein dobara "Connect" karein aur saari ijazatein dein. (${msg})`
        : `Facebook: ${msg}`;
  return Object.assign(new Error(text), { code, status });
}
/** Graph API (bina version: app ka apna version). GET / DELETE: params URL mein; POST: form body. */
async function graph(method, path, params = {}, token = '') {
  const u = new URL(`${GRAPH}/${String(path).replace(/^\/+/, '')}`);
  const all = { ...params, ...(token ? { access_token: token } : {}) };
  const inUrl = method === 'GET' || method === 'DELETE';
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(all)) if (v !== undefined && v !== null && v !== '') (inUrl ? u.searchParams : body).set(k, String(v));
  const r = await net.fetch(u.toString(), { method, ...(inUrl ? {} : { body }), signal: AbortSignal.timeout(90e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.error) throw metaError(j?.error, r.status);
  return j || {};
}
/**
 * Facebook Reel: file ke bytes khud bhejte hain (offset 0 + file_size). 2026-12-19: file_url (Facebook hamara /gh/ link khud
 * uthaye) se bani Reel Facebook par jamni / hari dikhi, wahi file haath se upload ki to theek — is liye bytes.
 */
async function rupload(uploadUrl, token, buf) {
  const r = await net.fetch(uploadUrl, { method: 'POST', headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(buf.length), 'content-type': 'application/octet-stream' }, body: buf, signal: AbortSignal.timeout(100e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.error || j?.success === false) throw metaError(j?.error || { message: j?.debug_info?.message }, r.status);
}

function ttError(e = {}, status = 0) {
  const code = String(e?.code || e?.error || '');
  const msg = String(e?.message || e?.error_description || `HTTP ${status}`).replace(/\s+/g, ' ').slice(0, 200);
  const text = /access_token|token|invalid_grant|scope_not_authorized|unauthorized/i.test(code)
    ? 'TikTok ka connection khatam ho gaya ya ijazat nahi — Settings → Publishing mein TikTok dobara "Connect" karein.'
    : /spam_risk|too_many|rate_limit/i.test(code)
      ? 'TikTok abhi aur drafts nahi le raha — pehle app mein pichhle drafts post karein, phir Retry.'
      : `TikTok: ${code ? `${code} — ` : ''}${msg}`;
  return Object.assign(new Error(text), { code, status });
}
async function ttApi(method, path, json, token) {
  const r = await net.fetch(`${TT}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(json ? { 'content-type': 'application/json; charset=UTF-8' } : {}) }, ...(json ? { body: JSON.stringify(json) } : {}), signal: AbortSignal.timeout(60e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j?.error?.code && j.error.code !== 'ok')) throw ttError(j?.error, r.status);
  return j?.data || {};
}
async function ttToken(params) {
  const body = new URLSearchParams({ client_key: ENV.TIKTOK_CLIENT_KEY || 'mock', client_secret: ENV.TIKTOK_CLIENT_SECRET || 'mock', ...params });
  const r = await net.fetch(`${TT}/v2/oauth/token/`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'cache-control': 'no-cache' }, body, signal: AbortSignal.timeout(30e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j?.access_token) throw ttError(j, r.status);
  return j;
}

/* ------------------------------------------------------------ accounts */
const getAuth = async () => (await db.get(AUTH)) || {};
/** Kaun si app ki keys Vercel mein lagi hain (laptop MOCK par dono) */
const apps = () => ({ meta: MOCK || Boolean(ENV.META_APP_ID && ENV.META_APP_SECRET), tiktok: MOCK || Boolean(ENV.TIKTOK_CLIENT_KEY && ENV.TIKTOK_CLIENT_SECRET) });
/** Dashboard ke liye: sirf naam, kabhi token nahi */
function accountsOf(auth) {
  const a = auth || {};
  const page = a.meta?.page;
  return {
    facebook: page?.id ? { connected: true, name: page.name || '' } : { connected: false },
    instagram: a.meta?.ig?.id ? { connected: true, name: a.meta.ig.username ? `@${a.meta.ig.username}` : '' } : { connected: false, why: page?.id ? 'Is Page se koi Instagram professional account jura nahi' : '' },
    tiktok: a.tiktok?.open_id ? { connected: true, name: a.tiktok.name || '' } : { connected: false },
  };
}
const connected = (auth) => {
  const x = accountsOf(auth);
  return ORDER.filter((p) => x[p].connected);
};
async function disconnect(which) {
  await db.update(AUTH, (a) => {
    if (which === 'meta') delete a.meta;
    if (which === 'tiktok') delete a.tiktok;
  }, {});
  return accountsOf(await getAuth());
}

/** Connect ke link ka "state": kis cheez ka, kab bana (15 minute), dastakhat */
const stateKey = () => crypto.createHash('sha256').update(`dx-social|${ENV.APP_PASSWORD || ''}|${ENV.AUTH_SECRET || ''}`).digest();
const stateSig = (body) => crypto.createHmac('sha256', stateKey()).update(body).digest('base64url');
function makeState(what, now = Date.now()) {
  const body = `${what}.${now}.${crypto.randomBytes(6).toString('hex')}`;
  return `${body}.${stateSig(body)}`;
}
function goodState(s, what, now = Date.now()) {
  const [w, t, n, sig] = String(s || '').split('.');
  if (w !== what || !t || !n || !sig) return false;
  const good = stateSig(`${w}.${t}.${n}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return false;
  return now - Number(t) >= 0 && now - Number(t) < 15 * 60e3;
}
function baseUrl(req) {
  if (ENV.APP_URL) return String(ENV.APP_URL).replace(/\/+$/, '');
  const h = req?.headers || {};
  const host = String(h['x-forwarded-host'] || h.host || 'localhost').split(',')[0].trim();
  const proto = String(h['x-forwarded-proto'] || (/^(localhost|127\.)/.test(host) ? 'http' : 'https')).split(',')[0].trim();
  return `${proto}://${host}`;
}
const callbackUrl = (base, which) => `${base}/api/social/${which}/callback`;

function metaStart(base) {
  if (!apps().meta) throw new UserError('Pehle Settings → Keys mein Meta ki META_APP_ID aur META_APP_SECRET daalein.', 428);
  const state = makeState('meta');
  if (MOCK) return `${callbackUrl(base, 'meta')}?code=mock&state=${encodeURIComponent(state)}`;
  const u = new URL('https://www.facebook.com/dialog/oauth');
  u.searchParams.set('client_id', ENV.META_APP_ID);
  u.searchParams.set('redirect_uri', callbackUrl(base, 'meta'));
  u.searchParams.set('state', state);
  u.searchParams.set('response_type', 'code');
  if (ENV.META_CONFIG_ID) u.searchParams.set('config_id', ENV.META_CONFIG_ID);
  else u.searchParams.set('scope', META_SCOPES);
  return u.toString();
}
async function metaFinish(base, q, by = '') {
  if (q.get('error')) throw new UserError(`Facebook ne ijazat nahi di (${q.get('error_description') || q.get('error')}).`);
  if (!goodState(q.get('state'), 'meta')) throw new UserError('Connect ka link purana ho gaya — dobara "Connect" dabayein.');
  const code = q.get('code');
  if (!code) throw new UserError('Facebook ne code nahi diya — dobara "Connect" dabayein.');
  const app = { client_id: ENV.META_APP_ID || 'mock', client_secret: ENV.META_APP_SECRET || 'mock' };
  const short = await graph('GET', 'oauth/access_token', { ...app, redirect_uri: callbackUrl(base, 'meta'), code });
  // lamba (60 din) user token: us se mila Page token khatam nahi hota
  const long = await graph('GET', 'oauth/access_token', { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token }).catch(() => short);
  const pages = await graph('GET', 'me/accounts', { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: 50 }, long.access_token || short.access_token);
  const list = (pages.data || []).filter((p) => p?.id && p.access_token);
  if (!list.length) throw new UserError('Koi Facebook Page nahi mila. Pehle channel ka Facebook Page banayein (profile nahi), phir dobara "Connect" — aur Facebook ke sawal par woh Page chunein.');
  const page = list.find((p) => p.instagram_business_account?.id) || list[0];
  const ig = page.instagram_business_account?.id ? { id: page.instagram_business_account.id, username: page.instagram_business_account.username || '' } : null;
  await db.update(AUTH, (a) => {
    a.meta = { page: { id: page.id, name: page.name || '', token: page.access_token }, ig, at: new Date().toISOString(), by };
  }, {});
  return accountsOf(await getAuth());
}

function tiktokStart(base) {
  if (!apps().tiktok) throw new UserError('Pehle Settings → Keys mein TikTok ki TIKTOK_CLIENT_KEY aur TIKTOK_CLIENT_SECRET daalein.', 428);
  const state = makeState('tiktok');
  if (MOCK) return `${callbackUrl(base, 'tiktok')}?code=mock&state=${encodeURIComponent(state)}`;
  const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
  u.searchParams.set('client_key', ENV.TIKTOK_CLIENT_KEY);
  u.searchParams.set('scope', TT_SCOPES);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', callbackUrl(base, 'tiktok'));
  u.searchParams.set('state', state);
  return u.toString();
}
const tokenTimes = (t, now = Date.now()) => ({
  expires_at: new Date(now + (Number(t.expires_in) || 86400) * 1000).toISOString(),
  refresh_expires_at: t.refresh_expires_in ? new Date(now + Number(t.refresh_expires_in) * 1000).toISOString() : '',
});
async function tiktokFinish(base, q, by = '') {
  if (q.get('error')) throw new UserError(`TikTok ne ijazat nahi di (${q.get('error_description') || q.get('error')}).`);
  if (!goodState(q.get('state'), 'tiktok')) throw new UserError('Connect ka link purana ho gaya — dobara "Connect" dabayein.');
  const code = q.get('code');
  if (!code) throw new UserError('TikTok ne code nahi diya — dobara "Connect" dabayein.');
  const t = await ttToken({ code, grant_type: 'authorization_code', redirect_uri: callbackUrl(base, 'tiktok') });
  const me = await ttApi('GET', '/v2/user/info/?fields=open_id,display_name', null, t.access_token).catch(() => ({}));
  await db.update(AUTH, (a) => {
    a.tiktok = { open_id: t.open_id || me.user?.open_id || 'tiktok', name: me.user?.display_name || '', access_token: t.access_token, refresh_token: t.refresh_token || '', scope: t.scope || '', ...tokenTimes(t), at: new Date().toISOString(), by };
  }, {});
  return accountsOf(await getAuth());
}
/** Chalta hua TikTok token (24 ghante chalta hai; refresh token se naya) */
async function ttFresh(now = Date.now()) {
  const t = (await getAuth()).tiktok;
  if (!t?.access_token) throw new Error('TikTok connect nahi — Settings → Publishing mein "Connect TikTok".');
  if (now < Date.parse(t.expires_at || 0) - 5 * 60e3) return t.access_token;
  if (!t.refresh_token) throw ttError({ code: 'access_token_invalid' });
  const n = await ttToken({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
  await db.update(AUTH, (a) => {
    if (a.tiktok) Object.assign(a.tiktok, { access_token: n.access_token, refresh_token: n.refresh_token || a.tiktok.refresh_token, ...tokenTimes(n, now) });
  }, {});
  return n.access_token;
}

/* ------------------------------------------------------------ plan */
const minutes = (t) => {
  const [h, m] = String(t || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
/**
 * Lambi video ke kitne Shorts jayen: Settings → Schedule "Shorts from each video" (malik, 2026-12-19: "jis ki 4 short bni
 * usko 2 krna" — 12-18 se pehle ki videos ke 4 bane the). Setting na ho (purane / check ke records) = sab.
 */
const shortCap = (settings) => Math.max(1, Number(settings?.schedule?.shorts_per_video) || 99);
/** { long: ms | null, shorts: [ms] } — waqt jab har cheez jaye (upar ki tafseel) */
// platform: Instagram / TikTok par lambi video jati hi nahi — un ke Short ka shaam wala waqt hamesha lambi video ka waqt
// (core.js dayShortTimes, 2026-12-21). YouTube / Facebook: sirf lambi video wale din 9:30 PM, baqi din 7 PM.
const NO_LONG = new Set(['instagram', 'tiktok']);
function slotTimes(video, settings, now = Date.now(), platform = 'facebook') {
  const sched = settings?.schedule || {};
  const solo = video?.kind === 'short';
  const p = pkParts(new Date(now));
  let long = null;
  if (!solo) {
    const t = pkDateTime(p.date, /^\d{1,2}:\d{2}$/.test(sched.video_time || '') ? sched.video_time : '19:00').getTime();
    long = t - now >= FB_MIN ? t : now;
  }
  const noLong = NO_LONG.has(platform);
  const any = (Array.isArray(sched.short_times) ? sched.short_times.filter((x) => /^\d{1,2}:\d{2}$/.test(String(x))) : []).length;
  const perDay = Math.max(1, Number(sched.shorts_per_day) || any || 2);
  const n = Math.min((video?.render?.shorts || []).length, solo ? 99 : shortCap(settings));
  const from = solo ? now : long;
  const shorts = [];
  for (let d = 0; any && shorts.length < n && d < 60; d++) {
    const day = addDays(p.date, d);
    for (const t of dayShortTimes(settings, day, { noLong, longDay: !solo && d === 0 }).slice(0, perDay)) {
      const at = pkDateTime(day, t).getTime();
      // jahan lambi video nahi jati wahan Short usi waqt bhi ja sakti hai jab YouTube par lambi video jati hai
      if ((noLong && !solo ? at >= from : at > from) && shorts.length < n) shorts.push(at);
    }
  }
  while (shorts.length < n) shorts.push(from + (shorts.length + 1) * 3 * 3600e3); // short_times khaali: 3 ghante ke faasle
  return { long, shorts };
}
const newRow = (platform, piece, index, at) => ({ id: `${platform}-${piece === 'long' ? 'long' : `s${index}`}`, platform, piece, index, at: new Date(at).toISOString(), status: 'waiting', note: '', error: '', link: '', ext: {}, tries: 0, updated: '' });
/** Kya kahan kab: sirf jure hue accounts, sirf jin ki file hai */
function planRows(video, settings, auth, now = Date.now()) {
  const on = connected(auth);
  const r = video?.render || {};
  const { long } = slotTimes(video, settings, now);
  const at = Object.fromEntries(ORDER.map((p) => [p, slotTimes(video, settings, now, p).shorts])); // har jagah ke apne waqt
  const rows = [];
  if (video?.kind !== 'short' && r.final_url && on.includes('facebook')) rows.push(newRow('facebook', 'long', 0, long));
  const cap = video?.kind === 'short' ? 99 : shortCap(settings);
  (r.shorts || []).forEach((s, i) => {
    if (!s?.url || i >= cap) return;
    for (const p of ORDER) if (on.includes(p)) rows.push(newRow(p, 'short', i, at[p][i]));
  });
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.piece === 'long' ? -1 : 0) - (b.piece === 'long' ? -1 : 0) || ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform));
}

/* ------------------------------------------------------------ captions */
const tidy = (s) => String(s ?? '').replace(/(^|\s)#shorts\b/gi, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
/** Pehle n hashtags rakho, baqi hatao (Instagram 5 se zyada nahi leta) */
function capTags(text, n) {
  let k = 0;
  return tidy(String(text).replace(/(^|\s)(#[\p{L}\p{N}_]+)/gu, (all, sp, tag) => (++k <= n ? `${sp}${tag}` : sp)));
}
/** Har platform ka matn: { title, text }. YouTube ka #Shorts nahi, hashtags platform ki ginti tak. */
function textFor(video, settings, row) {
  const seo = video?.seo || {};
  const title = tidy(seo.titles?.[seo.chosen_title || 0] || video?.idea?.title_roman || '');
  const n = TAGS[row.platform] || 3;
  if (row.piece === 'long') return { title: title.slice(0, 250), text: capTags(seo.description || title, Math.max(n, 15)).slice(0, 5000) };
  if (video?.kind === 'short') return { title: title.slice(0, 250), text: capTags([title, tidy(seo.description || '')].filter(Boolean).join('\n\n'), n).slice(0, 2200) };
  const meta = seo.shorts?.[row.index] || {};
  const sTitle = tidy(meta.title || video?.render?.shorts?.[row.index]?.title_roman || title);
  const first = tidy(String(meta.description || '').split('\n')[0]);
  const ch = settings?.channel?.name || 'Wild IQ';
  const tags = (seo.hashtags || []).filter((h) => /^#[\p{L}\p{N}_]+$/u.test(h) && !/^#shorts$/i.test(h));
  // lambi video ka YouTube link (malik 12-19: "youtube ka link bhi hota lmbi video ka") — jab "Mark as uploaded" mein save ho
  const yt = /^https?:\/\//i.test(String(video?.youtube?.url || '')) ? String(video.youtube.url).trim() : '';
  const full = title ? `Full video on YouTube: ${ch} — "${title}"${yt ? `\n${yt}` : ''}` : yt ? `Full video: ${yt}` : '';
  const text = [sTitle, first && first !== sTitle && !/^poori video/i.test(first) ? first : '', full, video?.render?.music_credit || '', tags.join(' ')].filter(Boolean).join('\n\n');
  return { title: sTitle.slice(0, 250), text: capTags(text, n).slice(0, 2200) };
}

/* ------------------------------------------------------------ posting */
const getPlan = async (id) => {
  const p = await db.get(KEY(id));
  return p && Array.isArray(p.rows) ? p : null;
};
/** Is row par abhi kya karna hai ('' = kuch nahi) */
function actionOf(r, now = Date.now()) {
  const ahead = Date.parse(r.at) - now;
  if (r.platform === 'facebook') return r.status === 'waiting' ? 'fb' : '';
  if (r.platform === 'instagram') {
    // waqt qareeb (ya guzar gaya): container bana kar usi dafa post (igPublish); door: sirf container
    if (r.status === 'waiting') return ahead <= SOON ? 'ig-publish' : ahead <= PREP ? 'ig-prep' : '';
    if (r.status === 'prepared') return ahead <= SOON || now - Date.parse(r.ext?.made || 0) > STALE ? 'ig-publish' : '';
    return '';
  }
  if (r.platform === 'tiktok') return r.status === 'waiting' && ahead <= SOON ? 'tt' : '';
  return '';
}
const busy = (r, now) => r.status === 'working' && Date.parse(r.lock_until || 0) > now;
/** Row apne naam karo (status working + lock). Wapas row ki copy (pehli haalat r.prev), ya null */
async function claim(id, rowId, now) {
  let got = null;
  await db.update(KEY(id), (p) => {
    const r = p?.rows?.find((x) => x.id === rowId);
    if (!r || busy(r, now)) return;
    const prev = r.status === 'working' ? r.prev || 'waiting' : r.status; // atki hui "working" (function beech mein band)
    if (!actionOf({ ...r, status: prev }, now)) return;
    Object.assign(r, { prev, status: 'working', lock_until: new Date(now + LOCK).toISOString() });
    got = JSON.parse(JSON.stringify(r));
  }, null);
  return got;
}
async function settle(id, rowId, patch) {
  await db.update(KEY(id), (p) => {
    const r = p?.rows?.find((x) => x.id === rowId);
    if (!r) return;
    Object.assign(r, patch, { lock_until: '', updated: new Date().toISOString() });
    delete r.prev;
  }, null);
}
const fileOf = (v, r) => (r.piece === 'long' ? v?.render?.final_url : v?.render?.shorts?.[r.index]?.url) || '';

async function fbPost(r, { auth, url, file, title, text, now }) {
  const page = auth.meta?.page;
  if (!page?.token) throw new Error('Facebook connect nahi — Settings → Publishing mein "Connect Facebook & Instagram".');
  const at = Date.parse(r.at);
  const ahead = at - now;
  const when = Math.floor(at / 1000);
  if (r.piece === 'long') {
    const sched = ahead >= FB_MIN && ahead <= FB_MAX_VIDEO;
    const j = await graph('POST', `${page.id}/videos`, { file_url: url, title, description: text, ...(sched ? { published: false, scheduled_publish_time: when } : { published: true }) }, page.token);
    return { status: sched ? 'scheduled' : 'posted', ext: { video_id: j.id || '' }, link: j.id ? `https://www.facebook.com/watch/?v=${j.id}` : '', note: sched ? 'Facebook khud waqt par post karega' : '' };
  }
  const start = await graph('POST', `${page.id}/video_reels`, { upload_phase: 'start' }, page.token);
  if (!start.video_id || !start.upload_url) throw new Error('Facebook ne Reel ki jagah nahi di — Retry.');
  await rupload(start.upload_url, page.token, await require('./files').readBytes(file));
  const sched = ahead >= FB_MIN && ahead <= FB_MAX_REEL;
  await graph('POST', `${page.id}/video_reels`, { upload_phase: 'finish', video_id: start.video_id, video_state: sched ? 'SCHEDULED' : 'PUBLISHED', ...(sched ? { scheduled_publish_time: when } : {}), description: text }, page.token);
  return { status: sched ? 'scheduled' : 'posted', ext: { video_id: start.video_id }, link: `https://www.facebook.com/reel/${start.video_id}`, note: sched ? 'Facebook khud waqt par post karega' : '' };
}
function igAccount(auth) {
  const ig = auth.meta?.ig;
  const tok = auth.meta?.page?.token;
  if (!ig?.id || !tok) throw new Error('Instagram connect nahi — Instagram ko Professional account bana kar Facebook Page se jorein, phir Settings → Publishing mein dobara "Connect".');
  return { ig, tok };
}
const capSig = (text) => crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
async function igContainer(auth, url, text, now = Date.now()) {
  const { ig, tok } = igAccount(auth);
  const j = await graph('POST', `${ig.id}/media`, { media_type: 'REELS', video_url: url, caption: text, share_to_feed: true }, tok);
  if (!j.id) throw new Error('Instagram ne video nahi li — Retry.');
  return { container: j.id, made: new Date(now).toISOString(), cap: capSig(text) };
}
async function igPrep(r, { auth, url, text, now }) {
  return { status: 'prepared', ext: await igContainer(auth, url, text, now), note: 'Instagram par tayyar — waqt par post hogi' };
}
/** Container tayyar hone ka intezar (until tak, zyada se zyada 12 × 5 s): 'FINISHED' | 'EXPIRED' | 'IN_PROGRESS'; ERROR par ghalti */
async function igReady(c, tok, until) {
  for (let i = 0; ; i++) {
    const st = await graph('GET', c, { fields: 'status_code,status' }, tok);
    const code = String(st.status_code || '');
    if (code === 'FINISHED' || code === 'PUBLISHED') return 'FINISHED';
    if (code === 'EXPIRED') return 'EXPIRED';
    if (code === 'ERROR') throw new Error(`Instagram ne video nahi li: ${String(st.status || 'ERROR').slice(0, 160)}`);
    if (i >= 11 || Date.now() + 6e3 > until) return 'IN_PROGRESS';
    await wait.sleep(5e3);
  }
}
async function igPublish(r, { auth, url, text, now, until }) {
  const { ig, tok } = igAccount(auth);
  let ext = r.ext || {};
  // container purana, ya caption badal gaya (maslan baad mein YouTube link save hua): naya container
  let st = ext.container && now - Date.parse(ext.made || 0) <= STALE && (!ext.cap || ext.cap === capSig(text)) ? await igReady(ext.container, tok, until) : 'EXPIRED';
  if (st === 'EXPIRED') {
    ext = await igContainer(auth, url, text, now);
    st = await igReady(ext.container, tok, until);
  }
  if (st !== 'FINISHED') return { status: 'prepared', ext, note: 'Instagram abhi video tayyar kar raha hai — agli baari post hogi' };
  if (Date.parse(r.at) - now > SOON) return { status: 'prepared', ext, note: 'Instagram par tayyar — waqt par post hogi' }; // naya container, waqt abhi door
  const pub = await graph('POST', `${ig.id}/media_publish`, { creation_id: ext.container }, tok);
  const link = pub.id ? (await graph('GET', pub.id, { fields: 'permalink' }, tok).catch(() => ({}))).permalink || '' : '';
  return { status: 'posted', ext: { ...ext, media_id: pub.id || '' }, link, note: '' };
}
/** TikTok: 64 MB tak ek hissa; bari file 10 MB ke hisson mein (aakhri hissa baqi sab) */
function ttChunks(size) {
  const MB = 1024 * 1024;
  if (size <= 64 * MB) return { chunk: size, count: 1 };
  const chunk = 10 * MB;
  return { chunk, count: Math.floor(size / chunk) };
}
async function ttSend(r, { file }) {
  const token = await ttFresh();
  const buf = await require('./files').readBytes(file);
  const size = buf.length;
  if (!size) throw new Error('Short ki file khaali hai.');
  const { chunk, count } = ttChunks(size);
  const init = await ttApi('POST', '/v2/post/publish/inbox/video/init/', { source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count } }, token);
  if (!init.upload_url || !init.publish_id) throw new Error('TikTok ne upload ki jagah nahi di — Retry.');
  for (let i = 0; i < count; i++) {
    const s = i * chunk;
    const e = i === count - 1 ? size : s + chunk;
    const res = await net.fetch(init.upload_url, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${s}-${e - 1}/${size}` }, body: buf.subarray(s, e), signal: AbortSignal.timeout(100e3) });
    if (!res.ok) throw new Error(`TikTok upload ruk gaya (HTTP ${res.status}) — Retry.`);
  }
  return { status: 'draft', ext: { publish_id: init.publish_id }, note: 'TikTok app mein draft aa gaya — phone par khol kar "Post" dabayein' };
}

/**
 * Is video ki jo rows abhi karni hain (actionOf) un par kaam. until = is ke baad nayi row shuru nahi (Vercel 120 s).
 * only = sirf yeh row (Retry). Wapas taza plan.
 */
async function work(id, { now = Date.now(), until = now + 80e3, base = '', settings = null, only = '' } = {}) {
  const plan = await getPlan(id);
  if (!plan) return null;
  let ctx = null;
  for (const r0 of plan.rows) {
    if (Date.now() > until) break;
    if (only && r0.id !== only) continue;
    if (busy(r0, now) || !actionOf(r0.status === 'working' ? { ...r0, status: r0.prev || 'waiting' } : r0, now)) continue;
    const r = await claim(id, r0.id, now);
    if (!r) continue;
    try {
      if (!ctx) {
        const S = require('./state');
        ctx = { video: await S.getVideo(id), auth: await getAuth(), settings: settings || (await S.getSettings()) };
      }
      const act = actionOf({ ...r, status: r.prev }, now);
      const { video, auth } = ctx;
      if (!video) throw new Error('Video ab nahi rahi (delete ho gayi).');
      const file = fileOf(video, r);
      if (!file) throw new Error(video.files_deleted_at ? 'File storage se hat chuki (30 din purani).' : 'File nahi mili — video dobara render karein.');
      const url = file.startsWith('/') ? `${base}${file}` : file;
      const { title, text } = textFor(video, ctx.settings, r);
      const res =
        act === 'fb' ? await fbPost(r, { auth, url, file, title, text, now })
          : act === 'ig-prep' ? await igPrep(r, { auth, url, text, now })
            : act === 'ig-publish' ? await igPublish(r, { auth, url, text, now, until: Math.max(until, Date.now() + 20e3) })
              : await ttSend(r, { file });
      await settle(id, r.id, { ...res, error: '' });
    } catch (e) {
      log('social', id, r.id, e.message);
      await settle(id, r.id, { status: 'failed', error: String(e.message || e).slice(0, 300), tries: (r.tries || 0) + 1 });
    }
  }
  return getPlan(id);
}

/**
 * "Post to …" ka click: plan banao. Plan pehle se ho to sirf naye jure accounts ki lines judti hain (TikTok pehle, Facebook
 * baad mein juda: wohi button dobara); kuch naya na ho to 409. Purane plan ki saari lines rad / fail hon to naya plan.
 */
async function create(id, { settings, by = '', now = Date.now() } = {}) {
  const S = require('./state');
  const video = await S.getVideo(id);
  if (!video) throw new UserError('Video nahi mili.', 404);
  const solo = S.isShort(video);
  if (!(solo ? ['ready', 'approved', 'published'] : ['approved', 'published']).includes(video.status)) throw new UserError(solo ? 'Short abhi tayyar nahi.' : 'Pehle video "Approve" karein.', 409);
  const auth = await getAuth();
  if (!connected(auth).length) throw new UserError('Koi account connect nahi — Settings → Publishing mein Facebook, Instagram ya TikTok connect karein.', 428);
  const old = await getPlan(id);
  const rows = planRows(video, settings, auth, now);
  if (!rows.length) throw new UserError('Post karne ko kuch nahi (video ya Shorts ki file nahi mili).', 409);
  if (old?.rows.some((r) => !['cancelled', 'failed'].includes(r.status))) {
    let added = 0;
    await db.update(KEY(id), (p) => {
      const have = new Set(p.rows.map((r) => r.id));
      const add = rows.filter((r) => !have.has(r.id));
      added = add.length;
      p.rows = [...p.rows, ...add].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.piece === 'long' ? -1 : 0) - (b.piece === 'long' ? -1 : 0) || ORDER.indexOf(a.platform) - ORDER.indexOf(b.platform));
    }, null);
    if (!added) throw new UserError('Is video ki posting pehle se lagi hui hai — har line ka haal neeche hai.', 409);
    return getPlan(id);
  }
  const plan = { v: V, at: new Date(now).toISOString(), by, rows };
  await db.set(KEY(id), plan);
  return plan;
}
/** Click se pehle dikhane ke liye: kya kahan kab (bina save) */
const preview = (video, settings, auth, now = Date.now()) => planRows(video, settings, auth, now).map(({ id, platform, piece, index, at }) => ({ id, platform, piece, index, at }));

/** Ek row: cancel | retry | done (TikTok draft post ho gaya) */
async function rowAct(id, rowId, act, { now = Date.now(), base = '', settings = null } = {}) {
  const plan = await getPlan(id);
  const r = plan?.rows.find((x) => x.id === rowId);
  if (!r) throw new UserError('Yeh line nahi mili — page refresh karein.', 404);
  if (act === 'cancel') {
    if (!['waiting', 'prepared', 'scheduled', 'failed'].includes(r.status)) throw new UserError('Yeh line ab roki nahi ja sakti.', 409);
    if (r.status === 'scheduled' && r.ext?.video_id) {
      if (Date.parse(r.at) <= now) throw new UserError('Facebook par yeh post ho chuki — hatani ho to Facebook par khud hatayein.', 409);
      await graph('DELETE', r.ext.video_id, {}, (await getAuth()).meta?.page?.token || '');
    }
    await settle(id, rowId, { status: 'cancelled', note: '', error: '' });
    return getPlan(id);
  }
  if (act === 'retry') {
    if (!['failed', 'cancelled'].includes(r.status)) throw new UserError('Is line ko dobara chalane ki zaroorat nahi.', 409);
    await settle(id, rowId, { status: 'waiting', error: '', note: '', ext: {}, link: '' });
    return (await work(id, { now, base, settings, only: rowId })) || getPlan(id);
  }
  if (act === 'done') {
    if (r.status !== 'draft') throw new UserError('Pehle draft TikTok mein pahunchna chahiye.', 409);
    await settle(id, rowId, { status: 'done', note: '' });
    return getPlan(id);
  }
  throw new UserError('Ghalat hukm.');
}

/* ------------------------------------------------------------ views */
// Har post hui line ke views (2026-12-19). Facebook: video_insights (Reel: blue_reels_play_count, video: total_video_views);
// Instagram: media insights "views"; TikTok: video.list (inbox se aayi video ka id nahi milta — caption ke title se ya
// draft ke baad sab se pehli video se milate hain). Koi ghalti line ko fail nahi karti: views_error.
const SHOWN = new Set(['posted', 'done']);
const isLive = (r, now) => SHOWN.has(r.status) || (r.status === 'scheduled' && Date.parse(r.at) <= now);
const VIEW_DAYS = 30;
const norm = (t) => String(t || '').toLowerCase().replace(/#\S+/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * Facebook views: pehle video_insights (Reel: blue_reels_play_count / fb_reels_total_plays, video: total_video_views), na
 * chale to video ka apna "views" field (2026-12-20: Venona par video_insights ne "(#100) nonexisting field" diya).
 */
async function fbViews(r, tok) {
  const id = r.ext?.video_id;
  if (!id) return null;
  const metrics = r.piece === 'long' ? ['total_video_views'] : ['blue_reels_play_count', 'fb_reels_total_plays'];
  let last = null;
  for (const metric of metrics) {
    try {
      const j = await graph('GET', `${id}/video_insights`, { metric }, tok);
      const v = (j.data || []).find((x) => x.name === metric)?.values?.[0]?.value;
      if (Number.isFinite(Number(v))) return Number(v);
    } catch (e) {
      last = e;
    }
  }
  try {
    const j = await graph('GET', id, { fields: 'views' }, tok);
    if (Number.isFinite(Number(j.views))) return Number(j.views);
  } catch (e) {
    last = last || e;
  }
  if (last) throw last;
  return null;
}
async function igViews(r, tok) {
  const id = r.ext?.media_id;
  if (!id) return null;
  const j = await graph('GET', `${id}/insights`, { metric: 'views' }, tok);
  const x = (j.data || []).find((d) => d.name === 'views');
  const v = x?.total_value?.value ?? x?.values?.[0]?.value;
  return Number.isFinite(Number(v)) ? Number(v) : null;
}
async function ttList(token) {
  const j = await ttApi('POST', '/v2/video/list/?fields=id,title,video_description,view_count,create_time,share_url', { max_count: 20 }, token);
  return Array.isArray(j.videos) ? j.videos : [];
}
/** TikTok ki apni list mein yeh line kaun si video hai */
function ttMatch(r, list, video, settings, used) {
  if (r.ext?.tt_id) return list.find((x) => String(x.id) === String(r.ext.tt_id)) || null;
  const want = norm(textFor(video, settings, r).title).slice(0, 40);
  const from = Date.parse(r.updated || r.at) / 1000 - 3600;
  const free = list.filter((x) => !used.has(String(x.id)) && Number(x.create_time) >= from);
  return free.find((x) => want && norm(`${x.title || ''} ${x.video_description || ''}`).includes(want.slice(0, 25))) || null;
}
/** Ek video ki sab post hui lines ke views. force = abhi (button), warna 3 ghante mein ek dafa. Wapas taza plan. */
async function refreshViews(id, { now = Date.now(), force = false } = {}) {
  const plan = await getPlan(id);
  if (!plan) return null;
  const due = plan.rows.filter((r) => isLive(r, now) && now - Date.parse(r.at) < VIEW_DAYS * 864e5 && (force || now - Date.parse(r.views_at || 0) > 3 * 3600e3));
  if (!due.length) return plan;
  const auth = await getAuth();
  const S = require('./state');
  const video = await S.getVideo(id);
  const settings = await S.getSettings();
  const got = {};
  let tt = null;
  const used = new Set(plan.rows.map((r) => r.ext?.tt_id).filter(Boolean).map(String));
  for (const r of due) {
    try {
      if (r.platform === 'facebook') got[r.id] = { views: await fbViews(r, auth.meta?.page?.token || '') };
      else if (r.platform === 'instagram') got[r.id] = { views: await igViews(r, auth.meta?.page?.token || '') };
      else if (r.platform === 'tiktok') {
        if (!tt) tt = await ttList(await ttFresh(now));
        const m = video ? ttMatch(r, tt, video, settings, used) : null;
        if (m) {
          used.add(String(m.id));
          got[r.id] = { views: Number(m.view_count) || 0, tt_id: String(m.id), link: m.share_url || '' };
        } else got[r.id] = { views: null, error: 'TikTok par yeh video abhi nahi mili' };
      }
    } catch (e) {
      got[r.id] = { views: null, error: String(e.message || e).slice(0, 160) };
    }
  }
  await db.update(KEY(id), (p) => {
    for (const r of p?.rows || []) {
      const g = got[r.id];
      if (!g) continue;
      r.views_at = new Date(now).toISOString();
      if (g.views !== null && g.views !== undefined) r.views = g.views;
      r.views_error = g.error || (g.views === null ? r.views_error || '' : '');
      if (g.tt_id) r.ext = { ...(r.ext || {}), tt_id: g.tt_id };
      if (g.link && !r.link) r.link = g.link;
    }
  }, null);
  return getPlan(id);
}

/* ------------------------------------------------------------ comments */
// Facebook / Instagram ke comments (TikTok aur YouTube nahi: TikTok koi API nahi deta, YouTube ka API abhi nahi). db
// "social-comments:<video>" = { at, list: [{ id, platform, row, name, text, at, replied, reply }] }, naya upar.
const CKEY = (id) => `social-comments:${id}`;
const CMAX = 60;
async function fbComments(r, page) {
  const id = r.ext?.video_id;
  if (!id) return [];
  const j = await graph('GET', `${id}/comments`, { fields: 'id,message,from{id,name},created_time,comments.limit(10){from{id}}', order: 'reverse_chronological', limit: 30 }, page.token);
  return (j.data || []).filter((c) => c.from?.id !== page.id).map((c) => ({ id: String(c.id), platform: 'facebook', row: r.id, name: c.from?.name || 'Facebook user', text: String(c.message || '').slice(0, 1000), at: c.created_time || '', replied: (c.comments?.data || []).some((x) => x.from?.id === page.id) }));
}
async function igComments(r, ig, tok) {
  const id = r.ext?.media_id;
  if (!id) return [];
  const j = await graph('GET', `${id}/comments`, { fields: 'id,text,username,timestamp,replies{username}', limit: 30 }, tok);
  return (j.data || []).filter((c) => c.username !== ig.username).map((c) => ({ id: String(c.id), platform: 'instagram', row: r.id, name: c.username ? `@${c.username}` : 'Instagram user', text: String(c.text || '').slice(0, 1000), at: c.timestamp || '', replied: (c.replies?.data || []).some((x) => x.username === ig.username) }));
}
/** Ek video ke comments taza (force = abhi; warna 3 ghante mein ek dafa). Wapas { at, list, errors } */
async function refreshComments(id, { now = Date.now(), force = false } = {}) {
  const old = (await db.get(CKEY(id))) || { at: '', list: [] };
  if (!force && now - Date.parse(old.at || 0) < 3 * 3600e3) return old;
  const plan = await getPlan(id);
  const auth = await getAuth();
  const page = auth.meta?.page;
  const ig = auth.meta?.ig;
  const rows = (plan?.rows || []).filter((r) => (r.platform === 'facebook' || r.platform === 'instagram') && isLive(r, now));
  const list = [];
  const errors = [];
  for (const r of rows) {
    try {
      if (r.platform === 'facebook' && page?.token) list.push(...(await fbComments(r, page)));
      if (r.platform === 'instagram' && ig?.id && page?.token) list.push(...(await igComments(r, ig, page.token)));
    } catch (e) {
      errors.push(`${NAMES[r.platform]}: ${String(e.message || e).slice(0, 140)}`);
    }
  }
  // pehle se diye jawab yaad rahein (API der se dikhaye to bhi)
  const mine = new Map((old.list || []).filter((c) => c.reply).map((c) => [c.id, c.reply]));
  for (const c of list) if (mine.has(c.id)) Object.assign(c, { replied: true, reply: mine.get(c.id) });
  list.sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  const out = { at: new Date(now).toISOString(), list: list.slice(0, CMAX), errors };
  if (rows.length) await db.set(CKEY(id), out, 60 * 864e5);
  return out;
}
const getComments = async (id) => (await db.get(CKEY(id))) || { at: '', list: [], errors: [] };
/** Comment ka jawab Facebook / Instagram par. Wapas taza comments */
async function replyComment(id, commentId, text) {
  const msg = String(text || '').trim().slice(0, 2000);
  if (!msg) throw new UserError('Jawab khaali hai.');
  const cur = await getComments(id);
  const c = cur.list.find((x) => x.id === String(commentId));
  if (!c) throw new UserError('Yeh comment nahi mila — Refresh karein.', 404);
  const tok = (await getAuth()).meta?.page?.token;
  if (!tok) throw new UserError('Facebook connect nahi — Settings → Publishing.', 428);
  if (c.platform === 'facebook') await graph('POST', `${c.id}/comments`, { message: msg }, tok);
  else await graph('POST', `${c.id}/replies`, { message: msg }, tok);
  await db.update(CKEY(id), (x) => {
    const t = x?.list?.find((y) => y.id === c.id);
    if (t) Object.assign(t, { replied: true, reply: msg });
  }, null);
  return getComments(id);
}
/** AI ka mashwara: comment ka chhota Roman Urdu jawab (Gemini; bhejna malik khud karta hai) */
async function aiReply(id, commentId) {
  const cur = await getComments(id);
  const c = cur.list.find((x) => x.id === String(commentId));
  if (!c) throw new UserError('Yeh comment nahi mila — Refresh karein.', 404);
  if (MOCK) return `JazakAllah Khair ${c.name.replace(/^@/, '')}! Is ka hawala video ki description mein diya gaya hai. Mazeed tafseel ke liye apne qareebi mustanad aalim se zaroor poochein.`;
  const S = require('./state');
  const v = await S.getVideo(id);
  const title = v?.seo?.titles?.[v.seo?.chosen_title || 0] || v?.idea?.title_roman || '';
  // ayat ki line ka text_roman Arabic hai: AI ko sirf aam lines, aur hawale alag (wohi jo deen.js ne jaanche)
  const lines = v?.script?.lines || [];
  const facts = lines.map((l) => l.text_roman).filter(Boolean).join(' ').slice(0, 3000);
  const { llmJson } = require('./llm');
  const r = await llmJson({
    kind: 'reply',
    // Wild IQ: saada English, sirf video ki baat; kaatne / beemar pet ka sawal ho to vet / doctor / emergency ki taraf
    system: 'You write replies for a friendly animal-facts channel (Wild IQ) to viewer comments on Facebook / Instagram. Reply in simple, warm English, 1–2 sentences, max 220 characters. Rules: talk only about what the video says (the video facts below); never invent a new fact, number or link; never encourage touching, feeding or keeping wild animals; for a bite, sting, a sick pet or any health question say kindly to ask a vet or doctor (and in an emergency to call local emergency services); never argue, never insult, no politics or religion. Return JSON: {"reply":"..."}',
    prompt: `Video title: ${title}\nVideo facts: ${facts}\nPlatform: ${NAMES[c.platform]}\nComment by ${c.name}: "${c.text}"`,
    temperature: 0.6,
  });
  const text = String(r?.data?.reply || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!text) throw new UserError('AI ne jawab nahi diya — dobara dabayein.');
  return text;
}
/** "Social" page: har video ke views (platform ke hisaab se) aur sab ke naye comments */
async function overview(now = Date.now()) {
  const keys = await db.keys('social:');
  const plans = keys.length ? await db.getMany(keys) : [];
  const ids = keys.map((k) => k.slice('social:'.length));
  const S = require('./state');
  const [videos, comments] = await Promise.all([Promise.all(ids.map((id) => S.getVideo(id).catch(() => null))), ids.length ? db.getMany(ids.map(CKEY)) : []]);
  const totals = { facebook: 0, instagram: 0, tiktok: 0, total: 0, long: 0, shorts: 0 };
  const rows = [];
  const all = [];
  const uploads = []; // har platform ke apne page ke liye (2026-12-23: Facebook / Instagram / TikTok alag pages): har post ek line
  ids.forEach((id, i) => {
    const p = plans[i];
    if (!p?.rows) return;
    const v = videos[i];
    const t = { facebook: 0, instagram: 0, tiktok: 0 };
    const long = { facebook: 0, total: 0 };
    const shorts = { facebook: 0, instagram: 0, tiktok: 0, total: 0, count: new Set(p.rows.filter((r) => r.piece === 'short').map((r) => r.index)).size };
    for (const r of p.rows) {
      if (typeof r.views !== 'number' || !(r.platform in t)) continue;
      t[r.platform] += r.views;
      const bucket = r.piece === 'long' ? long : shorts;
      bucket[r.platform] = (bucket[r.platform] || 0) + r.views;
      bucket.total += r.views;
    }
    const total = t.facebook + t.instagram + t.tiktok;
    for (const k of Object.keys(t)) totals[k] += t[k];
    totals.total += total;
    totals.long += long.total;
    totals.shorts += shorts.total;
    const title = v?.seo?.titles?.[v.seo?.chosen_title || 0] || v?.idea?.title_roman || id;
    rows.push({ id, title, ...t, total, long, shorts, posted: p.rows.filter((r) => isLive(r, now)).length, at: p.at });
    for (const r of p.rows) {
      if (r.status === 'cancelled') continue;
      const stitle = r.piece === 'short' ? v?.seo?.shorts?.[r.index]?.title || v?.render?.shorts?.[r.index]?.title_roman || title : title;
      uploads.push({ video_id: id, title: String(stitle || '').replace(/\s*#shorts\b/gi, '').trim(), live: isLive(r, now), ...pub(r) });
    }
    for (const c of comments[i]?.list || []) all.push({ ...c, video_id: id, video_title: title });
  });
  rows.sort((a, b) => b.total - a.total || Date.parse(b.at) - Date.parse(a.at));
  all.sort((a, b) => Number(a.replied) - Number(b.replied) || Date.parse(b.at || 0) - Date.parse(a.at || 0));
  uploads.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { totals, videos: rows, uploads: uploads.slice(0, 150), comments: all.slice(0, 80), at: new Date(now).toISOString() };
}
/** "Refresh" ka button: sab videos ke views + comments abhi (until tak) */
async function refreshAll({ now = Date.now(), until = now + 90e3 } = {}) {
  const keys = await db.keys('social:');
  for (const k of keys) {
    if (Date.now() > until) break;
    const id = k.slice('social:'.length);
    await refreshViews(id, { now, force: true }).catch((e) => log('social views', id, e.message));
    await refreshComments(id, { now, force: true }).catch((e) => log('social comments', id, e.message));
  }
  return overview(now);
}

/** Vercel cron: sab plans ki jo rows abhi karni hain. Purane mukammal plans (45 din) hat jate hain. */
async function tick({ now = Date.now(), base = '', until = now + 100e3 } = {}) {
  const keys = await db.keys('social:');
  const worked = [];
  for (const k of keys) {
    if (Date.now() > until) break;
    const p = await db.get(k);
    if (!p?.rows) continue;
    const open = p.rows.some((r) => !FINAL.has(r.status) && r.status !== 'failed');
    if (!open && now - Date.parse(p.at || 0) > 45 * 864e5) {
      await db.del(k);
      continue;
    }
    const vid = k.slice('social:'.length);
    if (p.rows.some((r) => actionOf(r.status === 'working' && !busy(r, now) ? { ...r, status: r.prev || 'waiting' } : r, now))) {
      await work(vid, { now, base, until });
      worked.push(vid);
    }
    if (Date.now() < until - 15e3) await refreshViews(vid, { now }).catch((e) => log('social views', vid, e.message));
    if (Date.now() < until - 15e3) await refreshComments(vid, { now }).catch((e) => log('social comments', vid, e.message));
  }
  return { plans: keys.length, worked };
}
/** Today page: aaj (PKT) ki sab rows, sab videos ki */
async function today(now = Date.now()) {
  const day = pkParts(new Date(now)).date;
  const keys = await db.keys('social:');
  const plans = keys.length ? await db.getMany(keys) : [];
  const out = [];
  plans.forEach((p, i) => {
    for (const r of p?.rows || []) if (pkParts(new Date(r.at)).date === day && r.status !== 'cancelled') out.push({ video_id: keys[i].slice('social:'.length), ...pub(r) });
  });
  return out.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
/** Dashboard ko row: andar ki cheezein (lock) nahi */
const pub = (r) => ({ id: r.id, platform: r.platform, piece: r.piece, index: r.index, at: r.at, status: r.status, note: r.note || '', error: r.error || '', link: r.link || '', ...(r.views !== undefined ? { views: r.views } : {}), views_at: r.views_at || '', views_error: r.views_error || '' });
const pubPlan = (p) => (p ? { at: p.at, by: p.by || '', rows: p.rows.map(pub) } : null);

module.exports = {
  V, NAMES, ORDER, net, wait, KEY, AUTH,
  apps, getAuth, accountsOf, connected, disconnect, baseUrl, callbackUrl, makeState, goodState,
  metaStart, metaFinish, tiktokStart, tiktokFinish, ttFresh,
  slotTimes, planRows, preview, shortCap, textFor, capTags, actionOf, ttChunks,
  getPlan, create, work, rowAct, tick, today, pub, pubPlan, refreshViews, ttMatch,
  CKEY, refreshComments, getComments, replyComment, aiReply, overview, refreshAll,
};
