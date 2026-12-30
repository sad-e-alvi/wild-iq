'use strict';
/**
 * state.js — settings aur video records (db par). Dashboard API aur worker dono yahi istemal karte hain.
 *
 * Keys:
 *   settings              channel, voice, schedule, categories, mode, youtube, video, competitors
 *   video:<id>            ek video ka poora record
 *   index                 [ids] nayi pehle
 *   ideas:<date>          us din ke ideas
 *   run:<date>            us din ka robot run
 *   done                  bane hue topics (dobara na banein)
 *   weights               analytics se seekhe hue category weights
 *   jobs, worker, checks, usage, queue   → system.js (Activity, robot ki sehat, connection test, voice credits, topic queue)
 */
const { db } = require('./db');
const { uid, todayPK, weekdayOf, addDays, dayShortTimes, UserError, MOCK } = require('./core');
const { CATEGORIES, startsOn } = require('./categories');

const DEFAULT_SETTINGS = {
  // short_end_url / short_end_solo_url: Short ka end card (brand action; lambi video se kati Short / akeli Short)
  channel: { name: 'Wild IQ', tagline: 'Amazing animal facts that make you smarter', handle: '@WildIQ', logo_url: '', intro_url: '', outro_url: '', short_end_url: '', short_end_solo_url: '', end_tease: 'Subscribe for more amazing animal facts' },
  voice: { voice_id: '', voice_name: '', model: 'eleven_v4', stability: 0.5 },
  // paused: true = roz ki video khud nahi banti (robot ka baqi kaam chalta rehta hai); "Create now" phir bhi chalta hai
  // shorts_per_video (2026-12-18, malik: "long video k 2 shorts bnana sai … baki do short extra he topics pr … jo topic sai rha
  // uski videos bi bna leingy"): har lambi video se itni Shorts; baqi jagah malik ki apni "Create Short" wali Shorts
  schedule: { videos_per_week: 3, days: ['tue', 'thu', 'sat'], video_time: '19:00', short_times: ['13:00', '21:30'], shorts_per_day: 2, shorts_per_video: 2, paused: false },
  // sensitive categories shuru mein band (categories.js startsOn); malik Settings → Categories se khud chalaye
  categories: Object.fromEntries(CATEGORIES.map((c) => [c.id, { on: startsOn(c), weight: c.weight }])),
  mode: 'approve', // approve | auto
  youtube: { mode: 'manual', channel_id: '', channel_title: '' }, // manual | api
  // length_min: script ka nishana (minute), 5 se kam kabhi nahi. 6 (2026-12-29): log 7–8 minute ki video 2 minute mein chhor
  // rahe thay. 8+ tab jab channel monetise ho (mid-roll ads 8 minute se): malik Settings → Video se chunega (script.js).
  // music: false — default music nahi (halki sound effects theek); ambience: bohat halki hawa (render.js).
  // synthetic_label: true — AI tasveerein hain, upload guide 'Altered or synthetic content: Yes' kehta hai.
  video: { length_min: 6, captions: 'roman', music: false, ambience: true, synthetic_label: true },
  // clips (2026-12-19, lib/clips.js): asli clips (Pexels / Pixabay) muft, key lagte hi. AI clips (fal.ai, paid) sirf jab
  // ai_month_usd > 0: har lambi video mein ai_per_video tak, akeli Short mein ai_per_short tak. Malik: "8 min ki video par
  // kharcha kam aaye lekin video bohat achhi bane" → Hailuo-02 (6 s, $0.27), 8 clips ≈ $2.2 ek video.
  clips: { ai_month_usd: 0, ai_per_video: 8, ai_per_short: 3, ai_model: 'hailuo' },
  // script_approval: false = robot khud approve karta hai (malik 2026-12-20: "APPROVVE KHUD HE KR LENA"); safety check
  // (lib/safety.js) har script par phir bhi chalta hai. Malik chahe to Settings se ON kar sakta hai.
  review: { script_approval: false },
  // auto_short (malik 2026-12-30): robot roz subah America ki chalti hui Shorts dekh kar khud 1 Short banaye (lib/trending.js,
  // run.js autoShort). Shuru mein BAND: har Short awaaz ke ~850 characters leti hai; malik Ideas page se chalata hai.
  auto_short: { on: false },
  competitors: [], // malik Settings mein apne pasand ke hacks channels daal sakta hai
  notify: { telegram: true },
};

const deepMerge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a?.[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deepMerge(a[k], v) : v;
  return out;
};

