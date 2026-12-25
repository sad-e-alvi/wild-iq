'use strict';
/**
 * lib/actionfit.js — akeli Short: JO TITLE KAHE, JANWAR WOHI KARE (malik 2026-12-24, beaver Short bd2d: "How Beavers Cut
 * Trees With Iron Teeth", clips mein beaver sirf tair raha tha: "title kah rha aniaml bhi wohi kaam kry").
 * Aam aankh (scenes.js visionPrompt, clipfill eyePrompt) sirf yeh dekhti hai ke sahi janwar hai. Yahan, awaaz se PEHLE
 * (lib/clipfit.js ke shuru mein):
 *   1. Ek sawal: Short ka janwar kaun, aur title / hook dekhne wale ko kaun sa KAAM dikhane ka wada karta hai.
 *   2. Us janwar aur us kaam ki clips (clipfill ki talash); aankh har clip par likhti hai ke janwar kya kar raha hai.
 *   3. Ek sawal: har line ke liye kaun si clip (jis mein janwar wohi kar raha hai), aur title ka wada kisi clip mein hai?
 *   4. Wada kisi clip mein nahi → title, upar ki likhai aur lines naye: wohi sach, lekin kaam woh jo clips mein hai
 *      (TRIES dafa). Phir bhi nahi → yahin ruk jao: awaaz ka paisa nahi laga.
 * Chuni hui clip line.visual.pin mein likhi jati hai; steps/visuals.js wahi lagata hai (dobara Gemini nahi).
 * Gemini / talash na chale to null: purana raasta (clipfit) chalta hai.
 */
const { log, hash, UserError } = require('./core');

