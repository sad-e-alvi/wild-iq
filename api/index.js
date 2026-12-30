'use strict';
/**
 * api/index.js — dashboard ka backend (Vercel function). Bhari kaam yahan NAHI hota; woh robot (GitHub Actions) karta hai.
 * Yeh sirf: login, db parhna/likhna, settings, awaaz preview, logo upload, aur robot ko "chalao" ka hukm (workflow_dispatch).
 *
 * Vercel env (sirf bunyadi, ek dafa): APP_PASSWORD, AUTH_SECRET, KEYS_SECRET, GH_TOKEN, GH_REPO, CRON_SECRET, aur
 *             Upstash integration ka joda KV_REST_API_URL + KV_REST_API_TOKEN. Service ki keys (Gemini, ElevenLabs,
 *             Cloudflare, Telegram, YouTube) Settings → Keys page se database mein tale mein (worker/lib/keys.js);
 *             server unhein sirf apne andar kholta hai (awaaz ka preview, Test button) — browser ko kabhi nahi jati.
 */
const crypto = require('crypto');
const path = require('path');
const { ENV, MOCK, ON_VERCEL, UserError, hasKey, todayPK, addDays, weekdayOf, fmtDate, pkParts, log } = require('../worker/lib/core');
const { db, USE_REDIS, COST: DB_COST } = require('../worker/lib/db');
const FILES = require('../worker/lib/files');
const { putFile, delFiles, listFiles, pathOf, mimeOf, STORE } = FILES;
const GHS = require('../worker/lib/ghstore');
const S = require('../worker/lib/state');
const Sys = require('../worker/lib/system');
const G = require('../worker/lib/guards'); // chhoti rok: awaaz ka hisaab, ek waqt mein ek kaam, Stop
const { CATEGORIES } = require('../worker/lib/categories');
const { ensureNarratorVoices, tts, TTS_MODELS, estVoiceUsd } = require('../worker/lib/voice');
const GH = require('../worker/lib/github');
const YT = require('../worker/lib/youtube');
const notifyMod = require('../worker/lib/notify');
const Social = require('../worker/lib/social');
const YTM = require('../worker/lib/ytmodule'); // YouTube page: overview / setup / history (2026-12-22) // Facebook / Instagram / TikTok par ek click (Deep Explorer se, 2026-12-19)
const Keys = require('../worker/lib/keys');
const Shop = require('../worker/lib/shop'); // "Buy it here" links library (Settings → Shop links)

/* ------------------------------------------------------------------ auth */
const COOKIE = 'dx';
const REQ = new (require('async_hooks').AsyncLocalStorage)(); // is request ka login wala naam (runWorker ke job par)
const secret = () => crypto.createHash('sha256').update(`dx|${ENV.APP_PASSWORD || ''}|${ENV.AUTH_SECRET || ''}`).digest();
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
// Login mein username (2026-12-18, malik: "login mai user name bhi ho … koi same pas sy login kry ga users name apna de kr
// … audit log mai history track ho jyegi"). Password sab ka ek (APP_PASSWORD); har shakhs apna naam deta hai. Vercel env
// APP_USERS (comma se naam) ho to sirf woh naam chalte hain. Token: exp.naam(base64url).sig — purana token (naam ke baghair)
// ab nahi chalta, taake har kaam kisi naam ke saath likha jaye.
const USER_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,31}$/u;
const cleanUser = (u) => String(u || '').replace(/\s+/g, ' ').trim();
const allowedUsers = () => String(ENV.APP_USERS || '').split(',').map((x) => cleanUser(x).toLowerCase()).filter(Boolean);
const makeToken = (user) => {
  const exp = String(Date.now() + 30 * 864e5);
  const u = Buffer.from(cleanUser(user), 'utf8').toString('base64url');
  return `${exp}.${u}.${sign(`${exp}.${u}`)}`;
};
/** Token theek ho to us ka naam, warna null */
const tokenUser = (t) => {
  const [exp, u, sig] = String(t || '').split('.');
  if (!exp || !u || !sig || Number(exp) < Date.now()) return null;
  const good = sign(`${exp}.${u}`);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const name = Buffer.from(u, 'base64url').toString('utf8');
  return USER_RE.test(name) ? name : null;
};
const validToken = (t) => tokenUser(t) !== null;
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => p.trim()).filter(Boolean).map((p) => [p.slice(0, p.indexOf('=')).trim(), decodeURIComponent(p.slice(p.indexOf('=') + 1))]));
const passwordNeeded = () => ON_VERCEL || Boolean(ENV.APP_PASSWORD);
const loggedIn = (req) => !passwordNeeded() || (Boolean(ENV.APP_PASSWORD) && validToken(cookies(req)[COOKIE]));
/** Kis ne login kiya (laptop par bina password: "local") */
const userOf = (req) => (passwordNeeded() ? tokenUser(cookies(req)[COOKIE]) || '' : 'local');
/* ---- Audit log (db key "audit", naya sab se upar, AUDIT_KEEP tak): kis ne kab kya kiya */
const AUDIT_KEEP = 300;
const OWN_MIN = 800; // "Paste your script": harf (8 minute ≈ 6,000 harf; chhoti par robot KHABARDAR deta hai)
const OWN_MAX = 30000; // ≈ 35 minute ki narration
async function audit(entry) {
  const row = { at: new Date().toISOString(), user: '', action: '', detail: '', ...entry };
  row.detail = String(row.detail || '').slice(0, 160);
  await db.update('audit', (list) => [row, ...(Array.isArray(list) ? list : [])].slice(0, AUDIT_KEEP), []).catch((e) => log('audit', e.message));
}
/** Badalne wale hukm ka saaf naam (path + body ki zaroori baat) */
function auditLabel(m, p, body) {
  const b = body && typeof body === 'object' ? body : {};
  // Keys page: sirf key ka naam (value kabhi nahi — body mein value hoti hai, is liye body yahan parhi hi nahi jati)
  const km = /^keys\/([A-Z0-9_]+)(?:\/(test))?$/.exec(p);
  if (km) return { action: km[2] ? 'key tested' : m === 'DELETE' ? 'key deleted' : 'key saved', detail: km[1] };
  const vid = /^videos\/([\w-]+)(?:\/(.+))?$/.exec(p);
  if (vid) {
    const what = vid[2] || (m === 'DELETE' ? 'delete' : 'edit');
    const extra = [b.from && `from ${b.from}`, b.line && `line ${b.line}`, b.title_index !== undefined && `title ${b.title_index}`, b.thumb_index !== undefined && `thumbnail ${b.thumb_index}`, b.act && `${b.act} ${b.row || ''}`.trim()].filter(Boolean).join(', ');
    return { action: what.replace(/\//g, ' '), detail: `${vid[1]}${extra ? ` (${extra})` : ''}` };
  }
  if (p === 'run') return { action: `run ${b.action || ''}`.trim(), detail: [b.video, b.topic, b.idea_id].filter(Boolean).join(' · ') };
  if (p === 'settings') return { action: 'settings', detail: Object.keys(b).join(', ') };
  if (p === 'shop' || p.startsWith('shop/')) return { action: m === 'DELETE' ? 'shop link deleted' : 'shop link saved', detail: String(b.name || '').slice(0, 80) };
  return { action: `${m.toLowerCase()} ${p}`, detail: '' };
}
const setCookie = (req, res, value, maxAge) => {
  const secure = ON_VERCEL || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('set-cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
};

/* ------------------------------------------------------------------ http */
function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  // aakhri hifazat: kisi jawab mein (ghalti ka jumla bhi) koi key ki value ho to •••• (keys.scrub)
  res.end(Keys.scrub(JSON.stringify(data)));
}
function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) {
        reject(new UserError('File bohat bari hai (max 4 MB).', 413));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readBody(req) {
  const got = await readBodyRaw(req);
  req._dxBody = got; // audit log ke liye (kaunsa video, kaunsa qadam)
  return got;
}
async function readBodyRaw(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body.length ? JSON.parse(req.body.toString('utf8')) : {};
    if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};
    return req.body;
  }
  const b = await readRaw(req, 2e6);
  if (!b.length) return {};
  try {
    return JSON.parse(b.toString('utf8'));
  } catch {
    throw new UserError('Ghalat JSON');
  }
}

/* --------------------------------------------------------------- robot */
/**
 * Robot chalao: Vercel par GitHub workflow; laptop (MOCK) par seedha worker process.
 * Har hukm ka ek job banta hai (queued) taake dashboard ka Activity bataye: qataar mein / chal raha / ho gaya / ruk gaya.
 */
async function runWorker(inputs, { detail = '', by = 'dashboard' } = {}) {
  const job = await Sys.addJob({ action: inputs.action, detail, by, video_id: inputs.video || '', user: REQ.getStore()?.user || '' });
  const withJob = { ...inputs, job: job.id };
  try {
    if (MOCK && !ON_VERCEL) {
      const { spawn } = require('child_process');
      const args = [path.join(__dirname, '..', 'worker', 'run.js')];
      for (const [k, v] of Object.entries(withJob)) if (v) args.push(`--${k}`, String(v));
      const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', env: { ...process.env, MOCK: '1' }, windowsHide: true });
      child.unref();
      return { ok: true, local: true, job: job.id };
    }
    await GH.dispatch(withJob);
    return { ok: true, job: job.id };
  } catch (e) {
    await Sys.finishJob(job.id, { ok: false, error: e.message }).catch(() => {});
    throw e;
  }
}

/** Approve ke saath social posting ka plan (cron waqt par post karta hai). Kabhi throw nahi karta. */
async function autoSocial(id, settings, by) {
  try {
    if (settings?.social?.auto === false) return;
    const auth = await Social.getAuth();
    if (!Social.connected(auth).length || (await Social.getPlan(id))?.rows?.length) return;
    await Social.create(id, { settings, by });
    log(`social: ${id} — Approve ke saath ${Social.connected(auth).join(', ')} par posting lagi`);
  } catch (e) {
    log(`social: ${id} — khud posting nahi lagi (${String(e.message || e).slice(0, 160)})`);
  }
}

/**
 * Netlify par aik jawab sirf 10 second (2026-12-21). Yeh kaam is se lambe ho sakte hain (Facebook / Instagram / TikTok par
 * video bhejna, sab ke views, GitHub se bohat si files hatana), is liye wahan yeh GitHub par chalte hain: hukm db mein
 * ("quick:<nonce>", 1 din), robot (worker/run.js action "quick") yahi handler wahan chalata hai, bina had. Dashboard ko
 * foran { queued: true } milta hai. Vercel / laptop par sab pehle jaisa seedha.
 * (Hukm robot ke inputs mein "video" ke taur par nahi jata: warna robot ka apna kaam hi refuseIfBusy ko "busy" dikhata.)
 */
const SLOW_ON_HOST = [
  { m: 'POST', re: /^social\/refresh$/, what: 'Social: views + comments' },
  { m: 'POST', re: /^storage\/delete$/, what: 'Storage: files hatana' },
  { m: 'DELETE', re: /^videos\/[\w-]+$/, what: 'Video delete' },
  { m: 'POST', re: /^videos\/[\w-]+\/social$/, what: 'Social par post' },
  { m: 'POST', re: /^videos\/[\w-]+\/social-row$/, what: 'Social: line dobara', when: (b) => b.act === 'retry' },
];
const QUEUED_MSG = 'GitHub par chal raha hai — 1–2 minute mein ho jayega (Activity mein dikhega).';
async function slowOnHost(req, m, p, q) {
  if (!ENV.HOSTED_ON) return null;
  const hit = SLOW_ON_HOST.find((x) => x.m === m && x.re.test(p));
  if (!hit) return null;
  const body = m === 'POST' ? await readBody(req) : {};
  if (m === 'POST') req.body = body; // aage seedha chale to readBody dobara stream na parhe
  if (hit.when && !hit.when(body)) return null;
  // Video delete (malik 2026-12-22: "delete video library mai nazar bhi na aye"): pehle wohi jaanch jo robot karega (robot
  // is par kaam kar raha ho to Stop), phir video FORAN fehrist ("index") se bahar — Library / Today / Calendar mein nahi
  // dikhti. Record aur files robot GitHub par hatata hai; woh na hata sake to files Storage page par rehti hain.
  const del = m === 'DELETE' && /^videos\/([\w-]+)$/.exec(p);
  if (del) {
    const video = await S.getVideo(del[1]);
    if (!video) throw new UserError('Video nahi mili.', 404);
    await refuseIfBusy(video);
    await db.update('index', (ix) => (Array.isArray(ix) ? ix : []).filter((x) => x !== del[1]), []);
  }
  const nonce = crypto.randomBytes(8).toString('hex');
  await db.set(`quick:${nonce}`, { m, p, q: q.toString(), body }, 86400);
  const r = await runWorker({ action: 'quick', line: nonce }, { detail: hit.what });
  const out = { ok: true, queued: true, job: r.job, message: QUEUED_MSG };
  return p === 'social/refresh' ? { ...(await Social.overview()), ...out } : out;
}

/**
 * Bina login: sirf utna jitna login screen ko chahiye (keys ki haalat bahar nahi jati). channel: naam, tagline, logo —
 * login screen bhi naam settings.channel se leti hai (HTML mein naam likha nahi). db na mile to default naam.
 */
async function status(req) {
  const ch = await S.getSettings().then((s) => s.channel).catch(() => S.DEFAULT_SETTINGS.channel);
  return { logged_in: loggedIn(req), password_needed: passwordNeeded(), password_set: Boolean(ENV.APP_PASSWORD), mock: MOCK, channel: { name: ch.name || '', tagline: ch.tagline || '', logo_url: ch.logo_url || '' } };
}

/**
 * Connections ki haalat. Har key do jagah dekhi jati hai: "dash" (Vercel — yeh function) aur "robot" (GitHub Actions).
 * Dono ab ek hi jagah se keys lete hain (Settings → Keys, worker/lib/keys.js); robot har run mein khud likhta hai ke usko
 * kaunsi keys mili (db "worker"), taake ghalat KEYS_SECRET (ek taraf alag) yahan nazar aaye.
 * Sirf is channel ki keys dikhti hain (Pexels / Pixabay / Claude / paid Google tasveer ab is channel mein nahi).
 */