async function getSettings() {
  const s = await db.get('settings', {});
  return deepMerge(DEFAULT_SETTINGS, s);
}
async function saveSettings(patch) {
  const cur = await getSettings();
  const next = deepMerge(cur, patch);
  await db.set('settings', next);
  return next;
}

/**
 * Ek dafa ki tabdeeliyan, robot run ke shuru mein. Wapas: kya badla (log ke liye).
 * 2026-12-08: awaaz ka model eleven_v3 → eleven_v4. v3 pehle default tha, owner ne khud nahi chuna tha; owner ne awaaz
 * behtar karne ko kaha aur faisla mujh par chhora. v4_switch_at lag jata hai, is liye owner baad mein v3 chune to wahi rehta hai.
 * 2026-12-23: Wild IQ ka schedule America ke din ke hisaab se (malik: "schedule update kro", "AMERCA BAKI COUNTRY KO TARGET
 * KRNA"). Waqt PKT mein likhe jate hain: lambi video Wed / Fri / Sun raat 11:00 (New York dopahar 1), Shorts raat 2:00
 * (New York shaam 4) aur subah 4:00 (New York shaam 6); har lambi video ki 4 Shorts = hafte mein 12, din mein 2.
 * Dono Short ke waqt subah 6 baje ke run se PEHLE ke hain: slotFor unhein agle din par le jata hai, is liye kisi video
 * ki Short us video (raat 11:00) se pehle kabhi nahi lagti (publish.js, uploadkit.js).
 * 2026-12-29: lambi video 9 → 6 minute (malik: "long zra bhi views ni la rhi" → 5–6 minute wala plan, "bnao"). six_min_at
 * lag jata hai: malik baad mein Settings → Video se jo bhi lambai chune wahi rehti hai.
 * 2026-12-30 (malik ko numbers dikha kar, "bnao"): baray aur khatarnak janwar chale (black panther 1,232, honey badger 948,
 * 60%+ dekhi gayin), chhotay janwar 13 second mein chhore gaye, lambi videos 2 / 24 / 36 views. Is liye sirf BIG_ANIMALS
 * categories, aur lambi video hafte mein 3 → 1 (Sunday). big_animals_at: malik baad mein Settings se jo badle wahi rehta hai.
 * us_plan_at lag jata hai: malik baad mein Settings → Schedule se jo bhi badle wahi rehta hai. "paused" nahi chhua jata.
 */
const US_PLAN = { videos_per_week: 3, days: ['wed', 'fri', 'sun'], video_time: '23:00', short_times: ['02:00', '04:00'], shorts_per_day: 2, shorts_per_video: 4 };
const BIG_ANIMALS = ['predators', 'versus', 'danger', 'records'];
const bigAnimals = () => ({
  categories: Object.fromEntries(CATEGORIES.map((c) => [c.id, { on: BIG_ANIMALS.includes(c.id) }])),
  schedule: { videos_per_week: 1, days: ['sun'] },
  big_animals_at: new Date().toISOString(),
});
async function migrateSettings() {
  const s = (await db.get('settings', {})) || {};
  const out = [];
  if (s.voice?.model === 'eleven_v3' && !s.voice.v4_switch_at) {
    await saveSettings({ voice: { model: 'eleven_v4', v4_switch_at: new Date().toISOString() } });
    out.push('voice model eleven_v3 → eleven_v4');
  }
  if (!MOCK && !s.schedule?.us_plan_at) { // MOCK (laptop ke tests): schedule nahi chhua jata
    await saveSettings({ schedule: { ...US_PLAN, us_plan_at: new Date().toISOString() } });
    out.push('schedule → lambi video Wed / Fri / Sun 23:00, Shorts 02:00 + 04:00 (PKT), har video ki 4 Shorts');
  }
  if (!MOCK && !s.video?.six_min_at) {
    await saveSettings({ video: { length_min: DEFAULT_SETTINGS.video.length_min, six_min_at: new Date().toISOString() } });
    out.push(`lambi video ki lambai → ${DEFAULT_SETTINGS.video.length_min} minute`);
  }
  if (!MOCK && !s.big_animals_at) {
    await saveSettings(bigAnimals());
    out.push(`categories → sirf ${BIG_ANIMALS.join(', ')}; lambi video hafte mein 1 (Sunday)`);
  }
  return out;
}

