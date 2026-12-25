'use strict';
/**
 * system.js — "system ki haalat" jo dashboard ko dikhti hai. Robot (GitHub Actions) aur dashboard (Vercel) dono yahan likhte/parhte hain.
 *
 * db keys:
 *   jobs      robot ke kaam ka record (taza 40): queued → running → done | failed. Dashboard ka "Activity" yahi hai.
 *   worker    robot ne aakhri dafa kya dekha: kaunsi keys lagi hain, ffmpeg hai ya nahi (Vercel GitHub Secrets nahi dekh sakta)
 *   checks    "Test connections" ka nateeja (har service ko asli key se ping)
 *   usage     ElevenLabs ke characters: kitne lage, kitne baqi (15 min cache)
 *   queue     aage ke topics jo aap ne chune (robot agle video-din par pehla uthata hai)
 */
const { db } = require('./db');
const { ENV, MOCK, ON_ACTIONS, KEY_ENV, uid, fetchRetry, errText, log } = require('./core');

/* ------------------------------------------------------------------ jobs */

const JOBS_KEEP = 40;
const QUEUED_LOST_MS = 20 * 60e3; // hukm gaya lekin robot 20 min mein shuru na hua
const RUNNING_LOST_MS = 170 * 60e3; // workflow ka timeout 150 min hai

const listJobs = async (limit = JOBS_KEEP) => ((await db.get('jobs', [])) || []).slice(0, limit);

/** Dashboard se hukm: naya job "queued" */
async function addJob({ action, detail = '', by = 'dashboard', video_id = '', user = '' }) {
  const job = { id: uid(4), action, detail: String(detail || '').slice(0, 140), by, video_id, status: 'queued', queued_at: new Date().toISOString(), ...(user ? { user: String(user).slice(0, 32) } : {}) };
  await db.update('jobs', (list) => [job, ...(Array.isArray(list) ? list : [])].slice(0, JOBS_KEEP), []);
  return job;
}

async function patchJob(id, patch) {
  if (!id) return null;
  let out = null;
  await db.update('jobs', (list) => {
    const arr = Array.isArray(list) ? list : [];
    const j = arr.find((x) => x.id === id);
    if (j) out = Object.assign(j, typeof patch === 'function' ? patch(j) : patch);
    return arr;
  }, []);
  return out;
}

/**
 * Robot shuru hua: job "running" (dashboard ka job mile to wahi, warna naya — cron ya GitHub se haath se).
 * video_id: jis video par yeh run chalega (--video). Kaam par pehle lamhe se likha jata hai: is ke baghair haath se
 * chalaya hua "make --video <id>" chand second "nayi video shuru ho rahi hai" dikhta tha aur usi lamhe dekhne wala
 * roz ka run us din ki video nahi banata tha (guards.holdReason). Dashboard ka kaam apna video_id pehle se rakhta hai.
 */
async function startJob({ id, action, detail = '', run_url = '', video_id = '' }) {
  const now = new Date().toISOString();
  const patch = { status: 'running', started_at: now, run_url, error: '' };
  // started.js pehle hi "running" kar chuka ho to wahi waqt rakho (Time poora dikhe) aur setup wala note hata do
  // (jo kaam dashboard se roka ja chuka ho — stopped — use dobara "running" nahi karte: run.js main() wahin ruk jata hai)
  if (id && (await patchJob(id, (j) => (j.stopped ? {} : { ...patch, started_at: j.status === 'running' && j.started_at ? j.started_at : now, note: '', ...(video_id && !j.video_id ? { video_id } : {}) })))) return id;
  const by = ENV.GITHUB_EVENT_NAME === 'schedule' ? 'schedule' : 'manual';
  const job = { id: id || uid(4), action, detail: String(detail || '').slice(0, 140), by, video_id: String(video_id || ''), queued_at: now, ...patch };
  await db.update('jobs', (list) => [job, ...(Array.isArray(list) ? list : [])].slice(0, JOBS_KEEP), []);
  return job.id;
}

// Roka hua kaam (stopped) baad mein kisi aur wajah se "failed" likha jaye (ruki run ki safai, robot ki apni ghalti) to bhi
// us ki wajah "Aap ne rok diya" hi rehti hai; kaam rokne se pehle poora ho gaya ho to woh "done" hai aur nishan hat jata hai.
// held: roz ka run theek chala lekin us ne aaj ki video nahi banayi (Paused, characters kam…): kaam "done" hi hai — yeh
// nakami nahi — lekin nishan (held) aur wajah (note) ke saath, taake dashboard ise kamyabi ki tarah na dikhaye.
const finishJob = (id, { ok, error = '', note = '', held = false }) =>
  patchJob(id, (j) => ({ status: ok ? 'done' : 'failed', finished_at: new Date().toISOString(), error: ok ? '' : j.stopped ? STOP_JOB : String(error || '').slice(0, 300), ...(j.stopped ? { stopped: !ok, note: '' } : {}), ...(note ? { note } : {}), ...(ok && held ? { held: true } : {}) }));

