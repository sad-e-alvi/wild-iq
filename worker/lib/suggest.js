'use strict';
/**
 * suggest.js — log YouTube par is mauzu ko kin lafzon mein dhoondte hain.
 *
 * Zariya: YouTube ke search box ke suggestions (wohi jo likhte waqt neeche aate hain). Muft, koi key nahi. Yeh koi
 * rasmi API nahi, is liye yahan ki har nakami ka matlab sirf "suggestions nahi mile" hai: video kabhi is se fail nahi hoti.
 *
 * 2026-12-14 ko azmaya (aam sawal, laptop se): jawab JSON hai — ["sawal", ["suggestion", …], …], UTF-8.
 *   - Teen sawal ek saath bheje to agle paanch latak gaye; 2.5 second ke waqfe par sab 0.2–0.7 s mein aaye.
 *     Is liye sawal ek ek kar ke, waqfe ke saath; do lagataar nakamiyon par ruk jata hai.
 *   - "khaufnak jagah" likhne par log asal mein "khofnak jagah" likhte hain: suggestions asli hijje batate hain.
 *   - "<naam> in urdu" par "history in urdu", "documentary in urdu", "mystery in urdu" aate hain; "<naam> ki" par
 *     "ki kahani", "ki history". Urdu aur Hindi likhai mein bhi suggestions hain, magar Roman mein sab se zyada.
 *   - Aadhe suggestions film/gaane/drawing ke hote hain (NOISE): woh hamari video ke nahi.
 */
const { db } = require('./db');
const { MOCK, sleep, log, hash, todayPK } = require('./core');

const ENDPOINT = 'https://suggestqueries.google.com/complete/search';
const GAP = 1300; // do sawalon ke beech (ms)
const TIMEOUT = 7000;
const MAX_ASK = 8; // ek video ke liye zyada se zyada itne sawal
const KEEP = 14; // prompt aur record mein itne phrases
const CACHE_SEC = 7 * 86400;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const low = (s) => clean(s).toLowerCase();

// Doosri qism ki cheez dhoondne wale lafz (film, gaana, tasveer, imtihan ke notes…): facts ki video in ka jawab nahi
const NOISE = /\b(movie|movies|film|films|filmein|picture|pictures|song|songs|gana|gaana|gaan|trailer|teaser|drama|dramay|serial|episode|cartoon|game|games|gameplay|status|ringtone|lyrics|download|drawing|sketch|wallpaper|essay|meaning|mcqs?|notes|funny|comedy|tiktok|whatsapp|remix|dj|naat|qawwali|pdf|book|dubbed|boy|girl|tasvir|tasveer|photos?|images?)\b/i;
// Wohi (film, gaana, drama, cartoon) Urdu aur Hindi likhai mein
const NOISE_SCRIPT = /(فلم|مووی|گانا|گانے|ڈرامہ|ڈراما|کارٹون|फिल्म|फ़िल्म|मूवी|गाना|गाने|सॉन्ग|ड्रामा|कार्टून)/;
// Hamari qism ki video dhoondne wale lafz
const GOOD = /\b(history|story|kahani|kahaniyan|documentary|mystery|raaz|haqeeqat|haqiqat|sach|sachai|facts?|explained|urdu|hindi|kya hai|kyun|kyu|kaise|kaisay|real|true|truth|secrets?|tareekh|tarikh|dastan|waqia|waqiya)\b/i;

const scriptOf = (s) => (/\p{Script=Devanagari}/u.test(s) ? 'hindi' : /\p{Script=Arabic}/u.test(s) ? 'urdu' : 'latin');

/**
 * Ek sawal → suggestions ki list. Nakami (timeout, 4xx/5xx, JSON nahi) → null, taake bulane wala gin sake aur cache na kare.
 */
