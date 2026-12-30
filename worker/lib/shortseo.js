'use strict';
/**
 * lib/shortseo.js — akeli Short ka title, description aur tags: WOHI LAFZ JO LOG YOUTUBE PAR LIKHTE HAIN (malik 2026-12-29:
 * "title bhi tags bhi description bhi strong nahi … SEO ke mutabiq … jo run kar rahe hon title"). Pehle AI ko na search ka
 * pata tha na chalne wale titles ka: saanp ki Short ka title "The African Egg-Eating Snake" bana (sirf janwar ka naam).
 *   findSearches  YouTube ke search box ki America wali searches (lib/suggest.js, muft, key nahi)
 *   findRunning   isi janwar ki woh Shorts jo sab se zyada dekhi gayin, title aur views (YouTube Data API, channel ki apni
 *                 ijazat; connect na ho to chup chaap khaali). Sirf andaz seekhne ke liye, naqal nahi: titleWhy rad karta hai
 *   titleWhy      code ki jaanch: janwar ka naam, talash ke lafz shuru mein, sirf naam nahi, lambai, hindsa script mein ho
 *   tagsOf        tags = asli searches + janwar + AI ke
 * Koi hissa throw nahi karta: SEO ki wajah se Short nahi rukti.
 */
const { log, MOCK } = require('./core');

