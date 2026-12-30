'use strict';
/**
 * clipfit.js — script ke foran baad, awaaz se PEHLE: har line ki nayi clip hai? (2026-12-21, malik: "agr scrpit mai
 * aik clip ni mila tou wo script ka wo hissa update kr k clip dusri cheez ka laga dy isi trha video bny"; "phly clips
 * dhondy … phr voice" — awaaz ke paise tab lagein jab clips pakki hon.)
 *
 *   1. Har line ke talash ke lafz (wohi Gemini sawal jo steps/visuals.js poochta hai: lib/clips.js queries) aur Pixabay /
 *      Pexels ki talash (lib/clips.js search — natija 7 din yaad, visuals wahi dobara istemal karta hai: muft).
 *      Line "theek" = pehle ya doosre lafz (theek kaam / saada cheez) se aik aisi clip jo is video ki kisi pehli line ne
 *      na li ho. Nayi clip pehle; doosri video mein lagi hui clip tab jab nayi na mile (2026-12-23, gather). Teesra
 *      "khula" lafz (kamra / kaam) yahan nahi
 *      ginta: woh to har dafa milta hai.
 *   2. Jis line ki clip nahi: Gemini wohi line dobara likhta hai — wahi qadam, wahi sach, lekin dikhne wali cheez aisi jo
 *      stock footage mein aam ho (glass jar → plastic box), aur apne naye talash ke lafz. Nayi line ke lafz par asli
 *      talash; clip mile + safety ke code qaide (lib/safety.js hardRule) saaf = nayi line lagti hai. Warna purani rehti hai.
 *   1b. Lambi video ke kisi hack ki 2 ya zyada lines bina clip (malik 2026-12-21: "us hisse ka topic change ho jaye"):
 *      poora hack naya — research ke bache hue hacks mein se (warna topic ka koi aur mashhoor, safe hack), utni hi lines,
 *      wahi "Number three:" sira, safety (code qaide + AI jaanch, lib/safety.js checkHacks), aur har nayi line ki clip
 *      PEHLE dhoondi jati hai: zyada se zyada 1 line bina clip ho to hi lagta hai. Do koshishen; na lage to purana hack
 *      rehta hai aur neeche wala line ka tareeqa chalta hai. Ids, chapters aur Shorts wahi rehte hain (naam naye).
 *   Aankh (2026-12-21, malik: "clips bilkul us hack k sath k hon"): clip "mili" tab hi ginti hai jab Gemini vision (wohi
 *      sakht sawal jo visuals poochta hai: lib/scenes.js visionPrompt, steps/visuals.js judge) keh de ke clip mein line ki
 *      cheez aur kaam dikh raha hai. Har line ki 4 tak clips, ek ek kar ke (pass ho to bas). Faisla db mein (vj:…, 8 din): visuals wahi
 *      clip dobara Gemini ko nahi dikhata. Aankh na chale to sirf talash se ginti (visuals phir bhi khud dekhta hai).
 *   3. Do baari tak. Phir bhi koi line reh jaye to video chalti hai (visuals: saath wali clip jari) — log mein likha.
 *
 * Malik ki apni script (own_script): lafz kabhi nahi badalte, sirf ginti log mein. Clips ki koi key nahi: kuch nahi
 * (visuals khud saaf ghalti deta hai). Koi paisa nahi: Pixabay / Pexels muft, Gemini ke 1–3 sawal.
 * Wapas: wohi script, badli hui lines ke saath, aur script.clipfit = { checked, ok, rewritten: [{ id, from, to }],
 * hacks: [{ section, from, to }], missing: [ids] }.
 */
const { log, MOCK, UserError } = require('./core');
const NeedClips = require('./needclips'); // kam clips par ruke to fehrist dashboard ke liye: malik apni clips de sakta hai