/* ------------------------------------------------------- masroof / Stop */

/** Chalte ya qataar mein lage kaam. Jo atak gaya ("lost": 20 min mein shuru na hua / 170 min se chal raha) woh nahi ginta, taake koi cheez hamesha ke liye na ruke. */
const activeJobs = async (limit = 20) => withLost(await listJobs(limit)).filter((j) => ['queued', 'running'].includes(j.status));

/** Is video par robot abhi kaam kar raha hai (ya kaam qataar mein hai)? except = apna job id */
const videoBusy = async (videoId, except = '') => Boolean(videoId) && (await activeJobs()).some((j) => j.video_id === videoId && j.id !== except);

const STOP_JOB = 'Aap ne yeh kaam rok diya.';
const STOP_VIDEO = 'Aap ne is video ka kaam rok diya. "Retry" dabayein to wahin se dobara shuru hoga.';
const STOP_SHORT = 'Aap ne is Short ka kaam rok diya. "Retry" dabayein to wahin se dobara shuru hoga.';
/** Roke hue record par likhi jane wali wajah: akeli Short (kind: 'short') par "Short", warna "video" */
const stopText = (v) => (v?.kind === 'short' ? STOP_SHORT : STOP_VIDEO);

const STOPPING = 'Stopping: robot chalta hua qadam poora kar ke ruk jayega';
// awaaz ke qadam ke dauran "Stop": run kaati nahi jati (jo take ban rahi hai us ke paise lag chuke) — robot woh take
// mehfooz kar ke ruk jata hai, agli nahi banata (run.js). Dashboard yeh note dikhata hai
const STOPPING_VOICE = 'Stopping: robot awaaz ka chalta hissa mehfooz kar ke ruk jayega (baqi awaaz nahi banegi)';

/**
 * Dashboard ka "Stop", do hisson mein:
 *   askStop      kaam par nishan (stopped). Robot har qadam se pehle yeh nishan dekhta hai (jobStopped) aur ruk jata hai.
 *                Kaam "running" hi rehta hai (dashboard: "Stopping…") jab tak robot waqai ruk na jaye — is dauran video
 *                par doosra kaam shuru nahi ho sakta (videoBusy), warna do run saath chalte aur awaaz do dafa banti.
 *                note: Activity mein kya likha dikhe (STOPPING, ya awaaz ke qadam mein STOPPING_VOICE).
 *   markStopped  robot ab kuch nahi karega (kaam qataar mein tha, ya GitHub ne run rok di): kaam "failed", wajah "Aap ne rok diya".
 */
const askStop = (id, note = STOPPING) => patchJob(id, (j) => ({ stopped: true, stopped_at: j.stopped_at || new Date().toISOString(), note }));
const markStopped = (id) => patchJob(id, (j) => ({ status: 'failed', stopped: true, stopped_at: j.stopped_at || new Date().toISOString(), finished_at: j.finished_at || new Date().toISOString(), error: STOP_JOB, note: '' }));
const jobStopped = async (id) => Boolean(id) && Boolean((await listJobs()).find((j) => j.id === id)?.stopped);

/** Jo job atak gaya (robot ne jawab nahi diya) usko "lost" dikhao — sirf jawab mein, db mein nahi */
function withLost(jobs, now = Date.now()) {
  return jobs.map((j) => {
    if (j.status === 'queued' && now - new Date(j.queued_at).getTime() > QUEUED_LOST_MS) return { ...j, status: 'lost' };
    if (j.status === 'running' && now - new Date(j.started_at || j.queued_at).getTime() > RUNNING_LOST_MS) return { ...j, status: 'lost' };
    return j;
  });
}

/* ---------------------------------------------------------------- health */

/**
 * Robot har run ke shuru mein likhta hai: kaunsi keys usko mili hain (Keys page ke store se ya env se), aur keystore —
 * taale ka haal (KEYS_SECRET ok / missing / short, kaunsi keys khulin, kaunsi nahi khulin): sirf naam, kabhi value nahi.
 */