const MAX_TITLE = 60;
const MAIN_WITHIN = 45; // phone par title ka itna hissa pakka nazar aata hai
const TAGS = 15;
const TAG_CHARS = 420; // YouTube ki hadd 500
const clean = (s) => String(s || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
const low = (s) => clean(s).toLowerCase();
const STOP = new Set('the a an of in on at and or to is are was were be been its it this that these those with from for by as do does did can has have than then so very most more their his her they you your how why what when who which'.split(' '));
const wordsOf = (s) => (low(s).match(/[a-z0-9]+/g) || []).filter((w) => !STOP.has(w));
/** swallows / swallowing / swallowed, snake / snakes, wolf / wolves → ek hi lafz */
const stem = (w) => (w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w.replace(/s$/, '')).replace(/e$/, '').replace(/y$/, 'i').replace(/v$/, 'f').replace(/([a-z])\1$/, '$1').slice(0, 6);
const NUMBER = { 2: 'two|twice|double', 3: 'three|triple', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 100: 'hundred', 1000: 'thousand' };
const stems = (s) => new Set(wordsOf(s).map(stem));
// doosri zaban, bachon wali, ya kisi aur cheez ki talash (paalna, khareedna, cartoon): hamari Short us ka jawab nahi
const OFF = /\b(hindi|urdu|telugu|tamil|bangla|bengali|malayalam|kannada|marathi|punjabi|spanish|arabic|kids?|toddlers?|preschool\w*|nursery|class \d+|blender|animation|animated|asmr|roblox|minecraft|drawing|toy|toys|pet|pets|care|enclosure|tank|setup|for sale|magnets?|incubator|terrarium|breeding|cutting|edit|price|recipe|tattoo|costume|plush)\b/i;

const animalOf = (video) => clean(video?.script?.clipfit?.action?.animal || '');

function seedsOf(video) {
  const s = video?.script || {};
  const act = s.clipfit?.action || {};
  const animal = low(animalOf(video));
  const head = animal.split(' ').pop();
  const title = wordsOf(s.title_working || video?.idea?.title_en).slice(0, 5).join(' ');
  const out = [];
  for (const x of [act.search?.[0], act.search?.[1], animal, animal && `${animal} facts`, act.action && head ? `${head} ${act.action}` : '', title, video?.idea?.search_terms?.[0]]) {
    const t = low(x).replace(/[^a-z0-9 '-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length >= 3 && t.length <= 60 && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 6);
}

async function findSearches(video, io = {}) {
  if (MOCK && !io.lookup) return [];
  const seeds = seedsOf(video);
  if (!seeds.length) return [];
  try {
    const own = low(`${video?.script?.title_working || ''} ${animalOf(video)}`);
    const r = await (io.lookup || require('./suggest').lookup)(seeds, { gl: 'US', topic: own, cache: false, keep: 24 });
    const found = (r?.found || []).map((x) => low(x.text)).filter((x) => x && !(OFF.test(x) && !own.includes(OFF.exec(x)[1].toLowerCase()))).slice(0, 14);
    log(`short seo: YouTube ki ${found.length} asli searches${found.length ? ` — ${found.slice(0, 6).join(' | ')}` : ''}`);
    return found;
  } catch (e) {
    log(`short seo: searches nahi milin (${String(e.message).slice(0, 120)})`);
    return [];
  }
}

/** Isi janwar ki sab se zyada dekhi gayi angrezi Shorts: [{ title, views }] */
async function findRunning(video, io = {}) {
  const animal = animalOf(video);
  if (!animal || (MOCK && !io.top)) return [];
  try {
    const YT = require('./youtube');
    if (!io.top && !YT.connected()) return [];
    const q = video?.script?.clipfit?.action?.search?.[0] || `${animal} facts`;
    const list = await (io.top || YT.topShorts)(q);
    const head = stem(low(animal).split(' ').pop());
    const seen = new Set();
    const out = (list || []).map((v) => ({ title: clean(String(v.title || '').replace(/#\S+/g, '').replace(/[^\x20-\x7e’‘“”—–]/g, ' ')), views: Number(v.views) || 0 }))
      .filter((v) => v.title.length >= 12 && v.title.length <= 100 && v.views >= 10000 && stems(v.title).has(head) && !seen.has(low(v.title)) && seen.add(low(v.title)))
      .sort((a, b) => b.views - a.views).slice(0, 8);
    log(`short seo: ${out.length} chalti hui Shorts ke titles${out.length ? ` — ${out.slice(0, 3).map((v) => `"${v.title}" (${v.views})`).join(' | ')}` : ''}`);
    return out;
  } catch (e) {
    log(`short seo: chalte hue titles nahi mile (${String(e.message).slice(0, 120)})`);
    return [];
  }
}

/** Title kyun nahi chalega ('' = theek). main = asal search; o: { animal, script, running, banned } */
function titleWhy(title, main, o = {}) {
  const t = clean(title);
  const lines = (o.script?.lines || []).map((l) => l.text_roman || '').join(' ');
  if (t.length < 20) return 'too short';
  if (t.length > MAX_TITLE) return `longer than ${MAX_TITLE} characters`;
  if (/[^\x20-\x7e’‘“”—–]/.test(t) || /[#]/.test(t)) return 'has an emoji, a hashtag or a foreign letter';
  if (/^[a-z]/.test(t) || (t.match(/\b[A-Z]{4,}\b/g) || []).length) return 'is not in normal title capitals';
  const bad = (o.banned || []).find((w) => new RegExp(`\\b${w.replace(/[^\w ']/g, '')}\\b`, 'i').test(t));
  if (bad) return `uses the shock word "${bad.toLowerCase()}"`;
  const has = stems(t);
  const animal = o.animal || '';
  if (animal && !has.has(stem(low(animal).split(' ').pop()))) return `does not name the animal (${animal})`;
  const name = stems(animal);
  if (animal && [...has].filter((w) => !name.has(w)).length < 2) return 'is only the animal\'s name: it does not say what is surprising';
  const mine = [...stems(main)];
  const early = stems(t.slice(0, MAIN_WITHIN));
  if (mine.length && mine.filter((w) => early.has(w)).length < Math.min(2, mine.length)) return `does not have the words people type ("${main}") at its start`;
  const num = (t.match(/\d+(?:[.,]\d+)*/g) || []).find((n) => !lines.includes(n) && !(NUMBER[n] && new RegExp(`\\b(?:${NUMBER[n]})\\b`, 'i').test(lines)));
  if (lines && num) return `the number ${num} is not in the narration`;
  if ((o.running || []).some((v) => low(v.title) === low(t))) return 'is a copy of another channel\'s title';
  return '';
}

function tagsOf({ main, delivered = [], ai = [], animal = '' }) {
  const out = [];
  let chars = 0;
  for (const x of [main, ...delivered, ...ai, animal, animal && `${animal} facts`, 'animal facts', 'wildlife']) {
    const t = low(String(x || '').replace(/[#,"]/g, ' ')).slice(0, 40).trim();
    if (t.length < 3 || out.includes(t) || out.length >= TAGS || chars + t.length + 2 > TAG_CHARS) continue;
    out.push(t);
    chars += t.length + 2;
  }
  return out;
}

/**
 * AI se poochho (ask(prompt extra) → data), title jaancho; theek na ho to EK dafa aur, wajah bata kar. Wapas: cleanSeo ko
 * jane wala jawab { title, description, hashtags, tags, pinned_comment } + { main, searches, running }.
 */
async function make(video, settings, { ask, io = {} }) {
  const prompts = require('./prompts');
  const animal = animalOf(video);
  const [searches, running] = await Promise.all([findSearches(video, io), findRunning(video, io)]);
  const base = { idea: video.idea, script: video.script, channel: settings.channel, animal, searches, running };
  const pickOf = (d) => {
    const n = Number(d?.main_pick);
    return (Number.isInteger(n) && searches[n - 1]) || low(d?.topic_phrase).slice(0, 60);
  };
  let d = {};
  let main = '';
  let title = '';
  const rejected = [];
  // malik ki apni script (lib/ownshort.js): us ka title theek ho to wohi rehta hai; description aur tags phir bhi asli searches se
  const mine = clean(video.own_script?.title || '');
  const keepMine = mine && !titleWhy(mine, '', { animal, script: video.script, banned: prompts.BANNED_WORDS });
  for (let k = 0; k < 2 && !title; k++) {
    let got;
    try {
      got = (await ask(prompts.shortSeo({ ...base, rejected }))) || {};
    } catch (e) {
      log(`short seo: AI se nahi bana (${String(e.message).slice(0, 200)})${k ? '' : ' — title aur description script se'}`);
      break;
    }
    if (!k || !d.description) d = got;
    main = pickOf(got) || main;
    if (keepMine) {
      title = mine;
      log(`short seo: title malik ka hi rakha — "${mine}"`);
      break;
    }
    for (const t of [...(Array.isArray(got.titles) ? got.titles : []), got.title].map(clean).filter(Boolean)) {
      const why = titleWhy(t, main, { animal, script: video.script, running, banned: prompts.BANNED_WORDS });
      if (!why) {
        title = t;
        break;
      }
      rejected.push({ title: t, why });
      log(`short seo: title nahi liya "${t}" — ${why}`);
    }
  }
  const delivered = (Array.isArray(d.delivered) ? d.delivered : []).map((n) => searches[Number(n) - 1]).filter(Boolean);
  // dono dafa koi title poora nahi utra: script ka apna title, warna AI ka pehla (jhoota hindsa / naqal kabhi nahi)
  const working = clean(video.script?.title_working || '');
  if (!title && rejected.length && titleWhy(working, '', { animal, script: video.script })) title = rejected.find((r) => !/number|copy|shock|longer|emoji/.test(r.why))?.title || '';
  return { data: { ...d, title: title || working, tags: tagsOf({ main, delivered, ai: Array.isArray(d.tags) ? d.tags : [], animal }) }, main, searches: searches.slice(0, 12), running };
}

module.exports = { make, findSearches, findRunning, seedsOf, titleWhy, tagsOf, stem, clean, OFF, MAX_TITLE, TAGS };