async function ask(q, { hl = 'en', gl = 'PK', timeout = TIMEOUT } = {}) {
  const url = `${ENDPOINT}?client=firefox&ds=yt&hl=${hl}&gl=${gl}&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', accept: '*/*' }, signal: ctl.signal });
    if (!res.ok) return null;
    const j = JSON.parse(await res.text());
    if (!Array.isArray(j) || !Array.isArray(j[1])) return null;
    return j[1].filter((x) => typeof x === 'string').map(clean).filter((x) => x && x.length <= 80).slice(0, 12);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const STOP = new Set('the a an of in on at and or to is are was were why how what when who that this these those with from for ki ka ke ko mein main se aur jo hai hain tha thi the kya kyun kyu kaise woh wo yeh ye par pe ek aik bhi hi to tak ne'.split(' '));
const wordsOf = (s) => low(s).replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean);

/** Title ka pehla hissa ("Titanic Kyun Dooba? 160 Minute Ki Kahani" → "Titanic Kyun Dooba") */
const firstClause = (t) => clean(t).split(/\s*[?!:|–—]\s*|\s+-\s+/).map(clean).find((c) => c.split(' ').length >= 2) || clean(t);
/**
 * Video ke apne title ke khaas lafz (jorne wale lafz aur ginti ke baghair). Script ne title badla ho (title_changed:
 * research ne idea ka dawa nahi mana) to idea ka title nahi ginta: woh us video ka hai jo bani hi nahi.
 */
function ownWords(video) {
  const s = video?.script || {};
  const titles = [s.title_working, s.title_en];
  if (!s.title_changed || !titles.some(Boolean)) titles.push(video?.idea?.title_roman, video?.idea?.title_en);
  return new Set(titles.flatMap(wordsOf).filter((w) => !STOP.has(w) && !/^\d+$/.test(w)));
}

/**
 * Video ke liye sawal (seeds), sab se kaar-amad pehle:
 *   mauzu ka angrezi naam · Roman Urdu title ke pehle lafz · "<naam> in urdu" · video ki asli cheezein
 *   (visuals.subjects) · "<naam> ki" · title ginti samet · angrezi title.
 * Mauzu ka angrezi naam = idea ka research wala lafz (search_terms) SIRF jab us ka koi khaas lafz video ke apne title
 * mein ho. 2026-12-14: "Raat 3 Baje Ki Awazein" (ek wazahat) ke idea ka lafz "true horror stories" tha — us par poochha
 * to wohi suggestions upar aaye aur title ghalat wade par ban gaya. Na mile to angrezi title ka pehla hissa.
 */
function seedsFor(video) {
  const idea = video.idea || {};
  const out = [];
  const add = (s) => {
    const t = low(s);
    if (t && t.length >= 3 && t.length <= 60 && !out.includes(t)) out.push(t);
  };
  const own = ownWords(video);
  const term = (Array.isArray(idea.search_terms) ? idea.search_terms : []).map(clean).find((t) => wordsOf(t).some((w) => own.has(w))) || '';
  // angrezi title ka pehla hissa: shuru ki ginti ("5 haunted places …") aur dum ke jorne wale lafz hata kar, 5 lafz tak
  let en = wordsOf(firstClause(video.script?.title_en || (video.script?.title_changed ? '' : idea.title_en))); // badle hue title par idea ka angrezi title nahi
  if (/^\d+$/.test(en[0] || '')) en = en.slice(1);
  en = en.slice(0, 5);
  while (en.length > 1 && STOP.has(en[en.length - 1])) en = en.slice(0, -1);
  const english = en.join(' ');
  const core = low(term) || english;
  // Roman Urdu: title ka pehla hissa, ginti ke baghair pehle chaar lafz ("Pakistan Ki 5 Khaufnak Jagahein" → "pakistan ki khaufnak jagahein")
  const all = wordsOf(firstClause(video.script?.title_working || idea.title_roman));
  const roman = all.filter((w) => !/^\d+$/.test(w));
  // zyada lines wali cheez pehle. lines record mein ginti hai (visuals.js); purani shakal list thi — dono parhi jati hain
  const count = (x) => (Array.isArray(x?.lines) ? x.lines.length : Number(x?.lines) || 0);
  const subjects = [...(video.visuals?.subjects || [])].sort((a, b) => count(b) - count(a)).map((x) => clean(x.name)).filter(Boolean);
  add(core);
  add(roman.slice(0, 4).join(' '));
  if (core) add(`${core} in urdu`);
  add(subjects[0]);
  // "<naam> ki" par "ki kahani / ki history" aate hain: naam chhota ho to wohi, warna video ki pehli asli cheez
  const named = core && core.split(' ').length <= 2 ? core : low(subjects[0]);
  if (named) add(`${named} ki`);
  add(subjects[1]);
  add(subjects[2]);
  if (all.length !== roman.length) add(all.slice(0, 4).join(' ')); // ginti samet bhi ("raat 3 baje ki": yahan hindsa phrase ka hissa hai)
  add(english);
  if (roman.length > 3) add(roman.slice(0, 3).join(' '));
  return out.slice(0, MAX_ASK);
}

/**
 * Lambi video ke angrezi sawal (malik 2026-12-28: "long video ... rank wala ho acha SEO wala"; channel America ke liye hai).
 * Pehle yahan seedsFor chalta tha: "tiger facts in urdu", "tiger ki" — aur Pakistan ki searches. Mauzu ka lafz (jis search par
 * title bana), title ke khaas lafz, phir video ke pehle do janwar.
 */
function seedsUS(video) {
  const idea = video?.idea || {};
  const s = video?.script || {};
  const own = ownWords(video);
  const out = [];
  const add = (x) => {
    const t = low(x).replace(/[^a-z0-9 '-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length >= 3 && t.length <= 60 && !out.includes(t)) out.push(t);
  };
  for (const t of [idea.search, ...(Array.isArray(idea.search_terms) ? idea.search_terms.slice(0, 2) : [])]) if (wordsOf(t || '').some((w) => own.has(w))) add(t);
  // "6 Tiger Facts That Sound Made Up" → "tiger facts": wade wala hissa koi nahi likhta
  const head = firstClause(s.title_working || s.title_en || idea.title_en || idea.title_roman).split(/\s(?:that|which|who|with|you|most|can|are)\s/i)[0];
  add(wordsOf(head).filter((w) => !STOP.has(w) && !/^\d+$/.test(w)).slice(0, 4).join(' '));
  const animals = s.clipfit?.action?.animals || [];
  for (const a of animals.slice(0, animals.length === 1 ? 1 : 2)) add(`${a} facts`);
  return out.slice(0, 5);
}

/** Isi mauzu ki sab se zyada dekhi gayi angrezi videos (4–20 minute, America): [{ title, views }]. Connect na ho / nakami = khaali */
async function runningTitles(video, seeds, io = {}) {
  if (MOCK && !io.top) return [];
  try {
    const YT = require('./youtube');
    if (!io.top && !YT.connected()) return [];
    const { clean: plain, OFF, stem } = require('./shortseo');
    // mauzu ke lafz ("tiger"), "facts" jaisa aam lafz nahi; aam hi hon ("6 Animals …") to wohi
    const all = [...ownWords(video)];
    const some = all.filter((w) => !/^(?:facts?|animals?|top|best|things?|ways?|sound|made|up|people|know|world|earth|real|amazing|surprising|incredible)$/.test(w));
    const own = new Set((some.length ? some : all).map(stem));
    const seen = new Set();
    return ((await (io.top || YT.topVideos)(seeds[0])) || [])
      .map((v) => ({ title: plain(String(v.title || '').replace(/#\S+/g, '').replace(/[^\x20-\x7e’‘“”—–]/g, ' ')), views: Number(v.views) || 0 }))
      .filter((v) => v.title.length >= 15 && v.title.length <= 100 && v.views >= 20000 && !OFF.test(v.title) && wordsOf(v.title).some((w) => own.has(stem(w))) && !seen.has(low(v.title)) && seen.add(low(v.title)))
      .sort((a, b) => b.views - a.views).slice(0, 8);
  } catch (e) {
    log(`seo: chalte hue titles nahi mile (${String(e.message).slice(0, 120)})`);
    return [];
  }
}

/**
 * Sawal bhejo (ek ek kar ke) aur jo mila use chhaan kar darja do.
 * wapas: { found: [{ text, seed, pos, score }], asked, failed, scripts: { latin, urdu, hindi } }
 * opts: gap / timeout (test ke liye), cache: false, topic: woh lafz jo mauzu mein khud hain (un par NOISE nahi lagta,
 * aur jis suggestion mein video ke title ka koi khaas lafz ho woh upar aata hai)
 */
async function lookup(seeds, opts = {}) {
  const gap = opts.gap ?? GAP;
  const topic = low(`${opts.topic || ''} ${seeds.join(' ')}`);
  const own = new Set(wordsOf(opts.topic).filter((w) => !STOP.has(w) && !/^\d+$/.test(w)));
  const seen = new Map(); // text → { text, seed, pos, score, hits }
  let asked = 0;
  let failed = 0;
  let inRow = 0;
  for (const [si, seed] of seeds.slice(0, MAX_ASK).entries()) {
    const key = `yts:${hash(`${seed}|en|${opts.gl || 'PK'}`)}`;
    let list = opts.cache === false ? null : await db.get(key).catch(() => null);
    if (!Array.isArray(list)) {
      if (asked && gap) await sleep(gap);
      asked++;
      list = await ask(seed, opts);
      if (!list) {
        failed++;
        if (++inRow >= 2) break; // rok diya gaya ya net ka masla: baqi sawal bhi latkenge
        continue;
      }
      inRow = 0;
      if (opts.cache !== false) await db.set(key, list, CACHE_SEC).catch(() => {});
    }
    list.forEach((text, pos) => {
      const k = low(text);
      const bad = NOISE.exec(k);
      if (bad && !topic.includes(bad[1].toLowerCase())) return; // film / gaana / drawing: hamari video ka sawal nahi
      if (NOISE_SCRIPT.test(k) && !NOISE_SCRIPT.test(topic)) return;
      const cur = seen.get(k);
      if (cur) {
        cur.hits++;
        cur.score += 2;
        return;
      }
      // darja: suggestion jitna upar ho + hamari qism ka lafz ho + poore mauzu wale sawal (pehle teen seeds) ka ho +
      // us mein video ke apne title ka koi khaas lafz ho (warna "true horror stories" jaisa aam phrase sab se upar aa jata hai)
      seen.set(k, { text: k, seed, pos, hits: 1, score: 12 - Math.min(pos, 9) + (GOOD.test(k) ? 3 : 0) + (si < 3 ? 2 : 0) + (wordsOf(k).some((w) => own.has(w)) ? 4 : 0) });
    });
  }
  const found = [...seen.values()].sort((a, b) => b.score - a.score || a.pos - b.pos).slice(0, opts.keep || KEEP).map(({ hits, ...x }) => x);
  const scripts = { latin: 0, urdu: 0, hindi: 0 };
  for (const f of found) scripts[scriptOf(f.text)]++;
  return { found, asked, failed, scripts };
}

/**
 * Settings mein diye hue channels ki woh taza videos jo un ke apne ausat se zyada chalin (title ka andaz dekhne ke liye). Koi
 * channel na diya ho to khaali: pehle yahan do Urdu channels khud lag jate the (2026-12-29), angrezi video ke liye bekaar.
 */
async function competitorTitles(settings, n = 10) {
  const pickTop = (list) => (list || []).filter((v) => v.title && (v.ratio || 0) >= 1.2).sort((a, b) => b.ratio - a.ratio).slice(0, n).map((v) => ({ title: clean(v.title).slice(0, 110), channel: clean(v.channel), ratio: v.ratio }));
  if (MOCK) return pickTop(require('./mock').signals().competitors);
  const key = `ytc:${todayPK()}`;
  const hit = await db.get(key).catch(() => null);
  if (Array.isArray(hit)) return hit;
  if (!settings?.competitors?.length) return [];
  const { channelFeed } = require('./sources');
  const all = [];
  const work = (async () => {
    for (const id of settings.competitors) {
      try {
        all.push(...(await channelFeed(id)));
      } catch (e) {
        log('seo: competitor feed', id, e.message);
      }
    }
  })();
  let timer; // feeds latak jayein to 25 second se zyada intezar nahi (timer saaf, taake run us ki wajah se na ruke)
  await Promise.race([work, new Promise((r) => { timer = setTimeout(r, 25e3); })]);
  clearTimeout(timer);
  const out = pickTop(all);
  if (out.length) await db.set(key, out, 86400).catch(() => {});
  return out;
}

// MOCK (laptop, selftest): net ke baghair ek chhota namoona, taake poora rasta chale
const MOCK_FOUND = [
  { text: 'mh370 mystery in urdu', seed: 'mh370 in urdu', pos: 0, score: 15 },
  { text: 'mh370 ki kahani', seed: 'mh370 ki', pos: 0, score: 15 },
  { text: 'mh370 documentary in hindi', seed: 'mh370', pos: 2, score: 13 },
  { text: 'malaysia plane missing story', seed: 'mh370', pos: 4, score: 11 },
];

// Is run mein jis video (us ke idea) ke liye talash ho chuki: prompts.seo yahin se leta hai (promptFor), taake
// steps/seo.js ki AI wali line aur prompts.seo ka signature na badlein (un par doosra kaam bhi chal raha hai).
const KEPT = new WeakMap();
const keep = (video, search) => {
  if (video?.idea && typeof video.idea === 'object') KEPT.set(video.idea, search);
  return search;
};
/** prompts.seo ke liye: is idea ki talash ka block. Talash hui hi na ho (seedha prompt banaya gaya) to "kuch nahi mila" wala. */
function promptFor(idea) {
  return promptBlock(idea && typeof idea === 'object' ? KEPT.get(idea) : null);
}
/** Wohi, do hisson mein: { searches, titles } — prompt mein in ke beech video ka wada aur us ke hisse aate hain */
function piecesFor(idea) {
  return promptPieces(idea && typeof idea === 'object' ? KEPT.get(idea) : null);
}

/**
 * Seo qadam ke liye: { found, asked, failed, scripts, seeds, competitors, at }. Kabhi throw nahi karta.
 * Jawab is video ke idea ke saath yaad rakh liya jata hai (promptFor).
 */
async function searchTerms(video, settings, opts = {}) {
  const seeds = seedsUS(video);
  const empty = { found: [], asked: 0, failed: 0, scripts: { latin: 0, urdu: 0, hindi: 0 } };
  let got = empty;
  let competitors = [];
  try {
    if (MOCK && !opts.real) got = { ...empty, found: MOCK_FOUND, scripts: { latin: MOCK_FOUND.length, urdu: 0, hindi: 0 } };
    else if (seeds.length) {
      const { OFF } = require('./shortseo');
      const own = [...ownWords(video)].join(' ');
      got = await lookup(seeds, { gl: 'US', ...opts, topic: own, keep: 24 });
      // doosri zaban, bachon wali ya khilone / paalne ki searches: hamari video un ka jawab nahi
      got = { ...got, found: got.found.filter((f) => !(OFF.test(f.text) && !own.includes(OFF.exec(f.text)[1].toLowerCase()))).slice(0, KEEP) };
    }
  } catch (e) {
    log('seo: suggestions', e.message);
  }
  try {
    competitors = await competitorTitles(settings);
  } catch (e) {
    log('seo: competitor titles', e.message);
  }
  const running = seeds.length ? await runningTitles(video, seeds, opts) : [];
  log(`seo: search — ${got.found.length} phrases (${got.asked} sawal, ${got.failed} nakam), ${running.length + competitors.length} chale hue titles${got.found.length ? ` — ${got.found.slice(0, 5).map((f) => f.text).join(' | ')}` : ''}`);
  return keep(video, { ...got, seeds, competitors, running, at: new Date().toISOString() });
}

/**
 * Doosri likhaiyan: AI ne mauzu ka naam Urdu aur Hindi likhai mein de diya, ab wohi do naam bhi poocho. Is se har
 * video ke record par aata hai ke YouTube ne is mauzu ke Urdu / Hindi likhai wale naam par kuch dikhaya ya nahi
 * (search_terms.scripts: 0 = us likhai mein koi suggestion nahi), aur jo asli phrases milen woh tags mein jate hain.
 * `search` = searchTerms() ka jawab; wahi (bhar kar) wapas. Kabhi throw nahi.
 */
async function addScripts(search, { urdu, hindi } = {}, opts = {}) {
  const seeds = [clean(urdu), clean(hindi)].filter((s) => s && s.length <= 60 && scriptOf(s) !== 'latin');
  if (!seeds.length || (MOCK && !opts.real)) return search;
  if (search?.failed >= 2 && !search.found?.length) return search; // pehle hi sab sawal nakam rahe: dobara intezar nahi
  try {
    if (search?.asked && (opts.gap ?? GAP)) await sleep(opts.gap ?? GAP);
    const got = await lookup(seeds, { ...opts, keep: 6 });
    // sirf woh jo mauzu ke naam ko hi aage barhate hain ("<naam> ki kahani"): in par AI ka faisla nahi hota, is liye sakht chhanai
    const found = [...(search?.found || []), ...got.found.filter((f) => scriptOf(f.text) !== 'latin' && f.text.includes(low(f.seed)))];
    const scripts = { latin: 0, urdu: 0, hindi: 0 };
    for (const f of found) scripts[scriptOf(f.text)]++;
    return { ...search, found, scripts, asked: (search?.asked || 0) + got.asked, failed: (search?.failed || 0) + got.failed, seeds: [...(search?.seeds || []), ...seeds] };
  } catch (e) {
    log('seo: suggestions (Urdu / Hindi likhai)', e.message);
    return search;
  }
}

/**
 * Prompt ke do hisse: { searches: log kya likhte hain (kuch na mila ho to saaf bata do), titles: kaun se titles chale }.
 * prompts.seo in ke beech video ka wada aur us ke hisse rakhta hai, taake AI har phrase ko video ke saath parkhe.
 */
function promptPieces(search) {
  const found = search?.found || [];
  const comp = search?.competitors || [];
  const searches = found.length
    ? `REAL SEARCHES — what people type into YouTube around this topic (YouTube's own search suggestions; the spelling is the viewers' own). They show how viewers word things; many of them are about other videos than this one:\n${found.map((f, i) => `${i + 1}. ${f.text}`).join('\n')}`
    : 'REAL SEARCHES: none could be fetched today, so "phrases" is [] and "main_pick" is 0: your own topic_phrase (the 2-5 words a viewer in the USA would type for this topic) is the main phrase.';
  const run = search?.running || [];
  const most = run.length ? `TITLES ON THIS TOPIC THAT GOT THE MOST VIEWS in the USA. Learn how they promise something and which words they use; never copy one:\n${run.map((v) => `"${v.title}" (${v.views >= 1e6 ? `${Math.round(v.views / 1e5) / 10}M` : `${Math.round(v.views / 1e3)}K`} views)`).join('\n')}` : '';
  const near = comp.length ? `TITLES THAT WORKED on similar channels recently (number = views compared with that channel's usual video). Learn the pattern — length, language mix, how the promise is worded — and never copy a title or its topic:\n${comp.map((c) => `- [${c.ratio}x] ${c.title}${c.channel ? ` — ${c.channel}` : ''}`).join('\n')}` : '';
  return { searches, titles: [most, near].filter(Boolean).join('\n\n') };
}
/** Dono hisse ek saath (purani shakal) */
function promptBlock(search) {
  const p = promptPieces(search);
  return [p.searches, p.titles].filter(Boolean).join('\n\n');
}

module.exports = { ask, lookup, seedsFor, seedsUS, runningTitles, searchTerms, addScripts, competitorTitles, promptBlock, promptPieces, promptFor, piecesFor, scriptOf, NOISE, GOOD, MAX_ASK };
