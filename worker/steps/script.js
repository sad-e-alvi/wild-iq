'use strict';
/**
 * Step 3 — the English script, in steps:
 *   1) plan: what the title really promises (changed if the research cannot deliver it) + what every part says. A long
 *      video is a numbered list of hacks (lib/list.js): every hack's part starts with "NUMBER n: name".
 *   2) safety (lib/safety.js): every planned hack goes through the code rules and a SECOND AI pass; unsafe, untrue or
 *      doubtful hacks are dropped BEFORE writing (the list is renumbered and the title's count lowered), a missing
 *      safety tip is added to the hack's beats. Fewer than 3 safe hacks = the script stops (dobara chalayein).
 *   3) writing: 2–4 parts per question, in order, with the last lines of the narration so far.
 *   4) after writing: the code rules again on every written line; a hack whose lines break a rule is dropped whole and
 *      the list renumbered; a first-aid / emergency video gets the "call your local emergency number" line.
 * If plan or writing fail, the old one-question way (writeOneShot).
 * Every drop is stored in script.safety.dropped and shown on the review card.
 *
 * Length (owner, 2026-12-29: long videos got 1 / 24 / 36 views, people left after about 2 of 7-8 minutes): 6 minutes,
 * 5 or 6 items, the first item within ~20 seconds. settings.video.length_min; 8+ only when the owner chooses it (mid-roll
 * ads need a monetised channel). Never padding: under the floor (floorFor) the thinnest parts are asked ONCE again with
 * more real material (prompts.moreMaterial), then whatever came.
 *
 * Numbered list: the writer turns the plan's "NUMBER n" beat into the spoken announcement ("Number one: …"). This step
 * checks BEFORE the voice that every announcement is in its place, with its number, on its own short line
 * (listFault, then spokenList on the whole script). Wrong = the same question once again; still wrong = the numbers
 * are taken out of the whole script (dropList + unnumber): a half-counted script never reaches the voice.
 * Field names (Contract 1): text_ur = what the voice reads, text_roman = captions; on this channel both are the same
 * English sentence.
 */
const { llmJson } = require('../lib/llm');
const prompts = require('../lib/prompts');
const { words, log } = require('../lib/core');
const { announced, isAnnouncement, spokenList, listParts, numBeat, mayList, titleCounts, sectionKey, NO_ITEM, ITEM_MIN, ITEM_MAX } = require('../lib/list');
const safety = require('../lib/safety');
const Seg = require('../lib/segments');
const US = require('../lib/units'); // miles, pounds (malik 2026-12-30)

const MOODS = new Set(prompts.MOODS);
const TYPES = new Set(['scene']); // CLAUDE.md Contract 1 (this channel: every line shows an action scene)
const WPM = 150; // English narration ~150 words a minute
const MIN_MINUTES = 5; // never a shorter long video
const LONG_MINUTES = 8; // the owner chose a long one (mid-roll ads): never under this, and a rich topic may take RICH_MINUTES
const DEF_MINUTES = 6;
const RICH_MINUTES = 10;
const BATCH_WORDS = 360; // words per question (more and the AI answer gets cut)
// A question's answer far longer than asked (voice costs per character): those parts once again, shorter. Never cut.
const LONG = 1.25;

const query = (q, def = '') => String(q || def).replace(/[^\w\s,'-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

const clip = (x, n) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, n);
const PLAIN_SCENE = 'Close-up of hands tidying a bright, clean kitchen counter';
/** On-screen card text: UPPERCASE ASCII, at most 22 characters ("STEP 1", "BEFORE", "MYTH BUSTED") */
const cardText = (x) => String(x || '').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 22);
/** ASCII only (on-screen hook text) */
const ascii = (t) => String(t || '').replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, ' ').trim();

/** A line's picture (Contract 1 visual): always an action scene on this channel */
function cleanVisual(v) {
  const x = v && typeof v === 'object' ? v : {};
  const scene = clip(x.scene || x.query, 400) || PLAIN_SCENE;
  return {
    type: 'scene',
    scene,
    place: '',
    holy: false,
    name: '',
    query: query(scene, PLAIN_SCENE),
    query2: query(x.query2),
    card: cardText(x.card),
  };
}

function cleanLine(l, i) {
  const text = String(l.text || l.text_roman || l.text_ur || '').replace(/\s+/g, ' ').trim();
  const step = Math.max(0, Math.min(9, Number(l.step) || 0));
  const visual = cleanVisual(l.visual);
  if (step && !visual.card) visual.card = `STEP ${step}`;
  return {
    id: `L${i + 1}`,
    section: String(l.section || 'body').slice(0, 20),
    text_ur: text,
    text_roman: text,
    mood: MOODS.has(String(l.mood).toLowerCase()) ? String(l.mood).toLowerCase() : 'calm',
    ...(step ? { step } : {}),
    visual,
    ...(Seg.cleanQuiz(l.quiz) ? { quiz: Seg.cleanQuiz(l.quiz) } : {}),
  };
}
const usable = (l) => l && (l.text || l.text_ur || l.text_roman);
/** A raw AI line with both text fields filled from "text" (the list checks read text_ur / text_roman) */
const rawText = (l) => {
  const t = String(l.text || l.text_roman || l.text_ur || '').replace(/\s+/g, ' ').trim();
  return { ...l, text_ur: t, text_roman: t };
};
const countWords = (lines) => lines.reduce((n, l) => n + words(l.text_ur || l.text_roman), 0);
/**
 * Lambe jawab ki jagah chhota mangwaya hua jawab kab liya jaye (script ki lambai ki had, LONG): kam se kam 80% lafz,
 * pehle se kam, aakhri line usi hisse ki (kahani ka aakhir: climax ka khulasa, outro ka alvida), aur pehle jawab ka har
 * hissa apni kam se kam aadhi lines rakhe — subscribe wali line, climax ka khulasa ya outro gum na hon (har hissa
 * mojood bhi isi se). Money review 2026-12-15, finding 4.
 */
function shorterOk(had, got, target) {
  const n = countWords(got);
  if (!had.length || !got.length || n < target * 0.8 || n >= countWords(had)) return false;
  const key = (l) => String(l.section || 'body').slice(0, 20);
  if (key(had[had.length - 1]) !== key(got[got.length - 1])) return false;
  const count = (ls) => ls.reduce((m, l) => m.set(key(l), (m.get(key(l)) || 0) + 1), new Map());
  const now = count(got);
  return [...count(had)].every(([s, k]) => 2 * (now.get(s) || 0) >= k);
}

/** Shorts ko ek doosre par chadhne na do, aur shortsCount tak */
function noOverlap(shorts, lines, shortsCount) {
  const idx = (id) => lines.findIndex((x) => x.id === id);
  const used = new Set();
  return shorts.filter((s) => s.from && s.to && idx(s.from) >= 0 && idx(s.to) >= idx(s.from)).filter((s) => {
    const range = lines.slice(idx(s.from), idx(s.to) + 1).map((l) => l.id);
    if (range.some((id) => used.has(id))) return false;
    range.forEach((id) => used.add(id));
    return true;
  }).slice(0, shortsCount);
}

