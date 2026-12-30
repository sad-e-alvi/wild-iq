'use strict';
/**
 * trending.js — robot khud dekhta hai ke America mein is waqt kaun si animal Shorts chal rahi hain, aur un ke JANWAR /
 * MAUZU par hamari apni Short ke ideas banata hai (malik 2026-12-30: "wild mai ai khud he wo video ya shorot dhond kr
 * bnaye", phir plan par "bnao").
 *
 * Kisi channel ki naqal nahi: doosri Short se sirf yeh liya jata hai ke log is waqt kya dekh rahe hain. Title, script,
 * awaaz, clips aur baat (angle) sab hamare. Kisi ke title se milta julta title code yahin rad karta hai (copyOf).
 *
 *   1. running(): har chalu category ki ek talash (YouTube API, sirf US, angrezi, pichhle 30 din, sab se zyada views).
 *      Ek talash = 102 units; din mein 4 talash = ~410 units (rozana ki muft hadd 10,000).
 *   2. AI (muft Gemini) un mauzuon par ideas likhta hai; code dekhta hai: category chalu, naqal nahi, safety, woh janwar
 *      hamari pichhli Shorts mein abhi abhi nahi aaya, aur woh sach mein kisi chalti hui Short mein hai.
 *   3. db "trend:<date>" (7 din). Dashboard → Ideas → "Trending in the USA"; run.js autoShort (switch: settings.auto_short.on).
 *
 * YouTube jura na ho, ya kuch na mile: ideas khaali aur wajah (note); koi ghalti upar nahi jati.
 */
const { db } = require('./db');
const { CATEGORIES } = require('./categories');
const { todayPK, uid, log, clamp, norm, MOCK } = require('./core');

const DAYS = 30; // itne din ke andar upload hui Shorts
const MIN_VIEWS = 50000;
const MAX_SEC = 90;
const KEEP = 24; // AI ko itni chalti hui Shorts dikhti hain
const RECENT_SHORTS = 8; // hamari itni pichhli Shorts ka janwar dobara nahi
const LATEST = 'trend-latest';
const SAME_TITLE = 0.6; // title ke itne lafz mil jayein = naqal

// Har category ki talash; roz agli wali (din ke number se). Lafz woh jo log aur Shorts wale waqai likhte hain.
const QUERIES = {
  predators: ['lion facts', 'tiger facts', 'big cats wildlife', 'wolf facts', 'leopard hunting', 'bear facts'],
  versus: ['animal vs animal who would win', 'lion vs tiger', 'gorilla vs bear', 'strongest animal battle facts'],
  danger: ['most dangerous animals', 'deadliest animal facts', 'crocodile facts', 'hippo facts'],
  records: ['strongest animal in the world', 'biggest animal in the world', 'fastest animal facts', 'strongest bite force'],
  ocean: ['shark facts', 'orca facts', 'whale facts', 'deep sea creatures'],
};
const queryFor = (c, day) => {
  const list = QUERIES[c.id] || [`${String(c.label).toLowerCase()} facts`];
  return list[day % list.length];
};