const SHOWN_KEYS = ['gemini', 'eleven', 'cfimage', 'telegram', 'ytoauth', 'github'];
async function systemInfo() {
  const [worker, checks, files] = await Promise.all([Sys.getHealth(), Sys.getChecks(), STORE === 'github' ? GHS.canRead() : { ok: true }]);
  const keys = {};
  for (const k of SHOWN_KEYS) keys[k] = { dash: hasKey(k), robot: worker ? Boolean(worker.keys?.[k]) : null };
  keys.cfimage.dash = MOCK || Boolean(ENV.CF_AI_TOKEN && ENV.CF_ACCOUNT_ID);
  keys.telegram.dash = MOCK || Boolean(ENV.TELEGRAM_BOT_TOKEN && ENV.TELEGRAM_CHAT_ID);
  keys.ytoauth = { dash: YT.connected(), robot: worker ? Boolean(worker.keys?.ytoauth) : null };
  return {
    mock: MOCK,
    keys,
    // taala: dashboard ka KEYS_SECRET (ok / missing / short) aur robot ne aakhri run mein kya paya (kitni keys khulin)
    keystore: { secret: Keys.secretState(), robot: worker?.keystore || null },
    // aiclips / clips (2026-12-19): is mahine AI clips ka kharch aur robot ke paas clips ki keys (Settings → Video)
    worker: worker ? { at: worker.at, ffmpeg: worker.ffmpeg, node: worker.node, run_url: worker.run_url || '', aiclips: worker.aiclips || null, clips: { stock: Boolean(worker.keys?.pexels || worker.keys?.pixabay), fal: Boolean(worker.keys?.fal) } } : null,
    checks: checks || null,
    storage: STORE,
    files_open: files.ok, // false = dashboard ka GitHub token files nahi khol sakta (Contents ki ijazat nahi): videos nahi chalti
    db: USE_REDIS ? 'redis' : 'local',
    db_budget: DB_COST, // Upstash Free ki mahana hadd aur ek /api/state, video, roz ke run ke commands (Settings → System ka andaza)
    github: GH.ready(),
    telegram: notifyMod.on() || Boolean(worker?.keys?.telegram),
    yt_login: await YTM.loginNote(Keys.savedAtOf('YT_REFRESH_TOKEN')).catch(() => null), // 7 din wala login khatam hone wala hai
    app_url: ENV.APP_URL || '',
    repo: ENV.GH_REPO || '',
  };
}

const titleOf = (v) => v?.seo?.titles?.[v.seo?.chosen_title || 0] || v?.idea?.title_roman || '';
/* ---- Short only (akeli Short: record par kind: 'short', worker/steps/short.js) ---- */
/** YouTube link → video id (watch?v=, youtu.be/, /shorts/) */
const ytId = (url) => {
  const m = /[?&]v=([\w-]{6,})|youtu\.be\/([\w-]{6,})|\/shorts\/([\w-]{6,})/.exec(String(url || ''));
  return m ? m[1] || m[2] || m[3] : '';
};
/**
 * Channel ki ek dafa wali YouTube settings (uploadkit.channelSetup): Settings → Publishing ka card aur guide ke popup ki
 * ek line ("Channel setup: X of 6 done"). Har video ki guide mein bhi wohi qadam hain (hissa "setup"), lekin dashboard
 * unhein wahan nahi dikhata. { steps, done, total }
 */
function channelSetupOf(settings) {
  const steps = require('../worker/lib/uploadkit').channelSetup(settings);
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length };
}
/** Kis haalat mein Shorts "upload hona baqi" ginte hain: lambi video ke Shorts approve ke baad; akeli Short ban'te hi */
const shortsOpen = (v) => (S.isShort(v) ? ['ready', 'approved'] : ['approved', 'published']).includes(v.status);
/**
 * Akeli Short ki woh cheezein jo dashboard ko us ke card aur "copy" buttons ke liye chahiye; lambi video ke liye null.
 * (summary.kind idea ki qisam hai — evergreen | trend | heavy — is liye Short ka nishan is_short hai.)
 */
const shortOf = (v) => {
  if (!S.isShort(v)) return null;
  const s = v.render?.shorts?.[0] || {};
  const y = v.youtube || {};
  const sent = v.script?.voice_chars || 0; // ElevenLabs ko jo gaya: lafz + har line ka lehje wala tag (summary.chars sirf lafz ginta hai)
  return {
    url: s.url || '', duration: s.duration || 0, hook: v.script?.hook || '', words: v.script?.words || 0, voice_chars: sent, voice_usd: estVoiceUsd(sent),
    title: v.seo ? titleOf(v) : '', description: v.seo?.description || '', text: v.seo?.text || '', hashtags: v.seo?.hashtags || [], tags: v.seo?.tags || [], pinned_comment: v.seo?.pinned_comment || '',
    uploaded: v.status === 'published' || Boolean(y.shorts?.[0]?.video_id || y.shorts?.[0]?.manual_url),
    youtube_url: y.url || y.shorts?.[0]?.url || '',
    file_deleted: Boolean(v.files_deleted_at && v.render && !s.url),
  };
};
/**
 * Awaaz ka hisaab ek record ke liye, dashboard ke liye (wohi cheezein jin se robot rokta hai: guards.scriptChars / voiceReused):
 *   script_chars  is script ki awaaz ke liye jo characters ElevenLabs ko jate hain (lafz + lehje ke tags). 0 = script abhi nahi bani
 *   voice_need    is record ki awaaz banne par meter se itne lagenge — robot "baqi" se ISI ka muqabla karta hai, aur
 *                 inkaar ke jumle ka "<n> chahiyen" yahi hai. Hisaab ek ke badle ek hai (koi hissa / factor nahi):
 *                 guards.voiceNeed — sirf woh lines jo record hongi. Aam taur par script_chars ke barabar; adhoore
 *                 record (pichhli dafa kuch lines ban kar rakhi gayin) par sirf baqi lines, aur pehle wali awaaz poori
 *                 chale (voice_reuse) to 0. "Retry" / "Redo voice" / "Rewrite script" ke confirm mein yahi dikhao.
 *   voice_reuse   true = record ki awaaz maujooda voice setting aur script se milti hai (usi model se bani jo ab chuna
 *                 hua hai): "Retry" / "Redo voice" par robot wahi awaaz rakhta hai, kuch kharch nahi hota
 *   redo_need     "Redo voice" par meter se itne lagenge (guards.voiceNeed redo): voice_need jaisa, sirf jab poori awaaz
 *                 chune hue model ki jagah kisi aur model se bani ho (ElevenLabs ne v4 ki jagah v3 se banayi) to poori
 *                 script — "Retry" woh awaaz rakhta hai (voice_need 0), "Redo voice" chune hue model se dobara banata hai
 */
const voiceOf = (v, settings) => ({ script_chars: G.scriptChars(v.script?.lines), voice_need: G.voiceNeed(v, settings), voice_reuse: G.voiceReused(v, settings, { redo: true }), redo_need: G.voiceNeed(v, settings, { redo: true }) });
/** settings: awaaz ke hisaab ke liye (voiceOf) */
const summary = (v, settings) => v && ({
  is_short: S.isShort(v), idea_id: v.idea?.id || '', short: shortOf(v),
  id: v.id, date: v.date, status: v.status, step: v.step, error: v.error || '', replaced: Boolean(v.replaced), source: v.source,
  title: v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_roman || '', category: v.idea?.category || '', kind: v.idea?.kind || '', segment: v.script?.segment || '',
  thumb: v.seo?.thumbnails?.[v.seo?.chosen_thumb || 0]?.url || v.render?.frames?.[0] || '', duration: v.render?.duration || 0, shorts: (v.render?.shorts || []).length,
  youtube: v.youtube ? { url: v.youtube.url || '', video_id: v.youtube.video_id || '', publish_at: v.youtube.publish_at || '', mode: v.youtube.mode || '' } : null,
  analytics: v.analytics || null, created_at: v.created_at, ready_at: v.ready_at || '', published_at: v.published_at || '', run_url: v.run_url || '',
  steps_done: Object.values(v.steps || {}).filter((s) => s.status === 'done').length, note: v.steps?.[v.step]?.note || '', chars: v.audio?.chars || 0,
  stopped: v.status === 'failed' && Boolean(v.stopped_at), // dashboard ke "Stop" se ruki (badge "Stopped"; Retry wahin se chalata hai)
  voice_done: G.voiceDone(v), // false = "Re-render" / "Redo SEO" nahi chalenge (409): pehle "Retry" se awaaz bane
  // characters kam hone par awaaz se pehle ruki lambi video (guards.budgetStuck): characters aate hi roz ka run ise khud
  // wahin se poora karta hai (dailyPlan 'resume' / 'carry'); "Retry" bhi chalta hai
  waits_for_chars: G.budgetStuck(v),
  needs_clips: v.status === 'failed' && v.need_clips ? { want: v.need_clips.want, left: require('../worker/lib/needclips').leftOf(v) } : null, // kam clips par ruki: malik apni clips de sakta hai
  ...voiceOf(v, settings), // script_chars, voice_need, voice_reuse
  // script ki manzoori (Contract 3): status 'review' = malik ki baari. wait 'neurons' = Cloudflare ki muft tasveerein kal
  review: v.review ? { asked_at: v.review.asked_at || '', approved_at: v.review.approved_at || '', by: v.review.by || '', edits: (v.review.edits || []).length } : null,
  wait: v.wait || '', wait_until: v.wait_until || '',
  script_day: v.date ? addDays(v.date, -1) : '', // script kis din banti hai (upload ke din se ek din pehle)
});

/**
 * "Script waiting for approval" ka poora panel (Today): har line (Urdu + Roman, qisam, ayat / hadith ka hawala), awaaz
 * ke andaze ke characters aur dollar, kab poochha, kitni lines badli gayin. Sirf status 'review' wali video ke liye.
 */
function reviewOf(v, settings) {
  if (!v || v.status !== 'review') return null;
  const chars = G.voiceNeed(v, settings);
  const ref = (l) => {
    if (l.quran?.ref) return { text: `Quran · ${l.quran.surah_name || ''} ${l.quran.ref}${l.quran.translator ? ` · ${l.quran.translator}` : ''}`.replace(/\s+/g, ' ').trim(), url: '' };
    if (l.hadith?.book) return { text: `${l.hadith.book_name || l.hadith.book} ${l.hadith.number || ''}${l.hadith.grade ? ` · ${l.hadith.grade}` : ''}`.trim(), url: l.hadith.url || '' };
    return null;
  };
  return {
    id: v.id, date: v.date, label: fmtDate(v.date), is_short: S.isShort(v), title: titleOf(v), category: v.idea?.category || '',
    asked_at: v.review?.asked_at || '', edits: v.review?.edits || [],
    chars, usd: estVoiceUsd(chars), minutes: Number(v.script?.est_minutes) || 0, own: Boolean(v.own_script?.text), dropped: (v.script?.safety?.dropped || []).map((x) => ({ why: String(x.why || '').slice(0, 160), text: String(x.name || x.text || '').slice(0, 120), by: x.by === 'rule' ? 'rule' : 'ai' })), shop_missing: (v.seo?.shop?.missing || v.script?.products || []).slice(0, 20),
    lines: (v.script?.lines || []).map((l) => ({ id: l.id, section: l.section || '', type: l.visual?.type || '', text_ur: l.text_ur || '', text_roman: l.text_roman || '', ar: String(l.quran?.arabic || ''), fixed: l.fixed === true, ref: ref(l) })),
  };
}

/**
 * Pending Shorts (upload hona baqi): SAB (pehle 6 par kaat di jati thi — akeli Shorts upar hon to lambi video ke Shorts
 * list se chupke se nikal jate the). Tarteeb: akeli Shorts pehle, phir videos ke Shorts (nayi video pehle).
 */
function pendingShorts(videos) {
  const out = [];
  const solo = []; // akeli Shorts: ban'te hi upload ke liye tayyar (approve nahi chahiye) aur list mein sab se upar
  for (const v of videos) {
    if (!shortsOpen(v)) continue;
    (v.render?.shorts || []).forEach((s, i) => {
      const y = v.youtube?.shorts?.[i];
      if (y?.video_id || y?.manual_url) return;
      if (!s.url && v.files_deleted_at) return; // file Storage se hat chuki: ab upload nahi ho sakta
      if (S.isShort(v)) {
        // title aur description seedha record ke apne (malik ne badle hon to wahi); "from" khaali: yeh kisi lambi video ka tukra nahi
        solo.push({ video_id: v.id, index: i, url: s.url, title: titleOf(v), description: v.seo?.description || '', hook: s.hook, duration: s.duration, from: '', standalone: true });
        return;
      }
      out.push({ video_id: v.id, index: i, url: s.url, title: v.seo?.shorts?.[i]?.title || `${s.title_roman} #Shorts`, description: v.seo?.shorts?.[i]?.description || '', hook: s.hook, duration: s.duration, from: v.seo?.titles?.[v.seo?.chosen_title || 0] || v.idea?.title_roman });
    });
  }
  return [...solo, ...out];
}

/** Video ke saath dashboard ko: social (laga hua plan) aur social_preview (click se pehle: kya kahan kab) */
async function socialOf(video, settings, auth = null) {
  const a = auth || (await Social.getAuth());
  const plan = Social.pubPlan(await Social.getPlan(video.id));
  // TikTok ka draft caption ke baghair aata hai (inbox): dashboard par "Copy caption"
  if (plan) for (const r of plan.rows) if (r.platform === 'tiktok') r.caption = Social.textFor(video, settings, r).text;
  return { social: plan, social_preview: Social.preview(video, settings, a), social_comments: plan ? await Social.getComments(video.id) : null };
}

/** GitHub minutes: 10 minute ka cache (har 5-second polling par GitHub se nahi poochhte) */
async function ghMinutes() {
  const hit = await db.get('gh-minutes').catch(() => null);
  if (hit?.at && Date.now() - Date.parse(hit.at) < 10 * 60e3) return hit;
  const m = await GH.minutes().catch(() => null);
  if (!m) return hit || null;
  const out = { ...m, at: new Date().toISOString() };
  await db.set('gh-minutes', out).catch(() => {});
  return out;
}

