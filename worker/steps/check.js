'use strict';
/**
 * "Test connections" — robot har service ko asli key se ek chhota sa ping karta hai aur nateeja db "checks" mein likhta hai.
 * Koi video nahi banti, koi awaaz nahi banti (paisa nahi lagta). Dashboard → Settings → System mein dikhta hai.
 * Keys page ka har "Test" button (dashboard ka server, api/index.js) yahi KEY_TESTS chalata hai — ek key ka ek ping.
 *
 * Har nateeja: { ok: true | false | null (key nahi lagi), detail, ms }
 */
const { ENV, MOCK, KEY_ENV, fetchRetry, errText, log } = require('../lib/core');
const { db } = require('../lib/db');
const { storageCheck, STORE } = require('../lib/files');
const YT = require('../lib/youtube');
const Sys = require('../lib/system');
const { getSettings } = require('../lib/state');

const key = (name) => ENV[KEY_ENV[name]] || '';
const get = async (url, headers, what) => {
  const res = await fetchRetry(url, { headers, timeout: 20e3 }, what, 2);
  if (!res.ok) throw new Error(await errText(res));
  return res.json();
};

/* Keys page ke tests (sirf parhne wale sawal: koi tasveer, awaaz ya paisa nahi). null = key lagi nahi */
const KEY_TESTS = {
  gemini: async () => {
    if (!key('gemini')) return null;
    const usable = await require('../lib/llm').geminiCandidates(key('gemini'));
    if (!usable.length) throw new Error('Key theek hai lekin koi flash model nahi mila');
    return `Key OK · model ${usable[0]}${usable.length > 1 ? ` (+${usable.length - 1} backup)` : ''}`;
  },
  eleven: async () => {
    if (!key('eleven')) return null;
    const settings = await getSettings();
    const j = await get('https://api.elevenlabs.io/v1/voices', { 'xi-api-key': key('eleven') }, 'ElevenLabs');
    const voices = j.voices || [];
    const chosen = settings.voice.voice_id;
    if (chosen && !voices.some((v) => v.voice_id === chosen)) throw new Error('Key theek hai lekin chuni hui narrator awaaz is account mein nahi mili. Settings → Voice mein dobara chunein.');
    const usage = await Sys.voiceUsage(true);
    const left = usage?.limit ? ` · ${(usage.limit - usage.used).toLocaleString('en-US')} characters baqi` : '';
    return `Key OK · ${voices.length} voices${chosen ? ' · narrator mil gaya' : ' · narrator abhi chuna nahi'}${left}`;
  },
  // Cloudflare: token zinda hai (tokens/verify) aur is account par Workers AI ki ijazat hai (models ki list) — koi
  // tasveer nahi banti, neurons nahi lagte
  cloudflare: async () => {
    const token = String(ENV.CF_AI_TOKEN || '').trim();
    const account = String(ENV.CF_ACCOUNT_ID || '').trim();
    if (!token && !account) return null;
    if (!token) throw new Error('CF_ACCOUNT_ID lagi hai lekin Workers AI token nahi (dono chahiye)');
    if (!account) throw new Error('Workers AI token laga hai lekin account ID nahi (dono chahiye)');
    const auth = { authorization: `Bearer ${token}` };
    const v = await get('https://api.cloudflare.com/client/v4/user/tokens/verify', auth, 'Cloudflare');
    if (v?.result?.status && v.result.status !== 'active') throw new Error(`Token ${v.result.status} hai (active nahi)`);
    const m = await get(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/models/search?per_page=1`, auth, 'Cloudflare');
    if (m?.success === false) throw new Error('Token theek hai lekin is account par Workers AI ki ijazat nahi');
    return 'Token OK · account mil gaya · Workers AI ki ijazat hai (test mein koi tasveer nahi bani)';
  },
  // Clips (2026-12-19): ek chhoti talash — koi clip utarti nahi, paisa nahi lagta
  pexels: async () => {
    if (!String(ENV.PEXELS_API_KEY || '').trim()) return null;
    const list = await require('../lib/clips').pexels('desert dunes');
    return `Key OK · "desert dunes" par ${list.length} clips mili`;
  },
  pixabay: async () => {
    if (!String(ENV.PIXABAY_API_KEY || '').trim()) return null;
    const list = await require('../lib/clips').pixabay('desert dunes');
    return `Key OK · "desert dunes" par ${list.length} clips mili`;
  },
  // fal.ai: sirf qeemat ka sawal (pricing API) — koi clip nahi banti, paisa nahi lagta
  fal: async () => {
    if (!String(ENV.FAL_KEY || '').trim()) return null;
    const C = require('../lib/clips');
    const s = (await getSettings()).clips || {};
    const m = C.FAL_MODELS[s.ai_model] || C.FAL_MODELS.hailuo;
    const price = await C.falTest(s.ai_model);
    const cap = Number(s.ai_month_usd) || 0;
    return `Key OK · ${m.name} ${price} · ${cap > 0 ? `AI clips ON (mahana hadd $${cap})` : 'AI clips abhi OFF: Settings → Video mein mahana hadd ($) lagayein'}`;
  },
  // Meta / TikTok app (social posting): sirf app ka apna token maanga jata hai — koi post nahi, paisa nahi
  meta: async () => {
    const id = String(ENV.META_APP_ID || '').trim();
    const secret = String(ENV.META_APP_SECRET || '').trim();
    if (!id && !secret) return null;
    if (!id || !secret) throw new Error('META_APP_ID aur META_APP_SECRET dono chahiye');
    const u = new URL('https://graph.facebook.com/oauth/access_token');
    for (const [k, v] of Object.entries({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })) u.searchParams.set(k, v);
    const j = await get(u.toString(), {}, 'Meta');
    if (!j?.access_token) throw new Error('Meta ne app ka token nahi diya — App ID / secret dobara dekhein');
    const acc = require('../lib/social').accountsOf(await require('../lib/social').getAuth());
    return `App OK${ENV.META_CONFIG_ID ? '' : ' · configuration ID nahi lagi (Facebook Login for Business ho to chahiye)'} · Facebook ${acc.facebook.connected ? 'connected' : 'not connected'}, Instagram ${acc.instagram.connected ? 'connected' : 'not connected'}`;
  },
  tiktok: async () => {
    const ck = String(ENV.TIKTOK_CLIENT_KEY || '').trim();
    const cs = String(ENV.TIKTOK_CLIENT_SECRET || '').trim();
    if (!ck && !cs) return null;
    if (!ck || !cs) throw new Error('TIKTOK_CLIENT_KEY aur TIKTOK_CLIENT_SECRET dono chahiye');
    const res = await fetchRetry('https://open.tiktokapis.com/v2/oauth/token/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_key: ck, client_secret: cs, grant_type: 'client_credentials' }), timeout: 20e3 }, 'TikTok', 1);
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j?.access_token) throw new Error(`TikTok ne app ka token nahi diya (${String(j?.error_description || j?.error || res.status).slice(0, 120)})`);
    const acc = require('../lib/social').accountsOf(await require('../lib/social').getAuth());
    return `App OK · TikTok ${acc.tiktok.connected ? 'connected' : 'not connected'}`;
  },
  // Telegram: bot zinda hai (getMe) aur chat id par ek chhota test message jata hai — phone par aaye to sab theek
  telegram: async () => {
    const token = String(ENV.TELEGRAM_BOT_TOKEN || '').trim();
    const chat = String(ENV.TELEGRAM_CHAT_ID || '').trim();
    if (!token && !chat) return null;
    if (!token) throw new Error('Chat ID lagi hai lekin bot token nahi (dono chahiye)');
    const me = await get(`https://api.telegram.org/bot${token}/getMe`, {}, 'Telegram');
    const bot = me?.result?.username ? `@${me.result.username}` : 'bot';
    if (!chat) throw new Error(`Bot ${bot} theek hai lekin chat ID nahi lagi (dono chahiye)`);
    const res = await fetchRetry(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: 'Test: dashboard se Telegram juri hai ✅' }), timeout: 20e3 }, 'Telegram', 1);
    if (!res.ok) throw new Error(`Bot ${bot} theek hai lekin is chat ID par message nahi gaya — pehle bot ko Telegram mein /start bhejein (${(await errText(res)).slice(0, 80)})`);
    return `Bot ${bot} OK · test message phone par bheja gaya`;
  },
  youtube: async () => {
    if (!YT.connected()) return null;
    const ch = await YT.myChannel();
    if (!ch) throw new Error('Token theek hai lekin channel nahi mila');
    return `Channel: ${ch.title}`;
  },
};