const FIND = { perTerm: 14, max: 48 }; // ~8 aankh ke sawal
const TRIES = 2;
const LINES_PER_CLIP = 2;
const KEEP_DAYS = 7;
const WPS = 2.3;
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const clean = (s, n) => short(String(s || '').replace(/[|=]/g, ' '), n);
const textOf = (l) => l.text_roman || l.text_ur || '';
const countWords = (s) => (String(s || '').match(/[A-Za-z0-9']+/g) || []).length;
const lineRows = (lines) => lines.map((l) => `${l.id}: "${short(textOf(l), 240)}"`);

const SYSTEM = 'You match real wildlife footage to an English animal-facts YouTube Short. The viewer must see the animal doing what the title and the narration say. Reply with JSON only.';

function promisePrompt({ title, hook, lines }) {
  return [
    `Title: "${short(title, 120)}". Words on the screen: "${short(hook, 60)}".`,
    'Lines:',
    ...lineRows(lines),
    '',
    'Answer:',
    '- animal: the common English name of the ONE animal this Short is about.',
    '- aliases: 1 to 3 other names stock footage sites use for the SAME animal.',
    '- looks: 3 to 10 words: what the animal looks like.',
    '- action: the visible action that the title promises the viewer will see the animal do, in 2 to 6 words (title "How Beavers Cut Trees With Iron Teeth" → "gnawing a tree or a branch"). Empty string when the title is about a body part, a number or a hidden fact and promises no visible action (title "Octopuses Have Three Hearts" → "").',
    '- terms: 3 to 5 stock-footage search terms, 2 to 4 plain words, each with the animal\'s name in it: first the action in different words (when there is one), then other things the lines show the animal doing.',
    'Return {"animal":"...","aliases":["..."],"looks":"...","action":"...","terms":["..."]}.',
  ].join('\n');
}

function readPromise(data) {
  const animal = clean(data?.animal, 60);
  if (!animal) return null;
  const list = (x, n) => [...new Set((Array.isArray(x) ? x : []).map((t) => clean(t, 60)).filter(Boolean))].slice(0, n);
  return { animal, aliases: list(data.aliases, 3).filter((x) => x.toLowerCase() !== animal.toLowerCase()), looks: clean(data.looks, 100), action: clean(data.action, 80), terms: list(data.terms, 5) };
}

function matchPrompt({ title, hook, lines, clips }) {
  return [
    `Title: "${short(title, 120)}". Words on the screen: "${short(hook, 60)}".`,
    'Lines of the narration:',
    ...lineRows(lines),
    '',
    'The real clips we have, and what the animal does in each:',
    ...clips.map((c, n) => `${n}: ${short(c.doing || c.why, 120)}`),
    '',
    'Answer:',
    '- title_ok: true when the title and the words on the screen promise no visible action, or when at least one clip really shows that action. False when they promise an action that no clip shows ("cut trees" while the clips only show swimming).',
    '- lines: for every line, "clips": the numbers of up to 3 clips that fit it, best first. A clip fits when the animal does what the line says, or when the line states no visible action and the clip shows the animal well. The first line gets the most striking clip, the one closest to the title. Empty list when the line is not about the animal.',
    '- "ok" of a line: false when the line says the animal does something visible and no clip shows it; true otherwise.',
    'Return {"title_ok":true,"lines":[{"id":"L1","clips":[0,2],"ok":true}]} with one entry for every line.',
  ].join('\n');
}

function readMatch(data, lines, n) {
  if (typeof data?.title_ok !== 'boolean' || !Array.isArray(data?.lines)) return null;
  const by = new Map(data.lines.map((x) => [String(x?.id || ''), x]));
  const rows = new Map(lines.map((l) => {
    const x = by.get(l.id) || {};
    const clips = [...new Set((Array.isArray(x.clips) ? x.clips : []).map(Number).filter((k) => Number.isInteger(k) && k >= 0 && k < n))].slice(0, 3);
    return [l.id, { clips, ok: x.ok !== false }];
  }));
  return { title_ok: data.title_ok, rows };
}

function rewritePrompt({ title, hook, lines, clips, bad, last }) {
  const quiz = lines[0]?.quiz;
  return [
    'This YouTube Short promises an action that none of our real clips shows. Rewrite it so that the viewer sees what the words say. Keep the same animal and the same true facts; never add a new fact.',
    `Title now: "${short(title, 120)}". Words on the screen now: "${short(hook, 60)}".`,
    'Lines now:',
    ...lineRows(lines),
    '',
    `What the animal really does in our clips: ${[...new Set(clips.map((c) => short(c.doing || c.why, 100)))].join('; ')}.`,
    '',
    'Rules:',
    '- The title and the words on the screen must be about something that needs no action (a body part, a number, a surprising quality: "Why Beaver Teeth Are Orange") or about an action from the clips above. Never about an action that is not in the clips.',
    `- Change the lines only where they say the animal does something visible that is not in the clips${bad.length ? ` (${bad.join(', ')})` : ''}: say the same fact through the body part or the reason. Copy every other line word for word.`,
    '- Every line stays ONE short sentence of simple English, about the same length. Numbers and names stay exactly the same.',
    quiz ? `- Line ${lines[0].id} is a quiz: it keeps its question and says all its options aloud (${quiz.options.join(', ')}). Line ${lines[1]?.id} starts with the right answer (${quiz.options[quiz.answer]}), as now.` : '',
    '- title: at most 55 characters, honest. hook: at most 34 characters, UPPERCASE.',
    '- scene: one sentence for the picture, with the animal doing something from the clips above.',
    last ? `- Your last answer ("${short(last, 80)}") still promised an action that no clip shows. Choose a title without any action.` : '',
    `Return {"title":"...","hook":"...","lines":[{"id":"L1","text":"...","scene":"..."}]} with all ${lines.length} lines, same ids.`,
  ].filter(Boolean).join('\n');
}

/** Naya jawab lines par (script badalta hai). Wapas: true = title mila; kharab line purani hi rehti hai */
function applyRewrite(script, data, state) {
  const { hardRule } = require('./safety');
  const Scenes = require('./scenes');
  const ascii = (s) => !/[^\x20-\x7e‘’“”—–]/.test(s);
  const title = short(String(data?.title || '').replace(/[<>#]/g, ''), 60);
  const hook = short(data?.hook, 34).toUpperCase();
  if (title.length < 8 || hook.length < 3 || !ascii(title) || !ascii(hook) || hardRule(title).length) return false;
  const by = new Map((Array.isArray(data?.lines) ? data.lines : []).map((x) => [String(x?.id || ''), x]));
  const quiz = script.lines[0]?.quiz;
  const has = (text, option) => text.toLowerCase().includes(String(option).toLowerCase());
  script.lines.forEach((l, i) => {
    const x = by.get(l.id);
    const old = textOf(l);
    const text = short(x?.text, 300);
    if (!text) return;
    if (text !== old) {
      const why = !ascii(text) ? 'angrezi nahi'
        : countWords(text) > Math.max(countWords(old) * 1.35, countWords(old) + 5) ? 'bohat lambi'
        : hardRule(text).length ? 'safety ka qaida'
        : quiz && i === 0 && (!text.includes('?') || !quiz.options.every((o) => has(text, o))) ? 'quiz ka sawal toota'
        : quiz && i === 1 && has(old, quiz.options[quiz.answer]) && !has(text, quiz.options[quiz.answer]) ? 'quiz ka jawab gaya'
        : '';
      if (why) {
        log(`title aur clips: ${l.id} ki nayi line nahi li (${why})`);
        return;
      }
      state.rewritten.push({ id: l.id, from: short(old, 200), to: short(text, 200) });
      l.text_roman = text;
      l.text_ur = text;
      l.clipfit = { from: short(old, 300) };
    }
    const scene = Scenes.sanitize(x.scene);
    if (scene) l.visual = { ...(l.visual || {}), type: 'scene', scene };
  });
  script.title_working = title;
  script.title_en = title;
  script.hook = hook;
  if (script.shorts?.[0]) script.shorts = [{ ...script.shorts[0], title_roman: title, hook }, ...script.shorts.slice(1)];
  return true;
}

/** Har line ko us ki pasand ki clip: saath wali line par wohi clip nahi, ek clip 2 lines tak (aage ke second se) */
function assign(lines, clips, rows) {
  const { shotOf } = require('./clipfill');
  const USE = require('./clips').USE_SEC;
  const state = clips.map(() => ({ used: 0, n: 0 }));
  const out = new Map();
  let prev = -1;
  for (const l of lines) {
    const need = countWords(textOf(l)) / WPS + 0.6;
    for (const k of rows.get(l.id)?.clips || []) {
      const s = state[k];
      const room = Math.min(Number(clips[k].dur) || 0, USE);
      if (k === prev || s.n >= LINES_PER_CLIP || (s.used > 0 && s.used + need > room)) continue;
      out.set(l.id, { ...shotOf(clips[k], s.used > 0 ? Math.round(s.used * 10) / 10 : 0), doing: short(clips[k].doing, 120) });
      s.used += need;
      s.n++;
      prev = k;
      break;
    }
    if (!out.has(l.id)) prev = -1;
  }
  return out;
}

async function poolOf(p, o) {
  const db = o.db || require('./db').db;
  const names = [p.animal, ...p.aliases];
  const topic = [p.looks ? `${p.animal}=${p.looks}` : p.animal, ...p.terms, ...p.aliases].join('|');
  const key = `act:${hash(`${topic}|${p.action}`.toLowerCase())}`;
  const old = await db.get(key).catch(() => null);
  if (Array.isArray(old?.clips)) return old.clips;
  // tags mein janwar ka apna naam ho (kaam ke lafz "tree" par darakht ki clips nahi)
  const keys = [...new Set(names.map((x) => x.toLowerCase().split(/\s+/).pop()).filter((w) => w.length > 2))];
  const clips = await require('./clipfill').goodClips(topic, { ...FIND, ...(o.io || {}), keys, action: p.action || 'doing something lively' });
  if (clips.length) await db.set(key, { at: new Date().toISOString(), topic, clips }, KEEP_DAYS * 86400).catch(() => {});
  return clips;
}

/**
 * script (lines badal sakti hain). o: { llm, reuse, usedBy, io (clipfill ke tests), db }.
 * Wapas: { pins: Map(id → shot), rewritten: [...], info } ya null (nahi chala: purana raasta).
 */
async function actionFit(video, script, o = {}) {
  const llm = o.llm || require('./llm').llmJson;
  const ask = async (kind, prompt, temperature = 0) => (await llm({ kind, system: SYSTEM, prompt, temperature })).data;
  const state = { rewritten: [] };
  const now = () => ({ title: script.title_working || '', hook: script.hook || '', lines: script.lines });
  let clips;
  let p;
  let m;
  try {
    p = readPromise(await ask('actpromise', promisePrompt(now())));
    if (!p) return null;
    log(`title aur clips: janwar "${p.animal}", title ka wada — ${p.action ? `"${p.action}"` : 'koi kaam nahi (sirf baat)'}`);
    clips = await poolOf(p, o);
    const usedBy = o.usedBy || ((id) => require('./clips').usedBy(id));
    const other = await Promise.all(clips.map((c) => Promise.resolve(usedBy(c.id)).then((x) => Boolean(x && x !== video?.id), () => false)));
    // nayi clips pehle; doosri video wali baad mein (reuse band ho to kabhi nahi)
    clips = [...clips.filter((_, k) => !other[k]), ...(o.reuse === false ? [] : clips.filter((_, k) => other[k]))];
    if (!clips.length) {
      log('title aur clips: is janwar ki koi clip nahi mili — aam talash');
      return null;
    }
    m = readMatch(await ask('actmatch', matchPrompt({ ...now(), clips })), script.lines, clips.length);
  } catch (e) {
    log(`title aur clips: jaanch nahi chali (${short(e.message, 160)}) — aam talash`);
    return null;
  }
  if (!m) return null;
  const from = script.title_working || '';
  let last = '';
  for (let t = 1; !m.title_ok && t <= TRIES; t++) {
    log(`title aur clips: "${script.title_working}" — yeh kaam kisi clip mein nahi; title aur lines clips ke mutabiq badal rahe hain (${t}/${TRIES})`);
    try {
      const bad = script.lines.filter((l) => !m.rows.get(l.id).ok).map((l) => l.id);
      const data = await ask('actrewrite', rewritePrompt({ ...now(), clips, bad, last }), 0.4);
      if (!applyRewrite(script, data, state)) continue;
      last = script.title_working;
      m = readMatch(await ask('actmatch', matchPrompt({ ...now(), clips })), script.lines, clips.length) || m;
    } catch (e) {
      log(`title aur clips: naya title nahi bana (${short(e.message, 160)})`);
    }
  }
  const shown = [...new Set(clips.map((c) => short(c.doing, 60)).filter(Boolean))].slice(0, 12);
  if (!m.title_ok) {
    throw new UserError(`Title jo kaam kehta hai ("${short(script.title_working, 80)}") woh kisi muft clip mein nahi mila, aur naya title bhi nahi bana. Robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Clips mein janwar yeh karta hai: ${short(shown.join(', '), 200)}. Retry dabayein, ya koi aur topic chunein.`, 503);
  }
  if (from !== script.title_working) log(`title aur clips: title badla — "${from}" → "${script.title_working}"`);
  const pins = assign(script.lines, clips, m.rows);
  log(`title aur clips: ${pins.size}/${script.lines.length} lines ko milti clip — ${[...pins].map(([id, s]) => `${id} "${short(s.doing, 40)}"`).join(', ')}`);
  return { pins, rewritten: state.rewritten, info: { animal: p.animal, action: p.action, shown, ...(from !== script.title_working ? { title_from: from } : {}) } };
}

module.exports = { actionFit, promisePrompt, readPromise, matchPrompt, readMatch, rewritePrompt, applyRewrite, assign, TRIES };
