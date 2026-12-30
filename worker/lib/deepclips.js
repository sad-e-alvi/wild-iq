'use strict';
/**
 * lib/deepclips.js — GEHRI TALASH, robot khud karta hai (malik 2026-12-23: "AB HAR VIDOE AISY HE DHONIDI CHYE GI US K
 * CLIPS?" → "KRDO"). Black panther ki do Shorts aam talash par ruk gayin; haath se chalayi gehri talash (lib/clipfill.js)
 * ne 29 clips dhoond li. Ab har video mein:
 *   1. Pehle aam talash, jaise pehle (lib/clipfit.js awaaz se pehle, steps/visuals.js clips ke qadam mein).
 *   2. Jahan clips kam: is video ke janwar (ek Gemini sawal: naam, doosre naam, shakal, kaun si lines us ki) aur har us
 *      janwar par clipfill ki talash — kai naam, Pixabay ke safhe + Wikimedia Commons, sirf woh clips jin ke tags / naam
 *      janwar ka lafz lein, aur aankh sirf yeh dekhti hai ke ASLI zinda janwar saaf dikhta hai (line ki choti baat nahi).
 *   3. Phir bhi kam (clipfit): awaaz se PEHLE ruk jao — awaaz ka paisa nahi lagta (clipfit.js ka aakhri hissa).
 * Natija db mein 7 din (deep:<hash>, khaali natija 1 din): visuals wohi clips dobara bina Gemini ke leta hai.
 * Ek clip zyada se zyada 3 lines par (aage ke second se, aankh ke dekhe 14 second ke andar), saath wali lines par alag
 * clip; is video mein pehle se lagi clip nahi. Janwar ki sirf 1 line bina clip ho to talash nahi (saath wali clip kaafi)
 * — jab tak video ki clips hi kam na hon (force). Ek qadam mein zyada se zyada NEW_MAX nayi talash (waqt).
 */
const { log, hash } = require('./core');

const MAX_ANIMALS = 12;
const AUTO = { perTerm: 20, max: 60 }; // haath wali talash 30 / 150 — yahan kam: har janwar ~3–5 minute
const LINES_PER_CLIP = 3;
const WEAK_MIN = 2; // janwar ki itni lines bina clip hon tabhi talash (force na ho to)
const NEW_MAX = 4; // ek qadam mein itne janwaron ki nayi talash (yaad wale ginti mein nahi)
const KEEP_DAYS = 7;
const EMPTY_DAYS = 1;
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const clean = (s, n) => short(String(s || '').replace(/[|=]/g, ' '), n);

const ANIMALS_SYSTEM = 'You read the lines of an English animal-facts video and say which animal each line shows. Reply with JSON only.';
function animalsPrompt(lines, title) {
  return [
    `Video: "${short(title, 120)}".`,
    `List the animals this video SHOWS (at most ${MAX_ANIMALS}). For each one:`,
    '- name: its common English name as the video uses it (e.g. "black panther").',
    '- aliases: 2 to 4 other names stock footage sites use for the SAME animal: other common names, the scientific name, and the wider kind it is a form of (e.g. "black leopard", "black jaguar", "leopard", "Panthera pardus"). Never a different animal.',
    '- looks: 3 to 12 words: what a clip must show so the line stays true (e.g. "an all-black leopard or jaguar").',
    '- lines: the ids of the lines whose picture should show this animal. A line about two animals goes to the one it is mostly about. Lines about no animal (like "Subscribe for more") go nowhere.',
    'Return {"animals":[{"name":"...","aliases":["..."],"looks":"...","lines":["L1","L2"]}]}.',
    '',
    'Lines:',
    ...lines.map((l) => `${l.id}: "${short(l.text_roman || l.text_ur, 200)}"`),
  ].join('\n');
}