/** Purana tareeqa (aik sawal): plan/likhai na chale to. */
/** The products / gadgets a video uses (for the shop links): short names, no duplicates */
const cleanProducts = (x) => [...new Set((Array.isArray(x) ? x : []).map((p) => String(p || '').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, 12);

function cleanScript(d, shortsCount) {
  const lines = (d.lines || []).filter(usable).map(cleanLine);
  const idMap = new Map((d.lines || []).filter(usable).map((l, i) => [String(l?.id || `L${i + 1}`), `L${i + 1}`]));
  const fix = (id) => idMap.get(String(id)) || (lines.some((x) => x.id === id) ? id : null);
  const chapters = (d.chapters || []).map((c) => ({ line: fix(c.line), label: String(c.label || '').slice(0, 40) })).filter((c) => c.line && c.label);
  const shorts = noOverlap((d.shorts || []).map((s) => ({ title_roman: String(s.title_roman || '').slice(0, 80), hook: String(s.hook || s.title_roman || '').slice(0, 44), from: fix(s.from), to: fix(s.to) })), lines, shortsCount);
  return { title_working: String(d.title_working || '').slice(0, 120), promise: '', lines, chapters, shorts, products: cleanProducts(d.products), comment_question: String(d.comment_question || '').slice(0, 300) };
}

async function writeOneShot(video, settings, { targetMinutes, shortsCount, wordsTarget, rich = false }) {
  const ask = async (extra = '') => {
    const r = await llmJson({ kind: 'script', quality: true, system: prompts.system(settings.channel), prompt: prompts.script({ idea: video.idea, research: video.research, channel: settings.channel, targetMinutes, shortsCount, rich }) + extra, temperature: 0.8 });
    return { ...r, data: US.deep(r.data) };
  };
  let s = cleanScript((await ask()).data, shortsCount);
  // Lambai ki had yahan bhi (LONG; money review 2026-12-15, finding 4: is raste par koi had nahi thi aur lambi script
  // poori awaaz mein jati). Zyada se zyada do sawal: chhota jawab ho to ek dafa dobara (lamba jawab tabhi jab had ke
  // andar ho — teesra sawal nahi), lamba ho to ek dafa chhota (shorterOk), warna pehla jawab.
  const ceiling = wordsTarget * LONG;
  if (countWords(s.lines) < wordsTarget * 0.6) {
    log(`script: sirf ${countWords(s.lines)} lafz (${wordsTarget} chahiye) — poori script dobara mangwa rahe hain`);
    const again = cleanScript((await ask(`\n\nIMPORTANT: the previous attempt had only ${countWords(s.lines)} English words. That is far too short. Write the FULL script: at least ${Math.round(wordsTarget * 0.9)} English words in at least ${Math.round(wordsTarget / 16)} lines. Give every body section 6-10 lines with concrete details from the research.`)).data, shortsCount);
    const n = countWords(again.lines);
    if (n > countWords(s.lines) && n <= ceiling) s = again;
    else if (n > ceiling) log(`script: dobara mangwayi script ${n} lafz ki (had ${Math.round(ceiling)}) — pehli rakhi`);
  } else if (countWords(s.lines) > ceiling) {
    const had = countWords(s.lines);
    const again = await ask(`\n\nIMPORTANT: the previous attempt had ${had} English words, far more than the ${wordsTarget} asked for. Write the same script again in about ${wordsTarget} English words, at most ${Math.round(wordsTarget * 1.1)}: keep every section and the ending, give each point one line, and use shorter sentences.`)
      .then((x) => cleanScript(x.data, shortsCount))
      .catch((e) => (log(`script: chhoti script nahi bani (${e.message}) — pehli`), null));
    const ok = again && shorterOk(s.lines, again.lines, wordsTarget);
    log(`script: ${had} lafz (${wordsTarget} chahiye) — chhoti mangwayi: ${again ? `${countWords(again.lines)} lafz` : 'jawab nahi'}${ok ? ', yahi li' : ', pehli rakhi'}`);
    if (ok) s = again;
  }
  // Fehrist ka qaida is sawal mein gaya tha (prompts.script: mayList). Zara sa bhi shak ho to ginti hata do (qubool
  // hue elaanon se "Number …", cheez ka naam rahe; screen par koi card nahi), aadhi gini hui script kabhi nahi:
  //   - script ne ginne ki koshish ki (sikhayi hui shakal ka "Number aik: …" kam se kam EK elaan) lekin poori theek
  //     ginti nahi — akela "Number aik" bhi (awaaz "number do" kabhi na kehti), ya koi elaan sirf roman (captions)
  //     mein ho, Urdu (awaaz) mein nahi (list.js spokenList);
  //   - koi cheez sikhayi hui shakal mein apne hisse ki pehli line par nahi (isAnnouncement);
  //   - title ki ginti cheezon se takrati hai, ya koi aur hissa bhi hai (titleClash). Title sirf KAM hota hai:
  //     "Duniya ke 10 …" ki 7 cheezein → "Duniya ke 7 …" (English title bhi, taake SEO purani ginti na dekhe).
  // Aam jumle jo "Number" se shuru hote hain ("Number plate se police ko suraagh mila.", "Number ek dushman America
  // tha.": number ke baad nishan nahi) ginne ki koshish nahi: unhein kabhi nahi chhera jata.
  if (mayList(video.idea)) {
    const sp = spokenList(s.lines);
    let why = sp.items.length ? '' : sp.clean >= 1 ? sp.why : '';
    if (sp.items.length) {
      const lineOf = (id) => s.lines.find((l) => l.id === id);
      const firsts = firstLines(s.lines);
      const odd = sp.items.find((x) => !isAnnouncement(lineOf(x.line), firsts.has(x.line), x.n));
      const itemSec = new Set(sp.items.map((x) => sectionKey(lineOf(x.line).section)));
      const extra = s.lines.map((l) => sectionKey(l.section)).find((k) => !NO_ITEM.has(k) && !itemSec.has(k));
      const fit = titleClash([s.title_working, video.idea?.title_en], sp.items.length, extra);
      why = odd ? `${odd.line} ka elaan sikhayi hui shakal mein apne hisse ki pehli line nahi ("Number <lafz>: <naam>")` : fit.why;
      if (!why && fit.fits.some((f) => f.state === 'changed')) {
        log(`script: title ki ginti cheezon ki ginti (${sp.items.length}) ke barabar ki gayi: "${s.title_working} | ${video.idea?.title_en || ''}" → "${fit.fits[0].title} | ${fit.fits[1].title}"`);
        s = { ...s, title_working: fit.fits[0].title, title_en: fit.fits[1].title, title_changed: true };
      }
    }
    if (why) {
      log(`script: KHABARDAR — fehrist ki ginti theek nahi likhi gayi (${why}). Yeh video ginti ke baghair banegi: elaanon se "Number …" hata diya jayega (cheez ka naam rahega), screen par number card nahi aayenge`);
      // qubool hua elaan = har hisse ki pehli line, sikhayi hui shakal mein (koi aur line nahi chheri jati)
      const firsts = firstLines(s.lines);
      const u = unnumber(s, new Set(s.lines.filter((l) => isAnnouncement(l, firsts.has(l.id))).map((l) => l.id)));
      log(unnumberNote(u));
      s = u.script;
    }
  }
  return s;
}

/** Har hisse ki pehli line ki id (hisse ka naam sectionKey se: "Body 1" = "body1") */
function firstLines(lines) {
  const seen = new Set();
  const out = new Set();
  for (const l of lines) {
    const k = sectionKey(l.section);
    if (!seen.has(k)) out.add(l.id);
    seen.add(k);
  }
  return out;
}

/* ------------------------------------------------------------ fehrist ("5 khaufnak jagahein"; qaide lib/list.js) */

// heading ke shuru mein fehrist ka number: "1. Nile River", "3) …", "2 - …", "#3 …", "No. 4: …", "Number 2 - …".
// "3.5 km lambi surang", "7-Up factory", "3 saal baad" nahi: akele number ke baad nishan aur phir khaali jagah chahiye.
const HEAD_NUM = /^\s*(?:(?:#|no\.?|number)\s*(\d{1,2})(?:\s*[.):\-–—])?|(\d{1,2})\s*[.):\-–—])(?=\s|$)\s*/i;
/** Heading se fehrist ka number hatao, sirf tab jab woh number n hi ho (heading ka apna hindsa kabhi na kate) */
function bareHeading(heading, n) {
  const m = HEAD_NUM.exec(heading);
  return (m && Number(m[1] || m[2]) === n && heading.slice(m[0].length).trim()) || heading;
}

const NUMBER_ROMAN = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']; // English: the announcement words
const NUMBER_ENGLISH = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** naya lafz purane lafz jaise bare / chhote huroof mein */
const sameCase = (old, word) => (old === old.toUpperCase() ? word.toUpperCase() : /^[A-Z]/.test(old) ? word[0].toUpperCase() + word.slice(1) : word);

/**
 * Title ki ginti cheezon ki ginti (N) ke barabar karo: title aur screen ka "x/N" ek hi baat kahein.
 * Sirf wahan jahan ginti saaf ho (list.js titleCounts ka "sure": title ka pehla lafz, ya top / ki / ke / the … ke
 * foran baad, aur aage naap ka lafz nahi), aisi ek hi jagah ho, aur ginti KAM karni ho: "7 Ajeeb Qanoon" ki 5 cheezein
 * → "5 Ajeeb Qanoon"; "Paanch Khaufnak Jagahein" ki 4 → "Chaar Khaufnak Jagahein". Barhaya kabhi nahi jata: plan mein
 * title se zyada "cheezein" hon to aksar aam kahani ke hisson ko number mil gaye hain ("3 dost …" ko "5 dost" na banao).
 * "Apollo 13 ke paanch raaz" ka 13, "Raat 3 baje", "20 saal baad", "F-16", "COVID-19" kabhi nahi badalte.
 * Wapas { title, state, was }: same (pehle se N: ginti ki jagah par, ya — jab ginti ki jagah par koi number nahi —
 * kahin bhi, "Duniya ki sab se khaufnak 5 jagahein") | changed | none (title kuch nahi ginta) | unsure (title mein
 * ginti jaisa number "was" hai jo N nahi aur badla nahi ja saka: shak).
 * Yahan Roman aur English dono ke ginti ke lafz dekhe jate hain (zyada dekhna = zyada shak = fehrist kam).
 */
function fitTitle(title, N) {
  const t = String(title || '');
  const all = titleCounts(t);
  const sure = all.filter((c) => c.sure);
  if (sure.some((c) => c.value === N) || (!sure.length && all.some((c) => c.value === N))) return { title: t, state: 'same' };
  if (sure.length === 1 && sure[0].value > N) {
    const c = sure[0];
    const word = /^\d/.test(c.text) ? String(N) : sameCase(c.text, (NUMBER_ENGLISH.includes(c.text.toLowerCase()) ? NUMBER_ENGLISH : NUMBER_ROMAN)[N]);
    return { title: t.slice(0, c.at) + word + t.slice(c.at + c.text.length), state: 'changed', was: c.value };
  }
  return all.length ? { title: t, state: 'unsure', was: (sure[0] || all[0]).value } : { title: t, state: 'none' };
}

/**
 * Fehrist ki N cheezein, title ki ginti aur baqi hisse: { fits, why }. fits = har title ka fitTitle (Roman, English);
 * why = '' jab fehrist reh sakti hai, warna wajah — tab fehrist NAHI banti (zara sa takrao = koi ginti nahi, aadhi
 * gini hui video kabhi nahi):
 *   - kisi title mein ginti jaisa number hai jo N nahi aur N tak kam nahi ho sakta (fitTitle "unsure"): N se kam
 *     ("Pakistan Ki 5 …" aur 6 cheezein — title kabhi barhaya nahi jata, aur zyada "cheezein" aksar aam kahani ke
 *     numbered hisse hain), do alag ginti, ya ginti ki jagah se bahar ka number ("Pakistan's 7 Most …" aur 5 cheezein:
 *     kam nahi kiya ja sakta, to Roman "5" aur English "7" kehte);
 *   - koi aur hissa (hook / taaruf / subscribe / ikhtitam ke ilawa) bhi hai jis mein kisi cheez ka "NUMBER" / elaan
 *     nahi (extra): woh aksar ek aur cheez bina number ke sunata hai ("5 …" ki paanchvin jagah climax mein) — title
 *     "4" kehta, ya kone ka "4/4" us cheez par bhi rehta. Fehrist = hook + taaruf + har cheez ka hissa + ikhtitam.
 * Title jo kuch nahi ginta fehrist se nahi takrata (top10 andaz: "Woh mulk jahan muskurana mana hai").
 */
function titleClash(titles, N, extra) {
  const fits = titles.map((t) => fitTitle(t, N));
  if (extra) return { fits, why: `hissa "${extra}" bhi kuch batata hai aur us mein kisi cheez ka "NUMBER" / elaan nahi` };
  const odd = fits.find((f) => f.state === 'unsure');
  if (odd) return { fits, why: `title "${odd.title}" ${odd.was} ginta hai aur cheezein ${N} hain` };
  return { fits, why: '' };
}

/**
 * Plan ki fehrist seedhi karo (plan ke andar hi badalta hai; wapas cheezon ki ginti, 0 = fehrist nahi).
 * Fehrist = 3 se 10 hisse jin ka pehla beat "NUMBER n: naam" hai (hook / taaruf / ikhtitam ke ilawa). Un ke number
 * hisson ki tarteeb mein 1..N kar diye jate hain — AI ulti ginti de ya koi number chhor de to bhi awaaz 1, 2, 3 bolegi —
 * heading "k. naam" ho jati hai, har hisse ka apna section, aur title ki ginti N (fitTitle).
 * "NUMBER" wala beat sirf cheez ke hisse ka PEHLA beat reh sakta hai: fehrist ke hook / taaruf / ikhtitam se aisa har
 * beat hat jata hai (hook cheezon ki jhalak "NUMBER 1 / 2 / 3" likh de to pehli line "Number do: …" na ban jaye), aur
 * baqi har jagah us ki jagah cheez ka naam likha jata hai. Fehrist na bane (3 se kam ya 10 se zyada cheezein, ya
 * title ki ginti se takrao: titleClash) to bhi yahi: har "NUMBER" wale beat ki jagah naam — plan aam video ka plan ban
 * jata hai, title wohi rehta hai aur cheez ka naam nahi khota.
 */
function tidyList(plan) {
  const all = listParts(plan);
  const items = all.filter((x) => !NO_ITEM.has(plan.parts[x.i].section));
  const N = items.length;
  // title ki ginti pehle (sirf title aur N par munhasir): takrao ho to fehrist hi nahi
  const extra = plan.parts.find((part, i) => !NO_ITEM.has(part.section) && !items.some((x) => x.i === i));
  const fit = N >= ITEM_MIN && N <= ITEM_MAX ? titleClash([plan.title_roman, plan.title_en], N, extra?.section) : null;
  const isList = Boolean(fit) && !fit.why;
  const own = new Map(all.map((x) => [x.i, x.n])); // hisse ka apna "NUMBER" (AI ka diya hua)
  const itemAt = new Set(isList ? items.map((x) => x.i) : []);
  plan.parts.forEach((part, i) => {
    const isItem = itemAt.has(i);
    part.beats = part.beats
      .map((b, j) => {
        const nb = isItem && j === 0 ? null : numBeat(b);
        if (!nb) return b;
        return isList && NO_ITEM.has(part.section) ? '' : nb.name;
      })
      .filter(Boolean);
    if (isItem) return;
    if (own.has(i)) part.heading = bareHeading(part.heading, own.get(i));
    part.beats = part.beats.slice(0, 8); // cheez ka hissa 12 beat tak (3-4 cheezon wali fehrist gehri hoti hai), baqi 8
  });
  if (!isList) {
    if (fit) log(`script plan: KHABARDAR — "NUMBER" wale ${N} hisse mile lekin ${fit.why} — aam video ki tarah likhi jayegi (cheezon ke naam rahenge, number nahi; title nahi badla)`);
    else if (all.length) log(`script plan: "NUMBER" wale ${all.length} hisse mile, fehrist ${ITEM_MIN} se ${ITEM_MAX} cheezon ki hoti hai — aam video ki tarah likhi jayegi`);
    return 0;
  }
  const used = new Set();
  for (const part of plan.parts) {
    // har hisse ka apna section: likhi hui lines isi naam se apne hisse ko pehchanti hain
    let s = part.section;
    for (let k = 2; used.has(s); k++) s = `${part.section.slice(0, 18)}${k}`;
    part.section = s;
    used.add(s);
  }
  if (items.some((x, k) => x.n !== k + 1)) log(`script plan: fehrist ke number 1 se ${items.length} tak kiye gaye (AI ne diye the: ${items.map((x) => x.n).join(', ')})`);
  items.forEach((x, k) => {
    const part = plan.parts[x.i];
    const bare = bareHeading(part.heading, x.n).trim();
    part.beats[0] = `NUMBER ${k + 1}: ${x.name || bare}`;
    part.heading = `${k + 1}. ${bare || x.name}`.slice(0, 40);
  });
  const before = `${plan.title_roman} | ${plan.title_en}`;
  const { fits } = fit;
  plan.title_roman = fits[0].title;
  plan.title_en = fits[1].title;
  if (fits.some((f) => f.state === 'changed')) {
    plan.title_changed = true;
    log(`script plan: title ki ginti cheezon ki ginti (${N}) ke barabar ki gayi: "${before}" → "${plan.title_roman} | ${plan.title_en}"`);
  }
  return N;
}

/**
 * Likhe hue hisse (ek sawal ka jawab) mein fehrist ki ghalti. Har cheez ke hisse ki pehli line us cheez ka elaan ho:
 * wohi number jo plan mein hai, apni alag chhoti line (lambe jumle ke andar nahi, taake zaroorat pare to sira kaata
 * ja sake), sikhayi hui shakal mein (number ke baad ":" / "،": "Number do: …"), aur Urdu likhai mein bhi ("نمبر دو، …":
 * awaaz text_ur parhti hai — elaan sirf roman / captions mein ho to card wahan aata jahan awaaz number nahi bolti).
 * Cheezon ke hisson ki koi aur line elaan jaisi na ho. Jo ghalti NAHI:
 *   - hook / taaruf / subscribe wali line / ikhtitam ki "Number …" line (wahan "Number paanch aap ke hosh ura dega"
 *     jhalak hai): woh hisse dekhe hi nahi jate;
 *   - cheez ke hisse ka aam jumla "Number ek dushman America tha." (number ke baad nishan nahi, aur number fehrist ke
 *     andar ka): elaan sab nishan wale hain, is liye yeh un mein nahi gina jata (list.js spokenList bhi yahi maanta hai).
 * mine = is sawal mein likhi jane wali cheezein (listParts ki shakal), total = fehrist ki kul cheezein. Theek ho to
 * null; warna { ur, en } — ur log ke liye, en dobara sawal mein AI ko batane ke liye.
 */
function listFault(got, mine, total) {
  const first = new Map();
  got.forEach((l, i) => {
    if (!first.has(sectionKey(l.section))) first.set(sectionKey(l.section), i);
  });
  const said = (l) => String(l.text_roman || l.text_ur || '').slice(0, 50);
  const ok = new Set();
  for (const x of mine) {
    const i = first.get(sectionKey(x.section));
    if (i === undefined) return { ur: `hissa "${x.section}" (number ${x.n}) likha hi nahi gaya`, en: `the part "${x.section}" (item ${x.n}, "${x.name}") is missing` };
    const a = announced(got[i]);
    // awaaz text_ur parhti hai: elaan Urdu mein bhi ho (sirf roman mein ho to card wahan aata jahan awaaz number nahi bolti)
    if (a && a.n === x.n && a.short && a.sep && a.cut.urdu >= 0) {
      ok.add(i);
      continue;
    }
    if (a && a.n === x.n && a.cut.urdu < 0) return { ur: `hissa "${x.section}" ka elaan sirf captions mein hai, awaaz wali likhai mein nahi`, en: `the part "${x.section}" must start with the announcement "Number ${NUMBER_ROMAN[x.n] || x.n}: ${x.name}."` };
    if (a && a.n === x.n && !a.short) return { ur: `hissa "${x.section}" ka elaan alag chhoti line nahi, lambe jumle ke andar hai ("${said(got[i])}")`, en: `the part "${x.section}" starts with its number inside a long sentence ("${said(got[i])}"); the announcement of item ${x.n} ("${x.name}") must be a line of its own, 3 to 9 words` };
    if (a && a.n === x.n) return { ur: `hissa "${x.section}" ke elaan mein number ke baad ":" / "،" nahi ("${said(got[i])}")`, en: `the part "${x.section}" starts with "${said(got[i])}"; write the announcement of item ${x.n} with a colon after the number word, like "Number ${NUMBER_ROMAN[x.n] || x.n}: ${x.name}."` };
    return { ur: `hissa "${x.section}" number ${x.n} ke elaan se shuru nahi hota ("${said(got[i])}")`, en: `the part "${x.section}" must start with the announcement of item ${x.n} ("${x.name}"), but its first line is "${said(got[i])}"` };
  }
  const stray = got.find((l, i) => {
    if (ok.has(i) || NO_ITEM.has(sectionKey(l.section))) return false;
    const a = announced(l);
    return Boolean(a) && !(!a.sep && a.n && a.n <= total);
  });
  if (!stray) return null;
  return { ur: `line "${said(stray)}" "Number …" se shuru hoti hai lekin kisi cheez ke hisse ki pehli line nahi`, en: `the line "${said(stray)}" starts with the word "Number" but is not the first line of an item's part` };
}

/**
 * Har cheez ka elaan code khud theek karta hai (malik 2026-12-24, a8d5: "pta ni chal rha abhi kis animal ki bat ho rhi"
 * — chhote model ne "Number four: The small mammal that …" lambe jumle mein likha, poori ginti hat gayi, kisi ne janwar
 * ka naam hi nahi liya):
 *   - elaan lambe jumle ke andar, ya hai hi nahi → "Number four: The Mouse." ki apni line, purana jumla sire ke baghair;
 *   - hisse ki pehli teen lines mein janwar ka naam nahi → elaan mein naam;
 *   - "Guess the Animal" ka sawal ho to elaan "Number four: Guess this animal.", aur jawab wali line naam se shuru.
 * Kisi aur number ka elaan ho to kuch nahi (listFault dekhega). mine: listParts. Wapas { got, shorts } (shorts ki ginti theek).
 */
function sayNames(got, shorts, mine, segment) {
  const lines = got.map((l) => ({ ...l }));
  let ranges = shorts.map((s) => ({ ...s }));
  const word = (s) => (String(s || '').split(/[:(,]/)[0].toLowerCase().match(/[a-z]{3,}/g) || []).pop()?.replace(/(?:es|s)$/, '') || '';
  const setText = (l, t) => Object.assign(l, { text: t, text_ur: t, text_roman: t });
  const done = [];
  for (const x of mine) {
    const at = lines.findIndex((l) => sectionKey(l.section) === sectionKey(x.section));
    const name = String(x.name || '').split(':')[0].replace(/[.!?\s]+$/, '').trim();
    if (at < 0 || !name || name.split(/\s+/).length > 6) continue;
    const inPart = (i) => lines[i] && sectionKey(lines[i].section) === sectionKey(x.section);
    let ask = -1;
    if (segment === 'animal') for (let i = at; inPart(i); i++) if (ask < 0 && Seg.cleanQuiz(lines[i].quiz) && inPart(i + 1) && !lines[i + 1].quiz) ask = i;
    const say = `Number ${NUMBER_ROMAN[x.n] || x.n}: ${ask >= 0 ? 'Guess this animal' : name}.`;
    if (ask >= 0) {
      const quiz = Seg.cleanQuiz(lines[ask].quiz);
      const right = quiz.options[quiz.answer].toLowerCase();
      if (!lines[ask + 1].text_roman.toLowerCase().includes(right)) setText(lines[ask + 1], `The ${right}! ${lines[ask + 1].text_roman}`);
    }
    const a = announced(lines[at]);
    if (a && a.n && a.n !== x.n) continue;
    const good = a && a.n === x.n && a.short && a.sep;
    if (good && ask > at) {
      // elaan mein hi jawab na khul jaye ("Number one: The Herring Gull." phir "Which bird is it?")
      const right = Seg.cleanQuiz(lines[ask].quiz);
      if (lines[at].text_roman.toLowerCase().includes(right.options[right.answer].toLowerCase()) || lines[at].text_roman.toLowerCase().includes(word(name))) setText(lines[at], say);
      continue;
    }
    const named = [0, 1, 2].some((k) => inPart(at + k) && lines[at + k].text_roman.toLowerCase().includes(word(name)));
    if (good) {
      if (ask < 0 && !named) {
        setText(lines[at], say);
        done.push(x.n);
      }
      continue;
    }
    // sira ("Number four:") purane jumle se hatao; kuch na bache to wahi line elaan ban jaye
    const rest = a && a.cut.roman >= 0 ? lines[at].text_roman.slice(a.cut.roman).trim() : lines[at].text_roman;
    if (words(rest) < 2 && at !== ask) setText(lines[at], say);
    else {
      setText(lines[at], rest[0].toUpperCase() + rest.slice(1));
      const { quiz: _q, step: _s, ...base } = lines[at];
      lines.splice(at, 0, setText({ ...base, mood: 'curious', visual: { ...(base.visual || {}), card: '' } }, say));
      ranges = ranges.map((s) => ({ ...s, from: Number(s.from) > at + 1 ? Number(s.from) + 1 : s.from, to: Number(s.to) >= at + 1 ? Number(s.to) + 1 : s.to }));
    }
    done.push(x.n);
  }
  if (done.length) log(`script: janwar ka naam / elaan code ne theek kiya — number ${done.join(', ')}`);
  return { got: lines, shorts: ranges };
}

/**
 * Dobara likhwaya hua jawab pehle jawab ki jagah tabhi le sakta hai jab us mein kuch KHOYA na ho: pehle jawab ka har
 * hissa (hook, taaruf, ikhtitam …) aur us ki subscribe wali line us mein bhi ho — sirf theek kiya hua hissa aaye to
 * video "Number aik: …" se shuru hoti — aur woh bohat chhota na ho. (Jo hissa pehle jawab mein bhi nahi tha us ki
 * wajah se dobara jawab radd nahi hota: us se kuch nahi khoya.)
 */
function whole(got, firstGot, b) {
  const have = new Set(got.map((l) => sectionKey(l.section)));
  return firstGot.every((l) => have.has(sectionKey(l.section))) && countWords(got) >= Math.min(countWords(firstGot), b.words * 0.6);
}

/**
 * Fehrist ka andaz chhorna para: script se ginti hatao, cheez ka naam nahi.
 *   - sira ("Number aik:", "Aur number do،") aur us ke baad ke nishan SIRF un lines se kat-te hain jo elaan qubool hui
 *     thin (accepted: line ids — cheez ke hisse ki pehli line, sikhayi hui shakal mein: list.js isAnnouncement):
 *     "Kot Diji ka qila." / "کوٹ ڈیجی کا قلعہ۔" rehta hai — warna us hisse mein cheez ka naam hi na aata. Aisi line
 *     sirf tab hatti hai jab kuch na bache (akela "Number aik:"), is liye ids, Shorts aur chapters nahi hilte;
 *   - koi aur "Number …" line — bina nishan ki chhoti line ("Number do par hai Mohenjo-daro.", "Number do yaad hai?"),
 *     lamba jumla, hisse ke beech ki line — jaisi hai waisi rehti hai (kaatne se "Par hai Mohenjo-daro." bachta): yeh
 *     "left" mein gini jati hai aur log mein KHABARDAR ke saath aati hai;
 *   - hook / taaruf / subscribe / ikhtitam ki line jo kisi number ka hawala deti hai ("Number paanch aap ke hosh ura
 *     dega") ginti ke baghair be-mani hai: us hisse mein aur lines hon to hat jati hai.
 * Wapas { script, cut, gone, left }.
 */
function unnumber(s, accepted = new Set()) {
  const size = new Map();
  for (const l of s.lines) size.set(sectionKey(l.section), (size.get(sectionKey(l.section)) || 0) + 1);
  const hasWord = (x) => /[\p{L}\p{N}]/u.test(String(x || ''));
  const gone = new Set();
  let cut = 0;
  const lines = s.lines.map((l) => {
    const a = announced(l);
    if (!a) return l;
    const key = sectionKey(l.section);
    if (NO_ITEM.has(key)) {
      if (a.n && size.get(key) > 1) {
        gone.add(l.id);
        size.set(key, size.get(key) - 1);
      }
      return l;
    }
    // sira sirf qubool hue elaan se (teesra jaiza F6): baqi har line jaisi hai waisi (left, KHABARDAR)
    if (!accepted.has(l.id)) return l;
    const rest = a.cut.roman >= 0 ? String(l.text_roman).slice(a.cut.roman).trim() : l.text_roman;
    const ro = a.cut.roman >= 0 && rest ? rest[0].toUpperCase() + rest.slice(1) : rest;
    const ur0 = a.cut.urdu >= 0 ? String(l.text_ur).slice(a.cut.urdu).trim() : l.text_ur;
    // English voice text: the same capital letter as the caption
    const ur = a.cut.urdu >= 0 && ur0 && !/[\u0600-\u06FF]/.test(ur0) ? ur0[0].toUpperCase() + ur0.slice(1) : ur0;
    cut++;
    // sire ke baad kuch na bache (akela "Number aik:") to line hi hata do; faisla us likhai se jo awaaz parhti hai (Urdu)
    if (!hasWord(a.cut.urdu >= 0 ? ur : ro)) {
      gone.add(l.id);
      return l;
    }
    return { ...l, text_roman: ro, text_ur: ur };
  });
  // chapters (description mein jate hain) se bhi fehrist ka number: "3. Hiran Minar" → "Hiran Minar"
  const chapters = s.chapters ? { chapters: s.chapters.map((c) => ({ ...c, label: (HEAD_NUM.exec(c.label) && c.label.slice(HEAD_NUM.exec(c.label)[0].length).trim()) || c.label })) } : {};
  const script = gone.size ? withoutLines({ ...s, ...chapters, lines }, (l) => gone.has(l.id)) : { ...s, ...chapters, lines };
  return { script, cut, gone: gone.size, left: script.lines.filter((l) => announced(l)).map((l) => l.id) };
}
const unnumberNote = (u) => `script: fehrist ke ${u.cut} elaanon se "Number …" hata diya gaya (cheez ka naam rehne diya)${u.gone ? `, ${u.gone} line hata di gayi` : ''}${u.left.length ? `; KHABARDAR — ${u.left.join(', ')} mein ab bhi "Number …" hai (qubool hua elaan nahi tha: lamba jumla, bina nishan ka chhota jumla, hisse ke beech ki line, ya apne hisse ki akeli line), use chherna mehfooz nahi tha` : ''}`;

/**
 * Script se kuch lines hatao: ids dobara L1, L2 … aur Shorts / chapters ki hadein nayi ids par. Hatayi gayi line se
 * shuru hone wala Short agli bachi hui line se shuru hota hai, us par khatam hone wala pichhli par.
 */
function withoutLines(s, isGone) {
  const fwd = new Map(); // purani id → us line (hati ho to us ke baad wali pehli bachi hui line) ki nayi id
  const back = new Map(); // purani id → us line (hati ho to us se pehle wali aakhri bachi hui line) ki nayi id
  const lines = [];
  const waiting = [];
  for (const l of s.lines) {
    if (isGone(l)) {
      waiting.push(l.id);
      if (lines.length) back.set(l.id, lines[lines.length - 1].id);
      continue;
    }
    const id = `L${lines.length + 1}`;
    for (const old of waiting.splice(0)) fwd.set(old, id);
    fwd.set(l.id, id);
    back.set(l.id, id);
    lines.push({ ...l, id });
  }
  const at = (id) => Number(String(id).slice(1));
  const shorts = (s.shorts || []).map((x) => ({ ...x, from: fwd.get(x.from), to: back.get(x.to) })).filter((x) => x.from && x.to && at(x.to) >= at(x.from));
  const chapters = [];
  for (const c of s.chapters || []) {
    const line = fwd.get(c.line);
    if (line && !chapters.some((x) => x.line === line)) chapters.push({ ...c, line });
  }
  return { ...s, lines, shorts, chapters };
}

/* ------------------------------------------------------------ plan + likhai */

function cleanPlan(d, idea) {
  const parts = (Array.isArray(d.parts) ? d.parts : [])
    .filter((p) => p && (p.section || p.heading))
    .map((p, i) => ({
      section: String(p.section || `body${i}`).toLowerCase().replace(/[^\w]/g, '').slice(0, 20) || `body${i}`,
      heading: String(p.heading || p.section || '').slice(0, 40),
      beats: (Array.isArray(p.beats) ? p.beats : []).map((b) => String(b).slice(0, 300)).filter(Boolean).slice(0, 12), // tidyList aam hisson ko 8 par kaat deta hai
      turn: String(p.turn || '').slice(0, 300),
    }));
  const plan = {
    title_roman: String(d.title_en || d.title_roman || idea.title_en || idea.title_roman || '').slice(0, 80), // English: both fields hold the same title
    title_en: String(d.title_en || d.title_roman || idea.title_en || '').slice(0, 100),
    products: cleanProducts(d.products),
    title_changed: Boolean(d.title_changed),
    promise: String(d.promise || idea.angle || '').slice(0, 400),
    parts,
    comment_question: String(d.comment_question || '').slice(0, 300),
  };
  // Fehrist ka qaida sirf un videos ke plan ke sawal mein jata hai jin ka title kuch ginta ho sakta hai ya category
  // fehrist ke andaz ki hai (list.js mayList). Baqi videos mein fehrist ka koi hissa chalta hi nahi: plan jaisa pehle banta tha.
  if (mayList(idea)) tidyList(plan); // "NUMBER" wale beat 1..N (sirf cheezon ke hisson ke pehle beat), ya (fehrist na bane to) un ki jagah naam
  else for (const part of plan.parts) part.beats = part.beats.slice(0, 8);
  return plan;
}

/** Words per part: hook / intro / recap / outro short (item 1 must start within ~20 seconds), the climax a bit longer, the rest equal */
function budgets(parts, wordsTarget) {
  const fixed = { hook: 40, intro: 15, recap: 30, outro: 30 };
  const flex = parts.filter((p) => !fixed[p.section]);
  const left = Math.max(flex.length * 60, wordsTarget - parts.reduce((n, p) => n + (fixed[p.section] || 0), 0));
  const weight = (p) => (p.section === 'climax' ? 1.3 : 1);
  const totalW = flex.reduce((n, p) => n + weight(p), 0) || 1;
  return parts.map((p) => fixed[p.section] || Math.round((left * weight(p)) / totalW));
}

async function writeByPlan(video, settings, { targetMinutes, shortsCount, wordsTarget, rich = false, floorMinutes = MIN_MINUTES }) {
  const system = prompts.system(settings.channel);
  const p = cleanPlan(US.deep((await llmJson({ kind: 'plan', quality: true, system, prompt: prompts.plan({ idea: video.idea, research: video.research, targetMinutes, rich }), temperature: 0.6 })).data), video.idea);
  if (p.parts.length < 4) throw new Error(`plan mein sirf ${p.parts.length} hisse`);
  log(`script plan: "${p.title_roman}"${p.title_changed ? ' (title badla)' : ''}, ${p.parts.length} hisse — ${p.parts.map((x) => x.heading).join(' | ')}`);

  // fehrist (khaali = aam video, neeche kuch nahi badalta): har cheez ke hisse ki pehli line us ka elaan honi chahiye.
  // Jis video ke sawalon mein fehrist ka qaida gaya hi nahi (mayList nahi) us mein fehrist kabhi nahi.
  let list = mayList(video.idea) ? listParts(p) : [];
  // plan ki cheezein (ginti chhoot jaye to bhi yaad): ginti hatne par sira sirf un lines se kat-ta hai jo apni cheez ke
  // hisse ki pehli line par usi number ka sikhaya hua elaan thin (accepted, list.js isAnnouncement) — koi aur line nahi
  const planned = list.slice();
  const accepted = new Set();
  let dropped = false;
  if (list.length) log(`script plan: fehrist ki ${list.length} cheezein — ${list.map((x) => `${x.n}. ${x.name}`).join(' | ')}`);
  // ginti theek na likhi ja saki: plan ke har "NUMBER" wale beat ki jagah cheez ka naam aur heading se number hatao
  // (baqi hisse aam tareeqe se, "Do not number the items" ke saath likhe jayenge), aur aakhir mein likhe ja chuke
  // elaanon se bhi "Number …" (neeche unnumber)
  const dropList = (why) => {
    log(`script: KHABARDAR — fehrist ki ginti theek nahi likhi gayi (${why}). Yeh video ginti ke baghair banegi: elaanon se "Number …" hata diya jayega (cheez ka naam rahega), screen par number card nahi aayenge`);
    for (const part of p.parts) {
      const own = numBeat(part.beats[0]);
      part.beats = part.beats.map((b) => (numBeat(b) ? numBeat(b).name : b)).filter(Boolean);
      if (own) part.heading = bareHeading(part.heading, own.n);
    }
    list = [];
    dropped = true;
  };

  // hisson ko sawalon mein baanto (har sawal BATCH_WORDS tak)
  const want = budgets(p.parts, wordsTarget);
  const batches = [];
  let cur = null;
  p.parts.forEach((part, i) => {
    if (!cur || (cur.words + want[i] > BATCH_WORDS && cur.parts.length)) batches.push((cur = { parts: [], words: 0 }));
    cur.parts.push(part);
    cur.words += want[i];
  });
  // fehrist: aakhri sawal mein akela ikhtitam reh jaye (3 cheezon ki fehrist, 8 minute: climax 362 + outro 55 lafz >
  // 360) to woh pichhle sawal mein jata hai. Warna aakhri cheez "End on the turn" ke saath likhi jati aur CLIMAX ka hukm
  // ("give what the hook promised") akele ikhtitam ko milta, jo aakhri cheez dobara sunata. Sawal ek kam, zyada nahi.
  // Aam video (list khaali) mein kuch nahi badalta.
  const tail = batches[batches.length - 1];
  if (list.length && batches.length > 1 && tail.parts.length === 1 && tail.parts[0].section === 'outro') {
    batches.pop();
    batches[batches.length - 1].parts.push(...tail.parts);
    batches[batches.length - 1].words += tail.words;
  }
  // subscribe wali line ~40% par: jis sawal mein yeh hadd paar hoti hai
  let acc = 0;
  const ctaAt = batches.findIndex((b) => (acc += b.words) >= wordsTarget * 0.4);

  /**
   * Ek sawal (batch bi) ka jawab: { got, shorts, over }. Fehrist: jawab WRITE NOW se bahar kisi aur sawal ki cheez ke
   * hisse mein chala jaye ("Number chaar: …" aur body4 ki lines) to wahan se aakhir tak kaat do (over = woh hissa) — woh
   * hissa apne sawal mein likha jata hai (awaaz mein do dafa nahi). Kaat aakhir se hai, is liye Shorts ke number theek
   * rehte hain. Fehrist na ho (ya pehle hi chhoot chuki ho) to kuch nahi kat-ta.
   */
  const askBatch = async (bi, prevLines, extra = '') => {
    const b = batches[bi];
    const elsewhere = new Set(list.filter((x) => !b.parts.includes(p.parts[x.i])).map((x) => sectionKey(x.section)));
    const { data: raw } = await llmJson({
      kind: 'write',
      quality: true,
      system,
      temperature: 0.8,
      prompt: prompts.write({
        idea: video.idea, plan: p, research: video.research, sections: b.parts.map((x) => x.section), wordsTarget: b.words,
        prevLines, first: bi === 0, last: bi === batches.length - 1, withCta: bi === ctaAt, shortsWanted: Math.max(1, Math.ceil(shortsCount / batches.length)),
        plain: dropped, // fehrist ka andaz chhoota: baqi hisse "Do not number the items" ke saath
      }) + extra,
    });
    const data = US.deep(raw);
    const got = (Array.isArray(data?.lines) ? data.lines : []).filter(usable).map(rawText);
    const k = got.findIndex((l) => elsewhere.has(sectionKey(l.section)));
    if (k >= 0) log(`script: hissa ${bi + 1}/${batches.length} ka jawab "${got[k].section}" tak chala gaya (yeh hissa apne sawal mein likha jayega) — wahan se ${got.length - k} lines kaati`);
    const named = sayNames(k >= 0 ? got.slice(0, k) : got, Array.isArray(data?.shorts) ? data.shorts : [], list.filter((x) => b.parts.includes(p.parts[x.i])), video.idea?.segment);
    return { got: named.got, shorts: named.shorts, over: k >= 0 ? String(got[k].section) : '' };
  };
  // fehrist ki ghalti (list khaali ho to hamesha null: aam video mein kuch nahi badalta)
  const faultOf = (bi, got) => (list.length ? listFault(got, list.filter((x) => batches[bi].parts.includes(p.parts[x.i])), list.length) : null);

  // har sawal ka aakhri jawab; lines / Shorts / qubool hue elaan inhi se bante hain (build)
  const results = [];
  let lines = [];
  let shorts = [];
  const addBatch = (r, bi) => {
    const b = batches[bi];
    const base = lines.length;
    r.got.forEach((l) => lines.push(cleanLine(l, lines.length)));
    // is sawal ke qubool hue elaan: plan ki har cheez (jo is sawal mein thi) ke hisse ki pehli line, usi number par
    const firstAt = new Map();
    r.got.forEach((l, i) => {
      if (!firstAt.has(sectionKey(l.section))) firstAt.set(sectionKey(l.section), i);
    });
    for (const x of planned) {
      const i = b.parts.includes(p.parts[x.i]) ? firstAt.get(sectionKey(x.section)) : undefined;
      if (i !== undefined && isAnnouncement(r.got[i], true, x.n)) accepted.add(`L${base + i + 1}`);
    }
    for (const s of r.shorts) {
      const from = Number(s.from);
      const to = Number(s.to);
      if (!(from >= 1 && to >= from && to <= r.got.length)) continue;
      shorts.push({ title_roman: String(s.title_roman || '').slice(0, 80), hook: String(s.hook || s.title_roman || '').slice(0, 44), from: `L${base + from}`, to: `L${base + Math.min(to, from + 9)}` });
    }
  };
  const build = () => {
    lines = [];
    shorts = [];
    accepted.clear();
    results.forEach(addBatch);
  };

  for (const [bi, b] of batches.entries()) {
    let over = ''; // is sawal ke kisi jawab ne jis doosre hisse mein likha (yeh takrao hai: is sawal ke baad fehrist chhoot jati hai)
    const prev = lines.slice(-3).map((l) => l.text_roman);
    const ask = async (extra = '') => {
      const x = await askBatch(bi, prev, extra);
      over = over || x.over;
      return x;
    };
    // jawab kabhi beech mein kat jata hai (JSON adhoora): ek dafa dobara
    let r = await ask().catch((e) => {
      log(`script: hissa ${bi + 1}/${batches.length} ka jawab nahi bana (${e.message}) — dobara`);
      return ask();
    });
    if (countWords(r.got) < b.words * 0.6) {
      log(`script: hissa ${bi + 1}/${batches.length} mein sirf ${countWords(r.got)} lafz (${b.words} chahiye) — dobara`);
      const again = await ask(`\n\nIMPORTANT: your previous answer for these parts had only ${countWords(r.got)} English words. Write at least ${Math.round(b.words * 0.9)} English words: every beat of the plan, one or two lines each.`);
      // lamba jawab behtar hai — magar woh nahi jo fehrist ki ghalti saath laye jab chhota jawab theek tha
      // (bohat lamba ho to neeche ki had usay bhi chhota mangwati hai)
      if (countWords(again.got) > countWords(r.got) && !(faultOf(bi, again.got) && !faultOf(bi, r.got))) r = again;
    }
    // jawab doosre hisse mein chala gaya (kaat diya gaya, lekin yeh takrao hai): fehrist nahi — koi naya sawal nahi
    if (list.length && over) dropList(`hissa ${bi + 1}/${batches.length} ka jawab WRITE NOW se bahar "${over}" mein chala gaya`);
    // is sawal ki har cheez apne elaan se shuru ho (awaaz banne se pehle); ghalat ho to wohi sawal ek dafa dobara
    const fault = faultOf(bi, r.got);
    if (fault) {
      log(`script: hissa ${bi + 1}/${batches.length} mein fehrist ka elaan theek nahi (${fault.ur}) — dobara`);
      const again = await ask(`\n\nIMPORTANT: your previous answer broke the NUMBERED LIST rule: ${fault.en}. Write ALL the parts listed under WRITE NOW again, in full. Every part that has a "NUMBER" beat starts with a line that is ONLY its announcement, numbered exactly as in the plan (text_roman "Number <number word>: <name>", text_ur "نمبر <number word>، <name>۔"), and no other line of those parts starts with the word "Number" (نمبر).`).catch(() => null);
      if (again && !over && !faultOf(bi, again.got) && whole(again.got, r.got, b)) r = again;
      else {
        dropList(over ? `${fault.ur}; dobara likha hua jawab WRITE NOW se bahar "${over}" mein chala gaya` : again && !faultOf(bi, again.got) ? `${fault.ur}; dobara likha hua jawab adhoora tha` : fault.ur);
        // yeh hissa ab ginti ke baghair ek dafa aur likhwao, taake is ke jawab mein adhoori ginti na rahe
        const plain = await ask().catch(() => null);
        if (plain && whole(plain.got, r.got, b)) r = plain;
      }
    }
    // bohat lamba: wahi hisse dobara, kam lafzon mein (LONG), ek dafa — jo bhi jawab aakhir mein raha us par (pehla,
    // chhote jawab ka dobara likha hua, ya fehrist ka dobara likha hua). Sawal na chale ya naya jawab kaam ka na ho
    // (shorterOk), fehrist ki ghalti saath laye jab pehla theek tha, ya WRITE NOW se bahar chala jaye: pehla jawab hi.
    if (countWords(r.got) > b.words * LONG) {
      const had = countWords(r.got);
      const overBefore = over;
      const again = await ask(`\n\nIMPORTANT: your previous answer for these parts had ${had} English words, far more than the ${b.words} asked for. Write the same parts again in about ${b.words} English words, at most ${Math.round(b.words * 1.1)}: keep every beat of the plan and the ending of each part, give each beat one line, and use shorter sentences.`).catch((e) => (log(`script: hissa ${bi + 1}/${batches.length} chhota nahi bana (${e.message}) — pehla jawab`), null));
      const n = again ? countWords(again.got) : 0;
      const ok = again && over === overBefore && shorterOk(r.got, again.got, b.words) && !(faultOf(bi, again.got) && !faultOf(bi, r.got));
      log(`script: hissa ${bi + 1}/${batches.length} mein ${had} lafz (${b.words} chahiye) — chhota mangwaya: ${again ? `${n} lafz` : 'jawab nahi'}${ok ? ', yahi liya' : ', pehla rakha'}`);
      if (ok) r = again;
    }
    results[bi] = r;
    addBatch(r, bi);
    log(`script: hissa ${bi + 1}/${batches.length} (${b.parts.map((x) => x.section).join(', ')}): ${r.got.length} lines, ${countWords(r.got)} lafz`);
  }

  // Lambai ki rok: floorMinutes (floorFor) se kam reh gayi to sab se patle hisse (apne lafzon ke muqable mein) EK EK dafa
  // "aur asli maloomat" ke saath (prompts.moreMaterial) — jitne hisson se kami poori ho, zyada se zyada 3. Bharti nahi:
  // naya jawab tabhi jab lamba ho, had (LONG) ke andar, har hissa us mein ho (whole) aur fehrist ki nayi ghalti na laye.
  const floor = floorMinutes * WPM;
  if (countWords(lines) < floor) {
    const need = floor - countWords(lines);
    log(`script: sirf ${countWords(lines)} lafz (~${Math.round((countWords(lines) / WPM) * 10) / 10} min) — ${floorMinutes} minute ke liye ${floor} chahiye: patle hisse aur asli maloomat ke saath dobara`);
    const thin = batches.map((b, bi) => ({ bi, ratio: countWords(results[bi].got) / b.words })).sort((x, y) => x.ratio - y.ratio).slice(0, 3);
    let gained = 0;
    for (const { bi } of thin) {
      if (gained >= need) break;
      const b = batches[bi];
      const had = countWords(results[bi].got);
      const prev = bi ? results[bi - 1].got.slice(-3).map((l) => String(l.text_roman || '')) : [];
      const again = await askBatch(bi, prev, prompts.moreMaterial(had, b.words)).catch((e) => (log(`script: hissa ${bi + 1}/${batches.length} lamba nahi bana (${e.message})`), null));
      const n = again ? countWords(again.got) : 0;
      const ok = again && !again.over && n > had && n <= b.words * LONG && whole(again.got, results[bi].got, b) && !(faultOf(bi, again.got) && !faultOf(bi, results[bi].got));
      log(`script: hissa ${bi + 1}/${batches.length}: ${had} → ${again ? n : '—'} lafz${ok ? ', yahi liya' : ', pehla rakha'}`);
      if (ok) {
        results[bi] = again;
        gained += n - had;
      }
    }
    if (gained) build();
  }

  // fehrist ki aakhri jaanch poori script par, usi qaide se jis se screen ke number card bante hain (list.js spokenList):
  // har cheez ka elaan, aur woh wohi line jo apne sawal mein qubool hui thi
  if (list.length) {
    const sp = spokenList(lines);
    const stray = sp.items.find((x) => !accepted.has(x.line));
    if (sp.items.length !== list.length) dropList(sp.why || `script mein ${sp.items.length} elaan hain, plan mein ${list.length} cheezein`);
    else if (stray) dropList(`${stray.line} par number ${stray.n} bola gaya lekin woh apne hisse ka qubool hua elaan nahi`);
    else log(`script: fehrist ke ${list.length} elaan apni jagah par (${sp.items.map((x) => `${x.n}:${x.line}`).join(' ')})`);
  }
  if (dropped) {
    const u = unnumber({ lines, shorts }, accepted);
    ({ lines, shorts } = u.script);
    log(unnumberNote(u));
  }
  // chapters: har hisse ki pehli line par uska naam
  const chapters = [];
  for (const part of p.parts) {
    const first = lines.find((l) => l.section === part.section);
    if (first && part.heading && !chapters.some((c) => c.line === first.id)) chapters.push({ line: first.id, label: part.heading });
  }
  return { title_working: p.title_roman, title_en: p.title_en, title_changed: p.title_changed, promise: p.promise, lines, chapters, shorts: noOverlap(shorts, lines, shortsCount), products: p.products, comment_question: p.comment_question };
}

/* ------------------------------------------------------------ length */

/** A rich topic? (lots of real hacks in the research: 12+) — then up to RICH_MINUTES */
function isRich(video) {
  const r = video.research || {};
  const hacks = Array.isArray(r.hacks) ? r.hacks.length : 0;
  return hacks >= 12;
}

/** How many minutes: { targetMinutes, rich } — settings.video.length_min (6), never under 5; a rich topic 10 only when the owner chose 8+ */
function lengthFor(video, settings, floor = MIN_MINUTES) {
  const base = Math.max(floor, Number(settings.video?.length_min) || DEF_MINUTES);
  const rich = base >= LONG_MINUTES && isRich(video);
  return { targetMinutes: rich ? Math.max(base, RICH_MINUTES) : base, rich };
}
/** The least a script of this target may have: 6 minutes → 5, 8 and more → 8 */
const floorFor = (target) => (target >= LONG_MINUTES ? LONG_MINUTES : Math.max(MIN_MINUTES, target - 1));

/* ------------------------------------------------------------ safety (lib/safety.js) */

class StopError extends Error {
  constructor(m) {
    super(m);
    this.stop = true; // writeScript does not fall back to the one-question way: the script must stop
  }
}

/**
 * The hacks of a written script: a list video = every announced item's section; otherwise every body / climax
 * section. [{ id, section, name, text, lines: [ids] }]
 */
function hacksOf(s) {
  const sp = spokenList(s.lines);
  const bySec = new Map();
  for (const l of s.lines) {
    const k = sectionKey(l.section);
    if (!bySec.has(k)) bySec.set(k, []);
    bySec.get(k).push(l);
  }
  const named = new Map(sp.items.map((x) => [sectionKey(s.lines.find((l) => l.id === x.line).section), x]));
  const out = [];
  for (const [k, ls] of bySec) {
    if (NO_ITEM.has(k) || k === 'recap' || k === 'cta') continue;
    if (sp.items.length && !named.has(k)) continue;
    const it = named.get(k);
    // the hack's name as written ("Number two: Herb cubes." → "Herb cubes"), else the first line
    const head = it ? ls.find((l) => l.id === it.line) : null;
    const cut = head ? announced(head)?.cut?.roman ?? -1 : -1;
    const name = (cut >= 0 ? head.text_roman.slice(cut) : it?.rest || ls[0].text_roman || '').replace(/[.!?:\s]+$/, '');
    out.push({ id: `H${out.length + 1}`, section: k, name: name.slice(0, 80), text: ls.map((l) => l.text_roman).join(' ').slice(0, 1500), lines: ls.map((l) => l.id) });
  }
  return out;
}

/**
 * Renumber the spoken list after hacks were dropped: every remaining announcement gets 1..N in order (the number
 * word in the line is rewritten), chapter labels "3. Name" too, and the title's count is lowered (fitTitle).
 */
function renumber(s) {
  const firsts = firstLines(s.lines);
  let k = 0;
  const lines = s.lines.map((l) => {
    if (!isAnnouncement(l, firsts.has(l.id))) return l;
    k++;
    const fix = (t) => String(t).replace(/^(\s*(?:(?:and|now|next)[, ]+)?number\s+)([a-z0-9]+)/i, (m, head, w) => `${head}${sameCase(w, NUMBER_ROMAN[k] || String(k))}`);
    return { ...l, text_ur: fix(l.text_ur), text_roman: fix(l.text_roman) };
  });
  let n = 0;
  const chapters = (s.chapters || []).map((c) => (HEAD_NUM.test(c.label) ? { ...c, label: c.label.replace(HEAD_NUM, () => `${++n}. `) } : c));
  const out = { ...s, lines, chapters };
  if (k) {
    const t1 = fitTitle(s.title_working, k);
    const t2 = fitTitle(s.title_en || s.title_working, k);
    if (t1.state === 'changed' || t2.state === 'changed') {
      log(`script: title ki ginti ${k} hacks ke barabar ki gayi: "${s.title_working}" → "${t1.title}"`);
      Object.assign(out, { title_working: t1.title, title_en: t2.title, title_changed: true });
    }
  }
  return out;
}

/**
 * The safety pass on a written script (robot's or owner's): code rules + the AI second pass on every hack.
 * Dropped hacks leave the script (whole sections), the list is renumbered, a missing safety tip becomes a line at
 * the end of its hack, a first-aid / emergency video gets the emergency line. Stops (StopError) when the AI pass
 * cannot run or fewer than 3 safe hacks remain in a list video.
 */
async function safeScript(s, video, settings) {
  const hacks = hacksOf(s);
  const listed = spokenList(s.lines).items.length > 0;
  let res;
  try {
    res = await safety.checkHacks(hacks, { title: s.title_working, category: video.idea?.category, system: prompts.system(settings.channel), ask: llmJson });
  } catch (e) {
    throw new StopError(e.message);
  }
  const gone = new Set();
  for (const d of res.dropped) for (const id of hacks.find((h) => h.id === d.id)?.lines || []) gone.add(id);
  const dropped = res.dropped.map((d) => ({ name: d.name, why: d.why, by: d.by }));
  for (const d of dropped) log(`script: SAFETY — hack hata diya: "${d.name}" (${d.why}; ${d.by === 'rule' ? 'code ka qaida' : 'AI jaanch'})`);
  // a dropped hack's chapter goes with it (withoutLines would move it to the next hack's line)
  let out = gone.size ? withoutLines({ ...s, chapters: (s.chapters || []).filter((c) => !gone.has(c.line)) }, (l) => gone.has(l.id)) : s;
  if (listed && gone.size) out = renumber(out);
  // a missing safety tip: one line at the end of its hack
  if (res.fixes.size) {
    const tipAfter = new Map();
    // poori video mein zyada se zyada EK tip (malik 2026-12-24: har janwar ke baad "Safety tip", 8 dafa)
    for (const [id, tip] of res.fixes) {
      if (tipAfter.size) break;
      const h = hacks.find((x) => x.id === id);
      const last = h ? [...out.lines].reverse().find((l) => sectionKey(l.section) === h.section) : null;
      if (last) tipAfter.set(last.id, tip);
    }
    const lines = [];
    for (const l of out.lines) {
      lines.push(l);
      const tip = tipAfter.get(l.id);
      if (tip) {
        const text = `Safety tip: ${tip.replace(/^safety tip:\s*/i, '').replace(/\.?$/, '.')}`.slice(0, 200);
        lines.push({ id: `${l.id}s`, section: l.section, text_ur: text, text_roman: text, mood: 'serious', visual: { ...l.visual, card: 'SAFETY TIP' } });
      }
    }
    out = withoutLines({ ...out, lines }, () => false);
    log(`script: ${tipAfter.size} safety tips lagaye`);
  }
  if (safety.needsEmergencyLine(video.idea, out.lines)) {
    const lines = [...out.lines];
    const at = Math.max(0, lines.findIndex((l) => sectionKey(l.section) === 'outro'));
    const t = safety.EMERGENCY_LINE;
    lines.splice(at || lines.length, 0, { id: 'Lx', section: 'recap', text_ur: t, text_roman: t, mood: 'serious', visual: { ...cleanVisual({}), card: 'CALL EMERGENCY' } });
    out = withoutLines({ ...out, lines }, () => false);
    log('script: first aid / emergency video — "call your local emergency number" ki line lagi');
  }
  const left = hacksOf(out).length;
  if (listed && left < ITEM_MIN) throw new StopError(`Safety jaanch ke baad sirf ${left} hacks bache (kam se kam ${ITEM_MIN} chahiye). Dobara chalayein ya topic badlein.`);
  if (!left) throw new StopError('Safety jaanch mein koi hack nahi utra. Script badlein ya dobara chalayein.');
  return { ...out, safety: { checked: hacks.length, kept: left, dropped, tips: res.fixes.size, at: new Date().toISOString() } };
}

/* ------------------------------------------------------------ the owner's own script */

/** Malik ki script ke hisse: paragraph ke kinare par, har hissa OWN_PART harf tak (lamba jawab AI beech mein kaat deta hai) */
const OWN_PART = 3500;
function ownParts(text) {
  const paras = String(text || '').replace(/\r/g, '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  for (const p of paras) {
    // ek paragraph hi had se lamba ho to jumlon par
    const bits = p.length > OWN_PART ? p.split(/(?<=[۔.!?؟])\s+/) : [p];
    for (const b of bits) {
      if (cur && cur.length + b.length + 1 > OWN_PART) {
        out.push(cur);
        cur = '';
      }
      cur = cur ? `${cur}\n${b}` : b;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * The owner's own script ("Paste your script"). The AI only splits it into lines (the owner's words), then the same
 * way as a robot script: the safety pass (hacks dropped if unsafe), Shorts. Nothing is added from research; under
 * MIN_MINUTES only logs KHABARDAR (never padding).
 */
async function ownScript(video, settings) {
  const own = video.own_script || {};
  const title = String(own.title || video.idea?.title_roman || '').trim();
  const shortsCount = Math.min(4, Math.max(1, Number(settings.schedule.shorts_per_video) || 2));
  const parts = ownParts(own.text);
  if (!parts.length) throw new Error('Malik ki script khaali hai.');
  const raw = [];
  for (let i = 0; i < parts.length; i++) {
    const { data } = await llmJson({ kind: 'ownlines', quality: true, system: prompts.system(settings.channel), prompt: prompts.ownLines({ title, text: parts[i], part: i + 1, parts: parts.length }), temperature: 0.2 });
    const got = (data?.lines || []).filter(usable);
    if (!got.length) throw new Error(`Script ka hissa ${i + 1} lines mein nahi bana; dobara chalayein.`);
    raw.push(...got);
  }
  const lines = raw.map(cleanLine);
  let extra = {};
  try {
    ({ data: extra } = await llmJson({ kind: 'ownextras', system: prompts.system(settings.channel), prompt: prompts.ownExtras({ title, lines, shortsCount }), temperature: 0.3 }));
  } catch (e) {
    log(`script (malik ki): chapters / Shorts nahi aaye (${e.message}) — Shorts code chunega`);
  }
  const s = cleanScript({ ...(extra || {}), title_working: String(extra?.title_working || title), lines: raw }, shortsCount);
  s.lines = lines;
  s.own = true;
  log(`script (malik ki): ${parts.length} hisse, ${lines.length} lines`);
  return s;
}

/**
 * The whole script. test: only for tools/check.js ({ minMinutes }) — list / length rules on a short mock script; a
 * real run never passes it (never under MIN_MINUTES).
 */
async function writeScript(video, settings, test = {}) {
  if (video.own_script?.text) return finishScript(await ownScript(video, settings), video, settings, { wordsTarget: 0, floorMinutes: test.minMinutes || MIN_MINUTES, own: true });
  const { targetMinutes, rich } = lengthFor(video, settings, test.minMinutes);
  // Settings → Schedule → "Shorts from each video" (2026-12-18)
  const shortsCount = Math.min(4, Math.max(1, Number(settings.schedule.shorts_per_video) || 2));
  const wordsTarget = Math.round(targetMinutes * WPM);
  const opts = { targetMinutes, shortsCount, wordsTarget, rich, floorMinutes: test.minMinutes || floorFor(targetMinutes) };
  if (rich) log(`script: research mein bohat hacks — ${targetMinutes} minute ki video`);
  // Wild IQ ka khaas hissa (lib/segments.js): har video mein ek, bari bari
  const seg = await Seg.forVideo(video);
  video = { ...video, idea: { ...video.idea, segment: seg.id } };
  log(`script: khaas hissa — ${seg.name}`);
  let s;
  try {
    s = await writeByPlan(video, settings, opts);
    if (s.lines.length < 8) throw new Error(`sirf ${s.lines.length} lines`);
  } catch (e) {
    if (e.stop) throw e;
    log(`script: plan wala tareeqa nahi chala (${e.message}) — ek sawal wala tareeqa`);
    s = await writeOneShot(video, settings, opts);
  }
  return withSegment(await finishScript(s, video, settings, opts), seg);
}

/**
 * Segment script par: quiz sirf quiz wale segment mein, sirf item ke hisson mein, aur sirf jab agli line bhi usi hisse
 * ki ho (jawab wahan bolta hai). Head segment ka. Quiz ki ginti log mein.
 * Quiz zyada se zyada Seg.QUIZ_MAX (3): AI phir bhi zyada likh de to pehla, beech wala aur aakhri rehta hai; baqi lines
 * se sirf "quiz" field hat'ta hai (sawal awaaz mein rehta hai, 3 sec ki khamoshi aur card nahi). "Guess the Animal" mein
 * field nahi hat'ta: wahan naam isi field se chhupta hai (fx.js), hata dein to card jawab pehle bata deta.
 */
const NO_QUIZ = new Set(['hook', 'intro', 'cta', 'recap', 'outro']);
function withSegment(s, seg) {
  if (!seg) return s;
  let n = 0;
  const lines = s.lines.map((l, i) => {
    if (!l.quiz) return l;
    const next = s.lines[i + 1];
    const ok = seg.quiz && !NO_QUIZ.has(l.section) && next && next.section === l.section && !next.quiz;
    const { quiz, ...rest } = l;
    if (!ok) return rest;
    n++;
    return { ...rest, quiz: { ...quiz, head: seg.head } };
  });
  const at = lines.map((l, i) => (l.quiz ? i : -1)).filter((i) => i >= 0);
  if (seg.quiz && seg.id !== 'animal' && at.length > Seg.QUIZ_MAX) {
    const keep = new Set([at[0], at[Math.floor((at.length - 1) / 2)], at[at.length - 1]]);
    for (const i of at) {
      if (keep.has(i)) continue;
      const { quiz: _q, ...rest } = lines[i];
      lines[i] = rest;
    }
    log(`script: ${n} quiz likhe gaye, ${keep.size} rakhe (pehla, beech wala, aakhri)`);
    n = keep.size;
  }
  log(`script: khaas hissa "${seg.name}" — ${seg.quiz ? `${n} quiz sawal` : 'har cheez par TRUE / MYTH mohar'}`);
  return { ...s, lines, segment: seg.id };
}

/** The last part of both ways (robot's and owner's script): safety, Shorts, length */
async function finishScript(s, video, settings, opts) {
  const whose = opts.own ? 'Aap ki script' : 'Script';
  if (s.lines.length < 8) throw new Error(`${whose} mein sirf ${s.lines.length} lines; ${opts.own ? 'script lambi karein' : 'dobara chalayein'}.`);
  s = await safeScript(s, video, settings);
  if (s.lines.length < 8) throw new Error(`Safety jaanch ke baad script mein sirf ${s.lines.length} lines; dobara chalayein.`);
  if (!s.shorts.length) {
    // no Shorts given: the first hack and the last one
    const n = s.lines.length;
    s.shorts = [{ title_roman: s.title_working, hook: ascii(s.lines[0].text_roman).slice(0, 44), from: 'L1', to: `L${Math.min(5, n)}` }];
    if (n > 10) s.shorts.push({ title_roman: s.title_working, hook: ascii(s.lines[n - 6].text_roman).slice(0, 44), from: `L${n - 6}`, to: `L${n - 2}` });
  }
  if (!s.products?.length && Array.isArray(video.research?.products)) s.products = cleanProducts(video.research.products);
  const total = countWords(s.lines);
  const chars = s.lines.reduce((n, l) => n + [...String(l.text_ur || '')].length, 0);
  const est = Math.round((total / WPM) * 10) / 10;
  log(`script: ${s.lines.length} lines, ${total} words, ${chars} chars (~${est} min${opts.wordsTarget ? `, ${opts.wordsTarget} words chahiye the` : ', malik ki script'}), ${s.shorts.length} shorts, ${s.chapters.length} chapters, ${s.safety?.kept ?? '?'} hacks (${s.safety?.dropped?.length || 0} hataye)`);
  if (est < opts.floorMinutes) log(`script: KHABARDAR — video ~${est} minute ki (${opts.floorMinutes} se kam): ${opts.own ? 'malik ki script itni hi hai' : 'research mein itne hi asli hacks the, bharti nahi ki'}`);
  return { ...s, words: total, chars, est_minutes: est };
}

module.exports = { sayNames, withSegment, writeScript, ownScript, ownParts, cleanScript, cleanLine, budgets, cleanPlan, listFault, withoutLines, fitTitle, unnumber, renumber, hacksOf, safeScript, isRich, lengthFor, floorFor, WPM, MIN_MINUTES };
