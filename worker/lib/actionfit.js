'use strict';
/**
 * lib/actionfit.js — akeli Short: JO AWAAZ KAHE, CLIP WOHI DIKHAYE (malik 2026-12-29, egg-eating snake Short 8cd6: script
 * anda nigalne ki, clips mein saanp sirf taar par leta raha: "jo script kah rahi hai clips mein wohi hona chahiye …
 * agar clip na mile to mujhe kaho, AI se banwa kar add karun … aisi clips add na hon jo script se match na karein").
 * Pehle (2026-12-24) yahan title aur lines clips ke mutabiq BADAL di jati thin; us se asli facts ki jagah bharti ki lines
 * aa gayin ("the snake rests quietly"). Ab script ka aik lafz nahi badalta. Awaaz se PEHLE (lib/clipfit.js):
 *   1. actneeds: har line par dekhne wale ko kya DIKHNA chahiye. must = line kisi kaam / cheez ki baat karti hai jo nazar
 *      aati hai (anda nigalna): wohi dikhe warna clip nahi. Baqi (number, naam, sawal): us janwar ki koi bhi achhi clip.
 *   2. Har janwar ki clips (lib/clipfill.js: muft talash + aankh, jo likhti hai ke janwar kya kar raha hai).
 *   3. actshow: kis clip ki likhai us kaam se milti hai (sirf ummeedwar), phir actsee: aankh un clips ke frame dobara
 *      dekhti hai, sirf aik sawal: yeh kaam saaf nazar aata hai? Letay hue saanp par "nigalna" code bhi nahi manta (idle).
 *   4. Har line ko us ki clip (line.visual.pin; steps/visuals.js wahi lagata hai). Kisi line ki na ho → yahin ruk jao aur
 *      malik ko fehrist do: kaun si clips, un mein kya dikhna chahiye, links, AI ka hukm (lib/needclips.js, groups).
 * Jaanch hi na chale (Gemini band) to bhi ruk jao: bina jaanch ki clip Short mein nahi lagti.
 */
const { log, hash, pool, UserError } = require('./core');