/** Days par videos_per_week lagana: 3 → tue/thu/sat, 5 → mon-fri, 7 → sab */
const DAYS_FOR = { 1: ['sat'], 2: ['wed', 'sat'], 3: ['tue', 'thu', 'sat'], 4: ['mon', 'wed', 'fri', 'sun'], 5: ['mon', 'tue', 'wed', 'thu', 'sat'], 6: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], 7: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] };
const isVideoDay = (settings, date = todayPK()) => (settings.schedule.days || DAYS_FOR[settings.schedule.videos_per_week] || DAYS_FOR[3]).includes(weekdayOf(date));

/* --------------------------------------------------------------- videos */

const vkey = (id) => `video:${id}`;
const isVideo = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v) && v.id);
/**
 * Akeli Short ("Short only", steps/short.js): wahi video record, bas kind: 'short'. Yeh schedule se bahar hai — kisi din
 * ki "video" nahi ginti (videoForDate, weekPlan), is liye us din ki lambi video ko na rokti hai na us ki jagah leti hai.
 * Jis record par kind nahi woh lambi video hai.
 */
const isShort = (v) => v?.kind === 'short';
// Ek Short ki awaaz ka andaza, ElevenLabs ke meter ke hisaab se: 100–120 Urdu lafz (~520 characters) + har line ke
// saath jane wala lehje ka tag (9–13 lines x ~30). Dashboard button dabane se pehle yahi andaza dikhata hai:
// /api/state → cost.short / cost.enough_short (guards.costInfo); short_cost usi ka purana naam hai. Number sirf yahan hai.
const SHORT_EST_CHARS = 850;
async function getVideo(id) {
  const v = id ? await db.get(vkey(id)) : null;
  return isVideo(v) ? v : null;
}
async function saveVideo(v) {
  v.updated_at = new Date().toISOString();
  await db.set(vkey(v.id), v);
  return v;
}
/** Record ko wahin badlo: fn(v) jo lautaye us ka koi asar nahi. Record na ho (ya kharab ho) to kuch nahi likha jata. */
async function patchVideo(id, fn) {
  return db.update(vkey(id), async (v) => {
    if (!isVideo(v)) throw new UserError('Is video ka record nahi mila.', 404);
    await fn(v);
    return v;
  }, null);
}
async function createVideo({ date, idea, source = 'daily', kind = '' }) {
  const v = {
    id: `${date.replace(/-/g, '')}-${uid(2)}`,
    date,
    created_at: new Date().toISOString(),
    source,
    ...(kind ? { kind } : {}), // 'short' = akeli Short; lambi video ke record par yeh field hota hi nahi
    status: 'queued', // queued | running | review (script manzoori ka intezar) | ready | approved | published | failed
    step: '',
    steps: {},
    idea: idea || null,
    research: null,
    script: null,
    audio: null,
    visuals: null,
    render: null,
    seo: null,
    youtube: null,
    analytics: null,
    log: [],
  };
  await saveVideo(v);
  await db.update('index', (ix) => [v.id, ...(Array.isArray(ix) ? ix : []).filter((x) => x !== v.id)].slice(0, 500), []);
  return v;
}
async function listVideos(limit = 60) {
  const ix = (await db.get('index', [])) || [];
  const ids = (Array.isArray(ix) ? ix : []).slice(0, limit);
  const vids = await db.getMany(ids.map(vkey));
  // jo record video hi nahi raha (kharab ho gaya) use hata do, warna dashboard par bina naam ki video dikhti hai
  const broken = ids.filter((id, i) => vids[i] != null && !isVideo(vids[i]));
  for (const id of broken) await deleteVideo(id).catch(() => {});
  return vids.filter(isVideo);
}
async function videoForDate(date) {
  // Us din ki LAMBI video (pichhli 30 mein se). Akeli Shorts schedule se bahar hain aur is ginti mein bhi nahi aatin:
  // warna ek din mein bani bohat si Shorts us din ki video ko 30 ki khirki se bahar dhakel detin aur daily() doosri bana deta.
  const all = (await listVideos(60)).filter((v) => !isShort(v)).slice(0, 30);
  // Nakam video bhi pehle woh jo "replaced" nahi (dashboard ka today jaisa, api/index.js fullState): roz ke run ne kisi aur
  // din ki ruki video is din ki bana kar poori ki (carry: is din ki pehli video "replaced") aur woh bhi ruk gayi — din ka
  // agla run use wahin se chalaye ('resume'), "replaced" wali dekh kar nayi video na banaye (doosri jaanch 2026-12-15, F6)
  return all.find((v) => v.date === date && v.status !== 'failed' && !v.replaced) || all.find((v) => v.date === date && !v.replaced) || all.find((v) => v.date === date) || null;
}
/**
 * Storage se files hat gayin (Storage page, ya 7 din wali safai): record rehta hai (naam, script, YouTube link, stats),
 * sirf hati hui files ke links khaali hote hain — warna dashboard toota hua player aur toote hue thumbnails dikhata hai.
 * paths: ["videos/<id>/final.mp4", …]. Wapas: jin videos ke record badle.
 */