async function saveHealth({ ffmpeg, run_url = '', keystore = null }) {
  const localMock = MOCK && !ON_ACTIONS; // laptop preview: sab "laga hua" dikhao
  const keys = Object.fromEntries(Object.keys(KEY_ENV).map((k) => [k, localMock || Boolean(ENV[KEY_ENV[k]])]));
  keys.ytoauth = localMock || Boolean(ENV.YT_CLIENT_ID && ENV.YT_CLIENT_SECRET && ENV.YT_REFRESH_TOKEN);
  keys.telegram = Boolean(ENV.TELEGRAM_BOT_TOKEN && ENV.TELEGRAM_CHAT_ID);
  keys.cfimage = localMock || Boolean(ENV.CF_AI_TOKEN && ENV.CF_ACCOUNT_ID);
  const ks = keystore ? { secret: keystore.secret || '', set: keystore.set || [], env: keystore.env || [], locked: keystore.locked || [] } : null;
  // aiclips: is mahine AI clips ka kharch (lib/clips.js) — Settings → Video dikhata hai
  const aiclips = await require('./clips').monthSpend().catch(() => null);
  const health = { at: new Date().toISOString(), keys, keystore: ks, ffmpeg: Boolean(ffmpeg), node: process.version, run_url, mock: MOCK, aiclips };
  await db.set('worker', health);
  return health;
}
const getHealth = () => db.get('worker');
const getChecks = () => db.get('checks');
const saveChecks = (results) => db.set('checks', { at: new Date().toISOString(), results });

/* ----------------------------------------------------------------- usage */

const USAGE_TTL_MS = 15 * 60e3;

/** ElevenLabs: is mahine ke characters. Key ko "User: Read" permission na ho to error aata hai (dashboard "—" dikhata hai) */
async function fetchElevenUsage() {
  if (MOCK) return { used: 38400, limit: 100000, reset_at: new Date(Date.now() + 12 * 864e5).toISOString(), tier: 'creator' };
  const key = ENV[KEY_ENV.eleven];
  if (!key) throw new Error('ELEVENLABS_API_KEY nahi lagi');
  const res = await fetchRetry('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': key }, timeout: 8000 }, 'ElevenLabs', 1);
  if (!res.ok) throw new Error(await errText(res));
  const j = await res.json();
  return {
    used: Number(j.character_count) || 0,
    limit: Number(j.character_limit) || 0,
    reset_at: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000).toISOString() : '',
    tier: String(j.tier || ''),
  };
}

/**
 * Cache ke saath; force=true par abhi taza (robot awaaz banane se pehle aur baad).
 * Yeh meter DER SE chalta hai (awaaz ke foran baad ka number poora kharcha nahi dikhata): guards.js METER_LATE dekhein.
 */
async function voiceUsage(force = false) {
  const hit = await db.get('usage');
  if (!force && hit && Date.now() - new Date(hit.at).getTime() < USAGE_TTL_MS) return hit;
  if (!MOCK && !ENV[KEY_ENV.eleven]) return hit || null;
  let out;
  try {
    out = { ...(await fetchElevenUsage()), at: new Date().toISOString() };
  } catch (e) {
    // purana number rakho (stale), saath ghalti
    out = { ...(hit && hit.limit ? { used: hit.used, limit: hit.limit, reset_at: hit.reset_at, tier: hit.tier, stale: true } : {}), error: String(e.message).slice(0, 160), at: new Date().toISOString() };
    log('usage', e.message);
  }
  await db.set('usage', out);
  return out;
}

/* ----------------------------------------------------------------- queue */

const getQueue = async () => (await db.get('queue', [])) || [];

/** topic (apna likha) ya idea (robot ka poora idea object) */
async function queueAdd({ topic = '', idea = null }) {
  const title = String(idea?.title_roman || topic || '').trim().slice(0, 200);
  if (!title) return null;
  const item = { id: uid(3), title, category: idea?.category || '', idea: idea || null, added_at: new Date().toISOString() };
  await db.update('queue', (q) => [...(Array.isArray(q) ? q : []).filter((x) => x.title !== title), item].slice(0, 30), []);
  return item;
}
const queueRemove = (id) => db.update('queue', (q) => (Array.isArray(q) ? q : []).filter((x) => x.id !== id), []);
/** Pehla topic nikal kar do (robot ke liye) */
async function queueShift() {
  let first = null;
  await db.update('queue', (q) => {
    const arr = Array.isArray(q) ? q : [];
    first = arr[0] || null;
    return arr.slice(1);
  }, []);
  return first;
}
const queueUnshift = (item) => db.update('queue', (q) => [item, ...(Array.isArray(q) ? q : []).filter((x) => x.id !== item.id)], []);

module.exports = {
  listJobs, addJob, patchJob, startJob, finishJob, withLost,
  activeJobs, videoBusy, askStop, markStopped, jobStopped, STOP_JOB, STOP_VIDEO, STOP_SHORT, stopText, STOPPING, STOPPING_VOICE,
  saveHealth, getHealth, getChecks, saveChecks,
  fetchElevenUsage, voiceUsage,
  getQueue, queueAdd, queueRemove, queueShift, queueUnshift,
};