/** Keys page ka ek test: { ok, detail, ms } (MOCK mein bina network) */
async function testKey(name) {
  const fn = KEY_TESTS[name];
  if (!fn) return { ok: false, detail: 'Is key ka test nahi', ms: 0 };
  const t0 = Date.now();
  try {
    const detail = MOCK ? 'Test mode (mock)' : await fn();
    return detail === null ? { ok: null, detail: 'Key lagi nahi', ms: 0 } : { ok: true, detail, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, detail: String(e.message || e).slice(0, 240), ms: Date.now() - t0 };
  }
}

const TESTS = {
  db: async () => {
    const stamp = new Date().toISOString();
    await db.set('ping', stamp, 120);
    if ((await db.get('ping')) !== stamp) throw new Error('likha hua wapas nahi mila');
    return 'Read + write OK';
  },
  storage: async () => {
    // likh kar wapas parhta hai: band store (Vercel Blob, 2026-12-14) likhne ya parhne mein se kisi ek par pakra jata hai
    const s = await storageCheck();
    if (!s.ok) throw new Error(s.why);
    return STORE === 'github' ? 'GitHub Releases: write + read OK' : STORE === 'blob' ? 'Vercel Blob: write + read OK' : 'Local files (test mode)';
  },
  gemini: KEY_TESTS.gemini,
  eleven: KEY_TESTS.eleven,
  // Wikimedia Commons (koi key nahi): ek talash, sirf jaiz licence wali clips ginti mein — koi clip utarti nahi, kharch nahi
  commons: async () => {
    const C = require('../lib/clips');
    const list = await C.wikimedia('electric eel').catch((e) => Object.assign([], { stats: { note: e.message } }));
    const lion = await C.wikimedia('lion').catch(() => []);
    // talash ke baghair wala rasta (Wikidata → category), jo talash "busy" ho to chalta hai
    const cat = await C.wmByCategory('electric eel swimming').catch((e) => Object.assign([], { from: `ghalti: ${e.message}` }));
    const st = list.stats || {};
    return `OK · "electric eel" par ${st.pages || 0} videos mili, ${list.length} jaiz (licence: ${Object.entries(st.lics || {}).map(([k, n]) => `${k} ${n}`).join(', ') || '—'})${st.note ? ` · ${st.note}` : ''} · lion: ${lion.stats?.pages || 0} videos, ${lion.length} jaiz (${Object.entries(lion.stats?.lics || {}).map(([k, n]) => `${k} ${n}`).join(', ')}) · rad files: ${(st.small || []).join(" ")} · category rasta: ${cat.from || '—'}, ${cat.length} jaiz (rad: ${(cat.small || []).join(" ")})`;
  },
  // Robot ka test asli tasveer banata hai (≈7 neurons, rozana 10,000 muft) — token, account id aur model teeno ka saboot
  cfimage: async () => {
    if (!key('cfimage')) return null;
    if (!String(ENV.CF_ACCOUNT_ID || '').trim()) throw new Error('CF_AI_TOKEN lagi hai lekin CF_ACCOUNT_ID nahi lagi (dono chahiye)');
    const t = await require('../lib/aiimage').cfTest();
    return `Key OK · ${t.model} se test tasveer ban gayi (${t.kb} KB) · tasveerein Cloudflare se banengi (muft)`;
  },
  youtube: KEY_TESTS.youtube,
};

async function checkAll() {
  const results = {};
  for (const [name, fn] of Object.entries(TESTS)) {
    const t0 = Date.now();
    try {
      const detail = MOCK ? 'Test mode (mock)' : await fn();
      results[name] = detail === null ? { ok: null, detail: 'Key lagi nahi', ms: 0 } : { ok: true, detail, ms: Date.now() - t0 };
    } catch (e) {
      results[name] = { ok: false, detail: String(e.message || e).slice(0, 240), ms: Date.now() - t0 };
    }
    log(`check ${name}: ${results[name].ok === null ? 'skip' : results[name].ok ? 'OK' : 'FAIL'} — ${results[name].detail}`);
  }
  await Sys.saveChecks(results);
  const failed = Object.entries(results).filter(([, r]) => r.ok === false).map(([n]) => n);
  return { results, failed };
}

module.exports = { checkAll, testKey, KEY_TESTS };