const ROUNDS = 2;
const HACK_MISSING = 2; // hack ki itni lines bina clip = poora hack naya
const HACK_TRIES = 2;
const MIN_OWN = 1 / 3; // steps/visuals.js MIN_OWN: is se kam lines ki apni clip = clips ka qadam rukta hai
const HACK_GIVE_UP = 2; // itne hack lagatar na badle = is topic ki clips hi kam: baqi hack nahi chhere (waqt aur Gemini ki hadd bachti hai)
const NUM_HEAD = /^\s*((?:number|no\.?|step)\s+[\w-]+\s*[:,.\u2014-])\s*/i;
const ASCII = /[^\x20-\x7e\u2018\u2019\u201c\u201d\u2014\u2013]/;
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const words = (s) => (String(s || '').match(/[A-Za-z0-9']+/g) || []).length;
/** Do lines ek jaisi? (lafzon ka 80% mel) — clipfit kabhi koi line doosri line ki naqal nahi banata */
function sameLine(a, b) {
  const w = (s) => new Set((String(s || '').toLowerCase().match(/[a-z0-9']+/g) || []));
  const x = w(a);
  const y = w(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const t of x) if (y.has(t)) both++;
  return both / Math.min(x.size, y.size) >= 0.8;
}

function stockOf(io) {
  if (io.stock !== undefined) return io.stock;
  if (MOCK) return require('./mockclips').stock();
  const Clips = require('./clips');
  return Clips.stockOn() ? { queries: (items, o) => Clips.queries(items, o, io.llm), search: Clips.search, more: Clips.more, usedBy: Clips.usedBy } : null;
}

const JUDGED_DAYS = 8;

/** Aankh: visuals wala judge (frames + Gemini vision). io.judge (tests): async (cands) => har c.verdict = { ok, why } */
function judgeOf(io, llm) {
  if (io.judge !== undefined) return io.judge;
  const V = require('../steps/visuals');
  const ctx = {
    video: null, // apna hi likha faisla dobara nahi parhna
    sheet: require('./clips').frameSheet,
    vision: MOCK && !io.llm ? (items) => require('./mock').vision(items) : (items) => V.geminiVision(items, llm),
    seen: { n: 0, ok: 0, why: {} },
  };
  return Object.assign((cands) => V.judge(ctx, cands), { seen: ctx.seen });
}

/**
 * Ek lafz ki talash ki agli n clips (is video mein kisi aur line ki nahi, is line ko pehle na dikhayi). NAYI clips pehle;
 * jo clip kisi doosri video mein lag chuki us ki baari tab jab nayi poori na hon (malik 2026-12-23: "aur ant pr video
 * bnani ho tou wohi clip use ho sky ya long bni ho us mai" — visuals.js clipCand ka wohi qaida). o.reuse false = kabhi nahi.
 */
async function gather(stock, q, o, n, skip) {
  if (!o.cache.has(q)) o.cache.set(q, Promise.resolve(stock.search(q, { tall: o.tall })).then((l) => (Array.isArray(l) ? l : []), () => []));
  const out = [];
  const old = [];
  const list = await o.cache.get(q);
  for (let k = 0; ; k++) {
    // Pixabay ki is lafz ki clips khatam (sab dikh chuki / li ja chuki): ek dafa Wikimedia Commons (clips.js more), us ki
    // clips isi fehrist ke aakhir mein (malik 2026-12-23, electric eel: Pixabay ki har clip aankh ne rad ki)
    if (k >= list.length) {
      if (out.length >= n || !stock.more || (o.moreAsked = o.moreAsked || new Set()).has(q)) break;
      o.moreAsked.add(q);
      const extra = await Promise.resolve(stock.more(q, { tall: o.tall })).then((l) => (Array.isArray(l) ? l : []), () => []);
      list.push(...extra.filter((c) => !list.some((x) => x.id === c.id)));
      if (k >= list.length) break;
    }
    if (out.length >= n) break;
    const c = list[k];
    if (!c?.id || !c.url || o.taken.has(c.id) || skip.has(c.id)) continue;
    const other = await Promise.resolve(o.stock.usedBy(c.id)).catch(() => null);
    if (other && other !== o.videoId) {
      if (o.reuse !== false) old.push(c);
      continue;
    }
    out.push(c);
  }
  return [...out, ...old].slice(0, n);
}

/**
 * Kai lines ki clip ek saath: rows [{ id, text, scene, gist, qs, per }] → har row ki pakki clip id ya ''.
 * Har lafz ki agli `per` clips; aankh ho to sirf woh jo aankh pass kare. Mili clip taken mein.
 */
async function pick(rows, o) {
  const { db } = require('./db');
  const { judgedKey } = require('../steps/visuals');
  const tries = [];
  for (const r of rows) {
    if (!o.judged.has(r.text)) o.judged.set(r.text, new Set());
    const seen = o.judged.get(r.text);
    const t = [];
    for (const q of r.qs) for (const c of await gather(o.stock, q, o, r.per || 1, seen)) if (!t.some((x) => x.id === c.id)) t.push({ ...c, q });
    for (const c of t) seen.add(c.id);
    tries.push(t);
  }
  if (o.judge) {
    const cands = rows.flatMap((r, k) => tries[k].map((c) => (c.cand = { ...c, clip: 'stock', ai: false, scene: r.scene || '', gist: r.gist || '', q: c.q, loose: false, line: r.id, verdict: null })));
    try {
      if (cands.length) await o.judge(cands);
      rows.forEach((r, k) => {
        for (const c of tries[k]) {
          const v = c.cand.verdict;
          if (!v || v.why === 'unseen' || v.why === 'blocked' || !o.videoId) continue;
          db.set(judgedKey(o.videoId, c.id, r.text), { ok: v.ok === true, why: v.why || '', people: v.people === true, dur: c.cand.dur || 0 }, JUDGED_DAYS * 86400).catch(() => {});
        }
      });
    } catch (e) {
      log(`clip check: aankh (Gemini vision) nahi chali (${short(e.message, 140)}) — ab sirf talash se ginti; visuals khud dekhega`);
      o.judge = null;
    }
  }
  return rows.map((r, k) => {
    for (const c of tries[k]) {
      if (o.taken.has(c.id) || (o.judge && !c.cand?.verdict?.ok)) continue;
      o.taken.add(c.id);
      return c.id;
    }
    return '';
  });
}

/** Lafz jo ginte hain: khula (teesra) lafz nahi */
const exactTerms = (r) => (r?.q || []).filter((_, i) => i !== r.wide);

const REWRITE_SYSTEM = 'You edit lines of an English animal-facts video so that free stock wildlife footage exists for them. You keep every fact true and safe. Reply with JSON only.';
function rewritePrompt(rows, { title }) {
  return [
    `Video: "${short(title, 120)}".`,
    'For each line below no free stock video clip was found for what the line shows. Rewrite the line so its picture is the same animal doing something stock videographers really film (Pexels / Pixabay: walking, swimming, flying, eating, resting, looking at the camera), and keep the same fact, the same meaning and the same truth.',
    'Rules:',
    '- Keep it one or two short sentences of simple global English, about the same length (never more than 25% longer).',
    '- Keep "Number one:" style openings, numbers, sizes, speeds and times exactly as they are.',
    '- Only change what is SHOWN, never the fact: a rare moment becomes a common one of the same animal (a cheetah catching prey → a cheetah running; an owl swallowing a mouse → an owl turning its head). Never a different animal, never a new claim.',
    '- Nothing unsafe: no blood, kills or gore, no advice to touch or feed wild animals, no home remedies for bites or stings.',
    '- No brand names, no celebrities, no on-screen text.',
    '- scene: one sentence for the picture (the animal in its habitat, doing a common thing).',
    '- q: three stock-footage search terms, 1 to 4 plain words each: the animal doing the thing, the animal alone, then its group or habitat.',
    'Return {"lines":[{"id":"L4","text":"...","scene":"...","q":["...","...","..."]}]} with one entry for every line, same ids.',
    '',
    'Lines:',
    ...rows.map((r) => `${r.id} — before: "${short(r.prev, 160)}" — LINE: "${short(r.text, 260)}" — after: "${short(r.next, 160)}" — no clip for: ${r.tried.map((q) => `"${q}"`).join(', ') || 'its picture'}`),
  ].join('\n');
}

const HACK_SYSTEM = 'You replace one item (one animal or one fact) in an English animal-facts video with a different item that is true and easy to film with free stock wildlife footage. Reply with JSON only.';
function hackPrompt({ title, head, n, oldText, others, spare, last, tried = [] }) {
  return [
    `Video: "${short(title, 120)}".`,
    `One item of this video must be replaced: no free stock video clips were found for most of its lines. The old item (do NOT reuse it): "${short(oldText, 400)}".`,
    `Write ONE different item for the same video topic, in exactly ${n} lines: a well-known animal that free wildlife footage really shows.`,
    spare.length
      ? `Take it from these researched items if one fits (checked facts): ${spare.map((h) => `"${short(h.name, 80)}" (animals: ${(h.needs || []).join(', ')}; facts: ${(h.steps || []).join(' / ')}; wow fact: ${short(h.result, 120)})`).join(' | ')}. Only if none of them can be shown with common footage, write another well-known, true item on the topic.`
      : 'Write a well-known, true item on the topic about a common animal.',
    `Never repeat an animal or item that is already in the video: ${others.map((o) => `"${short(o, 80)}"`).join(', ') || 'none'}.`,
    tried.length ? `These were already tried and rejected — never any of them again, not even with other words: ${tried.map((o) => `"${short(o, 60)}"`).join(', ')}.` : '',
    "- name: the item's own short name (2 to 6 words, usually the animal), never the video's title.",
    '- animal: the one animal of the item, its common name ("macaw"). It must not appear anywhere else in this video.',
    '- Say the animal\'s name in line 1 or 2 and again every 2 or 3 lines.',
    'Rules:',
    head ? `- Line 1 starts exactly with "${head}" and then the item's short name, like "${head} <name>." (3 to 9 words in all).` : "- Line 1 is the item's short name (3 to 9 words).",
    '- Every line: one or two short sentences of simple global English. Every picture is the item\'s animal doing a common thing that stock videographers really film (Pexels / Pixabay).',
    '- Say the surprising fact, how or why it works, and a comparison from daily life. Only true facts. No brand names, no celebrities, no on-screen text.',
    '- Nothing unsafe: no blood, kills or gore, no advice to touch or feed wild animals, no home remedies for bites or stings.',
    '- scene: one sentence for the picture (the animal in its habitat, doing a common thing).',
    '- q: three stock-footage search terms, 1 to 4 plain words each: the animal doing the thing, the animal alone, then its group or habitat.',
    last ? `- Your last answer ("${short(last.name, 80)}") was not used: ${last.why}. Choose a different item.` : '',
    `Return {"name":"...","animal":"...","lines":[{"text":"...","scene":"...","q":["...","...","..."]}]} with exactly ${n} lines.`,
  ].filter(Boolean).join('\n');
}

/** Bina sire ka naam: "Number three: Freeze grapes." → "Freeze grapes" */
const nameOf = (t) => short(String(t || '').replace(NUM_HEAD, ''), 80).replace(/[.!?]+$/, '');
const sig = (t) => (String(t || '').toLowerCase().match(/[a-z]{4,}/g) || []);
/** Research ka hack video mein pehle se hai? (naam ke 60% bare lafz kisi hack ki pehli line mein) */
const usedIn = (h, firsts) => {
  const w = sig(h.name);
  return !w.length || firsts.some((t) => w.filter((x) => t.toLowerCase().includes(x)).length >= Math.ceil(w.length * 0.6));
};

/**
 * script: { lines: [...] } (steps/script.js ya steps/short.js ka natija). io (tests): { stock, llm, rounds }.
 */
async function clipFit(video, script, settings, io = {}) {
  const lines = Array.isArray(script?.lines) ? script.lines : [];
  const stock = stockOf(io);
  if (!lines.length || !stock) {
    if (!stock) log('clip check: clips ki key nahi — chhor diya (clips ke qadam mein saaf ghalti aayegi)');
    return script;
  }
  const Scenes = require('./scenes');
  const Clips = require('./clips');
  const llm = io.llm || require('./llm').llmJson;
  const tall = video?.kind === 'short';
  const own = Boolean(video?.own_script?.text);
  const title = video?.idea?.title_en || video?.idea?.title_roman || script.title_working || '';
  const cache = new Map();
  const taken = new Set();
  const opts = { tall, taken, videoId: video?.id || '', cache, stock, judge: judgeOf(io, llm), judged: new Map(), reuse: settings?.video?.reuse_clips !== false };
  const status = new Map(); // id → { ok, tried, clip }
  const rewritten = [];
  // 0. akeli Short (malik 2026-12-29, saanp aur anda): jo line kahe clip wohi dikhaye — lib/actionfit.js. Script ka lafz nahi
  //    badalta; clip na mile to robot yahin rukta hai aur malik se woh clip mangta hai. Neeche ka raasta (line badalna, saath
  //    wali clip) Short par sirf MOCK mein, ya jab script mein koi janwar hi na ho.
  const actOn = io.action !== undefined ? io.action : !MOCK && Boolean(opts.judge);
  if (tall && actOn) {
    const fit = typeof actOn === 'function' ? actOn : require('./actionfit').strictFit;
    const done = await fit(video, script, { llm: io.llm, reuse: opts.reuse, usedBy: stock.usedBy });
    if (done) return done;
  }
  // lambi video (malik 2026-12-29 "bnao"): wohi usool, lib/longfit.js — har line ki clip wohi dikhaye, warna malik se maango / janwar badlo
  const longOn = io.long !== undefined ? io.long : !MOCK && Boolean(opts.judge);
  if (!tall && longOn) {
    const fit = typeof longOn === 'function' ? longOn : require('./longfit').longFit;
    const done = await fit(video, script, { llm: io.llm, reuse: opts.reuse, usedBy: stock.usedBy, system: require('./prompts').system(settings?.channel) });
    if (done) return done;
  }
  const open0 = lines.map((l, i) => [l, i]);
  const itemOf = (l, i) => ({ id: l.id, roman: l.text_roman || l.text_ur || '', scene: Scenes.planLine(l, { i }).scene });

  // 1. har line: talash ke lafz, phir nayi clip
  let terms = new Map();
  try {
    if (open0.length) terms = await stock.queries(open0.map(([l, i]) => itemOf(l, i)), { theme: title });
  } catch (e) {
    log(`clip check: talash ke lafz nahi aaye (${short(e.message, 160)}) — chhor diya`);
    return script;
  }
  // 4 baari, har baari ek clip: pehle lafz ki pehli, doosre lafz ki pehli, phir dono ki agli (aankh ne rad ki ho to)
  for (let pass = 0; pass < 4; pass++) {
    const todo = lines.map((l, i) => [l, i]).filter(([l]) => !status.get(l.id)?.ok);
    if (!todo.length) break;
    const qsOf = (l) => (opts.judge ? exactTerms(terms.get(l.id)).filter((_, k) => k === pass % 2) : exactTerms(terms.get(l.id)));
    const got = await pick(todo.map(([l, i]) => ({ id: l.id, text: l.text_roman || l.text_ur || '', scene: itemOf(l, i).scene, gist: terms.get(l.id)?.gist || '', qs: qsOf(l), per: 1 })), opts);
    todo.forEach(([l], k) => status.set(l.id, { ok: Boolean(got[k]), tried: exactTerms(terms.get(l.id)), clip: got[k] }));
    if (!opts.judge) break; // bina aankh pehli talash hi sab bata deti hai
  }
  const eye = opts.judge?.seen;
  if (eye?.n) log(`clip check: aankh — ${eye.n} clips dekhi, ${eye.ok} line se milti hain${Object.keys(eye.why).length ? `, rad: ${Object.entries(eye.why).map(([k, v]) => `${k} ${v}`).join(', ')}` : ''}`);
  const missing = () => lines.filter((l) => !status.get(l.id).ok);
  const first = missing().length;
  log(`clip check: ${lines.length - first}/${lines.length} lines ki nayi clip mil gayi${first ? ` — ${first} ki nahi: ${missing().map((l) => l.id).join(', ')}` : ''}`);

  // 1b. lambi video: hack ki 2+ lines bina clip = poora hack naya (malik ki apni script kabhi nahi)
  const hacks = [];
  const shorts = (script.shorts || []).map((x) => ({ ...x }));
  const chapters = (script.chapters || []).map((x) => ({ ...x }));
  if (!own && !tall && first) {
    const { sectionKey, NO_ITEM } = require('./list');
    const groups = [];
    for (const l of lines) {
      const k = sectionKey(l.section);
      if (NO_ITEM.has(k)) continue;
      const g = groups.find((x) => x.k === k);
      if (g) g.lines.push(l);
      else groups.push({ k, lines: [l] });
    }
    const safety = require('./safety');
    const check = io.safety || ((h) => safety.checkHacks(h, { title, category: video?.idea?.category, system: require('./prompts').system(settings?.channel), ask: llm }));
    const research = Array.isArray(video?.research?.hacks) ? video.research.hacks : [];
    const gone = new Set(); // naam jo is video se nikal gaye / aa gaye: dobara nahi
    const triedNames = []; // wohi naam asal likhai mein (sawal ke liye)
    let failed = 0;
    const missRate = (g) => g.lines.filter((l) => !status.get(l.id).ok).length / Math.max(1, g.lines.length);
    groups.sort((a, b) => missRate(b) - missRate(a)); // sab se kam clips wala hissa pehle (sirf jaanch ki tarteeb; script ki tarteeb wahi)
    for (const g of groups) {
      const miss = g.lines.filter((l) => !status.get(l.id).ok);
      if (miss.length < HACK_MISSING) continue;
      if (failed >= HACK_GIVE_UP) {
        log(`clip check: ${failed} hack lagatar nahi badle — is topic ki muft clips hi kam hain; baqi hack nahi badle, sirf lines (agli dafa aisa topic chunein jis ki cheezein aam hon)`);
        break;
      }
      const n = g.lines.length;
      const oldText = g.lines.map((l) => l.text_roman || l.text_ur || '').join(' ');
      const oldFirst = g.lines[0].text_roman || g.lines[0].text_ur || '';
      const head = (NUM_HEAD.exec(oldFirst) || [])[1] || '';
      const firsts = () => groups.map((x) => x.lines[0].text_roman || '');
      // doosre hisson ke naam: chapter ka naam (janwar), warna pehli line. a8d5 (2026-12-24): elaan lambe jumle the, is liye
      // naya hack wohi macaw le aaya jo video mein pehle se tha
      const labelOf = (x) => short(chapters.find((c) => x.lines.some((l) => l.id === c.line))?.label, 60).replace(/^\d+[.)]\s*/, '');
      const rest = groups.filter((x) => x !== g);
      const others = rest.map((x) => labelOf(x) || nameOf(x.lines[0].text_roman));
      const sameAnimal = (animal) => {
        const w = (short(animal, 60).toLowerCase().match(/[a-z]{3,}/g) || []).pop()?.replace(/(?:es|s)$/, '') || '';
        if (!w) return false;
        const count = (t) => (String(t || '').match(new RegExp(`\\b${w}`, 'gi')) || []).length;
        return rest.some((x) => count(labelOf(x)) || count(x.lines.map((l) => l.text_roman || '').join(' ')) >= 2);
      };
      const oldWords = words(oldText);
      const held = g.lines.map((l) => status.get(l.id).clip).filter(Boolean);
      for (const c of held) taken.delete(c);
      log(`clip check: hack "${nameOf(oldFirst)}" (${g.lines.map((l) => l.id).join(', ')}) ki ${miss.length}/${n} lines bina clip — naya hack dhoond rahe hain`);
      let last = null;
      let done = false;
      for (let t = 1; t <= HACK_TRIES && !done; t++) {
        gone.add(nameOf(oldFirst).toLowerCase());
        const spare = research.filter((h) => h?.name && !h.myth && !usedIn(h, firsts()) && !gone.has(String(h.name).toLowerCase())).slice(0, 6);
        let data;
        try {
          ({ data } = await llm({ kind: 'clipfit-hack', system: HACK_SYSTEM, prompt: hackPrompt({ title, head, n, oldText, others, spare, last, tried: triedNames }), temperature: 0.5 }));
        } catch (e) {
          log(`clip check: naya hack nahi aaya (${short(e.message, 160)})`);
          break;
        }
        const got = Array.isArray(data?.lines) ? data.lines : [];
        const texts = got.map((x) => short(x?.text, 400));
        if (head && texts[0] && !texts[0].toLowerCase().startsWith(head.toLowerCase())) texts[0] = `${head} ${texts[0].replace(NUM_HEAD, '')}`;
        const name0 = short(data?.name, 80);
        const name = name0 && name0.toLowerCase() !== String(title).toLowerCase() ? name0 : nameOf(texts[0]);
        const all = texts.join(' ');
        const why = got.length !== n ? `${n} lines chahiye thin, ${got.length} aayin`
          : texts.some((x) => !x) ? 'khali line'
          : texts.some((x) => ASCII.test(x)) ? 'angrezi nahi'
          : words(all) > Math.max(oldWords * 1.35, oldWords + 10) ? 'bohat lamba'
          : gone.has(name.toLowerCase()) || others.some((o) => o.toLowerCase() === name.toLowerCase()) ? 'yeh hack pehle se hai'
          : sameAnimal(data?.animal) ? `"${short(data.animal, 40)}" is video mein pehle se hai`
          : safety.hardRule(`${name}. ${all}`).length ? `safety ka qaida (${safety.hardRule(`${name}. ${all}`).map((x) => x.why).join('; ')})`
          : '';
        let reason = why;
        if (!reason) {
          const res = await Promise.resolve(check([{ id: 'H1', name, text: all }])).catch((e) => ({ keep: new Set(), dropped: [{ why: `safety jaanch nahi chali: ${short(e.message, 100)}` }] }));
          if (!res?.keep?.has('H1')) reason = `safety jaanch: ${short(res?.dropped?.[0]?.why || 'rad', 120)}`;
        }
        // har nayi line ki clip pehle
        const hits = [];
        if (!reason) {
          const rows = got.map((x, j) => ({ id: g.lines[j].id, text: texts[j], scene: Scenes.sanitize(x.scene) || '', gist: '', qs: [...new Set((Array.isArray(x.q) ? x.q : []).slice(0, 2).map(Clips.cleanTerm).filter(Boolean))], per: 2 }));
          const ids = await pick(rows, opts);
          rows.forEach((r, j) => hits.push({ hit: ids[j], qs: r.qs }));
          const no = hits.filter((h) => !h.hit).length;
          if (no > Math.max(1, Math.floor(n * 0.25)) || no >= miss.length) {
            reason = `naye hack ki bhi ${no}/${n} lines bina clip`;
            for (const h of hits) if (h.hit) taken.delete(h.hit);
          }
        }
        gone.add(name.toLowerCase());
        if (!triedNames.includes(name)) triedNames.push(name);
        if (reason) {
          log(`clip check: naya hack "${name}" nahi liya (${reason})`);
          last = { name, why: reason };
          continue;
        }
        g.lines.forEach((l, j) => {
          const old = l.text_roman || l.text_ur || '';
          l.text_roman = texts[j];
          l.text_ur = texts[j];
          l.visual = { ...(l.visual || {}), type: 'scene', scene: Scenes.sanitize(got[j].scene) || '' };
          l.clipfit = { from: short(old, 300), hack: name };
          delete l.quiz; // nayi line ka quiz nahi (purane sawal ke options ab sach nahi)
          status.set(l.id, { ok: Boolean(hits[j].hit), tried: hits[j].qs, clip: hits[j].hit });
        });
        const ids = new Set(g.lines.map((l) => l.id));
        for (const c of chapters) if (ids.has(c.line)) c.label = short(name, 40);
        for (const x of shorts) if (ids.has(x.from)) Object.assign(x, { title_roman: short(name, 80), hook: short(texts[0].replace(NUM_HEAD, ''), 44) });
        hacks.push({ section: g.lines[0].section, from: nameOf(oldFirst), to: name });
        log(`clip check: hack badla — "${nameOf(oldFirst)}" → "${name}" (${hits.filter((h) => h.hit).length}/${n} lines ki clip pehle se pakki)`);
        done = true;
        failed = 0;
      }
      if (!done) {
        failed++;
        for (const c of held) taken.add(c);
        log(`clip check: hack "${nameOf(oldFirst)}" wahi raha — us ki lines neeche ek ek kar ke badlengi`);
      }
    }
  }

  // 2. jin ki nahi: line dobara (malik ki apni script ke lafz kabhi nahi)
  if (first && own) log('clip check: malik ki apni script — lafz nahi badle; in lines par saath wali clip chalegi');
  // Quiz ka sawal, us ka jawab (agli line) aur Short ki aakhri line (sawal / "comments mein batayein") kabhi nahi badalte —
  // 2026-12-22 pehli asli Short: L1 ka sawal badal kar jawab ban gaya, quiz gayab. Wahan saath wali clip chalti hai.
  const keep = new Set();
  lines.forEach((l, i) => {
    if (l.quiz) {
      keep.add(l.id);
      if (lines[i + 1]) keep.add(lines[i + 1].id);
    }
  });
  if (tall && lines.length) keep.add(lines[lines.length - 1].id);
  for (const l of lines) if (['recap', 'outro', 'cta'].includes(require('./list').sectionKey(l.section))) keep.add(l.id);
  const open = () => missing().filter((l) => !keep.has(l.id));
  const held = missing().filter((l) => keep.has(l.id)).map((l) => l.id);
  if (first && !own && held.length) log(`clip check: ${held.join(', ')} quiz / aakhri line — lafz nahi badle, saath wali clip chalegi`);
  for (let round = 1; !own && round <= (io.rounds || ROUNDS) && open().length; round++) {
    const gone = open();
    const at = (id, d) => lines[lines.findIndex((x) => x.id === id) + d];
    const rows = gone.map((l) => ({ id: l.id, text: l.text_roman || l.text_ur, prev: at(l.id, -1)?.text_roman || '', next: at(l.id, 1)?.text_roman || '', tried: status.get(l.id).tried }));
    let data;
    try {
      ({ data } = await llm({ kind: 'clipfit', system: REWRITE_SYSTEM, prompt: rewritePrompt(rows, { title }), temperature: 0.4 }));
    } catch (e) {
      log(`clip check: lines dobara nahi likhi gayin (${short(e.message, 160)})`);
      break;
    }
    const got = new Map((Array.isArray(data?.lines) ? data.lines : []).map((x) => [String(x?.id || ''), x]));
    for (const l of gone) {
      const x = got.get(l.id);
      const text = short(x?.text, 400);
      const old = l.text_roman || l.text_ur || '';
      const why = !text ? 'jawab nahi'
        : words(text) > Math.max(words(old) * 1.35, words(old) + 6) ? 'bohat lambi'
        : require('./safety').hardRule(text).length ? 'safety ka qaida'
        : ASCII.test(text) ? 'angrezi nahi'
        : lines.some((o) => o !== l && sameLine(o.text_roman || o.text_ur, text)) ? 'doosri line jaisi'
        : '';
      if (why) {
        log(`clip check: ${l.id} ki nayi line nahi li (${why})`);
        continue;
      }
      const qs = [...new Set((Array.isArray(x.q) ? x.q : []).slice(0, 2).map(Clips.cleanTerm).filter(Boolean))];
      const [hit] = await pick([{ id: l.id, text, scene: Scenes.sanitize(x.scene) || '', gist: '', qs, per: 2 }], opts);
      if (!hit) {
        status.get(l.id).tried = [...new Set([...status.get(l.id).tried, ...qs])];
        continue;
      }
      status.set(l.id, { ok: true, tried: qs, clip: hit });
      rewritten.push({ id: l.id, from: short(old, 200), to: short(text, 200) });
      l.text_roman = text;
      l.text_ur = text;
      l.visual = { ...(l.visual || {}), type: 'scene', scene: Scenes.sanitize(x.scene) || l.visual?.scene || '' };
      l.clipfit = { from: short(old, 300) };
      delete l.quiz; // badli line ab woh sawal nahi poochti
      log(`clip check: ${l.id} badli → "${short(text, 160)}" (pehle: "${short(old, 160)}")`);
    }
  }
  let left = missing().map((l) => l.id);
  if (left.length) log(`clip check: ${left.length} line(s) ki nayi clip phir bhi nahi (${left.join(', ')})`);

  // 3. gehri talash (lib/deepclips.js, malik 2026-12-23 "KRDO"): jahan ab bhi clip nahi — janwar ke kai naam, Pixabay ke
  //    kai safhe, Commons; aankh sirf janwar dekhti hai. Phir bhi clips kam = yahin ruk jao, AWAAZ SE PEHLE (paisa nahi
  //    lagta). Black panther Short 0d44: yahan 3/7, clips ke qadam mein sirf 2 → awaaz ke baad ruki; is liye hadd
  //    visuals se 1 (Short) / 2 (lambi) line upar. Aankh na ho (ya MOCK) to purana raasta: na talash, na rukna.
  const deepOn = io.deep !== undefined ? Boolean(io.deep) : !MOCK && Boolean(opts.judge);
  const need = Math.ceil(lines.length * MIN_OWN) + (tall ? 1 : 2);
  let deep = null;
  if (deepOn && left.length) {
    const D = io.deep && typeof io.deep === 'object' ? io.deep : require('./deepclips');
    const force = lines.length - left.length < need;
    deep = await D.forLines({ ...video, script: { ...script, lines } }, left, { force, taken, title, llm: io.llm, reuse: opts.reuse }).catch((e) => {
      log(`clip check: gehri talash nahi chali (${short(e.message, 160)})`);
      return null;
    });
    for (const [id, x] of deep?.shots || []) {
      status.set(id, { ok: true, tried: status.get(id)?.tried || [], clip: x.shot.clip_id, deep: x.animal });
      taken.add(x.shot.clip_id);
    }
    left = missing().map((l) => l.id);
    if (deep?.shots?.size) log(`clip check: gehri talash se ${deep.shots.size} line(s) ko clip — ab ${lines.length - left.length}/${lines.length}`);
  }
  if (left.length) log(`clip check: ${left.length} line(s) bina apni clip (${left.join(', ')}) — wahan saath wali clip chalegi`);
  const out = { ...script, lines, clipfit: { checked: lines.length, ok: lines.length - left.length, rewritten, hacks, missing: left, ...(deep?.animals?.length ? { deep: { animals: deep.animals, lines: [...(deep.shots?.keys() || [])] } } : {}) } };
  if (hacks.length) Object.assign(out, script.shorts ? { shorts } : {}, script.chapters ? { chapters } : {});
  if (rewritten.length || hacks.length) {
    out.words = lines.reduce((n, l) => n + words(l.text_roman), 0);
    out.chars = lines.reduce((n, l) => n + [...String(l.text_ur || '')].length, 0);
  }
  if (deepOn && lines.length - left.length < need && !deep?.eyeDown) {
    const ok = lines.length - left.length;
    // gehri talash ki clips bhi pin: malik ki clips aa jayein to yeh lines dobara nahi dhoondi jatin (lib/needclips.js)
    for (const [id, x] of deep?.shots || []) {
      const l = lines.find((y) => y.id === id);
      if (l && x.shot.kind === 'video' && x.shot.url) l.visual = { ...(l.visual || {}), pin: x.shot };
    }
    throw NeedClips.fail(new UserError(`Is video ki ${lines.length} lines mein se sirf ${ok} ki clip mili — gehri talash (janwar ke kai naam, Pixabay ke kai safhe, Wikimedia) ke baad bhi. Itni kam clips par video nahi banti, is liye robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Neeche "Clips needed" mein apni clips dein (links aur AI ki likhai wahin hai), ya koi aur topic chunein (Retry = nayi script, nayi talash).`, 503), {
      step: 'script', script: out, ids: left, have: ok, need, tried: Object.fromEntries(left.map((id) => [id, status.get(id)?.tried || []])), animal: '',
    });
  }
  return out;
}

module.exports = { MIN_OWN, clipFit, sameLine, rewritePrompt, hackPrompt, ROUNDS, HACK_MISSING, HACK_TRIES, stockOf, judgeOf, pick };
