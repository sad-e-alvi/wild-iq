'use strict';
/**
 * lib/longfit.js — LAMBI VIDEO: jo awaaz kahe, clip wohi dikhaye (malik 2026-12-29: "long video bhi sahi ho gayi? jis ki clip
 * na mile to aisa hi ho?" → "bnao"). Akeli Short ka tareeqa (lib/actionfit.js) poori video par, awaaz se PEHLE:
 *   1. Script hisson mein: pehla minute + aakhir (hook, intro, recap, outro) ek sawal, phir do do cheezein (janwar) fi sawal:
 *      har line par kya DIKHNA chahiye, aur kya woh lazmi hai (kaam / cheez jo nazar aati hai).
 *   2. Har janwar ki clips (sirf lambi shakal), kaam ki clip likhai se, phir aankh ki tasdeeq (actionfit.matchOf).
 *   3. Jin lines ki clip nahi: malik se EK fehrist mein, MAX_ASK clips tak. Is se zyada = robot us janwar ko badal deta hai
 *      jis ki clips sab se kam hain (research ka bacha hua janwar; safety jaanch; us ki clips pehle), warna woh hissa hata
 *      deta hai (kam az kam MIN_ITEMS cheezein bachein). Jo janwar pehle minute / aakhir mein bola ya dikhaya gaya ho woh
 *      nahi badalta. Malik ki apni script ka lafz kabhi nahi badalta.
 *   4. Ghalat clip kabhi nahi; line ko bharti ki line se kabhi nahi badalte. Jaanch band = ruk (Retry), awaaz ka paisa nahi.
 * MAX_ASK 8: malik muft mein roz itni hi AI clips bana sakta hai (Google Flow ~10 credits fi clip, fal.ai 2 videos roz).
 */
const { log, UserError } = require('./core');
const A = require('./actionfit');
const { sectionKey, NO_ITEM, spokenList } = require('./list');