async function fullState() {
  const date = todayPK();
  const [settings, videos, run, jobs, queue, system, usage, auth, socialToday] = await Promise.all([S.getSettings(), S.listVideos(40), S.getRun(date), Sys.listJobs(25), Sys.getQueue(), systemInfo(), Sys.voiceUsage().catch(() => null), Social.getAuth().catch(() => ({})), Social.today().catch(() => [])]);
  const long = videos.filter((v) => !S.isShort(v)); // akeli Short schedule se bahar hai: "aaj ki video" kabhi Short nahi hoti
  const today = long.find((v) => v.date === date && !v.replaced && v.status !== 'failed') || long.find((v) => v.date === date && !v.replaced) || null;
  let ideas = await db.get(`ideas:${date}`);
  if (!ideas) {
    const keys = (await db.keys('ideas:')).sort().reverse();
    if (keys[0]) ideas = await db.get(keys[0]);
  }
  const p = pkParts();
  // Roz ki video aaj khud kyun nahi banegi, HAR wajah ke saath jo roz ke run ko rokti hai (guards.holdReason): Paused /
  // ek nayi video abhi shuru ho rahi hai / aaj ki video par kaam chal raha hai / aap ki roki hui video ya roz ka run /
  // characters kam ('' = banegi, ya aaj video ka din nahi, ya video pehle se hai). Chalte kaam bhi diye jate hain
  // (pehle nahi diye jate the: tab do wajahein yahan kabhi nahi dikhti thin aur ruka hua din "sab theek" lagta tha).
  // Sirf lambi videos di jati hain: akeli Short na aaj ki video hai na roz ki video ko rokti hai.
  const active = Sys.withLost(jobs).filter((j) => ['queued', 'running'].includes(j.status));
  // ElevenLabs ka meter der se (ghanton tak) chalta hai: pichhle 3 ghante mein bani har awaaz (kisi bhi record ki, Short
  // ki bhi) ke characters (guards.lateChars) — robot inhein "baqi" se ghata kar ginta hai, yahan bhi wahi
  const late = G.lateChars(videos);
  // Rok parhi na ja sake (ghalti): "sab theek" nahi, wohi jumla jo robot us haalat mein deta hai (guards.holdFailed — money review finding 8)
  let hold = '';
  try {
    hold = S.isVideoDay(settings, date) ? G.holdReason({ settings, today, videos: long, jobs: active, usage, run, late }) : '';
  } catch (e) {
    hold = G.holdFailed(e);
  }
  // Awaaz ke characters ka ek hi thikana (guards.costInfo): kitne baqi, ek video par kitne, ek akeli Short par kitne
  const cost = G.costInfo(settings, usage, late);
  // Script ek din pehle: kal upload ka din ho to us ki video (aaj subah ka run us ki script banata hai) — Today dono din dikhata hai
  const tomorrow = addDays(date, 1);
  const next = long.find((v) => v.date === tomorrow && !v.replaced && v.status !== 'failed') || long.find((v) => v.date === tomorrow && !v.replaced) || null;
  // malik ki baari: sab se pehle upload hone wali video jis ki script manzoori ka intezar kar rahi hai (phir akeli Short)
  const waitingReview = long.filter((v) => v.status === 'review' && !v.replaced).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0] || videos.find((v) => S.isShort(v) && v.status === 'review') || null;
  return {
    settings, categories: CATEGORIES,
    today: { date, label: fmtDate(date), weekday: weekdayOf(date), hour: p.hour, video_day: S.isVideoDay(settings, date), video: today ? { ...today, ...(await socialOf(today, settings, auth).catch(() => ({}))) } : null, run, hold, next: { date: tomorrow, label: fmtDate(tomorrow), weekday: weekdayOf(tomorrow), video_day: S.isVideoDay(settings, tomorrow), video: next ? summary(next, settings) : null } },
    review: reviewOf(waitingReview, settings), // "Script waiting for approval" (Today)
    // Facebook / Instagram / TikTok: kaun si app ki keys hain, kaun sa account jura (sirf naam), aaj kya jayega
    social: { apps: Social.apps(), accounts: Social.accountsOf(auth), today: socialToday, callback: { meta: Social.callbackUrl(ENV.APP_URL ? Social.baseUrl() : '', 'meta'), tiktok: Social.callbackUrl(ENV.APP_URL ? Social.baseUrl() : '', 'tiktok') } },
    ideas: ideas || null,
    trending: await require('../worker/lib/trending').latest().catch(() => null), // Ideas → "Trending in the USA"
    videos: videos.map((v) => summary(v, settings)),
    upload_guide: today ? require('../worker/lib/uploadkit').uploadGuide(today, settings) : null, // aaj ki video (today.video) ko YouTube Studio mein upload karne ke qadam
    channel_setup: channelSetupOf(settings), // channel ki ek dafa wali settings (Settings → Publishing), video ke baghair bhi
    plan: S.weekPlan(settings, videos, date, queue),
    shorts_pending: pendingShorts(videos),
    short_cost: { chars: cost.short, usd: cost.short_usd }, // purana naam, wohi number: asal jagah cost.short / cost.short_usd / cost.enough_short hai
    weights: await S.getWeights(),
    segments: await require("../worker/lib/segments").upcoming().catch(() => null), // Today: agle khaas hisse (lambi video + akeli Short)
    jobs: Sys.withLost(jobs).map((j) => ({ ...j, can_stop: canStop(j) })), // can_stop: is kaam par "Stop" ka button dikhao
    queue: queue.map((x) => ({ id: x.id, title: x.title, category: x.category || '', added_at: x.added_at })),
    system,
    usage,
    cost, // awaaz ke characters: kitne baqi, ek video / ek Short par kitne (confirm aur notice ke liye)
    minutes: await ghMinutes().catch(() => null), // GitHub Actions minutes is mahine (robot ka kaam): used / left
    now: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------- storage */
// Dashboard ka Storage page: kitni jagah bhari hai, kis cheez ne li hai, aur purani files hatana.
const STORAGE_LIMIT = STORE === 'github' ? 0 : 1e9; // GitHub: koi hadd nahi (0). Vercel Blob (Hobby): 1 GB
const STORAGE_GROUPS = [
  { key: 'brand', label: 'Logo, intro & outro', note: 'Har video mein lagte hain.', del: false },
  { key: 'samples', label: 'Voice samples', note: 'Settings → Voice mein awaaz sunne ke namoone.', del: false },
  { key: 'brand-old', label: 'Old logo, intro & outro files', note: 'Pehle upload ki hui ya purani files — ab kisi video mein nahi lagtin.', del: true },
  { key: 'tests', label: 'Test files', note: 'Connection aur awaaz ke test ki files.', del: true },
  { key: 'music', label: 'Music copies', note: 'Background music ki apni copy: music ki site band ho to bhi video mein music lagti hai.', del: false },
  { key: 'other', label: 'Other files', note: '', del: false },
];
const groupOf = (p, used) => (p.startsWith('brand/') ? (used.has(p) ? 'brand' : 'brand-old') : p.startsWith('checks/') || p.startsWith('previews/test-') ? 'tests' : p.startsWith('previews/') ? 'samples' : p.startsWith('music/') ? 'music' : 'other');
const sizeOf = (list) => list.reduce((a, f) => a + (f.size || 0), 0);

/** Sab files: videos (id → files) aur baqi groups mein */
async function storageMap() {
  const [files, settings] = await Promise.all([listFiles(), S.getSettings()]);
  const ch = settings.channel || {};
  const used = new Set([ch.logo_url, ch.intro_url, ch.outro_url, ch.short_end_url, ch.short_end_solo_url, ch.music_url].filter(Boolean).map(pathOf));
  const videos = new Map();
  const groups = new Map(STORAGE_GROUPS.map((g) => [g.key, []]));
  for (const f of files) {
    const vm = /^videos\/([\w-]+)\//.exec(f.path);
    if (!vm) groups.get(groupOf(f.path, used)).push(f);
    else if (videos.has(vm[1])) videos.get(vm[1]).push(f);
    else videos.set(vm[1], [f]);
  }
  return { files, videos, groups };
}

async function storageInfo() {
  const [{ files, videos, groups }, records] = await Promise.all([storageMap(), S.listVideos(300)]);
  const rec = new Map(records.map((v) => [v.id, v]));
  const part = (list, re) => sizeOf(list.filter((f) => re.test(f.path)));
  return {
    used: sizeOf(files), limit: STORAGE_LIMIT, files: files.length, kind: STORE,
    videos: [...videos].map(([id, list]) => {
      const v = rec.get(id);
      // jo Shorts abhi upload nahi hue aur jin ki file maujood hai (files hatane se yeh upload nahi ho sakenge)
      const shortsLeft = v && shortsOpen(v) ? (v.render?.shorts || []).filter((s, i) => s.url && !v.youtube?.shorts?.[i]?.video_id && !v.youtube?.shorts?.[i]?.manual_url).length : 0;
      return {
        id, title: v ? titleOf(v) : '', date: v?.date || `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`, status: v?.status || '', record: Boolean(v), replaced: Boolean(v?.replaced), is_short: S.isShort(v),
        shorts_left: shortsLeft, size: sizeOf(list), files: list.length,
        parts: { video: part(list, /\/final\.mp4$/), shorts: part(list, /\/short-\d+\.mp4$/), voice: part(list, /\/audio\//) },
      };
    }).sort((a, b) => b.size - a.size),
    groups: STORAGE_GROUPS.map((g) => ({ key: g.key, label: g.label, note: g.note, del: g.del, size: sizeOf(groups.get(g.key)), files: groups.get(g.key).length })).filter((g) => g.files),
  };
}

/** Ek video ki sab files, ya ek group ki files hatao. Wapas: { files, bytes } */
async function storageDelete(b) {
  const map = await storageMap();
  let list = [];
  if (b.video) {
    const id = String(b.video);
    const { job: busy } = await blocker((j) => j.video_id === id); // mari hui run ka kaam nahi rokta: woh band ho jata hai (aur video ki haalat bhi)
    const video = await S.getVideo(id);
    if (busy || (video && ['queued', 'running'].includes(video.status))) throw new UserError('Robot abhi is video par kaam kar raha hai. Kaam khatam hone ke baad files hatayein.', 409);
    list = map.videos.get(id) || [];
    await delFiles(list.map((f) => f.url));
    await S.forgetFiles(list.map((f) => f.path)); // record rehta hai; hati hui files ke links khaali
  } else {
    const g = STORAGE_GROUPS.find((x) => x.key === b.group && x.del);
    if (!g) throw new UserError('Yeh files nahi hatayi ja saktin.');
    list = map.groups.get(g.key) || [];
    await delFiles(list.map((f) => f.url));
  }
  return { files: list.length, bytes: sizeOf(list) };
}

/**
 * "/gh/<assetId>.<dastakhat>/<rasta>" → GitHub ka 5 minute wala link (302). Login nahi chahiye: dastakhat hi ijazat
 * hai, is liye yeh link video player, naye tab, "Copy video link" aur download sab mein chalta hai. File ka data
 * Vercel se nahi guzarta. ?dl=1 → browser file save kare.
 */
async function fileRedirect(req, res, m, q) {
  const [, id, sig, rest] = m;
  if (!GHS.goodSig(id, sig)) throw new UserError('Link ghalat hai.', 403);
  if (!GHS.ON) throw new UserError('File storage (GitHub) juri nahi.', 503);
  const name = decodeURIComponent(rest.split('/').pop() || 'file');
  // ?name= (dashboard: title se bana naam, 2026-12-20) — sirf saaf harf, file ki apni extension
  const ext = (/\.[a-z0-9]+$/i.exec(name) || [''])[0];
  const want = String(q.get('name') || '').replace(/[^\p{L}\p{N}._ -]+/gu, '').slice(0, 120);
  const dlName = want && want.toLowerCase().endsWith(ext.toLowerCase()) ? want : name;
  const r = await GHS.signedUrl(id, { type: mimeOf(name), download: q.get('dl') === '1' ? dlName : '' });
  if (!r.url) {
    // Saaf wajah: owner ko pata chale ke file gayi, ya dashboard ke token (Vercel: GH_TOKEN) ka masla hai
    const why =
      r.gh === 401
        ? 'GitHub token ghalat hai ya expire ho gaya (Netlify: GH_TOKEN).'
        : r.gh === 403
          ? `Dashboard ke GitHub token ko files kholne ki ijazat nahi. ${GHS.NEED_READ}`
          : r.gh === 404
            ? `Yeh file storage mein nahi mili. Agar koi bhi file nahi khul rahi: ${GHS.NEED_READ}`
            : `File ka link nahi mila (GitHub ${r.gh}). Dobara koshish karein.`;
    throw new UserError(`${why}${r.need ? ` [${r.need}]` : ''}`, r.status);
  }
  res.statusCode = 302;
  res.setHeader('location', r.url);
  // browser 4 minute yahi link istemal kare (link 5 minute chalta hai): har tasveer par dobara function na chale
  res.setHeader('cache-control', 'private, max-age=240');
  res.end();
}

/* ---------------------------------------------------------- rok (guards) */
// Ek waqt mein ek kaam, Pause, Stop. Robot wala hissa worker/lib/guards.js mein hai; yahan dashboard ke hukm roke jate hain.
const VIDEO_JOBS = ['daily', 'make']; // yeh kaam nayi video banate hain (awaaz ke paise lagte hain)
const MAKER_JOBS = [...VIDEO_JOBS, 'short']; // nayi cheez banane wale kaam (video ya akeli Short): ek waqt mein ek hi
const STOPPABLE = ['daily', 'make', 'reshoot', 'short']; // yeh kaam dashboard se roke ja sakte hain ("short" = nayi akeli Short)
const canStop = (j) => STOPPABLE.includes(j.action) && ['queued', 'running', 'lost'].includes(j.status); // "lost" (atka hua) bhi: Stop use band kar deta hai
const BUSY_VIDEO = 'Robot abhi is video par kaam kar raha hai. Kaam khatam hone dein, ya Activity mein "Stop" dabayein.';
const BUSY_SHORT = 'Robot abhi is Short par kaam kar raha hai. Kaam khatam hone dein, ya Activity mein "Stop" dabayein.';
const BUSY_DAILY = 'Robot abhi roz ka kaam kar raha hai (aaj ki video shuru ho sakti hai). Ek do minute baad dobara dabayein.';
const NO_YOUTUBE = 'YouTube abhi juri nahi, is liye views aur stats nahi aa sakte. (Settings → Publishing)';
// "Stop" awaaz ke qadam ke dauran: run nahi kaati jati (stopJob) — robot chalti take poori kar ke mehfooz karta hai aur
// agli take shuru nahi karta (run.js, money review 2026-12-15 finding 3); "Retry" sirf baqi lines record karta hai
const STOP_AFTER_VOICE = 'Rokne ka hukm robot tak pahunch gaya. Robot awaaz bana raha hai: awaaz ka jo hissa abhi ban raha hai woh poora ho kar mehfooz hoga, phir robot ruk jayega — baqi awaaz nahi banegi. Jo awaaz ban chuki woh rakhi rahegi: "Retry" par sirf baqi lines banengi (sirf unhi ke characters).';
const RESHOOT_MAX = 20; // "Replace clip": ek hukm (ek render) mein zyada se zyada itni lines
/**
 * Nayi cheez maangi gayi aur robot pehle hi ek bana raha hai. busyShort: jo ban rahi hai woh Short hai; wantShort: aap ne
 * Short maangi. Chaar jumle: "Robot abhi ek video|Short bana raha hai. Us ke khatam hone ke baad nayi video shuru
 * karein | nayi Short banayein (ya Activity mein "Stop" dabayein)."
 */
const busyMaking = (busyShort, wantShort) => `Robot abhi ek ${busyShort ? 'Short' : 'video'} bana raha hai. Us ke khatam hone ke baad ${wantShort ? 'nayi Short banayein' : 'nayi video shuru karein'} (ya Activity mein "Stop" dabayein).`;

/**
 * "Robot masroof hai" keh kar inkaar se pehle: jo "running" kaam rok raha hai us ki run GitHub par khatam to nahi ho
 * chuki (cancel, 150 minute ki had, ffmpeg install fail — started.js ke baad)? Aisi mari hui run ka kaam "running" hi
 * likha reh jata hai aur 170 minute tak (jab tak woh "lost" na gine) "Create now" aur Delete ko rokta tha. GitHub se EK
 * sawal (6 second ki had: github.runEnded). Jawab saaf "khatam" ho to us run ke kaam aur video abhi band (guards.closeRun
 * — wohi jo robot har run ke shuru mein karta hai), jis video ka hukm robot tak pahuncha hi nahi woh pehle wali haalat
 * mein wapas (guards.restoreUnstarted), aur true. Har doosri surat (chal rahi hai, GitHub ne jawab nahi diya, run ka
 * number nahi) false: inkaar hi hota hai.
 */
async function closeIfDead(job) {
  const runId = job?.status === 'running' ? (/\/runs\/(\d+)/.exec(job.run_url || '') || [])[1] || '' : '';
  if (!runId) return false;
  const r = await Promise.resolve().then(() => GH.runEnded(runId)).catch(() => null);
  if (!r?.ended) return false;
  await G.closeRun(job.run_url, r.conclusion);
  await G.restoreUnstarted();
  log(`safai: mari hui run ${runId} (${r.conclusion || 'band'}) ka kaam band kiya — ab yeh kisi ko nahi rokta`);
  return true;
}

/**
 * Jo chalta / qataar wala kaam is shart par rok raha hai woh lao: { job (null = koi nahi rok raha), closed (kitne mare
 * hue kaam is dauran band hue) }. Atka hua kaam ("lost") nahi rokta. Jis kaam ki run mar chuki use band kar ke agla dekhta hai.
 */
async function blocker(match) {
  let closed = 0;
  for (;;) {
    const job = (await Sys.activeJobs()).find(match) || null;
    if (!job || closed >= 3 || !(await closeIfDead(job))) return { job, closed };
    closed++;
  }
}

/**
 * Is video / Short par robot kaam kar raha ho (chalta ya qataar mein laga kaam) to inkaar. Atka hua kaam ("lost") nahi
 * rokta, aur mari hui run ka kaam bhi nahi (blocker use band kar deta hai). video: record (jumle mein "Short" ya "video"
 * isi se), ya sirf id. Wapas: record — mara hua kaam band hua ho to taza parha hua (us ki haalat badal chuki hoti hai).
 */
async function refuseIfBusy(video) {
  const id = video?.id || video;
  if (!id) return video;
  const { job, closed } = await blocker((j) => j.video_id === id);
  if (job) throw new UserError(S.isShort(video) ? BUSY_SHORT : BUSY_VIDEO, 409);
  return closed && typeof video === 'object' ? (await S.getVideo(id)) || video : video;
}

/**
 * "Re-render", "Replace clip" aur wahi awaaz wala "Redo voice" (guards.onOldVoice) purani awaaz ki files par chalte hain.
 * Un ki pehli file ek chhoti request se dekho, record "queued" karne aur robot chalane se PEHLE: band ho (12-08 / 12-10 /
 * 12-12 ki videos: purana Vercel Blob, 403) to 409 aur wajah, record waisa hi, Actions ka ek minute bhi nahi lagta.
 * Pehle (2026-12-14) yeh rok sirf robot mein thi: video "queued" hoti, 2–4 minute baad bina wajah wapas "ready".
 * Robot wali rok (run.js needVoiceFiles) peeche rehti hai. Pata na chale (network, waqt) to rok nahi.
 * GitHub ka 404 dashboard ke token par "repo nazar nahi aata" bhi hota hai: token files na khol sake (ghstore.canRead)
 * to yahan faisla nahi — robot apne token se dekhta hai.
 */
async function refuseLockedVoice(video) {
  const peek = async (url) => {
    const status = await FILES.peekUrl(url, 8e3);
    if (status === 404 && FILES.isGhUrl(url) && (await GHS.canRead()).ok !== true) return 0;
    return status;
  };
  const { why } = await G.voiceFilesWhy(video, peek);
  if (why) throw new UserError(why, 409);
}

/**
 * Video ka kaam robot ko bhejo ("Retry" / "Replace clip"). Hukm robot tak na pahunche (GitHub ne mana kiya, token
 * purana) to video "queued" na reh jaye: woh pehle wali haalat mein wapas jati hai (guards.keepUndo) aur ghalti dikhti hai.
 */
async function runForVideo(id, inputs, opts) {
  try {
    return await runWorker(inputs, opts);
  } catch (e) {
    await G.markVideoStopped(id).catch((x) => log('undo', x.message));
    throw e;
  }
}

/**
 * POST /api/run se pehle:
 *   nayi video (daily / make) tab nahi jab ek video ban rahi ho, ya aaj ki video par koi kaam chal raha ho — warna do
 *   videos saath banti hain aur dono awaaz ke characters kharch karti hain;
 *   nayi akeli Short (short) aur nayi video bhi ek saath nahi, dono taraf se: Short tab nahi jab daily / make chal raha
 *   ho, aur daily / make tab nahi jab Short ban rahi ho. Wajah (guards.waitForShort mein poori): awaaz ka hisaab har
 *   kaam sirf apne liye hota hai, aur do run ek saath "jobs" / "index" likhein to ek likhai gum ho sakti hai. Short ko
 *   Paused, roki hui video ya "characters kam" wali rok nahi rokti (woh sab roz ki video ki hain), aur aaj ki video par
 *   chalta kaam (Replace clip) bhi nahi — Short aaj ki video ko chherti hi nahi;
 *   "daily" tab nahi jab roz ka run aaj video banayega hi nahi (guards.holdDaily: Paused, aap ki roki hui video, characters kam);
 *   YouTube juri na ho to stats ka run nahi (woh kuch karta hi nahi).
 */
async function guardRun(action) {
  if (MAKER_JOBS.includes(action)) {
    const wantShort = action === 'short';
    // (blocker: jis kaam ki run GitHub par mar chuki woh nahi rokta — use band kar diya jata hai)
    const { job: other } = await blocker((j) => MAKER_JOBS.includes(j.action));
    if (other) {
      if (other.action === 'daily' && !other.video_id) throw new UserError(BUSY_DAILY, 409);
      // jo ban rahi hai woh Short hai? kaam "short", ya kisi Short ka Retry (kaam "make" + us Short ka id)
      const busyShort = other.action === 'short' || S.isShort(other.video_id ? await S.getVideo(other.video_id).catch(() => null) : null);
      throw new UserError(busyMaking(busyShort, wantShort), 409);
    }
    if (VIDEO_JOBS.includes(action)) {
      const today = await S.videoForDate(todayPK());
      if (today && (await blocker((j) => j.video_id === today.id)).job) throw new UserError(G.TODAY_BUSY, 409);
    }
  }
  if (action === 'daily') {
    // roz ka run jis wajah se aaj video nahi banayega (Paused, aap ki roki hui video, characters kam) woh abhi bata do —
    // warna robot chal kar "done" likhta aur video nahi banti. (Baqi ka number: 15 minute tak purana chalta hai.)
    // "Roz ka run aap ne roka tha" yahan nahi ginta (run: null): yeh button aap ka naya hukm hai.
    const settings = await S.getSettings();
    const why = S.isVideoDay(settings, todayPK()) ? await G.holdDaily(settings, todayPK(), { getUsage: () => Sys.voiceUsage(), run: null }).catch((e) => G.holdFailed(e)) : ''; // rok parhi na ja sake: inkaar (fail closed, money review finding 8)
    if (why) throw new UserError(why, 409);
  }
  if (action === 'analytics') {
    const worker = await Sys.getHealth(); // robot ne aakhri dafa kaunsi keys dekhin (null = robot abhi dekha nahi: rok nahi)
    if (worker && !worker.keys?.ytoauth) throw new UserError(NO_YOUTUBE, 409);
  }
}

/**
 * POST /api/jobs/<id>/stop — chalta ya qataar mein laga kaam rok do (daily / make / reshoot / short).
 * Akeli Short par bhi bilkul yahi: nayi Short ka kaam "short" hai, us ka Retry "make" aur Replace clip "reshoot".
 *   1. kaam par "stopped" ka nishan: robot har qadam se pehle dekhta hai, aur qataar wala kaam shuru hi nahi hota;
 *   2. chalti run ko GitHub par foran rokne ki koshish — SIWAYE awaaz ke qadam ke: jo take ElevenLabs bana raha hai us ke
 *      paise lag chuke, run kaat di jaye to woh zaya. Awaaz ke dauran sirf nishan lagta hai: robot chalti take poori kar ke
 *      mehfooz karta hai (har take ke baad record par) aur agli take shuru nahi karta (run.js, voice ka onLine — money
 *      review 2026-12-15, finding 3; pehle poori awaaz banti thi); "Retry" sirf baqi lines record karta hai. (Run awaaz ke
 *      dauran khud hi mar chuki ho — GitHub se ek sawal — to intezar nahi hota: kaam aur video par abhi likha jata hai);
 *   3. robot ab kuch nahi karega (kaam qataar mein tha, GitHub ne run rok di, ya run pehle hi khatam thi) → kaam aur
 *      video par abhi likh do. Warna (awaaz ka qadam, GitHub ne run nahi roki, ya run ka number nahi: laptop) kaam
 *      "running" hi rehta hai ("Stopping…"): robot chalta hua qadam poora kar ke khud rukta hai aur khud likhta hai —
 *      tab tak is video par doosra kaam shuru nahi hota.
 * Jo qadam poore ho chuke woh mehfooz rehte hain; "Retry" wahin se chalata hai.
 * Jawab: stopping (robot abhi ruk raha hai) · cancelled (GitHub ne run WAQAI roki: 202 — 409 / 404, yani run pehle hi
 * khatam thi, cancelled nahi) · restored (video waisi hi hai jaisi thi) · voice_lost (awaaz beech mein kati: aam halaat
 * mein kabhi nahi, kyun ke awaaz ke dauran run roki hi nahi jati) · note (owner ke liye jumla).
 */
async function stopJob(id) {
  const job = (await Sys.listJobs()).find((j) => j.id === id);
  if (!job) throw new UserError('Yeh kaam nahi mila.', 404);
  if (!STOPPABLE.includes(job.action)) throw new UserError('Yeh kaam roka nahi ja sakta: chhota kaam hai, khud khatam ho jata hai.', 400);
  if (!['queued', 'running'].includes(job.status)) throw new UserError('Yeh kaam pehle hi khatam ho chuka hai.', 409);
  const running = job.status === 'running';
  const lost = Sys.withLost([job])[0].status === 'lost'; // robot ne ghanton se jawab nahi diya: ab koi nahi likhega
  const before = job.video_id ? await S.getVideo(job.video_id) : null;
  const runId = (/\/runs\/(\d+)/.exec(job.run_url || '') || [])[1] || '';
  const dailyToday = job.action === 'daily' && pkParts(new Date(job.started_at || job.queued_at)).date === todayPK();
  const atVoice = Boolean(before && before.status === 'running' && before.step === 'voice' && before.steps?.voice?.status === 'running');
  // Awaaz ke qadam mein run nahi kaat'te (atka hua kaam alag: us ka robot ab kuch nahi bana raha). Lekin run khud hi GitHub
  // par khatam ho chuki ho (awaaz ke dauran mar gayi) to robot kabhi nahi likhega aur "Stopping…" ghanton rehta: GitHub
  // se ek sawal — "khatam" ho to aam rasta (kaam aur video par abhi likh do), rokne ko kuch hai hi nahi.
  const ended = running && !lost && atVoice && runId ? Boolean((await Promise.resolve().then(() => GH.runEnded(runId)).catch(() => null))?.ended) : false;
  const inVoice = running && !lost && atVoice && !ended;
  await Sys.askStop(id, inVoice ? Sys.STOPPING_VOICE : Sys.STOPPING);
  // Aaj ka roz ka run aap ne roka: robot aaj khud dobara video shuru nahi karta (roz ka run din mein do dafa chalta hai)
  if (dailyToday) await S.setRun(todayPK(), { stopped: true }).catch((e) => log('stop', e.message));
  const answer = { ok: true, job_id: id, video_id: job.video_id || '' };
  if (inVoice) return { ...answer, stopping: true, cancelled: false, voice_lost: false, restored: false, note: STOP_AFTER_VOICE };
  const cancel = running && runId && !ended ? await GH.cancel(runId) : { ok: false, why: '' };
  const cancelled = Boolean(cancel.ok && !cancel.gone); // GitHub ne run waqai roki. gone (409 / 404) = run pehle hi khatam thi: kuch roka nahi gaya
  const dead = !running || lost || ended || cancel.ok;
  if (!dead) {
    const why = cancel.why ? ` (GitHub ne run foran nahi roki: ${cancel.why})` : '';
    return { ...answer, stopping: true, cancelled: false, voice_lost: false, restored: false, note: `Rokne ka hukm robot tak pahunch gaya. Robot chalta hua qadam poora kar ke ruk jayega${why}.` };
  }
  await Sys.markStopped(id);
  // robot ne video ko abhi chhua hi na ho (kaam qataar mein tha / robot set up ho raha tha) to video waisi hi rehti hai jaisi thi
  const mark = before ? await G.markVideoStopped(before.id).catch((e) => (log('stop', e.message), null)) : null;
  const restored = Boolean(mark?.restored);
  // aaj ke run ka record bhi band (warna woh hamesha "chal raha hai" rehta)
  if (dailyToday) await S.setRun(todayPK(), { finished_at: new Date().toISOString(), ok: false, error: Sys.STOP_JOB }).catch(() => {});
  // Awaaz beech mein kati: us dafa ke takes rakhe nahi gaye. Aam halaat mein yeh ho hi nahi sakta (upar: awaaz ke dauran
  // run roki nahi jati); sirf atka hua kaam jis ki run phir bhi chal rahi thi aur GitHub ne use ab roka.
  const voiceLost = cancelled && atVoice;
  const note = restored
    ? `Kaam rok diya gaya. ${S.isShort(before) ? 'Short' : 'Video'} waisi hi hai jaisi thi.`
    : !running
      ? 'Kaam rok diya gaya. Robot abhi shuru nahi hua tha.'
      : voiceLost
        ? 'Robot rok diya gaya. Awaaz beech mein ruki: is dafa ki awaaz mehfooz nahi hui, "Retry" par dobara banegi.'
        : cancelled
          ? 'Robot rok diya gaya.'
          : 'Kaam band kar diya gaya. Robot is par pehle hi kaam nahi kar raha tha.';
  return { ...answer, stopping: false, cancelled, voice_lost: voiceLost, restored, note };
}

/**
 * Settings → Shop links: the library + what the last videos asked for. "wanted" = products a video used that have no
 * link in the library; "world_wanted" = products that have only a Pakistani link (a viewer abroad cannot buy from it).
 * The products come from the videos' seo.shop (lib/shop.js match), the most asked first, each product once.
 */
async function shopPage() {
  const [links, videos] = await Promise.all([Shop.getLinks(), S.listVideos(40)]);
  const tally = (pick) => {
    const seen = new Map();
    for (const v of videos) for (const name of pick(v) || []) {
      const k = Shop.tokens(name).join(' ');
      if (!k) continue;
      const row = seen.get(k) || { name: String(name).slice(0, 80), videos: 0 };
      row.videos++;
      seen.set(k, row);
    }
    return [...seen.values()].sort((a, b) => b.videos - a.videos).slice(0, 30);
  };
  // judged against the library as it is NOW: a product that got a link since its video was made is no longer wanted,
  // and one that got only a Pakistani link moves to "world_wanted"
  const has = (name, region) => Shop.match([name], region ? links.filter((l) => Shop.regionOfLink(l) === region) : links).used.length > 0;
  const asked = tally((v) => [...(v.seo?.shop?.missing || []), ...(v.seo?.shop?.pk_only || [])]);
  return {
    links,
    stores: Shop.STORES,
    regions: Shop.REGIONS.map((id) => ({ id, label: Shop.REGION_LABEL[id] })),
    categories: CATEGORIES.filter((c) => !c.special).map((c) => ({ id: c.id, label: c.label })),
    max: Shop.MAX_LINKS,
    disclosure: Shop.DISCLOSURE,
    wanted: asked.filter((x) => !has(x.name)),
    world_wanted: asked.filter((x) => has(x.name) && !has(x.name, 'world')),
  };
}

/** Keys page ka poora jawab: har key ka status (value nahi), har group ka aakhri Test, robot ne kya paya */
/**
 * YouTube page ka data (lib/ytmodule.js): aakhri sync (channel, 28 din, traffic, har video), Setup ki haalat, History,
 * aur dashboard ki apni videos teen list mein — approval ka intezar / scheduled / published — har ek ke saath wohi
 * waqt jo dashboard ka schedule deta hai (YTM.slotOf). Koi naya schedule nahi.
 */
async function ytPage() {
  const [settings, videos, ov, hist, keys] = await Promise.all([S.getSettings(), S.listVideos(60), YTM.overview(), YTM.history(), Keys.status().catch(() => ({ keys: [] }))]);
  const has = Object.fromEntries((keys.keys || []).map((k) => [k.name, Boolean(k.set || k.env)]));
  const yv = ov?.videos || {};
  const wentPublic = (v) => Boolean(v.youtube?.publish_at) && Date.parse(v.youtube.publish_at) <= Date.now(); // likha hua waqt guzar gaya
  // sync us waqt se purani ho to us ka "private" purani baat hai: YouTube likhe hue waqt par khud Public karta hai
  const syncOld = (v) => !ov?.synced_at || Date.parse(ov.synced_at) < Date.parse(v.youtube.publish_at);
  const row = (v) => {
    const s = summary(v, settings);
    const id = v.youtube?.video_id || '';
    const st = yv[id] || null;
    return { id: v.id, title: s.title, thumb: s.thumb, is_short: s.is_short, status: v.status, date: v.date, duration: s.duration, segment: s.segment,
      slot: v.youtube?.publish_at || (S.isShort(v) ? '' : YTM.slotOf(v, settings)), yt: id ? { id, url: v.youtube.url, privacy: wentPublic(v) && (!st?.privacy || syncOld(v)) ? 'public' : st?.privacy || '', upload: st?.upload || '', views: st?.views ?? v.analytics?.views ?? 0, likes: st?.likes ?? v.analytics?.likes ?? 0, comments: st?.comments ?? v.analytics?.comments ?? 0, avd: v.analytics?.avd || 0, subs: v.analytics?.subs || 0, live_at: v.youtube.live_at || '', comment: Boolean(v.youtube.comment_id), shorts: (v.youtube.shorts || []).filter((x) => x?.video_id).length } : null,
      rejected: v.yt_review?.rejected_at ? { at: v.yt_review.rejected_at, note: v.yt_review.note || '', by: v.yt_review.by || '' } : null };
  };
  const live = videos.filter((v) => !v.replaced);
  // "Next uploads": aane wale waqt aur un par kya lagega (sirf parhta hai); har bhare khane ke saath us video ki tasveer
  const next = YTM.upcoming({ settings, videos: live });
  const byId = new Map(live.map((v) => [v.id, v]));
  next.rows = next.rows.map((r) => (byId.has(r.video) ? { ...r, thumb: summary(byId.get(r.video), settings).thumb || '' } : r));
  return {
    upcoming: next,
    setup: YTM.setupState({ keys: has, settings }),
    redirect: `${ENV.APP_URL ? Social.baseUrl() : ''}/api/youtube/callback`,
    schedule: { video_time: settings.schedule?.video_time || '', short_times: settings.schedule?.short_times || [], days: settings.schedule?.days || null },
    overview: ov,
    pending: live.filter((v) => v.status === 'ready').map(row),
    // Scheduled = upload ho chuki, Public hone ka waqt abhi aana hai. Published = jo Public ho chuki (malik 2026-12-23:
    // "uper jo public ho gyi wo ani chye") — pehle scheduled video dono list mein aati thi.
    scheduled: live.filter((v) => v.youtube?.video_id && !v.youtube?.live_at && v.youtube?.mode === 'api' && !wentPublic(v)).map(row),
    published: live.filter((v) => v.youtube?.video_id && (v.youtube?.live_at || v.youtube?.mode !== 'api' || wentPublic(v))).map(row),
    history: hist.slice(0, 100),
  };
}

async function keysPage() {
  const [st, tests, worker] = await Promise.all([Keys.status(), db.get('keytests').catch(() => null), Sys.getHealth().catch(() => null)]);
  return { ...st, tests: tests || {}, robot: worker?.keystore ? { ...worker.keystore, at: worker.at } : null };
}

/**
 * Dashboard ka pata (Telegram ke "Dashboard kholein" link ke liye): Vercel par login ke baad har naye process mein ek
 * dafa db "app" mein. Robot wahan se APP_URL leta hai — is liye APP_URL ka alag secret nahi chahiye.
 */
let appUrlSaved = '';
async function rememberAppUrl(req) {
  if (!ON_VERCEL || ENV.APP_URL) return;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!/^[\w.-]+(:\d+)?$/.test(host)) return;
  const url = `https://${host}`;
  if (url === appUrlSaved) return;
  appUrlSaved = url;
  await db.set('app', { url, at: new Date().toISOString() }).catch(() => {});
}

// The voice sample (Settings → Voice → Play sample): the channel's own kind of lines, in English
const SAMPLE_EN = 'Your glasses keep fogging up? Here is a simple trick. Rub one small drop of dish soap on each lens, then wipe it off with a soft, dry cloth. That is it. No more fog.';

/* -------------------------------------------------------------- routes */
async function route(req, res, p, q) {
  const m = req.method;
  if (p === 'status' && m === 'GET') return send(res, 200, await status(req));
  if (p === 'login' && m === 'POST') {
    const b = await readBody(req);
    if (!ENV.APP_PASSWORD) throw new UserError('Server par APP_PASSWORD set nahi.', 500);
    const user = cleanUser(b.username);
    if (!USER_RE.test(user)) throw new UserError('Enter your name (2–32 letters or numbers).', 400);
    const list = allowedUsers();
    if (list.length && !list.includes(user.toLowerCase())) {
      await audit({ user, action: 'login refused', detail: 'name not in APP_USERS' });
      throw new UserError('This name does not have access.', 401);
    }
    const ok = Buffer.byteLength(String(b.password || '')) === Buffer.byteLength(ENV.APP_PASSWORD) && crypto.timingSafeEqual(Buffer.from(String(b.password || '')), Buffer.from(ENV.APP_PASSWORD));
    if (!ok) {
      await audit({ user, action: 'login failed', detail: 'wrong password' });
      throw new UserError('Wrong password.', 401);
    }
    setCookie(req, res, makeToken(user), 30 * 86400);
    await audit({ user, action: 'login', detail: '' });
    return send(res, 200, { ok: true, user });
  }
  if (p === 'logout' && m === 'POST') {
    if (loggedIn(req)) await audit({ user: userOf(req), action: 'logout' });
    setCookie(req, res, '', 0);
    return send(res, 200, { ok: true });
  }
  // Vercel cron: aaj ka run na hua ho to robot chalao
  if (p === 'cron' && m === 'GET') {
    if (ENV.CRON_SECRET && req.headers.authorization !== `Bearer ${ENV.CRON_SECRET}`) throw new UserError('Nahi.', 401);
    // subah: Instagram ke container (dopahar 1 baje wale Shorts) aur jo social post reh gayi ho (TikTok token ke liye keys)
    await Keys.loadKeys({ maxAge: 60e3 }).catch(() => {});
    await Social.tick({ base: Social.baseUrl(req), until: Date.now() + 40e3 }).catch((e) => log('social tick', e.message));
    const run = await S.getRun(todayPK());
    if (run?.started_at) return send(res, 200, { ok: true, already: true });
    await S.setRun(todayPK(), { dispatched_at: new Date().toISOString(), by: 'vercel-cron' });
    await runWorker({ action: 'daily' }, { by: 'schedule' });
    return send(res, 200, { ok: true, dispatched: true });
  }
  // Vercel cron (vercel.json: 1 PM aur 9:30 PM ke ghante): Instagram / TikTok ki jo post ka waqt aa gaya
  if (/^social-tick(\/\w+)?$/.test(p) && m === 'GET') {
    if (ENV.CRON_SECRET && req.headers.authorization !== `Bearer ${ENV.CRON_SECRET}`) throw new UserError('Nahi.', 401);
    await Keys.loadKeys({ maxAge: 60e3 }).catch(() => {}); // TikTok ka token naya karne ko client key / secret
    return send(res, 200, { ok: true, ...(await Social.tick({ base: Social.baseUrl(req) })) });
  }
  const fm = /^gh\/(\d+)\.([\w-]+)\/(.+)$/.exec(p);
  if (fm && (m === 'GET' || m === 'HEAD')) return fileRedirect(req, res, fm, q);
  if (!loggedIn(req)) throw new UserError('Login karein.', 401);
  db.assert();
  const slow = await slowOnHost(req, m, p, q);
  if (slow) return send(res, 202, slow);
  // Service ki keys (Settings → Keys) sirf server ke andar khulti hain: awaaz ka preview, Test button, YouTube ka naam.
  // Ek minute tak dobara db nahi parhta (save / delete / test par foran).
  await Keys.loadKeys({ maxAge: 60e3 });
  await rememberAppUrl(req);

  // ---- Keys page: sirf "set / not set", aakhri 4 harf, tareekh, kis ne — value kabhi nahi
  if (p === 'keys' && m === 'GET') return send(res, 200, await keysPage());
  const km = /^keys\/([A-Z0-9_]+)(?:\/(test))?$/.exec(p);
  if (km) {
    const name = km[1];
    if (!Keys.known(name)) throw new UserError('Yeh key is page par nahi lagti.', 404);
    if (!km[2] && m === 'PUT') {
      const b = await readBody(req);
      req._dxBody = {}; // value audit ya log tak kabhi na pahunche
      await Keys.saveKey(name, b.value, userOf(req));
      await Keys.loadKeys();
      return send(res, 200, await keysPage());
    }
    if (!km[2] && m === 'DELETE') {
      const r = await Keys.deleteKey(name);
      await Keys.loadKeys();
      return send(res, 200, { ...(await keysPage()), removed: r.removed });
    }
    if (km[2] && m === 'POST') {
      const c = Keys.CATALOG.find((k) => k.name === name);
      await Keys.loadKeys();
      const r = await require('../worker/steps/check').testKey(c.test);
      const row = { ok: r.ok, detail: Keys.scrub(r.detail), ms: r.ms, at: new Date().toISOString(), by: userOf(req) };
      await db.update('keytests', (x) => ({ ...(x && typeof x === 'object' && !Array.isArray(x) ? x : {}), [c.test]: row }), {});
      req._dxAudit = { action: 'key tested', detail: `${name}: ${r.ok === true ? 'OK' : r.ok === null ? 'not set' : 'FAIL'}` };
      return send(res, 200, { result: row, ...(await keysPage()) });
    }
  }

  if (p === 'state' && m === 'GET') return send(res, 200, { ...(await fullState()), me: userOf(req), audit: ((await db.get('audit')) || []).slice(0, 60) });
  if (p === 'audit' && m === 'GET') return send(res, 200, { audit: (await db.get('audit')) || [] });

  // ---- "Social" page: views + comments sab videos ke
  if (p === 'social/overview' && m === 'GET') return send(res, 200, await Social.overview());
  if (p === 'social/refresh' && m === 'POST') {
    await readBody(req);
    return send(res, 200, await Social.refreshAll());
  }

  // ---- YouTube page (lib/ytmodule.js, 2026-12-22): Overview / Setup / History. Approve wohi purana (videos/<id>/approve).
  if (p === 'youtube/overview' && m === 'GET') return send(res, 200, await ytPage());
  if (p === 'youtube/sync' && m === 'POST') {
    await readBody(req);
    if (!YT.connected()) throw new UserError('YouTube abhi juri nahi — Setup page par Connect karein.', 409);
    await Keys.loadKeys().catch(() => {});
    await YTM.sync({ videos: await S.listVideos(60) });
    return send(res, 200, await ytPage());
  }
  // Comments tab (malik 2026-12-23): naye comments, AI ka mashwara, malik ka jawab. Jawab sirf "Send reply" par jata hai.
  if (p === 'youtube/comments' && m === 'GET') {
    if (!YT.connected()) throw new UserError('YouTube abhi juri nahi — Setup page par Connect karein.', 409);
    await Keys.loadKeys().catch(() => {});
    return send(res, 200, await YTM.comments({ videos: await S.listVideos(60) }));
  }
  if (p === 'youtube/comments/ai' && m === 'POST') {
    const b = await readBody(req);
    await Keys.loadKeys().catch(() => {});
    return send(res, 200, { text: await YTM.commentAi({ text: b.text, author: b.author, video: b.video, videos: await S.listVideos(60) }) });
  }
  if (p === 'youtube/comments/reply' && m === 'POST') {
    const b = await readBody(req);
    if (!YT.connected()) throw new UserError('YouTube abhi juri nahi — Setup page par Connect karein.', 409);
    await Keys.loadKeys().catch(() => {});
    await YTM.commentReply({ parent: String(b.parent || ''), text: b.text, video: String(b.dash || ''), title: String(b.title || '') });
    return send(res, 200, await YTM.comments({ videos: await S.listVideos(60) }));
  }
  if (p === 'youtube/test-connection' && m === 'POST') {
    await readBody(req);
    await Keys.loadKeys().catch(() => {});
    const ch = await YT.myChannel();
    const scopes = await YT.grantedScopes().catch(() => []);
    if (ch) await S.saveSettings({ youtube: { channel_id: ch.id, channel_title: ch.title } });
    const missing = YT.SCOPES.filter((s) => !scopes.includes(s));
    await YTM.record({ kind: 'connect', ok: Boolean(ch) && !missing.length, title: ch?.title || '', detail: ch ? `Channel "${ch.title}" — ${missing.length ? `ijazat kam: ${missing.map((x) => x.split('/').pop()).join(', ')}` : 'sab ijazatein theek'}` : 'Channel nahi mila' });
    return send(res, 200, { channel: ch, scopes, missing, ...(await ytPage()) });
  }
  if (p === 'youtube/test-upload' && m === 'POST') {
    await readBody(req);
    if (!YT.connected()) throw new UserError('Pehle YouTube Connect karein.', 409);
    if ((await blocker((j) => j.action === 'yttest')).job) throw new UserError('Test upload pehle se chal raha hai. Activity mein dekhein.', 409);
    await runWorker({ action: 'yttest' }, { detail: 'Private test upload' });
    return send(res, 200, { queued: true });
  }
  if (p === 'youtube/auto' && m === 'POST') {
    const b = await readBody(req);
    const settings = await S.getSettings();
    if (b.on && !MOCK && !settings.youtube?.test?.ok) throw new UserError('Pehle "Private test upload" kamyab karein — phir automatic scheduling on hoti hai.', 409);
    if (b.on && !YT.connected()) throw new UserError('YouTube juri nahi — pehle Connect karein.', 409);
    const s = await S.saveSettings({ youtube: { mode: b.on ? 'api' : 'manual' } });
    req._dxAudit = { action: b.on ? 'youtube auto on' : 'youtube auto off', detail: '' };
    return send(res, 200, { settings: s, ...(await ytPage()) });
  }
  if (p === 'youtube/disconnect' && m === 'POST') {
    await readBody(req);
    await Keys.deleteKey('YT_REFRESH_TOKEN');
    YT.resetToken();
    await S.saveSettings({ youtube: { mode: 'manual' } });
    await YTM.record({ kind: 'connect', ok: true, detail: 'YouTube disconnect — automatic upload band' });
    return send(res, 200, await ytPage());
  }
  // Google ka login (browser GET): start → Google → callback → token Keys mein (encrypted), wapas YouTube Setup par
  const yc = /^youtube\/(start|callback)$/.exec(p);
  if (yc && m === 'GET') {
    const redirect = `${Social.baseUrl(req)}/api/youtube/callback`;
    const back = (qs) => {
      res.statusCode = 302;
      res.setHeader('location', `/?${qs}#ytsetup`);
      res.setHeader('cache-control', 'no-store');
      res.end();
    };
    try {
      await Keys.loadKeys().catch(() => {});
      if (yc[1] === 'start') {
        res.statusCode = 302;
        res.setHeader('location', MOCK ? `${redirect}?code=mock&state=${encodeURIComponent(Social.makeState('youtube'))}` : YT.authUrl(redirect, Social.makeState('youtube')));
        res.setHeader('cache-control', 'no-store');
        return res.end();
      }
      if (q.get('error')) throw new UserError(`Google: ${q.get('error')}`, 400);
      if (!Social.goodState(q.get('state'), 'youtube')) throw new UserError('Login ka waqt guzar gaya — dobara "Connect YouTube" dabayein.', 400);
      if (!MOCK) {
        const r = await YT.finishAuth(redirect, String(q.get('code') || ''));
        await Keys.saveKey('YT_REFRESH_TOKEN', r.refresh, userOf(req));
        await Keys.loadKeys().catch(() => {});
        const ch = await YT.myChannel().catch(() => null);
        if (ch) await S.saveSettings({ youtube: { channel_id: ch.id, channel_title: ch.title } });
        await YTM.record({ kind: 'connect', ok: true, title: ch?.title || '', detail: `Connect ho gaya${ch ? `: ${ch.title}` : ''}` });
      }
      await audit({ user: userOf(req), action: 'connect youtube' });
      return back('yt=ok');
    } catch (e) {
      if (!e.user) log('youtube connect', e.message);
      return back(`yt_error=${encodeURIComponent(String(e.message || 'Connect nahi hua').slice(0, 300))}`);
    }
  }

  // ---- Facebook / Instagram / TikTok ka connect (Settings → Publishing). Browser yahan aata hai (GET), phir wapas dashboard
  const sc = /^social\/(meta|tiktok)\/(start|callback|disconnect)$/.exec(p);
  if (sc) {
    const [, which, step] = sc;
    const base = Social.baseUrl(req);
    const back = (qs) => {
      res.statusCode = 302;
      res.setHeader('location', `/?${qs}#${which === 'tiktok' ? 'tiktok' : 'facebook'}`); // apne platform ke page par wapas (2026-12-23)
      res.setHeader('cache-control', 'no-store');
      res.end();
    };
    if (step === 'disconnect' && m === 'POST') {
      await readBody(req);
      return send(res, 200, { accounts: await Social.disconnect(which) });
    }
    if (m !== 'GET' || step === 'disconnect') throw new UserError('Route nahi mila.', 404);
    try {
      if (step === 'start') {
        res.statusCode = 302;
        res.setHeader('location', which === 'meta' ? Social.metaStart(base) : Social.tiktokStart(base));
        res.setHeader('cache-control', 'no-store');
        return res.end();
      }
      await (which === 'meta' ? Social.metaFinish(base, q, userOf(req)) : Social.tiktokFinish(base, q, userOf(req)));
      await audit({ user: userOf(req), action: `connect ${which === 'meta' ? 'facebook & instagram' : 'tiktok'}` });
      return back(`social=${which}`);
    } catch (e) {
      if (!e.user) log('social connect', which, e.message);
      return back(`social_error=${encodeURIComponent(String(e.message || 'Connect nahi hua').slice(0, 300))}`);
    }
  }

  // "Paste your script" → Create Short: dabane se pehle dikhao robot kya bolega aur kya nahi (AI nahi, wohi code jo robot chalata hai)
  if (p === 'own/preview' && m === 'POST') {
    const b = await readBody(req);
    return send(res, 200, require('../worker/lib/ownshort').parseOwn(String(b.own_text || ''), String(b.title || '').slice(0, 200)));
  }

  if (p === 'run' && m === 'POST') {
    const b = await readBody(req);
    const action = ['daily', 'topics', 'make', 'short', 'brand', 'analytics', 'check'].includes(b.action) ? b.action : null;
    if (!action) throw new UserError('Ghalat action.');
    // ek hi kaam do dafa na chale (double click / do tab). Jis kaam ki run GitHub par mar chuki woh nahi rokta (blocker).
    if (action !== 'make' && (await blocker((j) => j.action === action)).job) throw new UserError('Yeh kaam pehle se chal raha hai. Activity mein dekhein.', 409);
    await guardRun(action); // ek waqt mein ek nayi video / Short; Paused mein "daily" nahi; YouTube ke baghair stats nahi
    if (action === 'daily') await S.setRun(todayPK(), { dispatched_at: new Date().toISOString(), by: 'dashboard', stopped: false }); // stopped: pehle roka tha to ab nahi
    const topic = String(b.topic || '').trim().slice(0, 200);
    // Malik ki apni likhi hui Short (2026-12-29): script waise hi paste, robot wohi lafz bolta hai (lib/ownshort.js, steps/short.js writeOwn)
    if (action === 'short' && b.own_text !== undefined) {
      const text = String(b.own_text || '').replace(/\r/g, '').trim();
      const own = require('../worker/lib/ownshort').parseOwn(text, topic);
      if (own.why) throw new UserError(own.why);
      const key = `own:${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
      await db.set(key, { title: own.title, text, short: true, at: new Date().toISOString(), by: userOf(req) }, 7 * 86400);
      const r = await runWorker({ action, idea: key, topic: '' }, { detail: `Own Short: ${own.title}`.slice(0, 140) });
      return send(res, 200, { ok: true, ...r });
    }
    if (action === 'short') {
      // Akeli Short (schedule se bahar): suggested list ka idea (idea / idea_id) ya apna likha topic. Ek waqt mein ek
      // Short, aur nayi video ke saath bhi nahi (upar wale 409: guardRun). Schedule ki koi rok ise nahi rokti (Paused,
      // roki hui video, characters kam), aur yeh us din ki video ko na chherti hai na us ki jagah leti hai.
      // Job ka naam "Short: <topic>".
      const ideaId = String(b.idea || b.idea_id || '').trim().slice(0, 60);
      const typed = topic.replace(/\s+/g, ' ');
      let title = typed;
      if (ideaId) {
        const idea = await require('../worker/lib/trending').ideaById(ideaId);
        if (!idea) throw new UserError('Yeh idea nahi mila (purana ho gaya). Naye ideas dhoondein.', 404);
        title = idea.title_roman;
      }
      if (!title) throw new UserError('Short ka topic likhein ya list se chunein.');
      // andaz (Create Short ka chunao; khaali = Auto): robot ko "line" input mein "style:<id>" (worker/run.js case 'short')
      const style = require('../worker/lib/segments').styleById(String(b.style || ''));
      const r = await runWorker({ action, idea: ideaId, topic: ideaId ? '' : typed, line: style ? `style:${style.id}` : '' }, { detail: `Short: ${title}${style ? ` (${style.name})` : ''}`.slice(0, 140) });
      return send(res, 200, { ok: true, ...r });
    }
    // Malik ki apni script ("Paste your script", 2026-12-20): matn db mein (dispatch ke inputs chhote), robot "own:<id>" se
    // uthata hai (worker/run.js startOwn) aur script ka qadam isi matn se lines banata hai (steps/script.js ownScript)
    if (action === 'make' && b.own_text !== undefined) {
      const text = String(b.own_text || '').replace(/\r/g, '').trim();
      if (!topic) throw new UserError('Video ka title likhein.');
      if (text.length < OWN_MIN) throw new UserError(`Script bohat chhoti hai (${text.length} harf). Kam se kam ${OWN_MIN} harf — 8 minute ki video taqreeban 6,000 harf ki hoti hai.`);
      if (text.length > OWN_MAX) throw new UserError(`Script bohat lambi hai (${text.length} harf; had ${OWN_MAX.toLocaleString('en-US')}).`);
      const key = `own:${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
      await db.set(key, { title: topic, text, at: new Date().toISOString(), by: userOf(req) }, 7 * 86400);
      const r = await runWorker({ action, idea: key, topic: '' }, { detail: `Own script: ${topic}`.slice(0, 140) });
      return send(res, 200, { ok: true, ...r });
    }
    const r = await runWorker({ action, idea: b.idea || '', topic }, { detail: topic || String(b.label || '').slice(0, 140) });
    return send(res, 200, { ok: true, ...r });
  }

  // ---- queue: aage ke topics (robot agle video-din par pehla uthata hai)
  if (p === 'queue' && m === 'POST') {
    const b = await readBody(req);
    let idea = null;
    if (b.idea_id) {
      idea = await require('../worker/lib/trending').ideaById(b.idea_id);
      if (!idea) throw new UserError('Yeh idea nahi mila (purana ho gaya).', 404);
    }
    const item = await Sys.queueAdd({ topic: String(b.topic || '').trim(), idea });
    if (!item) throw new UserError('Topic likhein.');
    return send(res, 200, { ok: true, item });
  }
  const qm = /^queue\/([\w-]+)$/.exec(p);
  if (qm && m === 'DELETE') {
    await Sys.queueRemove(qm[1]);
    return send(res, 200, { ok: true });
  }

  // ---- Stop: chalta ya qataar mein laga kaam rok do
  const jm = /^jobs\/([\w-]+)\/stop$/.exec(p);
  if (jm && m === 'POST') return send(res, 200, await stopJob(jm[1]));

  if (p === 'settings' && m === 'PUT') {
    const b = await readBody(req);
    delete b.channel?.logo_url_upload;
    delete b.youtube?.test; // test ka nateeja sirf robot likhta hai
    // automatic YouTube upload sirf kamyab Private test ke baad (YouTube page → Setup)
    if (b.youtube?.mode === 'api' && !MOCK && !(await S.getSettings()).youtube?.test?.ok) throw new UserError('Pehle YouTube page → Setup mein "Private test upload" kamyab karein.', 409);
    const s = await S.saveSettings(b);
    return send(res, 200, { settings: s });
  }

  // ---- Shop links library (lib/shop.js): only the owner's own links ever reach a description
  if (p === 'shop' && m === 'GET') return send(res, 200, await shopPage());
  if (p === 'shop' && m === 'POST') {
    const b = await readBody(req);
    const links = await Shop.getLinks();
    const old = b.id ? links.find((l) => l.id === String(b.id)) || null : null;
    if (b.id && !old) throw new UserError('Yeh link library mein nahi mila. Page dobara kholein.', 404);
    const row = Shop.cleanLink({ ...(old || {}), ...b, id: old?.id }, old);
    if (!row) throw new UserError('Product ka naam likhein, aur link https:// se shuru ho.', 400);
    if (links.some((l) => l.url === row.url && l.id !== row.id)) throw new UserError('Yeh link pehle se library mein hai.', 409);
    if (!old && links.length >= Shop.MAX_LINKS) throw new UserError(`Library mein ${Shop.MAX_LINKS} links ki jagah hai. Purane hata dein.`, 400);
    await Shop.saveLinks(old ? links.map((l) => (l.id === old.id ? row : l)) : [row, ...links]);
    req._dxAudit = { action: old ? 'shop link edited' : 'shop link added', detail: `${row.name} (${Shop.REGION_LABEL[row.region]})` };
    return send(res, 200, { ok: true, saved: row.id, ...(await shopPage()) });
  }
  const shopM = /^shop\/([\w-]+)$/.exec(p);
  if (shopM && m === 'DELETE') {
    const links = await Shop.getLinks();
    const old = links.find((l) => l.id === shopM[1]);
    if (!old) throw new UserError('Yeh link library mein nahi mila.', 404);
    await Shop.saveLinks(links.filter((l) => l.id !== old.id));
    req._dxAudit = { action: 'shop link deleted', detail: old.name };
    return send(res, 200, { ok: true, ...(await shopPage()) });
  }

  if (p === 'voices' && m === 'GET') {
    const voices = await ensureNarratorVoices(q.get('refresh') === '1');
    return send(res, 200, { voices });
  }
  if (p === 'voices/preview' && m === 'POST') {
    const b = await readBody(req);
    if (!b.voice_id) throw new UserError('voice_id chahiye');
    const want = TTS_MODELS.includes(b.model) ? b.model : TTS_MODELS[0];
    const key = `preview4:${b.voice_id}:${want}`; // preview4: the English sample (older samples are not reused)
    const hit = await db.get(key);
    // purane Blob wale namoone (store band) dobara na aayein jab files GitHub par hon
    if (hit?.url && !(STORE === 'github' && /blob\.vercel-storage\.com/.test(hit.url))) return send(res, 200, hit);
    const { buffer, model } = await tts({ voiceId: b.voice_id, text: SAMPLE_EN, mood: 'warm', model: want });
    // Namoona rakha na ja sake (GitHub token sirf parh sakta hai) to bhi sunaya jaye: awaaz seedha jawab mein, yaad nahi rehti
    // Netlify (10 s ki had): GitHub par rakhna 4 s se lamba ho to namoona seedha jawab mein (agli dafa phir banega)
    const save = putFile(`previews/${b.voice_id}-${model}.mp3`, buffer, 'audio/mpeg').catch((e) => (log('preview save', e.message), ''));
    const url = ENV.HOSTED_ON ? await Promise.race([save, new Promise((r) => setTimeout(() => r(''), 4000))]) : await save;
    const out = { url: url || `data:audio/mpeg;base64,${buffer.toString('base64')}`, model, chars: SAMPLE_EN.length };
    if (url) await db.set(key, out, 30 * 86400);
    return send(res, 200, out);
  }

  if (p === 'upload' && m === 'POST') {
    const kind = q.get('kind');
    if (!['logo', 'intro', 'outro', 'music'].includes(kind)) throw new UserError('kind ghalat');
    const type = String(req.headers['content-type'] || '').split(';')[0];
    const okTypes = kind === 'logo' ? ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'] : kind === 'music' ? ['audio/mpeg', 'audio/mp3'] : ['video/mp4'];
    if (!okTypes.includes(type)) throw new UserError(`Yeh file type nahi chalegi (${type}).`);
    const buf = await readRaw(req, 4.4e6);
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3' }[type];
    const url = await putFile(`brand/${kind}-${Date.now().toString(36)}.${ext}`, buf, type);
    const patch = { channel: {} };
    patch.channel[`${kind}_url`] = url;
    const settings = await S.saveSettings(patch);
    return send(res, 200, { url, settings });
  }

  if (p === 'youtube/channel' && m === 'GET') {
    if (!YT.connected()) return send(res, 200, { connected: false });
    const ch = await YT.myChannel();
    if (ch) await S.saveSettings({ youtube: { channel_id: ch.id, channel_title: ch.title } });
    return send(res, 200, { connected: true, channel: ch });
  }

  if (p === 'ideas' && m === 'GET') return send(res, 200, { ideas: await db.get(`ideas:${q.get('date') || todayPK()}`) });

  if (p === 'storage' && m === 'GET') return send(res, 200, await storageInfo());
  if (p === 'storage/delete' && m === 'POST') return send(res, 200, { ok: true, ...(await storageDelete(await readBody(req))) });

  // ---- videos
  const vm = /^videos\/([\w-]+)(?:\/([\w-]+))?$/.exec(p);
  if (vm) {
    const id = vm[1];
    const sub = vm[2] || '';
    let video = await S.getVideo(id);
    if (!video) throw new UserError('Video nahi mili.', 404);
    if (!sub && m === 'GET') {
      const settings = await S.getSettings();
      return send(res, 200, { video: { ...video, ...(await socialOf(video, settings)) }, guide: require('../worker/lib/uploadkit').uploadGuide(video, settings), ytd: require('../worker/lib/ytmeta').details(video, settings) }); // ytd: "YouTube details" — upload ke saath kya jata / gaya
    }
    if (!sub && m === 'DELETE') {
      video = await refuseIfBusy(video); // robot is par kaam kar raha ho to pehle Stop
      const { delFiles } = require('../worker/lib/files');
      // pehle fehrist se bahar (2026-12-22: files hatane mein ghalti aaye to bhi video Library mein na rahe), phir files
      await db.update('index', (ix) => (Array.isArray(ix) ? ix : []).filter((x) => x !== id), []);
      await delFiles([video.render?.final_url, ...(video.render?.shorts || []).map((s) => s.url), ...(video.seo?.thumbnails || []).map((t) => t.url), video.render?.srt_url, video.render?.srt_hi_url, ...(video.render?.frames || []), ...(video.audio?.lines || []).map((a) => a.url), ...(video.own_clips || []), ...Object.values(video.need_clips?.got || {}).map((g) => g?.url)]).catch((e) => log('video delete: kuch files nahi hatin', e.message));
      await S.deleteVideo(id);
      await db.del(Social.KEY(id)).catch(() => {}); // Facebook / Instagram / TikTok ka plan bhi
      await db.del(Social.CKEY(id)).catch(() => {});
      return send(res, 200, { ok: true });
    }
    if (sub === 'choose' && m === 'POST') {
      const b = await readBody(req);
      const v = await S.patchVideo(id, (x) => {
        // robot isi waqt SEO bana raha hai: us ka likhna owner ka abhi ka chunao chupke se mita deta (dono ek hi seo likhte hain)
        if (x.status === 'running' && x.step === 'seo') throw new UserError('Robot abhi is video ka SEO bana raha hai — ek minute baad dobara chunein.', 409);
        if (x.seo) {
          const Keep = require('../worker/lib/seokeep');
          const olds = [...(x.seo.titles || []), ...(x.seo.auto_titles || [])]; // Shorts ki description mein inhi mein se ek likha hai
          // Robot ka matn yaad rakho (seo.auto_titles / auto_description): jo us se alag hai woh owner ka likha hua hai aur
          // video dobara banne par rehta hai. { reset: 'title' | 'description' } ya khaali description = robot ka matn wapas.
          Keep.beforeEdit(x.seo, b);
          if (b.title_index != null) x.seo.chosen_title = Math.max(0, Math.min((x.seo.titles || []).length - 1, Number(b.title_index) || 0));
          if (b.thumb_index != null) x.seo.chosen_thumb = Math.max(0, Math.min((x.seo.thumbnails || []).length - 1, Number(b.thumb_index) || 0));
          if (typeof b.title === 'string' && b.title.trim()) x.seo.titles[x.seo.chosen_title] = b.title.trim().slice(0, 100);
          if (typeof b.description === 'string') x.seo.description = b.description.slice(0, 4900);
          // akeli Short: us ka upload wala joda (seo.shorts[0]) wahi title aur description rakhe jo malik ne abhi chune
          if (S.isShort(x)) x.seo.shorts = [{ title: x.seo.titles?.[x.seo.chosen_title || 0] || '', description: x.seo.description || '' }];
          else {
            // lambi video ke Shorts ki description mein lambi video ka title ek line par hai: woh ab chuna hua title
            const now = x.seo.titles?.[x.seo.chosen_title || 0];
            if (now) for (const s of Array.isArray(x.seo.shorts) ? x.seo.shorts : []) if (s && typeof s === 'object') s.description = Keep.shortLines(s.description, { olds, title: now });
          }
        }
      });
      // YouTube par ja chuki lambi video: chuni hui thumbnail wahan bhi, abhi (malik 2026-12-23; ~3 second)
      if (b.thumb_index != null && v?.youtube?.video_id && !S.isShort(v) && v.seo?.thumbnails?.length) {
        const r = await require('../worker/steps/publish').sendThumb(v);
        return send(res, 200, { video: await S.getVideo(id), yt_thumb: r.ok ? 'set' : 'failed', yt_error: r.error || '' });
      }
      return send(res, 200, { video: v });
    }
    // "Post to Facebook, Instagram, TikTok": plan bana kar Facebook ko abhi schedule, Instagram / TikTok waqt par (cron)
    if (sub === 'social' && m === 'POST') {
      await readBody(req);
      const settings = await S.getSettings();
      await Social.create(id, { settings, by: userOf(req) });
      const plan = await Social.work(id, { base: Social.baseUrl(req), settings, until: Date.now() + 75e3 });
      return send(res, 200, { social: Social.pubPlan(plan) });
    }
    // comments: jawab bhejo / AI se jawab ka mashwara / taza
    if (sub === 'social-reply' && m === 'POST') {
      const b = await readBody(req);
      return send(res, 200, { comments: await Social.replyComment(id, String(b.comment || ''), b.text) });
    }
    if (sub === 'social-ai-reply' && m === 'POST') {
      const b = await readBody(req);
      return send(res, 200, { text: await Social.aiReply(id, String(b.comment || '')) });
    }
    if (sub === 'social-comments' && m === 'POST') {
      await readBody(req);
      return send(res, 200, { comments: await Social.refreshComments(id, { force: true }) });
    }
    // views abhi taza karo ("Update views")
    if (sub === 'social-views' && m === 'POST') {
      await readBody(req);
      const plan = await Social.refreshViews(id, { force: true });
      return send(res, 200, { social: Social.pubPlan(plan) });
    }
    // ek line: { row, act: cancel | retry | done }
    if (sub === 'social-row' && m === 'POST') {
      const b = await readBody(req);
      const plan = await Social.rowAct(id, String(b.row || ''), String(b.act || ''), { base: Social.baseUrl(req), settings: await S.getSettings() });
      return send(res, 200, { social: Social.pubPlan(plan) });
    }
    // YouTube page ka Reject: upload nahi, video wahin (ready) — title / thumbnail / description badal kar dobara Approve
    if (sub === 'reject' && m === 'POST') {
      const b = await readBody(req);
      if (!['ready', 'approved'].includes(video.status) || video.youtube?.video_id) throw new UserError(video.youtube?.video_id ? 'Yeh video YouTube par ja chuki — wahan Studio mein badlein.' : 'Video abhi tayar nahi.', 409);
      await S.patchVideo(id, (x) => {
        x.status = 'ready';
        x.yt_review = { rejected_at: new Date().toISOString(), by: userOf(req), note: String(b.note || '').slice(0, 400) };
      });
      await YTM.record({ kind: 'reject', ok: true, video: id, title: titleOf(video), detail: b.note ? `Reject: ${String(b.note).slice(0, 200)}` : 'Reject — badlav ke baad dobara Approve' });
      req._dxAudit = { action: 'video rejected', detail: id };
      return send(res, 200, { ok: true, video: await S.getVideo(id) });
    }
    // Akeli Short ke agle 6 khaali waqt (Approve ki list: malik waqt chunta hai, 2026-12-23 "button pr wo time na puchy")
    if (sub === 'slots' && m === 'GET') {
      const Pub = require('../worker/steps/publish');
      const settings = await S.getSettings();
      return send(res, 200, { slots: S.isShort(video) ? Pub.freeShortSlots(settings, 6, Date.now(), await Pub.takenShortSlots().catch(() => [])) : [] });
    }
    if (sub === 'approve' && m === 'POST') {
      if (!['ready', 'approved'].includes(video.status)) throw new UserError('Video abhi tayar nahi.');
      const settings = await S.getSettings();
      if (settings.youtube.mode === 'api') {
        await YTM.needLogin(Keys.savedAtOf('YT_REFRESH_TOKEN')); // login khatam: record chhue baghair rok
        if (!YT.connected()) throw new UserError('YouTube juri nahi — YouTube page → Setup par Connect karein, ya automatic upload band karein.', 409);
        const ab = await readBody(req).catch(() => ({}));
        let pick = '';
        if (S.isShort(video) && ab?.at) {
          const Pub = require('../worker/steps/publish');
          const free = Pub.freeShortSlots(settings, 6, Date.now(), await Pub.takenShortSlots().catch(() => []));
          if (!free.some((t) => Date.parse(t) === Date.parse(ab.at))) throw new UserError('Yeh waqt ab khaali nahi. Page dobara kholein aur doosra waqt chunein.', 409);
          pick = new Date(ab.at).toISOString();
        }
        await S.patchVideo(id, (x) => {
          x.status = 'approved';
          if (pick) x.yt_pick = pick;
          if (x.yt_review) x.yt_review.approved_at = new Date().toISOString();
        });
        await YTM.record({ kind: 'approve', ok: true, video: id, title: titleOf(video), detail: S.isShort(video) ? 'Approve — upload, Short ke agle khaali waqt par' : `Approve — upload + schedule ${YTM.slotOf(video, settings) || ''}` }); // Short ka waqt robot deta hai (publish.js freeShortSlot); pehle yahan lambi video ka waqt likha jata tha
        try {
          await runWorker({ action: 'publish', video: id }, { detail: titleOf(video) });
          // Facebook / Instagram (aur approval ke baad TikTok) bhi khud: jo account jura ho us par isi Approve se (malik
          // 2026-12-23: raat ko so raha hota hoon). Posting pehle se lagi ho / koi account nahi = kuch nahi; ghalti upload nahi rokti.
          await autoSocial(id, settings, userOf(req));
        } catch (e) {
          // hukm robot tak nahi pahuncha: video "Uploading" par na atke — pehli haalat wapas, Approve phir se
          await S.patchVideo(id, (x) => {
            x.status = video.status;
          }).catch(() => {});
          throw e;
        }
        return send(res, 200, { ok: true, mode: 'api', video: await S.getVideo(id) });
      }
      const { publish } = require('../worker/steps/publish');
      await publish(video, settings);
      return send(res, 200, { ok: true, mode: 'manual', video: await S.getVideo(id) });
    }
    // ---- Script ki manzoori (Contract 3): "Approve script" → awaaz usi waqt (make from voice)
    if (sub === 'approve-script' && m === 'POST') {
      if (video.status !== 'review' || !video.script?.lines?.length) throw new UserError('Is video ki script manzoori ka intezar nahi kar rahi.', 409);
      video = await refuseIfBusy(video);
      const settings = await S.getSettings();
      // characters kam hon to yahin inkaar (402), record ko chhue baghair: script "review" par hi rehti hai
      await G.needRetryBudget(video, settings, 'voice');
      const by = userOf(req);
      const hash = G.scriptHash(video.script);
      await S.patchVideo(id, (x) => {
        G.keepUndo(x); // robot ke shuru hone se pehle "Stop" ho to video wapas "review" par
        x.review = { ...(x.review || {}), approved_at: new Date().toISOString(), by, hash, edits: x.review?.edits || [] };
        x.status = 'queued';
        x.error = '';
      });
      const r = await runForVideo(id, { action: 'make', video: id, from: 'voice' }, { detail: `Approved script · ${titleOf(video)}` });
      req._dxAudit = { action: 'script approved', detail: `${id} (${(video.review?.edits || []).length} edits)` };
      return send(res, 200, { ok: true, job: r.job });
    }
    // "Edit line" (sirf review mein): Hacky Tips par ek hi English jumla — awaaz (text_ur) aur captions (text_roman) dono.
    // Purana browser sirf text_ur bheje to wohi dono jagah.
    if (sub === 'edit-line' && m === 'POST') {
      const b = await readBody(req);
      if (video.status !== 'review') throw new UserError('Line sirf tab badalti hai jab script manzoori ka intezar kar rahi ho.', 409);
      video = await refuseIfBusy(video);
      const lineId = String(b.line || '');
      const roman = String(b.text_roman || b.text_ur || '').replace(/\s+/g, ' ').trim();
      const ur = roman;
      const line = (video.script?.lines || []).find((l) => l.id === lineId);
      if (!line) throw new UserError('Yeh line is script mein nahi.', 404);
      if (line.fixed === true) throw new UserError('Yeh line band hai — haath se nahi badalti.', 409);
      if (!roman) throw new UserError('Line khaali nahi ho sakti.');
      if (/[\u0600-\u06FF]/.test(roman)) throw new UserError('Line English mein likhein (Urdu likhai nahi).');
      if (roman.length > 600) throw new UserError('Line bohat lambi hai (600 harf tak).');
      // safety ke code qaide (lib/safety.js) haath ki line par bhi: khatarnak baat awaaz tak nahi jati
      const hit = require('../worker/lib/safety').hardRule(roman);
      if (hit.length) throw new UserError(`Yeh line safety qaide se takrati hai (${hit.map((x) => x.why).join('; ')}). Badal kar likhein.`);
      const by = userOf(req);
      const v = await S.patchVideo(id, (x) => {
        if (x.status !== 'review') throw new UserError('Script ab manzoori ke intezar mein nahi.', 409);
        const l = x.script.lines.find((y) => y.id === lineId);
        const edit = { line: lineId, at: new Date().toISOString(), by, from: l.text_ur || '', to: ur, from_roman: l.text_roman || '', to_roman: roman || l.text_roman || '' };
        l.text_ur = ur;
        if (roman) l.text_roman = roman;
        x.review = { ...(x.review || {}), edits: [...(x.review?.edits || []), edit].slice(-200) };
      });
      req._dxAudit = { action: 'script line edited', detail: `${id} ${lineId}` };
      return send(res, 200, { ok: true, review: reviewOf(v, await S.getSettings()) });
    }
    // "Clips chahiye" (malik 2026-12-28, lib/needclips.js): ek line par apni clip. Vercel ek request mein 4.5 MB leta hai, is
    // liye dashboard file tukron mein bhejta hai (part 1..of); aakhri tukra aate hi yahin jur kar ek file banti hai.
    if (sub === 'clip' && m === 'POST') {
      const NC = require('../worker/lib/needclips');
      const line = NC.lineOf(video, q.get('line')).id;
      const part = Math.floor(Number(q.get('part')) || 1);
      const of = Math.floor(Number(q.get('of')) || 1);
      if (!(part >= 1 && part <= of && of <= Math.ceil(NC.MAX_BYTES / NC.PART))) throw new UserError(`Clip bohat bari hai. ${NC.MAX_BYTES / 1e6} MB tak ki clip dein (HD / 1080p kaafi hai, 4K nahi).`, 413);
      const size = NC.sizeOf(q); // pehle tukre par hi: chhoti / kharab clip poori upload na ho
      const buf = await readRaw(req, 4.4e6);
      if (!buf.length) throw new UserError('Khaali file.');
      if (part === 1) NC.kindOf(buf);
      const keyOf = (n) => `clippart:${id}:${line}:${n}`;
      if (part < of) {
        await db.set(keyOf(part), await putFile(`videos/${id}/own/${line}.part${part}`, buf, 'application/octet-stream'), 6 * 3600);
        req._dxNoAudit = true;
        return send(res, 200, { ok: true, part });
      }
      const urls = [];
      for (let n = 1; n < of; n++) urls.push(await db.get(keyOf(n)));
      if (urls.some((u) => !u)) throw new UserError('Clip ka ek hissa nahi pahuncha. Dobara upload karein.', 409);
      const { readBytes } = require('../worker/lib/files');
      const file = of > 1 ? Buffer.concat([...(await Promise.all(urls.map((u) => readBytes(u)))), buf]) : buf;
      const ext = NC.kindOf(file);
      const at = new Date().toISOString();
      const url = await putFile(`videos/${id}/own/${line}-${Date.now().toString(36)}.${ext}`, file, ext === 'webm' ? 'video/webm' : 'video/mp4');
      let old = '';
      const now = await S.patchVideo(id, (x) => {
        NC.lineOf(x, line); // upload ke dauran video chal pari ho to record nahi chherte
        old = x.need_clips.got?.[line]?.url || '';
        x.need_clips.got = { ...(x.need_clips.got || {}), [line]: { url, ...size, ai: q.get('ai') === '1', at } };
      }).catch(async (e) => {
        await delFiles([url]).catch(() => {});
        throw e;
      });
      await delFiles([old, ...urls]).catch((e) => log('clip: purane tukre nahi hate', e.message));
      for (let n = 1; n < of; n++) await db.del(keyOf(n)).catch(() => {});
      req._dxAudit = { action: 'own clip added', detail: `${id} ${line} (${(file.length / 1e6).toFixed(1)} MB${q.get('ai') === '1' ? ', AI' : ''})` };
      return send(res, 200, { ok: true, line, url, left: NC.leftOf(now) });
    }
    if (sub === 'clip-remove' && m === 'POST') {
      const NC = require('../worker/lib/needclips');
      const b = await readBody(req);
      const line = NC.lineOf(video, b.line).id;
      let old = '';
      const now = await S.patchVideo(id, (x) => {
        NC.lineOf(x, line);
        old = x.need_clips.got?.[line]?.url || '';
        if (x.need_clips.got) delete x.need_clips.got[line];
      });
      await delFiles([old]).catch((e) => log('clip: file nahi hati', e.message));
      return send(res, 200, { ok: true, left: NC.leftOf(now) });
    }
    // "Build with my clips": script / clips record par, robot wahin se aage (manzoori ON ho to pehle script par rukta hai)
    if (sub === 'clips-go' && m === 'POST') {
      const NC = require('../worker/lib/needclips');
      video = await refuseIfBusy(video);
      if (!video.need_clips || video.status !== 'failed') throw new UserError('Yeh video ab clips ka intezar nahi kar rahi.', 409);
      const settings = await S.getSettings();
      const next = JSON.parse(JSON.stringify(video));
      const n = NC.take(next); // clips kam hon to yahin inkaar (409), record ko chhue baghair
      if (!G.voiceDone(next) && !G.approvalOn(settings)) await G.needRetryBudget(next, settings, ''); // characters kam: 402
      await S.patchVideo(id, (x) => {
        G.keepUndo(x); // robot ke shuru hone se pehle "Stop" ho to video isi haalat mein (clips samait) wapas
        NC.take(x);
        x.status = 'queued';
        x.error = '';
        x.stopped_at = '';
        if (!G.voiceDone(x)) x.review = null; // manzoori naye sire se: clips wali script
      });
      const r = await runForVideo(id, { action: 'make', video: id }, { detail: `Own clips · ${titleOf(next)}` });
      req._dxAudit = { action: 'build with own clips', detail: `${id} (${n} clips)` };
      return send(res, 200, { ok: true, job: r.job });
    }
    if (sub === 'retry' && m === 'POST') {
      const b = await readBody(req);
      const from = require('../worker/run').STEPS.includes(b.from) ? b.from : '';
      video = await refuseIfBusy(video); // ek video (ya Short) par ek waqt mein ek hi run
      G.needVoiceDone(video, from); // "Re-render" / "Redo SEO" awaaz ke baghair: chupke se awaaz nahi banti (409)
      const settings = await S.getSettings();
      if (G.onOldVoice(video, from, settings)) await refuseLockedVoice(video); // purani awaaz band storage mein (409)
      // Yeh hukm awaaz banwayega ("Retry" jab awaaz baqi ho, "Redo voice", "Rewrite script") aur characters kam hain: yahin
      // inkaar (402), record ko chhue baghair — warna tayar video ke qadam khaali ho jate aur robot use awaaz par "failed" chhorta.
      // Nayi script (research / script se) aur manzoori ON: robot script par ruk jayega, awaaz is hukm se nahi banti.
      const rewrite = ['research', 'script'].includes(from);
      if (!(rewrite && G.approvalOn(settings))) await G.needRetryBudget(video, settings, from);
      await S.patchVideo(id, (x) => {
        G.keepUndo(x); // robot ke shuru hone se pehle "Stop" ho to video isi haalat mein wapas jati hai
        x.status = 'queued';
        x.error = '';
        if (rewrite) x.review = null; // nayi script = nayi manzoori
        if (from) require('../worker/run').STEPS.slice(require('../worker/run').STEPS.indexOf(from)).forEach((n) => (x.steps[n] = {}));
        else for (const n of Object.keys(x.steps)) if (x.steps[n].status === 'failed') x.steps[n] = {};
      });
      const r = await runForVideo(id, { action: 'make', video: id, ...(from ? { from } : {}) }, { detail: titleOf(video) });
      return send(res, 200, { ok: true, job: r.job });
    }
    if (sub === 'reshoot' && m === 'POST') {
      const b = await readBody(req);
      // line: ek line ("L29") ya kai, comma se ("L29,L34,L35") — sab ek hi render mein badalti hain (robot: run.js reshoot).
      // Ghalat likhi list par robot poori video bekaar dobara banata, is liye yahin saaf inkaar.
      const line = String(b.line ?? '');
      if (!/^L\d+(,L\d+)*$/.test(line)) throw new UserError('line ghalat');
      const ids = line.split(',');
      if (ids.length > RESHOOT_MAX) throw new UserError(`Ek dafa mein zyada se zyada ${RESHOOT_MAX} lines ki clip badal sakti hai (aap ne ${ids.length} bheji).`);
      if (new Set(ids).size !== ids.length) throw new UserError('Ek hi line do dafa bheji gayi hai.');
      if (!video.visuals) throw new UserError('Is video ke clips abhi bane nahi.');
      const known = new Set((video.visuals.lines || []).map((l) => l.id));
      const unknown = ids.filter((x) => !known.has(x));
      if (unknown.length) throw new UserError(`Yeh line is ${G.nounOf(video)} mein nahi: ${unknown.join(', ')}.`);
      // pehle "masroof?" (yeh mari hui run ka kaam band kar ke record ki haalat badal sakta hai), phir awaaz wali shart
      video = await refuseIfBusy(video); // ek video (ya Short) par ek waqt mein ek hi run
      G.needVoiceDone(video, 'visuals'); // clip badalna = clips se dobara banana: awaaz ke baghair nahi (409)
      await refuseLockedVoice(video); // awaaz ki files band storage mein: line khaali karne aur "queued" se pehle inkaar (409)
      await S.patchVideo(id, (x) => {
        G.keepUndo(x); // robot ke shuru hone se pehle "Stop" ho to video isi haalat mein wapas jati hai
        x.status = 'queued';
      });
      const r = await runForVideo(id, { action: 'reshoot', video: id, line }, { detail: `${line} · ${titleOf(video)}` });
      return send(res, 200, { ok: true, job: r.job });
    }
    if (sub === 'thumbs' && m === 'POST') {
      // Sirf thumbnails dobara, asli clips se (robot: run.js remakeThumbs). Muft: koi AI / awaaz / render nahi.
      if (S.isShort(video)) throw new UserError('Short par alag thumbnail nahi lagti.');
      if (!video.seo || !video.visuals) throw new UserError('Is video ka SEO / clips abhi bane nahi.', 409);
      // YouTube par ja chuki video bhi (2026-12-23): nayi banne ke baad chuni hui wahan bhi lagti hai (publish.js sendThumb)
      video = await refuseIfBusy(video);
      const r = await runForVideo(id, { action: 'make', video: id, from: 'thumbs' }, { detail: `New thumbnails · ${titleOf(video)}` });
      return send(res, 200, { ok: true, job: r.job });
    }
    if (sub === 'addquiz' && m === 'POST') {
      // Bani hui Short ke shuru mein quiz ki EK line (robot: run.js addQuiz). Baqi Short wahi; sirf us line ki awaaz banti hai.
      if (!S.isShort(video)) throw new UserError('Quiz sirf akeli Short mein jurta hai.');
      if (!video.script?.lines?.length || !G.voiceDone(video)) throw new UserError('Yeh Short abhi poori bani nahi. Pehle "Retry" se poori karein, phir quiz jorein.', 409);
      if (video.script.lines.some((l) => l.quiz)) throw new UserError('Is Short mein quiz pehle se hai.');
      video = await refuseIfBusy(video); // ek Short par ek waqt mein ek hi run
      await refuseLockedVoice(video); // purani awaaz ki files band storage mein: "queued" se pehle inkaar (409)
      await S.patchVideo(id, (x) => {
        G.keepUndo(x); // robot ke shuru hone se pehle "Stop" ho, ya quiz ki line na ban sake: Short isi haalat mein wapas
        x.status = 'queued';
        x.error = '';
      });
      const r = await runForVideo(id, { action: 'make', video: id, from: 'quiz' }, { detail: `Add quiz · ${titleOf(video)}` });
      req._dxAudit = { action: 'quiz added', detail: id };
      return send(res, 200, { ok: true, job: r.job });
    }
    if (sub === 'manual-done' && m === 'POST') {
      const b = await readBody(req);
      const url = String(b.url || '').trim().slice(0, 200);
      const v = await S.patchVideo(id, (x) => {
        x.youtube = x.youtube || { mode: 'manual', shorts: [] };
        if (S.isShort(x)) {
          // Akeli Short: yahi us ki "video" hai — "Mark done" (kind: 'short') ho ya video wala rasta, dono se Short
          // upload shuda aur record "published" (link diya ho to wohi us ka YouTube link).
          // was: nishan lagne se pehle ki haalat (ready / approved) — manual-undo record ko wahin wapas le jata hai
          const was = x.status === 'published' ? x.youtube.shorts?.[0]?.was || '' : x.status;
          x.youtube.shorts = [{ manual_url: url || 'done', at: new Date().toISOString(), was }];
          x.youtube.url = url;
          x.youtube.video_id = ytId(url);
          x.status = 'published';
          x.published_at = new Date().toISOString();
        } else if (b.kind === 'short') {
          x.youtube.shorts = x.youtube.shorts || [];
          x.youtube.shorts[Number(b.index) || 0] = { manual_url: url || 'done', at: new Date().toISOString() };
        } else {
          x.youtube.url = url;
          x.youtube.video_id = (/[?&]v=([\w-]{6,})|youtu\.be\/([\w-]{6,})/.exec(url) || [])[1] || (/youtu\.be\/([\w-]{6,})/.exec(url) || [])[1] || '';
          x.status = 'published';
          x.published_at = new Date().toISOString();
        }
      });
      return send(res, 200, { video: v });
    }
    // "Mark as uploaded" / Short ka "Mark done" ghalti se dab gaya ho: wapas (sirf haath se lagaya hua nishan)
    if (sub === 'manual-undo' && m === 'POST') {
      const b = await readBody(req);
      const v = await S.patchVideo(id, (x) => {
        const y = x.youtube || {};
        if (S.isShort(x)) {
          // Akeli Short: "Mark done" ne poore record ko "published" kiya tha (kind jo bhi bheja gaya ho), is liye wapasi bhi
          // poore record ki: link aur nishan khaali, haalat wahi jo pehle thi (ready / approved) — Short phir se
          // "Shorts to upload" mein aa jati hai. Robot ki apni upload (API mode) yahan se wapas nahi hoti.
          const s = (y.shorts || [])[0];
          if (y.mode === 'api' || s?.video_id) throw new UserError('Yeh Short robot ne YouTube par upload kiya tha; yahan se wapas nahi hota.', 409);
          if (x.status !== 'published' || !s?.manual_url) throw new UserError('Is Short par "done" ka nishan nahi tha.', 409);
          x.youtube = { ...y, url: '', video_id: '', shorts: [{ mode: 'manual' }] };
          x.status = ['ready', 'approved'].includes(s.was) ? s.was : x.approved_at ? 'approved' : 'ready';
          x.published_at = '';
        } else if (b.kind === 'short') {
          const i = Number(b.index) || 0;
          const s = (y.shorts || [])[i];
          if (s?.video_id) throw new UserError('Yeh Short robot ne YouTube par upload kiya tha; yahan se wapas nahi hota.', 409);
          if (!s?.manual_url) throw new UserError('Is Short par "done" ka nishan nahi tha.', 409);
          y.shorts[i] = { mode: 'manual' };
        } else {
          if (x.status !== 'published') throw new UserError('Is video par "uploaded" ka nishan nahi tha.', 409);
          if (y.mode === 'api') throw new UserError('Yeh video robot ne YouTube par upload ki thi; yahan se wapas nahi hoti.', 409);
          x.youtube = { ...y, url: '', video_id: '' };
          x.status = 'approved';
          x.published_at = '';
        }
      });
      return send(res, 200, { video: v });
    }
  }
  throw new UserError('Route nahi mila.', 404);
}

module.exports = async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = (u.searchParams.get('route') || u.pathname.replace(/^\/api\/?/, '')).replace(/^\/+|\/+$/g, '');
  // audit: login ke baad har badalne wala hukm jo kamyab hua (GET, login, logout, cron nahi) — jawab bhejne se PEHLE likha
  // jata hai (res.end rok kar): Vercel jawab ke baad function rok deta hai, baad ki likhai kho jati
  const ctx = { user: loggedIn(req) ? userOf(req) : '' };
  const m = req.method;
  let pending = null;
  if (m !== 'GET' && ctx.user && !['login', 'logout', 'cron', 'status'].includes(p) && typeof res.end === 'function') {
    const end = res.end.bind(res);
    res.end = (...args) => {
      pending = (async () => {
        if ((res.statusCode || 200) < 400 && !req._dxNoAudit) await audit({ user: ctx.user, ...(req._dxAudit || auditLabel(m, p, req._dxBody)) }); // _dxAudit: route ne apna saaf jumla diya (Keys ka Test: OK / FAIL)
        end(...args);
      })();
      return res;
    };
  }
  try {
    await REQ.run(ctx, () => route(req, res, p, u.searchParams));
    if (pending) await pending;
  } catch (e) {
    const st = e.status || (e.user ? 400 : 500);
    if (!e.user) log('api error', p, e.stack || e.message);
    send(res, st, { error: e.message || 'Kuch ghalat ho gaya.' });
    if (pending) await pending;
  }
};