/** Gemini ka jawab saaf: har line sirf ek janwar ki, ghalat ids nahi, khaali naam nahi */
function readAnimals(data, ids) {
  const valid = new Set(ids);
  const given = new Set();
  const out = [];
  for (const a of Array.isArray(data?.animals) ? data.animals : []) {
    const name = clean(a?.name, 60);
    if (!name || out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    const aliases = [...new Set((Array.isArray(a?.aliases) ? a.aliases : []).map((x) => clean(x, 60)).filter((x) => x && x.toLowerCase() !== name.toLowerCase()))].slice(0, 4);
    const mine = [...new Set((Array.isArray(a?.lines) ? a.lines : []).map((x) => String(x || '').trim()))].filter((id) => valid.has(id) && !given.has(id));
    mine.forEach((id) => given.add(id));
    if (mine.length) out.push({ name, aliases, looks: clean(a?.looks, 120), lines: mine });
    if (out.length >= MAX_ANIMALS) break;
  }
  return out;
}

async function animalsOf(lines, title, llm) {
  const ask = llm || require('./llm').llmJson;
  const { data } = await ask({ kind: 'deepanimals', system: ANIMALS_SYSTEM, prompt: animalsPrompt(lines, title), temperature: 0 });
  return readAnimals(data, lines.map((l) => l.id));
}

/** clipfill ki talash ka topic: "black panther=an all-black leopard or jaguar|black leopard|leopard" */
const topicOf = (a) => [a.looks ? `${a.name}=${a.looks}` : a.name, ...a.aliases].join('|');

/** Ek janwar ki theek clips: pehle yaad (db), warna talash + aankh (natija yaad mein) */
async function clipsOf(a, o) {
  const { db } = o.db ? { db: o.db } : require('./db');
  const topic = topicOf(a);
  const key = `deep:${hash(topic.toLowerCase())}`;
  const old = await db.get(key).catch(() => null);
  if (Array.isArray(old?.clips)) {
    log(`gehri talash: "${a.name}" — yaad se ${old.clips.length} clips`);
    return { clips: old.clips, fresh: false };
  }
  if (o.budget.left <= 0) {
    log(`gehri talash: "${a.name}" — is qadam ki ${NEW_MAX} talash ho chuki, yeh nahi`);
    return { clips: [], fresh: false, skipped: true };
  }
  o.budget.left--;
  log(`gehri talash: "${a.name}" (${[a.name, ...a.aliases].join(' / ')}) — "${a.looks || a.name}"`);
  const clips = await require('./clipfill').goodClips(topic, { ...AUTO, ...(o.io || {}) });
  await db.set(key, { at: new Date().toISOString(), topic, clips }, (clips.length ? KEEP_DAYS : EMPTY_DAYS) * 86400).catch(() => {});
  return { clips, fresh: true };
}

/**
 * Lines par clips: har clip baari baari (saath wali lines par alag), dobara aaye to jahan ruki thi wahan se — jab tak
 * aankh ke dekhe hisse (USE_SEC) mein jagah ho aur LINES_PER_CLIP se zyada lines na hon. Wapas: Map(line id → shot).
 */
function plan(ids, clips, durs = new Map()) {
  const CF = require('./clipfill');
  const USE = require('./clips').USE_SEC;
  const state = clips.map((c) => ({ c, used: 0, n: 0 }));
  const out = new Map();
  let k = 0;
  for (const id of ids) {
    const need = Number(durs.get(id)) || 4;
    for (let t = 0; t < state.length; t++) {
      const s = state[(k + t) % state.length];
      const room = Math.min(Number(s.c.dur) || 0, USE);
      if (s.n >= LINES_PER_CLIP || (s.used > 0 && s.used + need > room + 0.01)) continue;
      out.set(id, { ...CF.shotOf(s.c, s.used > 0 ? Math.round(s.used * 10) / 10 : 0), ...(s.c.shared ? { shared: s.c.shared } : {}) });
      s.used += need;
      s.n++;
      k = (k + t + 1) % state.length;
      break;
    }
  }
  return out;
}

/**
 * video: record (script.lines chahiye). ids: jin lines ki apni clip nahi. o: { animals (pehle se, script.clipfit.deep),
 * llm, force, taken (is video ki clip ids), durs (Map id → second), usedBy (clip id → doosri video), db, io (clipfill
 * ke tests) }. Wapas: { shots: Map(id → { shot, animal }), animals, searched: [naam], eyeDown }.
 */
async function forLines(video, ids, o = {}) {
  const lines = video?.script?.lines || [];
  const res = { shots: new Map(), animals: Array.isArray(o.animals) ? o.animals : null, searched: [], eyeDown: false };
  const want = new Set(ids);
  if (!want.size || !lines.length) return res;
  if (!res.animals) {
    const title = o.title || video?.script?.title_working || video?.idea?.title_en || '';
    res.animals = await animalsOf(lines, title, o.llm).catch((e) => {
      log(`gehri talash: janwaron ki fehrist nahi aayi (${short(e.message, 140)})`);
      return [];
    });
    if (res.animals.length) log(`gehri talash: is video ke janwar — ${res.animals.map((a) => `${a.name} (${a.lines.length} lines)`).join(', ')}`);
  }
  const groups = res.animals.map((a) => ({ a, ids: a.lines.filter((id) => want.has(id)) })).filter((g) => g.ids.length).sort((x, y) => y.ids.length - x.ids.length);
  const noAnimal = ids.filter((id) => !groups.some((g) => g.ids.includes(id)));
  if (noAnimal.length) log(`gehri talash: ${noAnimal.join(', ')} kisi janwar ki line nahi — saath wali clip`);
  const taken = new Set(o.taken || []);
  const budget = { left: o.newMax ?? NEW_MAX };
  const usedBy = o.usedBy || ((id) => require('./clips').usedBy(id));
  for (const g of groups) {
    if (!o.force && g.ids.length < WEAK_MIN) {
      log(`gehri talash: "${g.a.name}" ki sirf ${g.ids.length} line bina clip — saath wali clip kaafi, talash nahi`);
      continue;
    }
    let got;
    try {
      got = await clipsOf(g.a, { ...o, budget });
    } catch (e) {
      log(`gehri talash: "${g.a.name}" nahi hui (${short(e.message, 160)})`);
      if (e.user) {
        res.eyeDown = true; // aankh (Gemini) band: baqi janwar bhi nahi dekhe ja sakte
        break;
      }
      continue;
    }
    if (got.fresh) res.searched.push(g.a.name);
    // is video mein pehle se lagi clip nahi; doosri video wali clip nayi ke baad (visuals.js clipCand ka qaida)
    const mine = [];
    const later = [];
    for (const c of got.clips) {
      if (!c?.id || taken.has(c.id)) continue;
      const other = await Promise.resolve(usedBy(c.id)).catch(() => null);
      if (other && other !== video?.id) {
        if (o.reuse !== false) later.push({ ...c, shared: other });
      } else mine.push(c);
    }
    const use = [...mine, ...later];
    if (!use.length) {
      log(`gehri talash: "${g.a.name}" ki koi nayi theek clip nahi`);
      continue;
    }
    const shots = plan(g.ids, use, o.durs);
    for (const [id, shot] of shots) {
      res.shots.set(id, { shot, animal: g.a.name });
      taken.add(shot.clip_id);
    }
    log(`gehri talash: "${g.a.name}" — ${shots.size}/${g.ids.length} lines ko clip (${new Set([...shots.values()].map((s) => s.clip_id)).size} clips)`);
  }
  return res;
}

module.exports = { forLines, animalsOf, animalsPrompt, readAnimals, topicOf, plan, MAX_ANIMALS, LINES_PER_CLIP, WEAK_MIN, NEW_MAX, AUTO };