async function forgetFiles(paths) {
  const { pathOf } = require('./files');
  const byVideo = new Map();
  for (const p of paths || []) {
    const m = /^videos\/([\w-]+)\//.exec(p);
    if (m) byVideo.set(m[1], (byVideo.get(m[1]) || new Set()).add(p));
  }
  const changed = [];
  for (const [id, gone] of byVideo) {
    const keep = (u) => (u && !gone.has(pathOf(u)) ? u : '');
    const ok = await patchVideo(id, (v) => {
      v.files_deleted_at = new Date().toISOString();
      if (v.render) {
        v.render.final_url = keep(v.render.final_url);
        v.render.srt_url = keep(v.render.srt_url);
        if (v.render.srt_hi_url) v.render.srt_hi_url = keep(v.render.srt_hi_url); // Hindi file (2026-12-18)
        v.render.frames = (v.render.frames || []).filter(keep);
        (v.render.shorts || []).forEach((s) => (s.url = keep(s.url)));
      }
      (v.seo?.thumbnails || []).forEach((t) => (t.url = keep(t.url)));
      (v.audio?.lines || []).forEach((a) => (a.url = keep(a.url)));
    }).then(() => true, () => false); // record hi na ho (purani, hati hui video) to bas files gayin
    if (ok) changed.push(id);
  }
  return changed;
}
async function deleteVideo(id) {
  await db.del(vkey(id));
  await db.update('index', (ix) => (Array.isArray(ix) ? ix : []).filter((x) => x !== id), []);
}

async function markDone(title) {
  if (!title) return;
  await db.update('done', (d) => [title, ...(Array.isArray(d) ? d : []).filter((x) => x !== title)].slice(0, 400), []);
}
const doneTopics = () => db.get('done', []);
const getWeights = () => db.get('weights', {});

/* ---------------------------------------------------------------- runs */

const rkey = (date) => `run:${date}`;
const getRun = (date = todayPK()) => db.get(rkey(date));
async function setRun(date, patch) {
  return db.update(rkey(date), (r) => Object.assign(r, patch), { date });
}

/* ------------------------------------------------------------- calendar */

/** Agle 7 din ka plan: kis din video, kis din sirf Shorts. queue = aap ke chune hue topics (khaali video-dinon par tarteeb se) */
function weekPlan(settings, videos, from = todayPK(), queue = []) {
  const out = [];
  const waiting = [...queue];
  for (let i = 0; i < 7; i++) {
    const date = addDays(from, i);
    const video = videos.find((v) => v.date === date && v.status !== 'failed' && !v.replaced && !isShort(v));
    const video_day = isVideoDay(settings, date);
    const queued = video_day && !video ? waiting.shift() : null;
    out.push({ date, weekday: weekdayOf(date), video_day, video_id: video?.id || '', title: video?.seo?.titles?.[video.seo?.chosen_title || 0] || video?.idea?.title_roman || '', status: video?.status || '', category: video?.idea?.category || queued?.category || '', queued: queued?.title || '', time: settings.schedule.video_time, short_times: dayShortTimes(settings, date) });
  }
  // Schedule ruka hua ho (settings.schedule.paused): jis video-din par abhi video nahi us par "paused" ka nishan, aur
  // queue ka topic kisi din par nahi dikhta (robot us din kuch nahi banayega). Jo video ban chuki woh waisi hi dikhti hai.
  if (settings.schedule.paused) for (const d of out) if (d.video_day && !d.video_id) Object.assign(d, { paused: true, queued: '', category: '' });
  return out;
}

module.exports = { DEFAULT_SETTINGS, BIG_ANIMALS, bigAnimals, deepMerge, DAYS_FOR, isShort, SHORT_EST_CHARS, getSettings, saveSettings, migrateSettings, isVideoDay, getVideo, saveVideo, patchVideo, createVideo, listVideos, videoForDate, forgetFiles, deleteVideo, markDone, doneTopics, getWeights, getRun, setRun, weekPlan, deepMerge };