const FIND = { perTerm: 10, max: 60 }; // ek janwar: ~10 aankh ke sawal
const MAX_ANIMALS = 3; // aam Short 1, muqabla (versus) 2
const LINES_PER_CLIP = 3; // stock clip (aage ke second se)
const LINES_PER_OWN = 2; // malik ki di hui clip (AI ki clip 8 second ki hoti hai)
const TRY_EACH = 3; // ek kaam ke liye itni ummeedwar clips aankh ko
const ASK_N = 6;
const KEEP_DAYS = 7;
const WPS = 2.3;
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const clean = (s, n) => short(String(s || '').replace(/[|=]/g, ' '), n);
const textOf = (l) => l.text_roman || l.text_ur || '';
const secsOf = (l) => (String(textOf(l)).match(/[A-Za-z0-9']+/g) || []).length / WPS + 0.6;
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

const SYSTEM = 'You match real wildlife footage to an English animal-facts YouTube Short. The viewer must see the animal doing exactly what the narration says at that moment. Reply with JSON only.';

/** part (lambi video, lib/longfit.js): { what, items, max } — sirf yeh lines, poori video ki cheezon ke naam sath; title ka kaam nahi poochte */
function needsPrompt({ title, hook, lines, part = null, notes = '' }) {
  const max = part?.max || MAX_ANIMALS;
  return [
    part ? `Title of the long video: "${short(title, 120)}".` : `Title: "${short(title, 120)}". Words on the screen: "${short(hook, 60)}".`,
    ...(part ? [
      `Everything the whole video talks about, in order: ${part.items.map((x, i) => `${i + 1}. ${short(x, 60)}`).join('; ')}.`,
      `The lines below are only one part of it: ${part.what}.`,
    ] : []),
    'Lines, in the order they are spoken:',
    ...lines.map((l) => `${l.id}: "${short(textOf(l), 240)}"`),
    '',
    ...(notes ? [
      `The owner's wishes for the pictures: "${short(notes, 700)}"`,
      'Follow them in "shows", "scene" and "search" (the kind of picture, how close it is, what the first seconds show). When they name an animal to avoid, write in "looks" what tells the right animal apart from it. Never put people in a scene. Decide "must" and "title_action" from the narration and the title alone, as if these wishes did not exist: "show crows looking around" never makes a line must: true.',
      '',
    ] : []),
    'Decide what the viewer must SEE during every line. Answer:',
    `- animals: every animal ${part ? `these lines show (never more than ${max}). One animal has ONE name in the whole answer` : `this Short shows (usually one, a match-up has two, never more than ${max})`}. Not the wrong options of a quiz. For each: "name" (its common English name), "aliases" (1 to 3 other names stock footage sites use for the SAME animal), "looks" (3 to 10 words: what it looks like).`,
    part ? '' : '- title_action: the visible action that the title or the words on the screen promise, in 2 to 6 words ("How Beavers Cut Trees With Iron Teeth" → "gnawing a tree trunk"). Empty string when they promise no visible action ("Octopuses Have Three Hearts" → "").',
    '- lines: one entry for EVERY line:',
    `  - animal: the name of the animal on the screen during this line (one of the animals above).${part ? ' A line that names no animal (a greeting, a question, "subscribe"): the animal of the line before it.' : ''}`,
    '  - shows: 3 to 12 words, starting with the animal: the picture that proves the line ("a snake with its jaws stretched around a whole egg"). Something that happens inside the body is written as it looks from outside at that moment ("a snake with an egg-shaped bulge in its neck"). Never blood, a kill or an injured animal: choose the calm moment before or after it. Write only what proves the line: never add a formation, a direction, an exact number of animals, a place or a camera view that the line does not talk about ("a pod of orcas swimming together", not "in a line").',
    '  - must: true when the line tells that the animal DOES something visible, or that something visible happens to an object (it swallows, builds, digs, jumps, spits out a shell, opens its wings), so a clip without it would not match the words. False for a number, a size, a name, an age, a place, a hidden organ, a body part or a colour, a comparison with something else, and a question to the viewer: there any good clip of the animal fits.',
    '  - scene: one sentence for an AI video of exactly this picture: the animal, what it does, where it is. No people, no text.',
    '  - search: 2 stock-footage search terms, 2 to 4 plain words, each with the animal\'s name in it, the exact action first.',
    '  - same: the id of an EARLIER line whose picture shows exactly the same moment, or "".',
    part ? '' : '- When there is a title_action, the first line shows it (must true), even when that line is a question.',
    'Judge honestly: never turn a line without an action into an action, and never call a real action "false" because it is hard to film.',
    `Return {"animals":[{"name":"...","aliases":["..."],"looks":"..."}],${part ? '' : '"title_action":"...",'}"lines":[{"id":"L1","animal":"...","shows":"...","must":true,"scene":"...","search":["...","..."],"same":""}]}.`,
  ].filter(Boolean).join('\n');
}

// Sirf dekhna / sar ghumana / khara hona, aur aas paas ke lafz
const GLANCE = /\b(?:(?:turn|tilt|rais|lift|mov|cock)\w*(?=\s+(?:(?:its|their|the)\s+)?heads?\b)|(?:look|watch|star|gaz|observ|stand|sitt?|perch|rest|focus)(?:s|es|ed|ing)?|facing|posing)\b/gi;
const AROUND = new Set('head heads face faces eye eyes gaze camera lens viewer directly straight toward towards intently intensely sharply sharp intense alert alertly curious curiously calm calmly close closeup close-up while with front forward side surroundings background view clearly visible natural habitat wild outdoors'.split(' '));
/**
 * true = manzar sirf "dekh raha hai / khara hai" hai aur line khud aisi koi baat nahi karti: us janwar ki koi bhi achhi clip.
 * Malik ki crow Short 1737 (2026-12-29): hidayat "show crows looking around" se AI ne 3 lines par "crow staring" lazmi kar di,
 * 22 achhi clips hote hue bhi malik se clips maangi gayin.
 */
function onlyGlance(shows, said, animal = '') {
  const w = String(shows || '').toLowerCase();
  if (!w.match(GLANCE) || String(said || '').match(GLANCE)) return false;
  const name = new Set(String(animal).toLowerCase().match(/[a-z]{3,}/g) || []);
  return !(w.replace(GLANCE, ' ').match(/[a-z][a-z-]{2,}/g) || []).some((x) => !name.has(x) && !COMMON.has(x) && !AROUND.has(x));
}

/** Jawab saaf. null = adhoora (dobara poochho); animals khaali = is script mein koi janwar hi nahi */
function readNeeds(data, lines, { max = MAX_ANIMALS, act = true, promise = '' } = {}) {
  if (!Array.isArray(data?.animals) || !Array.isArray(data?.lines)) return null;
  const list = (x, n) => [...new Set((Array.isArray(x) ? x : []).map((t) => clean(t, 60)).filter(Boolean))].slice(0, n);
  const animals = [];
  for (const a of data.animals) {
    const name = clean(a?.name, 60);
    if (name && animals.length < max && !animals.some((x) => same(x.name, name))) animals.push({ name, aliases: list(a.aliases, 3).filter((x) => !same(x, name)), looks: clean(a.looks, 100) });
  }
  if (!animals.length) return { animals, action: '', rows: [] };
  const by = new Map(data.lines.map((x) => [String(x?.id || ''), x]));
  if (lines.some((l) => !by.has(l.id))) return null;
  const said = act ? clean(data.title_action, 80) : '';
  const action = said && !onlyGlance(said, promise, animals.map((a) => a.name).join(' ')) ? said : '';
  const { sanitize } = require('./scenes');
  const rows = lines.map((l) => {
    const x = by.get(l.id);
    const animal = (animals.find((a) => same(a.name, clean(x.animal, 60))) || animals[0]).name;
    const shows = clean(x.shows, 140);
    return { id: l.id, animal, shows, must: x.must === true && Boolean(shows) && !onlyGlance(shows, textOf(l), animal), scene: sanitize(x.scene) || '', search: list(x.search, 2), same: String(x.same || '') };
  });
  // title ka kaam kisi line par nahi likha: pehli line par lazmi
  if (action && !rows[0].must) Object.assign(rows[0], { must: true, shows: `${rows[0].animal} ${action}`, search: [`${rows[0].animal} ${action}`, ...rows[0].search].slice(0, 2), same: '' });
  // same: sirf pehle wali line, us ki asal (pehli) line tak; dono ek hi janwar aur dono must
  const root = new Map();
  rows.forEach((r, i) => {
    const o = rows.slice(0, i).find((x) => x.id === r.same);
    r.same = o && o.animal === r.animal && o.must && r.must ? root.get(o.id) || o.id : '';
    root.set(r.id, r.same || r.id);
  });
  return { animals, action, rows };
}

/** Alag alag manzar: har ek apni lines ke saath (same wali lines ek hi manzar) */
function shotsOf(rows) {
  const out = [];
  for (const r of rows) {
    const o = r.same && out.find((x) => x.id === r.same);
    if (o) o.lines.push(r.id);
    else out.push({ ...r, lines: [r.id] });
  }
  return out;
}

function showPrompt(needs, clips) {
  return [
    'The pictures the Short needs:',
    ...needs.map((n, k) => `P${k + 1} — ${n.animal}: "${n.shows}"`),
    '',
    'The real clips we have, and what the animal does in each:',
    ...clips.map((c, n) => `${n} — ${c.animal}: ${short(c.doing || c.why, 120)}`),
    '',
    `For every picture list up to ${TRY_EACH} clips of the same animal that show it, best first. A clip counts only when its description says the same action, in the same or in other words ("chewing on a branch" = "gnawing wood"). An animal that is only resting, lying, coiled, sitting, standing or moving along never counts for eating, swallowing, hunting, building, digging, jumping or any other action. No clip shows it: an empty list. Most pictures may well have an empty list.`,
    'Return {"pictures":[{"id":"P1","clips":[3]},{"id":"P2","clips":[]}]} with one entry for every picture.',
  ].join('\n');
}

function readShow(data, needs, clips) {
  if (!Array.isArray(data?.pictures)) return null;
  const by = new Map(data.pictures.map((x) => [String(x?.id || ''), x]));
  return needs.map((need, k) => [...new Set((Array.isArray(by.get(`P${k + 1}`)?.clips) ? by.get(`P${k + 1}`).clips : []).map(Number))]
    .filter((n) => Number.isInteger(n) && clips[n] && clips[n].animal === need.animal && !idle(clips[n].doing, need.shows, need.animal)).slice(0, TRY_EACH));
}

function seePrompt(items) {
  return [
    `These are ${items.length} pictures. Each one is a sheet of 4 frames from one stock video clip. For EACH picture write first what you really see, then answer its question.`,
    '- sees: 4 to 16 words: what the animal is doing and what it holds or touches, only what is visible in the frames.',
    '- shown: true only when a viewer who watches the clip without sound would say that this is what happens in it. An animal that only lies, rests, is coiled, sits or moves along does not show eating, swallowing, building or any other action. Judge the animals and what they do: every animal named in the question must be there. Another background, direction, formation or camera view never makes it false. When you are not sure: false.',
    'Questions:',
    ...items.map((x, n) => `${n}: does it clearly show "${x.need.shows}"?`),
    'Reply as JSON only: {"verdicts":[{"n":0,"sees":"...","shown":false}]} with one entry per picture.',
  ].join('\n');
}

// Sirf leta / baitha / chalta hua janwar: likhai mein aur koi kaam nahi
const IDLE = /\b(rest\w*|l(?:ying|ies|aying)|coil\w*|curled|sleep\w*|asleep|sit(?:s|ting)?|stand(?:s|ing)?|perch\w*|bask\w*|motionless|still|look(?:s|ing)?|watch\w*|star(?:es|ing)|crawl\w*|slither\w*|mov(?:es|ing)|walk\w*|hang(?:s|ing)?|wrapped|relax\w*|breath\w*)\b/gi;
const MOVE = /\b(climb|run|sprint|walk|crawl|slither|mov|hop|stalk|trot|gallop|wander|travel|migrat|cross)\w*/i;
const VERB = /\b(?!(?:being|during|something|nothing|anything|clothing|evening|morning|surrounding|building|clearing|opening)\b)[a-z]{3,}ing\b/i;
const COMMON = new Set('the and its his her for near with from into onto over under around whole branch tree ground grass sand water leaves open wide rock log'.split(' '));
/** true = clip mein janwar sirf aaram kar raha / chal raha hai, aur manzar ko koi aur kaam chahiye (AI ki "haan" bhi nahi chalti) */
function idle(doing, shows, animal = '') {
  const d = String(doing || '').toLowerCase();
  const w = String(shows || '').toLowerCase();
  if (!d.match(IDLE)) return false;
  if (MOVE.test(d) && MOVE.test(w)) return false; // dono chalne / charhne ke
  const rest = d.replace(IDLE, ' ');
  const wants = w.replace(IDLE, ' ');
  if (w.match(IDLE) && !VERB.test(wants)) return false; // manzar khud aaram ka hai
  if (VERB.test(rest)) return false; // likhai mein koi aur kaam bhi hai: aankh faisla karegi
  // manzar ki khaas cheez (egg, mouth, shell) clip ki likhai mein ho to bhi aankh faisla karegi
  const words = (t) => new Set(String(t).toLowerCase().match(/[a-z]{3,}/g) || []);
  const has = words(rest);
  const name = words(animal);
  return ![...words(wants)].some((x) => !name.has(x) && !COMMON.has(x) && has.has(x));
}

/**
 * Clip ki likhai isi kaam ka dawa karti hai? (malik ka saanp, 2026-12-29: likhai "swallowing an egg", doosri nazar mein
 * munh mein chhipkali.) Jis kaam ki clip aankh ne mani hi nahi us ka dawa karne wali clip kisi aur line par bhi nahi.
 */
function claims(doing, shows, animal = '') {
  if (!doing || idle(doing, shows, animal)) return false;
  const words = (t) => new Set((String(t || '').toLowerCase().match(/[a-z]{4,}/g) || []).map((w) => w.replace(/(?:ing|ed|es|s)$/, '')));
  const name = words(animal);
  const has = words(doing);
  return [...words(shows)].some((w) => has.has(w) && !name.has(w) && !COMMON.has(w));
}

/** Ek janwar ki clips (7 din yaad). o.find (lambi video): { perTerm, max, wide, lean, terms }. Naam ka filter: tags mein janwar ka apna naam (kaam ke lafz "tree" par darakht ki clips nahi) */
async function poolOf(a, needs, o) {
  const db = o.db || require('./db').db;
  const mine = needs.filter((n) => n.animal === a.name);
  const first = [...mine.filter((n) => n.must), ...mine.filter((n) => !n.must)];
  const terms = [...new Set([...first.filter((n) => n.must).map((n) => n.search[0]), ...a.aliases.slice(0, 1), ...first.filter((n) => n.must).map((n) => n.search[1]), ...first.filter((n) => !n.must).map((n) => n.search[0]), ...a.aliases.slice(1)].filter(Boolean).map((t) => t.toLowerCase()))].filter((t) => !same(t, a.name)).slice(0, o.find?.terms || 8);
  const topic = [a.looks ? `${a.name}=${a.looks}` : a.name, ...terms].join('|');
  const key = `${o.find ? `act3w:${o.find.max}` : 'act3'}:${hash(topic.toLowerCase())}`;
  const old = await db.get(key).catch(() => null);
  if (Array.isArray(old?.clips)) return old.clips;
  const keys = [...new Set([a.name, ...a.aliases].map((x) => x.toLowerCase().split(/\s+/).pop()).filter((w) => w.length > 2))];
  const clips = await require('./clipfill').goodClips(topic, { ...FIND, ...(o.find || {}), ...(o.io || {}), keys, action: 'doing something lively' });
  if (clips.length) await db.set(key, { at: new Date().toISOString(), topic, clips }, KEEP_DAYS * 86400).catch(() => {});
  return clips;
}

async function geminiSee(items) {
  const { llmJson } = require('./llm');
  const parts = items.flatMap((x, n) => [{ text: `Picture ${n}:` }, { image: x.img }]);
  return (await llmJson({ kind: 'vision', system: 'You check stock clips for a wildlife channel. Be strict: when unsure, say false.', prompt: seePrompt(items), parts, temperature: 0 })).data;
}

/**
 * Ummeedwar clips ke frame dobara: yeh kaam saaf nazar aata hai? Wapas: har manzar ki pakki clips (index). ok.bad = jin mein
 * kuch AUR hi ho raha hai (saanp anda nahi, chhipkali nigal raha hai): woh kisi line par nahi. Sirf letay hue janwar ki clip
 * bina kaam wali line par chal sakti hai.
 */
async function confirm(needs, cands, clips, o) {
  const pairs = needs.flatMap((need, k) => cands[k].map((n) => ({ need, k, n })));
  const ok = Object.assign(needs.map(() => []), { bad: new Set() });
  if (!pairs.length) return ok;
  const sheet = o.io?.sheet || ((c) => require('./clips').frameSheet(c));
  const imgs = new Map();
  await pool([...new Set(pairs.map((p) => p.n))], 3, async (n) => {
    try {
      const s = await sheet(clips[n]);
      imgs.set(n, { mime: s.mime, data: s.data });
    } catch (e) {
      log(`title aur clips: ${clips[n].id} ke frame nahi (${short(e.message, 80)})`);
    }
  });
  const items = pairs.filter((p) => imgs.has(p.n)).map((p) => ({ ...p, img: imgs.get(p.n) }));
  for (let i = 0; i < items.length; i += ASK_N) {
    const group = items.slice(i, i + ASK_N);
    const data = await (o.io?.see || geminiSee)(group);
    if (!Array.isArray(data?.verdicts)) throw new Error('aankh ka jawab samajh nahi aaya');
    group.forEach((x, n) => {
      const v = data.verdicts.find((y) => Number(y?.n) === n) || {};
      const good = v.shown === true && !idle(v.sees, x.need.shows, x.need.animal);
      log(`title aur clips: ${good ? 'haan' : 'nahi'} — ${clips[x.n].id} mein "${short(x.need.shows, 60)}"? dikha: ${short(v.sees, 90)}`);
      if (good) ok[x.k].push(x.n);
      else if (!idle(v.sees, x.need.shows, x.need.animal)) ok.bad.add(x.n);
      else clips[x.n].doing = short(v.sees, 120);
    });
  }
  for (const n of ok.flat()) ok.bad.delete(n); // kisi aur kaam ke liye pakki
  return ok;
}

/**
 * Pehli line ki clip (malik 2026-12-30: log pehle 2 second mein chhor kar jate hain): qareeb se liya hua janwar sab se
 * pehle, phir jo kuch kar raha ho (bhaagna, dekhna nahi), door ka letaa hua janwar aakhir mein. Zyada = behtar.
 */
const opener = (c) => (c?.close ? 2 : 0) + (c?.doing && (MOVE.test(c.doing) || !String(c.doing).match(IDLE)) ? 1 : 0);

/**
 * Har line ko clip. Pehle must lines (sirf pakki clips), phir baqi (us janwar ki koi bhi: behtar milne wali, kam istemal
 * hui, saath wali line se alag pehle). Ek clip LINES_PER_CLIP lines tak, aage ke second se (aankh ke dekhe 14 second).
 * more (lambi video): { cap, again } — bina kaam wali line par usi janwar ki lagi hui clip dobara, malik se maangne se pehle.
 */
function assign(lines, rows, clips, good, bad = new Set(), more = {}) {
  const cap = more.cap || LINES_PER_CLIP;
  const { shotOf } = require('./clipfill');
  const USE = require('./clips').USE_SEC;
  const state = clips.map(() => ({ used: 0, n: 0 }));
  const on = new Map(); // line → clip index
  const out = new Map();
  const at = new Map(lines.map((l, i) => [l.id, i]));
  const put = (l, k, again) => {
    const s = state[k];
    const need = secsOf(l);
    const fits = s.used > 0 && s.used + need <= Math.min(Number(clips[k].dur) || 0, USE);
    if (s.n >= cap || (s.used > 0 && !fits && !again)) return false;
    const start = fits ? Math.round(s.used * 10) / 10 : 0;
    out.set(l.id, { ...shotOf(clips[k], start), doing: short(clips[k].doing, 120) });
    s.used = start + need;
    s.n++;
    on.set(l.id, k);
    return true;
  };
  const near = (l, k) => [-1, 1].some((d) => on.get(lines[at.get(l.id) + d]?.id) === k);
  const row = new Map(rows.map((r) => [r.id, r]));
  for (const l of lines.filter((x) => row.get(x.id).must)) {
    const mine = good.get(l.id) || [];
    // nayi clip pehle; na ho to wahi clip aage se; aakhir mein wahi clip shuru se (dikhata phir bhi wohi hai jo line kehti hai)
    const first = at.get(l.id) === 0;
    [...mine].sort((a, b) => state[a].n - state[b].n || (first ? opener(clips[b]) - opener(clips[a]) : 0)).some((k) => put(l, k, false)) || mine.some((k) => put(l, k, true));
  }
  for (const l of lines.filter((x) => !row.get(x.id).must)) {
    const r = row.get(l.id);
    const like = good.get(l.id) || [];
    const mine = clips.map((c, k) => k).filter((k) => clips[k].animal === r.animal && !bad.has(k));
    const first = at.get(l.id) === 0;
    mine.sort((a, b) => (first ? opener(clips[b]) - opener(clips[a]) : 0) || Number(near(l, a)) - Number(near(l, b)) || Number(like.includes(b)) - Number(like.includes(a)) || state[a].n - state[b].n || a - b);
    if (!mine.some((k) => put(l, k, false)) && more.again) mine.filter((k) => !near(l, k)).some((k) => put(l, k, true)) || mine.some((k) => put(l, k, true));
  }
  return out;
}

/** Jin lines ki clip nahi → malik se kitni clips: ek clip LINES_PER_OWN lines tak, bina kaam wali lines unhi par sawar */
function groupsOf(lines, rows, pins) {
  const open = rows.filter((r) => !pins.has(r.id));
  const groups = [];
  for (const s of shotsOf(rows.filter((r) => r.must))) {
    const ids = s.lines.filter((id) => !pins.has(id));
    for (let i = 0; i < ids.length; i += LINES_PER_OWN) groups.push({ ids: ids.slice(i, i + LINES_PER_OWN), animal: s.animal, shows: s.shows, scene: s.scene, q: s.search[0] || `${s.animal}` });
  }
  for (const r of open.filter((x) => !x.must)) {
    const g = groups.find((x) => x.animal === r.animal && x.ids.length < LINES_PER_OWN);
    if (g) g.ids.push(r.id);
    else groups.push({ ids: [r.id], animal: r.animal, any: true, shows: `The ${r.animal}, clearly visible and moving`, scene: r.scene, q: r.animal });
  }
  const at = new Map(lines.map((l, i) => [l.id, i]));
  for (const g of groups) g.ids.sort((a, b) => at.get(a) - at.get(b));
  return groups.sort((a, b) => at.get(a.ids[0]) - at.get(b.ids[0]));
}

const DOWN = (why, what = 'Short') => new UserError(`Clips ki jaanch abhi nahi chali (${short(why, 140)}). Bina jaanch ki clip ${what} mein nahi lagti, is liye robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Thori der baad Retry dabayein.`, 503);

/** AI ka sawal: jawab adhoora ho to ek dafa dobara */
const asker = (llm) => async (kind, prompt, read) => {
  for (let k = 0; ; k++) {
    const got = read((await llm({ kind, system: SYSTEM, prompt, temperature: 0 })).data);
    if (got) return got;
    if (k) throw new Error('AI ka jawab adhoora');
  }
};

/** Janwaron ki clips ek fehrist mein: nayi pehle, doosri video wali baad mein (o.reuse band ho to kabhi nahi). clips = pehle se mili hui */
async function clipsOf(video, animals, shots, o, clips = []) {
  const usedBy = o.usedBy || ((id) => require('./clips').usedBy(id));
  for (const a of animals) {
    const all = await poolOf(a, shots, { ...o, find: typeof o.find === 'function' ? o.find(a) : o.find });
    const other = await Promise.all(all.map((c) => Promise.resolve(usedBy(c.id)).then((x) => Boolean(x && x !== video?.id), () => false)));
    const mine = [...all.filter((_, k) => !other[k]), ...(o.reuse === false ? [] : all.filter((_, k) => other[k]))];
    clips.push(...mine.filter((c) => !clips.some((x) => x.id === c.id)).map((c) => ({ ...c, animal: a.name })));
  }
  return clips;
}

const SHOW_N = 12; // ek sawal mein itne manzar (Short: hamesha ek hi sawal)
/** Kaun si clip kis manzar ki: likhai se ummeedwar, must par aankh ki tasdeeq. Wapas { good: line → [clip index], bad: Set } */
async function matchOf(shots, clips, o, ask) {
  const want = shots.filter((s) => s.shows);
  const cands = [];
  for (let i = 0; i < want.length; i += SHOW_N) {
    const some = want.slice(i, i + SHOW_N);
    const at = clips.map((_, k) => k).filter((k) => some.some((w) => w.animal === clips[k].animal));
    const list = at.map((k) => clips[k]);
    const got = list.length ? await ask('actshow', showPrompt(some, list), (d) => readShow(d, some, list)) : some.map(() => []);
    cands.push(...got.map((x) => x.map((n) => at[n])));
  }
  // must: aankh ki tasdeeq; baqi (rang, hissa) sirf pasand hai, us par aankh nahi
  const sure = await confirm(want.filter((w) => w.must), cands.filter((_, k) => want[k].must), clips, o);
  if (sure.bad.size) log(`title aur clips: ${[...sure.bad].map((n) => clips[n].id).join(', ')} mein kuch aur ho raha hai — kisi line par nahi`);
  const good = new Map();
  let m = 0;
  want.forEach((w, k) => {
    const list = w.must ? sure[m++] : cands[k];
    for (const id of w.lines) good.set(id, list);
  });
  return { good, bad: sure.bad };
}

/** Har line par visual.shows / must / pin likho */
function pinLines(lines, rows, pins) {
  const row = new Map(rows.map((r) => [r.id, r]));
  for (const l of lines) {
    const r = row.get(l.id);
    l.visual = { ...(l.visual || {}), shows: r.shows, must: r.must };
    delete l.visual.pin;
    if (pins.has(l.id)) l.visual.pin = pins.get(l.id);
  }
  log(`title aur clips: ${pins.size}/${lines.length} lines ko milti clip${pins.size ? ` — ${[...pins].map(([id, s]) => `${id} "${short(s.doing, 40)}"`).join(', ')}` : ''}`);
}
/** Video mein sach mein kya dikhta hai (SEO ka title is se zyada wada nahi karta) */
const shownOf = (rows, pins) => [...new Set(rows.filter((r) => pins.has(r.id)).map((r) => (r.must ? r.shows : short(pins.get(r.id).doing, 60))).filter(Boolean))].slice(0, 12);
const searchOf = (rows) => [...new Set(rows.filter((r) => r.must).flatMap((r) => r.search))].slice(0, 4);

/**
 * script ki lines wahi rehti hain; har line par visual.shows / must / pin likha jata hai.
 * o: { llm, reuse, usedBy, io (clipfill ke tests + see), db }. Wapas: script + clipfit; null = script mein koi janwar nahi
 * (purana raasta); clip kam = throw (e.clips: lib/needclips.js).
 */
async function strictFit(video, script, o = {}) {
  const llm = o.llm || require('./llm').llmJson;
  const lines = script.lines;
  const ask = asker(llm);
  let needs;
  let clips = [];
  let good;
  let bad;
  try {
    needs = await ask('actneeds', needsPrompt({ title: script.title_working, hook: script.hook, lines, notes: script.notes }), (d) => readNeeds(d, lines, { promise: `${script.title_working} ${script.hook}` }));
    if (!needs.animals.length) {
      log('title aur clips: is script mein koi janwar nahi — aam talash');
      return null;
    }
    const shots = shotsOf(needs.rows);
    log(`title aur clips: ${needs.animals.map((a) => a.name).join(', ')}; title ka kaam ${needs.action ? `"${needs.action}"` : 'koi nahi'}; dikhna lazmi: ${shots.filter((s) => s.must).map((s) => `${s.lines.join('+')} "${short(s.shows, 60)}"`).join(', ') || 'kuch nahi (koi bhi achhi clip)'}`);
    clips = await clipsOf(video, needs.animals.filter((x) => needs.rows.some((r) => r.animal === x.name)), shots, o);
    ({ good, bad } = await matchOf(shots, clips, o, ask));
  } catch (e) {
    log(`title aur clips: jaanch nahi chali (${short(e.message, 160)}) — awaaz se pehle ruk gaye`);
    throw DOWN(e.message);
  }
  const pins = assign(lines, needs.rows, clips, good, bad);
  pinLines(lines, needs.rows, pins);
  const missing = lines.filter((l) => !pins.has(l.id)).map((l) => l.id);
  const out = { ...script, lines, clipfit: { strict: true, checked: lines.length, ok: pins.size, rewritten: [], hacks: [], missing, action: { animal: needs.animals[0].name, animals: needs.animals.map((a) => a.name), action: needs.action, shown: shownOf(needs.rows, pins), search: searchOf(needs.rows) } } };
  if (!missing.length) return out;
  const groups = groupsOf(lines, needs.rows, pins);
  const n = groups.length;
  throw require('./needclips').fail(new UserError(`Is Short ko ${n} clip${n > 1 ? 's' : ''} aap se chahiye: script jo kehti hai woh kisi muft clip mein nahi mila (${groups.map((g) => g.shows).join('; ').slice(0, 220)}). Ghalat clip nahi lagayi. Robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Neeche "Clips needed" mein yeh clips dein (links aur AI ki likhai wahin hai), ya koi aur topic chunein (Retry = nayi script).`, 503), {
    step: 'script', script: out, ids: missing, have: pins.size, need: pins.size + n, animal: needs.animals[0].name, groups,
  });
}

module.exports = { strictFit, needsPrompt, readNeeds, shotsOf, showPrompt, readShow, seePrompt, onlyGlance, idle, claims, opener, assign, groupsOf, asker, clipsOf, matchOf, pinLines, shownOf, searchOf, DOWN, LINES_PER_CLIP, LINES_PER_OWN };