// Hamare kaam ki nahi: bachon ke geet, cartoon, game, AI ki banayi, doosri zaban
const OFF = /\b(cartoons?|animat\w+|roblox|minecraft|gta|fortnite|game(?:play)?|nursery|rhymes?|songs?|for kids|toddlers?|drawing|coloring|lego|toys?|dinosaurs?|movies?|trailer|ai generated|sora|hindi|urdu|telugu|tamil|bangla|bengali|spanish|arabic|memes?|ringtone)\b/i;
const plain = (s) => String(s || '').replace(/#\S+/g, ' ').replace(/[^\x20-\x7e’‘“”—–]/g, ' ').replace(/\s+/g, ' ').trim();
const latinShare = (s) => {
  const t = String(s || '').replace(/#\S+/g, '').replace(/[\s\d\p{P}\p{S}\p{M}]/gu, '');
  return t ? (t.match(/[a-z]/gi) || []).length / t.length : 0;
};

const STOP = new Set('the a an of in on at to is are was and or vs versus with for from by this that its it how why what who when which most more than do does can you your facts fact animal animals world'.split(' '));
const stem = (w) => w.replace(/(?:ies)$/, 'y').replace(/(?:sses|shes|ches|xes)$/, (x) => x.slice(0, -2)).replace(/([^s])s$/, '$1');
const stems = (s) => new Set((String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !STOP.has(w)).map(stem));
/** Janwar ka asal lafz: "black panther" → panther, "Wolves" → wolf ke qareeb ("wolve") — dono taraf yahi function */
const headOf = (animal) => stem((String(animal || '').toLowerCase().match(/[a-z]{3,}/g) || []).pop() || '');

/** Kisi aur ke title ki naqal? Do titles ke khaas lafz kitne ek jaise hain (0..1) */
function likeness(a, b) {
  const x = stems(a);
  const y = stems(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}
const copyOf = (title, list) => list.find((v) => norm(v.title) === norm(title) || likeness(title, v.title) >= SAME_TITLE) || null;

/** Score 1..99: us mauzu ki sab se tez Short roz ke kitne views le rahi hai (1,000 = 60, 100,000 = 90) */
const scoreOf = (perDay) => Math.round(clamp(15 * Math.log10(Math.max(1, perDay)) + 15, 1, 99));

/** Is waqt chalti hui Shorts: [{ id, title, channel, views, days, per_day, group, url }], tez pehle */
async function running(groups, { io = {}, now = Date.now(), mine = '' } = {}) {
  const YT = require('./youtube');
  const search = io.search || YT.runningShorts;
  const day = Math.floor(now / 864e5);
  const seen = new Set();
  const out = [];
  let failed = 0;
  let why = '';
  for (const g of groups) {
    const q = queryFor(g, day);
    let list = [];
    try {
      list = (await search(q, { days: DAYS })) || [];
    } catch (e) {
      failed++;
      why = String(e.message).slice(0, 140);
      log(`trending: "${q}" nahi mili (${why})`);
      continue;
    }
    let n = 0;
    for (const v of list) {
      const title = plain(v.title);
      if (!v.id || seen.has(v.id) || (mine && v.channel_id === mine)) continue;
      if (title.length < 10 || latinShare(v.title) < 0.9 || OFF.test(v.title) || Number(v.views) < MIN_VIEWS || !(Number(v.secs) > 0 && Number(v.secs) <= MAX_SEC)) continue;
      seen.add(v.id);
      const days = Math.max(1, (now - (Date.parse(v.at) || now)) / 864e5);
      out.push({ id: v.id, title: title.slice(0, 100), channel: plain(v.channel).slice(0, 60), views: Number(v.views), days: Math.round(days), per_day: Math.round(Number(v.views) / days), group: g.id, url: `https://www.youtube.com/shorts/${v.id}` });
      n++;
    }
    log(`trending: "${q}" → ${n}/${list.length} Shorts kaam ki`);
  }
  if (failed && failed === groups.length) throw new Error(why || 'YouTube ne jawab nahi diya');
  return out.sort((a, b) => b.per_day - a.per_day);
}

/** Hamari pichhli Shorts: { titles, animals } (animals = sirf aakhri RECENT_SHORTS) */
function ours(videos) {
  const list = (videos || []).filter((v) => v.kind === 'short' && !v.replaced);
  const titleOf = (v) => v.seo?.titles?.[v.seo?.chosen_title || 0] || v.script?.title_working || v.idea?.title_en || v.idea?.title_roman || '';
  return {
    titles: list.map(titleOf).filter(Boolean).slice(0, 60),
    animals: new Set(list.slice(0, RECENT_SHORTS).flatMap((v) => v.script?.clipfit?.action?.animals || [v.script?.clipfit?.action?.animal || v.idea?.animal]).filter(Boolean).map(headOf)),
  };
}

/** AI ke ideas → hamare ideas; wapas { ideas, dropped: [wajah] } */
function cleanIdeas(data, { list, groups, videos = [], date = todayPK() }) {
  const safety = require('./safety');
  const mine = ours(videos);
  const on = new Set(groups.map((g) => g.id));
  const dropped = [];
  const used = new Set();
  const ideas = [];
  for (const x of Array.isArray(data?.ideas) ? data.ideas : []) {
    const title = plain(x?.title_en || x?.title).slice(0, 80);
    if (!title) continue;
    const animals = (Array.isArray(x.animals) ? x.animals : [x.animal]).map((a) => plain(a).toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 2);
    const heads = animals.map(headOf).filter(Boolean);
    // saboot: jis chalti hui Short ka number AI ne diya us mein yeh janwar sach mein hai
    const from = [...new Set((Array.isArray(x.from) ? x.from : [x.from]).map(Number))].map((n) => list[n - 1]).filter((v) => v && heads.some((h) => stems(v.title).has(h)));
    const best = from.sort((a, b) => b.per_day - a.per_day)[0];
    const key = heads.slice().sort().join('+');
    const why = !on.has(x.category) ? 'category band'
      : !heads.length || !heads.some((h) => stems(title).has(h)) ? 'title mein janwar nahi'
      : !best ? 'kisi chalti Short mein yeh janwar nahi'
      : used.has(key) ? 'yeh janwar upar aa chuka'
      : heads.every((h) => mine.animals.has(h)) ? 'is janwar par abhi abhi Short bani hai'
      : copyOf(title, list) ? `kisi aur ke title jaisa ("${copyOf(title, list).title.slice(0, 50)}")`
      : mine.titles.some((t) => norm(t) === norm(title) || likeness(title, t) >= 0.8) ? 'hum bana chuke hain'
      : safety.hardRule(`${title}. ${x.angle || ''} ${x.hook || ''}`).length ? 'safety ka qaida'
      : '';
    if (why) {
      dropped.push(`"${title.slice(0, 50)}": ${why}`);
      continue;
    }
    used.add(key);
    ideas.push({
      id: `tr-${date.replace(/-/g, '')}-${uid(3)}`,
      title_roman: title, title_en: title, category: x.category, kind: 'trend', animal: animals[0],
      angle: plain(x.angle).slice(0, 300), hook: plain(x.hook).slice(0, 200), why_now: '',
      search_terms: (Array.isArray(x.search_terms) ? x.search_terms : []).map((t) => plain(t).slice(0, 60)).filter(Boolean).slice(0, 5),
      products: [], score: scoreOf(best.per_day),
      trend: { views: best.views, days: best.days, per_day: best.per_day, url: best.url, count: from.length },
    });
  }
  ideas.sort((a, b) => b.trend.per_day - a.trend.per_day);
  return { ideas: ideas.slice(0, 8).map((i, k) => ({ ...i, rank: k + 1 })), dropped };
}

/** Poora kaam. Kabhi throw nahi karta: { date, at, ideas, seen, note } (db "trend:<date>") */
async function findTrending({ settings, videos = [], date = todayPK(), io = {}, now = Date.now() } = {}) {
  const prompts = require('./prompts');
  const pack = { date, at: new Date(now).toISOString(), ideas: [], seen: 0, note: '' };
  try {
    const groups = CATEGORIES.filter((c) => prompts.isOn(c, settings?.categories)).slice(0, 5);
    if (!groups.length) throw new Error('koi category chalu nahi');
    if (!io.search && !MOCK && !require('./youtube').connected()) throw new Error('YouTube jura nahi');
    const list = (await running(groups, { io, now, mine: settings?.youtube?.channel_id || '' })).slice(0, KEEP);
    pack.seen = list.length;
    if (!list.length) throw new Error('is waqt koi khaas chalti hui Short nahi mili');
    log(`trending: ${list.length} chalti hui Shorts — ${list.slice(0, 4).map((v) => `"${v.title.slice(0, 50)}" (${v.per_day}/din)`).join(' | ')}`);
    const llm = io.llm || require('./llm').llmJson;
    const { data } = await llm({ kind: 'trending', system: prompts.system(settings?.channel || {}), prompt: prompts.trending({ list, groups, done: ours(videos).titles, recent: [...ours(videos).animals] }), temperature: 0.8 });
    const { ideas, dropped } = cleanIdeas(data, { list, groups, videos, date });
    if (dropped.length) log(`trending: ${dropped.length} ideas hata diye — ${dropped.slice(0, 6).join(' · ')}`);
    log(`trending: ${ideas.length} ideas${ideas.length ? ` — ${ideas.slice(0, 4).map((i) => `"${i.title_en}" (${i.score})`).join(' | ')}` : ''}`);
    if (!ideas.length) throw new Error('is dafa koi naya mauzu nahi mila');
    pack.ideas = ideas;
  } catch (e) {
    pack.note = String(e.message).slice(0, 200);
    log(`trending: ideas nahi bane (${pack.note})`);
    const old = await db.get(`trend:${date}`).catch(() => null);
    if (old?.ideas?.length) return old; // aaj ki achhi fehrist nakam talash se nahi mit'ti
  }
  await db.set(`trend:${date}`, pack, 7 * 86400);
  await db.set(LATEST, pack, 7 * 86400);
  return pack;
}

/** Sab se taza fehrist. Apni key: /api/state har baar parhta hai, is liye ek hi sawal (Upstash ki hadd) */
const latest = () => db.get(LATEST);

/** Idea id se: roz ke ideas ("ideas:") ya trending ("trend:") — dono jagah */
async function ideaById(id) {
  const packs = await db.getMany(await db.keys(String(id).startsWith('tr-') ? 'trend:' : 'ideas:'));
  return packs.flatMap((p) => p?.ideas || []).find((i) => i.id === id) || null;
}

module.exports = { findTrending, running, cleanIdeas, ours, likeness, copyOf, scoreOf, headOf, latest, ideaById, queryFor, QUERIES, RECENT_SHORTS };