const MAX_ASK = 8;
const SWAPS = 2; // itne janwar badalne ki koshish (har koshish 1–2 minute)
const MIN_ITEMS = 4;
const PER_BATCH = 2;
const MORE = { cap: 4, again: true };
const NUM_HEAD = /^\s*((?:number|no\.?|step)\s+[\w-]+\s*[:,.\u2014-])\s*/i;
const ASCII = /[^\x20-\x7e\u2018\u2019\u201c\u201d\u2014\u2013]/;
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const textOf = (l) => l.text_roman || l.text_ur || '';
const words = (s) => (String(s || '').match(/[A-Za-z0-9']+/g) || []).length;
const nameOf = (t) => short(String(t || '').replace(NUM_HEAD, ''), 60).replace(/[.!?]+$/, '');
/** Janwar ka asal lafz: "peacock mantis shrimp" → "shrimp" */
const nounOf = (name) => (String(name || '').toLowerCase().match(/[a-z]{3,}/g) || []).pop()?.replace(/(?:es|s)$/, '') || '';
const says = (text, name) => Boolean(nounOf(name)) && new RegExp(`\\b${nounOf(name)}`, 'i').test(String(text || ''));

/** Video ke hisse: frame = pehla minute + aakhir; items = har cheez ki lines (cta apni pichhli cheez ke saath) */
function partsOf(s) {
  const frame = [];
  const items = [];
  for (const l of s.lines) {
    const k = sectionKey(l.section);
    if (k === 'cta' && items.length) items[items.length - 1].lines.push(l);
    else if (NO_ITEM.has(k)) frame.push(l);
    else {
      const g = items.find((x) => x.k === k);
      if (g) g.lines.push(l);
      else items.push({ k, lines: [l] });
    }
  }
  const label = (g) => short((s.chapters || []).find((c) => g.lines.some((l) => l.id === c.line))?.label, 60).replace(/^\d+[.)]\s*/, '');
  for (const g of items) g.name = label(g) || nameOf(textOf(g.lines[0]));
  return { frame, items };
}

/** Ek janwar ki itni lines → itni clips dhoondo (aankh ~40% pass karti hai, ek clip 2–3 lines) */
const findFor = (rows) => (a) => {
  const n = rows.filter((r) => r.animal === a.name).length;
  const max = Math.min(48, Math.max(18, Math.round(n * 1.6)));
  return { perTerm: Math.max(6, Math.ceil(max / 4)), max, terms: 6, wide: true, lean: true };
};

/** Naye janwar fehrist mein: wahi naam / us ka doosra naam = wahi janwar. Wapas: AI ka naam → fehrist ka naam */
function join(list, animals) {
  const low = (x) => String(x).toLowerCase();
  const to = new Map();
  for (const a of animals) {
    const names = [a.name, ...a.aliases].map(low);
    const old = list.find((x) => low(x.name) === low(a.name) || x.aliases.some((y) => low(y) === low(a.name)) || names.includes(low(x.name)));
    if (!old) list.push(a);
    to.set(a.name, (old || a).name);
  }
  return to;
}

/**
 * Hook wohi manzar pehle dikhata hai jo baad mein janwar ke hisse mein aata hai ("octopus opening a jar"). AI ke sawal hisson
 * mein hain, is liye woh khud nahi jorta: yahan aik janwar ke milte julte kaam (60% lafz) aik manzar. Warna malik se wohi clip do dafa maangi jati.
 */
function link(rows) {
  const { stem } = require('./shortseo');
  const FILL = new Set(['the', 'and', 'its', 'with', 'from', 'into', 'out', 'for', 'one', 'while']);
  const set = (r) => {
    const name = new Set((r.animal.toLowerCase().match(/[a-z]{3,}/g) || []).map(stem));
    return new Set((r.shows.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !FILL.has(w)).map(stem).filter((w) => !name.has(w)));
  };
  const seen = [];
  for (const r of rows.filter((x) => x.must && !x.same)) {
    const mine = set(r);
    const old = seen.find((x) => x.r.animal === r.animal && mine.size && [...mine].filter((w) => x.w.has(w)).length / new Set([...mine, ...x.w]).size >= 0.6);
    if (old) {
      for (const y of rows) if (y.same === r.id) y.same = old.r.id;
      r.same = old.r.id;
    } else seen.push({ r, w: mine });
  }
}

/** Hissa hatane ke baad: rows aur good nayi ids par (steps/script.js withoutLines tarteeb nahi badalta: L1, L2 …) */
function remap(st, keptIds) {
  const to = new Map(keptIds.map((id, i) => [id, `L${i + 1}`]));
  st.rows = new Map([...st.rows].filter(([id]) => to.has(id)).map(([id, r]) => [to.get(id), { ...r, id: to.get(id), same: to.get(r.same) || '' }]));
  st.good = new Map([...st.good].filter(([id]) => to.has(id)).map(([id, x]) => [to.get(id), x]));
}

/**
 * o: { llm, reuse, usedBy, io, db, safety, system } (strictFit jaisa). Wapas: script + clipfit; null = koi janwar nahi (purana
 * raasta); clip kam = throw (e.clips: lib/needclips.js).
 */
async function longFit(video, script, o = {}) {
  const llm = o.llm || require('./llm').llmJson;
  const ask = A.asker(llm);
  const own = Boolean(video?.own_script?.text);
  let s = { ...script, lines: script.lines.map((l) => ({ ...l, visual: { ...(l.visual || {}) } })) };
  const st = { rows: new Map(), animals: [], clips: [], good: new Map(), bad: new Set() };
  const title = () => s.title_working || video?.idea?.title_en || '';

  /** In lines par kya dikhna chahiye */
  const need = async (lines, what, max) => {
    const items = partsOf(s).items.map((x) => x.name);
    const got = await ask('actneeds', A.needsPrompt({ title: title(), lines, part: { what, items, max } }), (d) => A.readNeeds(d, lines, { max, act: false }));
    if (!got.animals.length) return [];
    const to = join(st.animals, got.animals);
    return got.rows.map((r) => ({ ...r, animal: to.get(r.animal) || r.animal }));
  };
  /** In rows ke janwaron ki clips, aur kaam wali lines ki tasdeeq */
  const look = async (rows) => {
    const shots = A.shotsOf(rows);
    const have = new Set(st.clips.map((c) => c.animal));
    const fresh = st.animals.filter((a) => !have.has(a.name) && rows.some((r) => r.animal === a.name));
    st.clips = await A.clipsOf(video, fresh, shots, { ...o, find: findFor(rows) }, st.clips);
    const got = await A.matchOf(shots, st.clips, o, ask);
    for (const [id, x] of got.good) st.good.set(id, x);
    for (const n of got.bad) st.bad.add(n);
    for (const n of [...st.good.values()].flat()) st.bad.delete(n);
  };
  const plan = () => {
    const rows = s.lines.map((l) => st.rows.get(l.id));
    const pins = A.assign(s.lines, rows, st.clips, st.good, st.bad, MORE);
    return { rows, pins, groups: A.groupsOf(s.lines, rows, pins) };
  };

  let p;
  const hacks = [];
  try {
    const { frame, items } = partsOf(s);
    const jobs = [];
    if (frame.length) jobs.push([frame, 'the opening of the video and its ending', 6]);
    for (let i = 0; i < items.length; i += PER_BATCH) {
      const some = items.slice(i, i + PER_BATCH);
      jobs.push([some.flatMap((g) => g.lines), `the part about ${some.map((g) => g.name).join(' and ')}`, 3]);
    }
    for (const [lines, what, max] of jobs) for (const r of await need(lines, what, max)) st.rows.set(r.id, r);
    if (!st.animals.length) {
      log('lambi video ki clips: is script mein koi janwar nahi — aam talash');
      return null;
    }
    // kisi hisse mein janwar nahi bataya (salaam, subscribe): saath wali line ka janwar, koi bhi clip
    s.lines.forEach((l, i) => {
      if (st.rows.has(l.id)) return;
      const near = [...s.lines.slice(0, i)].reverse().concat(s.lines.slice(i)).map((x) => st.rows.get(x.id)).find(Boolean);
      st.rows.set(l.id, { id: l.id, animal: near.animal, shows: '', must: false, scene: '', search: [near.animal], same: '' });
    });
    const all = s.lines.map((l) => st.rows.get(l.id));
    link(all);
    log(`lambi video ki clips: ${st.animals.map((a) => a.name).join(', ')}; kaam wali lines ${all.filter((r) => r.must).length}/${all.length}`);
    await look(all);
    p = plan();

    // zyada clips chahiyen: janwar badlo, warna hissa hatao
    const tried = new Set();
    let swaps = 0;
    while (!own && p.groups.length > MAX_ASK) {
      const now = partsOf(s);
      const frameText = now.frame.map(textOf).join(' ');
      const frameOn = new Set(now.frame.map((l) => st.rows.get(l.id).animal));
      const single = new Set(now.items.flatMap((g) => g.lines.map((l) => st.rows.get(l.id).animal))).size <= 2; // "6 Tiger Facts": cheezein janwar nahi, badalna / hatana nahi
      const open = now.items.map((g) => {
        const animals = [...new Set(g.lines.map((l) => st.rows.get(l.id).animal))];
        return { ...g, animals, n: p.groups.filter((x) => g.lines.some((l) => x.ids.includes(l.id))).length };
      }).filter((g) => g.n >= 2 && !g.animals.some((a) => frameOn.has(a) || says(frameText, a)));
      open.sort((a, b) => b.n - a.n);
      if (single || !open.length) break;
      const g = open.find((x) => !tried.has(x.name)) || open[0];
      if (swaps < SWAPS && !tried.has(g.name)) {
        swaps++;
        tried.add(g.name);
        const done = await swap(g, now);
        if (done) {
          hacks.push(done);
          tried.add(done.to);
          p = plan();
          continue;
        }
      }
      const listed = spokenList(s.lines).items.length;
      if (listed - 1 < MIN_ITEMS || !g.lines.some((l) => NUM_HEAD.test(textOf(l)))) break;
      drop(g);
      hacks.push({ section: g.k, from: g.name, to: '' });
      p = plan();
    }
  } catch (e) {
    if (e.user && e.clips) throw e;
    log(`lambi video ki clips: jaanch nahi chali (${short(e.message, 160)}) — awaaz se pehle ruk gaye`);
    throw A.DOWN(e.message, 'video');
  }

  /** Hissa hatao (number, chapters aur title ki ginti theek: steps/script.js) */
  function drop(g) {
    const Script = require('../steps/script');
    const gone = new Set(g.lines.map((l) => l.id));
    const kept = s.lines.filter((l) => !gone.has(l.id)).map((l) => l.id);
    log(`lambi video ki clips: "${g.name}" hata diya (${g.n} clips nahi milin)`);
    s = Script.renumber(Script.withoutLines({ ...s, chapters: (s.chapters || []).filter((c) => !gone.has(c.line)) }, (l) => gone.has(l.id)));
    remap(st, kept);
  }

  /** Is hisse ka janwar badlo. Wapas { section, from, to } ya null (purana wahi) */
  async function swap(g, now) {
    const Fit = require('./clipfit');
    const safety = require('./safety');
    const Scenes = require('./scenes');
    const n = g.lines.length;
    const oldText = g.lines.map(textOf).join(' ');
    const head = (NUM_HEAD.exec(textOf(g.lines[0])) || [])[1] || '';
    const rest = now.items.filter((x) => x.k !== g.k);
    const others = rest.map((x) => x.name);
    const spare = (Array.isArray(video?.research?.hacks) ? video.research.hacks : []).filter((h) => h?.name && !h.myth && !others.concat(g.name).some((x) => says(h.name, x) || says(x, h.name))).slice(0, 6);
    log(`lambi video ki clips: "${g.name}" ki ${g.n} clips nahi milin — is ki jagah doosra janwar dhoond rahe hain`);
    let data;
    try {
      ({ data } = await llm({ kind: 'clipfit-hack', system: 'You replace one item (one animal or one fact) in an English animal-facts video with a different item that is true and easy to film with free stock wildlife footage. Reply with JSON only.', prompt: Fit.hackPrompt({ title: title(), head, n, oldText, others, spare, last: null }), temperature: 0.5 }));
    } catch (e) {
      log(`lambi video ki clips: naya janwar nahi aaya (${short(e.message, 120)})`);
      return null;
    }
    const got = Array.isArray(data?.lines) ? data.lines : [];
    const texts = got.map((x) => short(x?.text, 400));
    if (head && texts[0] && !texts[0].toLowerCase().startsWith(head.toLowerCase())) texts[0] = `${head} ${texts[0].replace(NUM_HEAD, '')}`;
    const name = short(data?.name, 60) || nameOf(texts[0]);
    const all = texts.join(' ');
    const no = (why) => (log(`lambi video ki clips: naya janwar "${name}" nahi liya (${why})`), null);
    if (got.length !== n || texts.some((x) => !x)) return no(`${n} lines chahiye thin, ${got.filter((x) => x?.text).length} aayin`);
    if (texts.some((x) => ASCII.test(x))) return no('angrezi nahi');
    if (words(all) > Math.max(words(oldText) * 1.35, words(oldText) + 10)) return no('bohat lamba');
    if (says(oldText, data?.animal || name) || s.lines.some((l) => !g.lines.includes(l) && says(textOf(l), data?.animal || name))) return no('yeh janwar pehle se hai');
    const rule = safety.hardRule(`${name}. ${all}`);
    if (rule.length) return no(`safety ka qaida: ${rule.map((x) => x.why).join('; ')}`);
    const check = o.safety || ((h) => safety.checkHacks(h, { title: title(), category: video?.idea?.category, system: o.system || '', ask: llm }));
    const res = await Promise.resolve(check([{ id: 'H1', name, text: all }])).catch((e) => ({ keep: new Set(), dropped: [{ why: `jaanch nahi chali: ${short(e.message, 80)}` }] }));
    if (!res?.keep?.has('H1')) return no(`safety jaanch: ${short(res?.dropped?.[0]?.why || 'rad', 120)}`);

    // nayi lines ki clips pehle; purani se behtar na ho to sab wapas
    const ids = g.lines.map((l) => l.id);
    const was = { rows: ids.map((id) => st.rows.get(id)), good: ids.map((id) => st.good.get(id)), lines: s.lines };
    const fresh = g.lines.map((l, j) => {
      const { quiz, ...line } = l; // purane sawal ke options ab sach nahi
      return { ...line, text_roman: texts[j], text_ur: texts[j], visual: { type: 'scene', scene: Scenes.sanitize(got[j].scene) || '' }, clipfit: { from: short(textOf(l), 300), hack: name } };
    });
    s = { ...s, lines: s.lines.map((l) => fresh[ids.indexOf(l.id)] || l) };
    const rows = await need(fresh, `the part about ${name}`, 3);
    if (rows.length) {
      for (const r of rows) st.rows.set(r.id, r);
      for (const id of ids) st.good.delete(id);
      await look(rows);
    }
    const left = rows.length ? plan().groups.filter((x) => x.ids.some((id) => ids.includes(id))).length : n;
    if (left > 2 || left >= g.n) {
      s = { ...s, lines: was.lines };
      ids.forEach((id, k) => {
        st.rows.set(id, was.rows[k]);
        if (was.good[k]) st.good.set(id, was.good[k]);
        else st.good.delete(id);
      });
      return no(`is ki bhi ${left} clips nahi`);
    }
    const mine = new Set(ids);
    s = {
      ...s,
      chapters: (s.chapters || []).map((c) => (mine.has(c.line) ? { ...c, label: `${(/^\d+[.)]\s*/.exec(c.label || '') || [''])[0]}${short(name, 40)}` } : c)),
      shorts: (s.shorts || []).map((x) => (mine.has(x.from) ? { ...x, title_roman: short(name, 80), hook: short(texts[0].replace(NUM_HEAD, ''), 44) } : x)),
    };
    log(`lambi video ki clips: "${g.name}" → "${name}"`);
    return { section: g.k, from: g.name, to: name };
  }

  A.pinLines(s.lines, p.rows, p.pins);
  const missing = s.lines.filter((l) => !p.pins.has(l.id)).map((l) => l.id);
  const used = [...new Set(p.rows.map((r) => r.animal))];
  const out = {
    ...s,
    clipfit: { strict: true, checked: s.lines.length, ok: p.pins.size, rewritten: [], hacks, missing, action: { animal: used.length === 1 ? used[0] : '', animals: used, action: '', shown: A.shownOf(p.rows, p.pins), search: A.searchOf(p.rows) } },
    ...(hacks.length ? {
      words: s.lines.reduce((k, l) => k + words(textOf(l)), 0),
      chars: s.lines.reduce((k, l) => k + [...String(l.text_ur || '')].length, 0),
      est_minutes: Math.round((s.lines.reduce((k, l) => k + words(textOf(l)), 0) / require('../steps/script').WPM) * 10) / 10,
    } : {}),
  };
  if (!missing.length) return out;
  const n = p.groups.length;
  throw require('./needclips').fail(new UserError(`Is video ko ${n} clip${n > 1 ? 's' : ''} aap se chahiye: script jo kehti hai woh kisi muft clip mein nahi mila (${p.groups.map((g) => g.shows).join('; ').slice(0, 220)}). Baqi ${p.pins.size} lines ki clip mil gayi. Ghalat clip nahi lagayi. Robot AWAAZ banane se pehle ruk gaya: awaaz ka koi paisa nahi laga. Neeche "Clips needed" mein yeh clips dein (links aur AI ki likhai wahin hai), ya koi aur topic chunein (Retry = nayi script).`, 503), {
    step: 'script', script: out, ids: missing, have: p.pins.size, need: p.pins.size + n, animal: used.length === 1 ? used[0] : '', groups: p.groups,
  });
}

module.exports = { longFit, partsOf, join, link, remap, MAX_ASK, MIN_ITEMS, SWAPS };
