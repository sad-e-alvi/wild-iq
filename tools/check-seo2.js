'use strict';
/**
 * tools/check.js ka hissa (2026-12-18): SEO ki do durustiyan.
 *   titleMatch()  title ka wada narration mein (lib/titlecheck.js), video 20261217-b356 ki shakal par: titles "5 … Laws",
 *                 narration 5 adalati muqadme → title badla; achha title wohi; titleFault mein fail tabdeeli rad (asal
 *                 rehta hai); ghalti / khaali jawab / der = titles wohi; owner ka likha hua title sawal mein nahi; makeSeo
 *                 aur seoStep ka asli rasta (nakli AI): naya title record par aur auto_titles mein, sirf script wale SEO
 *                 par koi sawal nahi.
 *   hindiNames()  naamon ki Devanagari likhai (lib/hindi.js): Hindi subtitles ka sawal naam mangta hai (naam na hon to
 *                 sawal harf ba harf pehle jaisa), jawab se render.hindi.names; seo ke sawal mein woh likhai (map na ho to
 *                 sawal harf ba harf pehle jaisa); "वेरोना" → "वेनोना" title, description, tags aur search_terms mein; aam
 *                 lafz aur lafz ki doosri shakal nahi badalte; map nahi = kuch nahi badalta.
 *   namesOnRecord(out)  poore MOCK flow ka record: render.hindi.names.
 * Har case purane code (main 98b6cde) par fail hota hai: CASES alag alag chala kar dekha gaya (2026-12-18).
 * Koi network nahi: AI nakli (mock.llm ya ask), YouTube ke suggestions MOCK ke.
 */
const crypto = require('crypto');

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex');
const fail = (m) => {
  throw new Error(`seo2: ${m}`);
};

/* ------------------------------------------------ 20261217-b356 ki shakal: 5 muqadme, title "5 … Laws" */

const CASE_LINES = [
  ['L1', 'hook', 'Kya aap jante hain ke tareekh mein janwaron par bhi muqadme chale?'],
  ['L2', 'body1', 'Pehla muqadma: 1474 mein Basel ki adalat ne ek murgh ko saza sunayi.'],
  ['L3', 'body1', 'Ilzaam tha ke us murgh ne anda diya, aur adalat ne use jalane ka hukm diya.'],
  ['L4', 'body2', 'Doosra muqadma: 1522 mein France mein chuhon par fasal khane ka case chala.'],
  ['L5', 'body2', 'Chuhon ke wakeel Bartholomew Chassenee ne kaha ke chuhe adalat tak aa hi nahi sakte.'],
  ['L6', 'body3', 'Teesra muqadma: Switzerland mein janwaron ka ek wakeel muqarrar hua.'],
  ['L7', 'body4', 'Chautha muqadma: Argentina ki adalat ne Sandra naam ki orangutan ko haq diya.'],
  ['L8', 'body5', 'Paanchwan muqadma: ek bandar ki selfie par copyright ka case America mein chala.'],
  ['L9', 'outro', 'Aap ke khayal mein kya janwaron ko adalat mein haq milna chahiye?'],
].map(([id, section, text_roman]) => ({ id, section, text_roman, text_ur: 'جانوروں کے مقدمے' }));
const caseVideo = (extra = {}) => ({
  id: '20261217-tchk',
  date: '2026-12-17',
  idea: { title_roman: 'Janwaron Ke 5 Hairan Kun Qawaneen', title_en: '5 Bizarre Animal Laws', category: 'gk', angle: 'Janwaron ke muqadme' },
  script: { title_working: 'Janwaron Ke 5 Hairan Kun Qawaneen', title_en: '5 Bizarre Animal Laws', promise: 'Paanch adalati muqadme jin mein janwar mulzim the', lines: CASE_LINES.map((l) => ({ ...l })), chapters: [{ line: 'L2', label: '1. Basel ka murgh' }, { line: 'L4', label: '2. France ke chuhe' }, { line: 'L6', label: '3. Janwaron ka wakeel' }, { line: 'L7', label: '4. Sandra orangutan' }, { line: 'L8', label: '5. Bandar ki selfie' }], shorts: [] },
  visuals: { subjects: [], lines: [] },
  render: { timeline: [], shorts: [] },
  ...extra,
});
const LAWS = ['5 Bizarre Animal Laws - Switzerland Mein Janwaron ka Wakeel', 'Janwaron Par Muqadma Kyun Chala? - The Strangest Trials in History', 'Jab Murgh Ko Saza Hui - Medieval Courts That Judged Animals'];
const CASES = '5 Strange Animal Court Cases - Jab Adalat Ne Janwar Ko Haq Diya'; // "Shocking" nahi: clickbait ka lafz (seotitles.js, 2026-12-18)
const THUMBS = ['AJEEB QANOON', 'JANWAR ADALAT MEIN', 'MURGH KO SAZA'];
const HI_LAWS = 'जानवरों के 5 अजीब क़ानून';
const HI_CASES = 'जानवरों पर 5 हैरान करने वाले मुक़दमे';
// AI ka jawab: title 1 aur thumbnail 1 ghalat (laws ≠ cases) → tabdeeli; title 3 ki tabdeeli mein jor ka nishan nahi
// (titleFault) → rad; thumbnail 3 ki tabdeeli mein number (ginti wali video) → rad; Hindi title → tabdeeli
const ANSWER = {
  titles: [
    { n: 1, ok: false, why: 'the video tells 5 court cases, not laws', fix: CASES },
    { n: 2, ok: true, why: '', fix: '' },
    { n: 3, ok: false, why: 'only one of five cases', fix: 'Murgh Ko Saza Hui Basel Mein' },
  ],
  thumbs: [
    { n: 1, ok: false, why: 'cases, not laws', fix: 'adalati muqadme' },
    { n: 2, ok: true },
    { n: 3, ok: 'false', why: 'x', fix: '5 MURGH MUQADME' },
  ],
  hindi: { ok: false, why: 'cases, not laws', fix: HI_CASES },
};
const freshD = () => ({ titles: [...LAWS], thumb_texts: [...THUMBS], hindi_title: HI_LAWS, checked: { ctx: { found: [], banned: [] } } });

/** console.log pakar kar fn chalao: { out, said } (log ki lines "[hh:mm:ss] " ke baghair) */
async function quiet(fn) {
  const real = console.log;
  const said = [];
  console.log = (...a) => said.push(a.join(' ').replace(/^\[\d\d:\d\d:\d\d\] /, ''));
  try {
    return { out: await fn(), said };
  } finally {
    console.log = real;
  }
}

const TC = () => require('../worker/lib/titlecheck');

const TITLE_CASES = [
  ['5 laws, 5 cases → title badla, achha wohi, titleFault wali tabdeeli rad', async () => {
    const calls = [];
    const ask = async (req) => (calls.push(req), { data: JSON.parse(JSON.stringify(ANSWER)), model: 'gemini-test' });
    const d = freshD();
    const { out, said } = await quiet(() => TC().checkTitles(d, { video: caseVideo(), list: { count: 5 }, ask }));
    const p = calls[0]?.prompt || '';
    if (calls.length !== 1 || calls[0].kind !== 'titlecheck' || calls[0].quality !== true) fail(`title ka mel: ek 'titlecheck' sawal jana tha (${calls.map((c) => c.kind)})`);
    for (const must of ['L2: Pehla muqadma: 1474 mein Basel ki adalat ne ek murgh ko saza sunayi.', 'L9: Aap ke khayal', 'CHAPTERS: 1. Basel ka murgh · 2. France ke chuhe · 3. Janwaron ka wakeel', `1. ${LAWS[0]}`, `3. ${LAWS[2]}`, `HINDI TITLE (Devanagari script, the same promise as title 1):\n${HI_LAWS}`, '(the number 5 is printed big in front of them, by itself)', `1. ${THUMBS[0]}`, '"Laws" and "Cases" are not the same promise', 'never the number 5 and never the word TOP', 'Return JSON: {"titles":[{"n":1,"ok":true,"why":"","fix":""}],"thumbs":[{"n":1,"ok":true,"why":"","fix":""}],"hindi":{"ok":true,"why":"","fix":""}}']) if (!p.includes(must)) fail(`title ka mel: sawal mein yeh nahi: ${must}\n${p}`);
    if (d.titles.join(' | ') !== [CASES, LAWS[1], LAWS[2]].join(' | ')) fail(`title ka mel: titles ${d.titles.join(' | ')}`);
    if (d.thumb_texts.join(' | ') !== ['ADALATI MUQADME', THUMBS[1], THUMBS[2]].join(' | ') || d.hindi_title !== HI_CASES) fail(`title ka mel: thumbnail ${d.thumb_texts.join(' | ')} / Hindi ${d.hindi_title}`);
    const line = said.find((x) => x.startsWith('seo: title ka mel — ')) || '';
    if (!out || out.fixed.length !== 3 || out.refused.length !== 2 || out.ok !== 2 || !line.startsWith('seo: title ka mel — 2 theek, 3 badla: title 1: "5 Bizarre Animal Laws - Switzerland Mein Janwaron ka Wakeel" → "5 Strange Animal Court Cases - Jab Adalat Ne Janwar Ko Haq Diya" (the video tells 5 court cases, not laws)') || !line.includes('2 tabdeeli rad (asal rakha)') || !line.includes('has no " - " or " | "') || !line.includes('(gemini-test)')) fail(`title ka mel ki log line: ${line} / ${JSON.stringify(out)}`);
  }],
  ['sab theek → kuch nahi badla', async () => {
    const d = freshD();
    const ask = async () => ({ data: { titles: [1, 2, 3].map((n) => ({ n, ok: true })), thumbs: [1, 2, 3].map((n) => ({ n, ok: 'yes' })), hindi: { ok: true } } });
    const { out, said } = await quiet(() => TC().checkTitles(d, { video: caseVideo(), ask }));
    if (JSON.stringify(d) !== JSON.stringify(freshD()) || out?.fixed.length || !said.some((x) => x.startsWith('seo: title ka mel — 6 theek, 0 badla'))) fail(`achhe titles badle: ${JSON.stringify(d)} / ${said.join(' / ')}`);
  }],
  ['tabdeeli jo video ka na diya hua wada kare (banned) ya doosre title ke 3 lafz dohraye → rad', async () => {
    const d = { ...freshD(), checked: { ctx: { found: [], banned: [['true', 'horror', 'stories']] } } };
    const ask = async () => ({ data: { titles: [{ n: 1, ok: false, fix: 'True Horror Stories of Animals - Janwaron Par Muqadme Kyun Chale' }, { n: 3, ok: false, fix: 'Janwaron Par Muqadma Kyun Chala - Medieval Animal Trials' }] } });
    const { said } = await quiet(() => TC().checkTitles(d, { video: caseVideo(), ask }));
    const line = said.join(' / ');
    if (d.titles.join(' | ') !== LAWS.join(' | ') || !line.includes('promises "true horror stories", which this video does not deliver') || !line.includes('repeats three words in a row from another title')) fail(`rad honi wali tabdeeli li gayi: ${d.titles.join(' | ')} / ${line}`);
  }],
  ['ghalti, khaali jawab, der → titles wohi', async () => {
    for (const [what, ask, wait] of [
      ['throw', async () => { throw new Error('nakli: Gemini masroof'); }, 1000],
      ['khaali', async () => ({ data: {} }), 1000],
      ['null', async () => ({ data: null }), 1000],
      ['ajeeb', async () => ({ data: { titles: 'x', thumbs: [{ n: 9, ok: false, fix: 'X Y' }] } }), 1000],
      ['der', () => new Promise((resolve) => setTimeout(() => resolve({ data: ANSWER }), 300)), 20],
      ['der se ghalti', () => new Promise((resolve, reject) => setTimeout(() => reject(new Error('der se')), 40)), 10],
    ]) {
      const d = freshD();
      const { out, said } = await quiet(() => TC().checkTitles(d, { video: caseVideo(), ask, wait }));
      if (out !== null || JSON.stringify(d) !== JSON.stringify(freshD()) || !said.some((x) => x.startsWith('seo: title ka mel — jaanch nahi hui (') && x.endsWith('— titles jaise the'))) fail(`${what}: titles badle ya log nahi (${JSON.stringify(d.titles)} / ${said.join(' / ')})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 80)); // der se aane wali ghalti unhandled na ho
  }],
  ['owner ka likha hua title sawal mein nahi, us ki tabdeeli nahi', async () => {
    const calls = [];
    const d = freshD();
    const ask = async (req) => (calls.push(req), { data: JSON.parse(JSON.stringify(ANSWER)) });
    const { said } = await quiet(() => TC().checkTitles(d, { video: caseVideo(), skip: [0], ask }));
    const p = calls[0]?.prompt || '';
    if (p.includes(LAWS[0]) || !p.includes(`2. ${LAWS[1]}`) || d.titles[0] !== LAWS[0] || !said.some((x) => x.includes('owner ke likhe hue title 1 nahi jaanche'))) fail(`owner ka title jaancha / badla gaya: ${d.titles[0]}`);
  }],
  ['makeSeo: tabdeeli record par (titles, auto_titles, Hindi title); sirf script wale SEO par sawal nahi', async () => {
    const M = require('../worker/lib/mock');
    const Seo = require('../worker/steps/seo');
    const settings = await require('../worker/lib/state').getSettings();
    const real = M.llm;
    const kinds = [];
    const prompts = {};
    let seoAnswer = 'good';
    M.llm = (kind, o) => {
      kinds.push(kind);
      prompts[kind] = o?.prompt || '';
      const out = real(kind, o);
      if (kind === 'seo') {
        if (seoAnswer === 'boom') throw new Error('nakli: har model masroof');
        return { ...out, data: { ...out.data, phrases: [], main_pick: 0, topic_phrase: 'janwaron par muqadme', titles: [...LAWS], thumb_texts: [...THUMBS], hindi_title: HI_LAWS } };
      }
      if (kind === 'titlecheck') return { ...out, data: { titles: [ANSWER.titles[0], { n: 2, ok: true }, { n: 3, ok: true }], thumbs: [{ n: 1, ok: true }], hindi: ANSWER.hindi } };
      return out;
    };
    try {
      const { out: seo, said } = await quiet(() => Seo.makeSeo(caseVideo(), settings));
      if (kinds.indexOf('titlecheck') <= kinds.indexOf('seo') || !prompts.titlecheck.includes('L5: Chuhon ke wakeel')) fail(`makeSeo ne title ka mel nahi poochha (${kinds.join(', ')})`);
      if (seo.titles.join(' | ') !== [CASES, LAWS[1], LAWS[2]].join(' | ') || seo.auto_titles[0] !== CASES || seo.translations?.hi?.title !== HI_CASES || seo.ai?.hindi_title !== HI_CASES || !said.some((x) => x.startsWith(`seo: titles — ${CASES}`))) fail(`makeSeo ke record par naya title nahi: ${seo.titles.join(' | ')} / ${seo.auto_titles?.[0]} / ${seo.translations?.hi?.title}`);
      // sirf script se (AI se poochha hi nahi / AI nakam): title ka mel nahi poochha jata
      for (const [what, opts, mode] of [['ai: false', { fallback: true, ai: false, why: 'check' }, 'good'], ['AI nakam (fallback)', { fallback: true }, 'boom']]) {
        kinds.length = 0;
        seoAnswer = mode;
        const { out: plain } = await quiet(() => Seo.makeSeo(caseVideo(), settings, opts));
        if (kinds.includes('titlecheck') || plain.by !== 'fallback') fail(`${what}: sirf script wale SEO par title ka mel poochha gaya (${kinds.join(', ')})`);
      }
      // ginti wali video (thumbnail par bara 5): poora SEO AI wala bane, sawal mein number ki baat. Pehli selftest
      // (50159415307) yahin giri thi: makeSeo ki nayi option ka naam "ownTitles" isi file ke function ownTitles(video) ko
      // chhupa gaya, jo sirf ginti wali video par chalta hai ("ownTitles is not a function", seo failed).
      seoAnswer = 'good';
      kinds.length = 0;
      const listed = caseVideo({ visuals: { subjects: [{ name: 'Basel rooster trial', kind: 'event', lines: 3 }, { name: 'Autun rat trial', kind: 'event', lines: 3 }, { name: 'Sandra (orangutan)', kind: 'object', lines: 3 }], lines: [] } });
      if (Seo.listInfo(listed)?.count !== 5) fail('ginti wali video ki shakal ab list nahi (check ki video badlo)');
      const { out: listSeo, said: listSaid } = await quiet(() => Seo.makeSeo(listed, settings));
      if (listSeo.by === 'fallback' || listSeo.titles[0] !== CASES || !prompts.titlecheck.includes('(the number 5 is printed big in front of them, by itself)') || listSaid.some((x) => /KHABARDAR|is not a function/.test(x))) fail(`ginti wali video par makeSeo: ${listSeo.by || 'ai'} / ${listSeo.titles[0]} / ${listSaid.filter((x) => /KHABARDAR|not a function/.test(x)).join(' / ')}`);
      // "Redo SEO" (seoStep) par owner ka likha hua title 1: sawal mein nahi, aur Keep.carry use wapas rakhta hai
      seoAnswer = 'good';
      kinds.length = 0;
      const Keep = require('../worker/lib/seokeep');
      const own = 'Mera Apna Title - Janwaron Ki Adalat Ka Sach';
      const base = caseVideo();
      const withOwner = { ...base, seo: { titles: [own, LAWS[1], LAWS[2]], auto_titles: [...LAWS], chosen_title: 0, description: 'x', auto_description: 'x', key: Keep.scriptKey(base), thumbnails: [], chosen_thumb: 0 } };
      const { out: redo } = await quiet(() => Seo.seoStep(withOwner, settings, { redo: true }));
      if (!kinds.includes('titlecheck') || prompts.titlecheck.includes(LAWS[0]) || !prompts.titlecheck.includes(`2. ${LAWS[1]}`) || redo.titles[0] !== own || redo.chosen_title !== 0) fail(`Redo SEO: owner ka title jaancha gaya ya nahi raha (${redo.titles.join(' | ')})`);
    } finally {
      M.llm = real;
    }
  }],
];

/* ------------------------------------------------ Hindi naamon ki likhai */

const NAMES = { 'Venona project': 'वेनोना प्रोजेक्ट', 'Arlington Hall': 'आर्लिंगटन हॉल' };
const HN_LINES = [
  { id: 'L1', text_ur: 'وینونا کا راز امریکہ میں کھلا۔', text_roman: 'Venona ka raaz America mein khula.' },
  { id: 'L2', text_ur: 'آرلنگٹن ہال میں کوڈ توڑے گئے۔', text_roman: 'Arlington Hall mein code tode gaye.' },
];
const HN_HI = { L1: 'वेनोना का राज़ अमेरिका में खुला।', L2: 'आर्लिंगटन हॉल में कोड तोड़े गए।' };
// purane code (main 98b6cde) ke sawal ke nishan, isi input par nape hue (2026-12-18, is kaam se pehle)
const PIN = {
  seo: '369a21c08a0ff31938a1226eec5916877800bdca', // prompts.seo (seoPinInput) — hindiNames ke baghair (2026-12-18 feat/deen: Islami SEO sawal, thumb_scenes nahi)
  hindiNames: '16a8e684276326eaed9721fbf1358a3c077560c6', // prompts.hindi naamon ke saath — naye do hisse hata kar yahi (2026-12-18 feat/deen: Islami sawal, ayat ka tarjuma, adab)
  hindiNone: 'b10a9fe1e1329419698c55ebc23bc029537d82ea', // prompts.hindi naam ke baghair (2026-12-18 feat/deen)
};
const seoPinInput = () => ({
  idea: { title_roman: 'Janwaron Ke 5 Hairan Kun Qawaneen', title_en: '5 Bizarre Animal Laws', category: 'gk', angle: 'Janwaron ke muqadme' },
  script: { title_working: 'Janwaron Ke 5 Hairan Kun Qawaneen', title_en: '5 Bizarre Animal Laws', promise: 'Paanch adalati muqadme', lines: [{ id: 'L1', section: 'hook', text_roman: 'Kya aap jante hain ke ek murghi par muqadma chala?' }, { id: 'L2', section: 'body1', text_roman: 'Basel mein 1474 mein ek murgh ko saza hui.' }], chapters: [{ line: 'L2', label: '1. Basel ka murgh' }], shorts: [{ title_roman: 'Murgh par muqadma' }] },
  channel: { name: 'Sad e Alvi' },
});
// Venona ki video ki shakal: AI ne "वेरोना" (Verona) likha; "वेनिस" (Venice), "रोना", "प्रोजेक्टों" aam lafz / doosri shakal hain
const VERONA = () => ({
  topic_hindi: 'वेरोना प्रोजेक्ट',
  hindi_title: 'वेरोना प्रोजेक्ट का राज़: अमेरिका ने सोवियत जासूस कैसे पकड़े',
  hindi_description: 'वेरोना प्रोजेक्ट में आर्लिंग्टन हॉल के लोगों ने कोड तोड़े। यह इटली का शहर वेनिस नहीं, कोई रोना नहीं, बस प्रोजेक्टों की बात।',
  hindi: { title: 'वेरोना', description: 'x' },
  tags: ['venona project', 'वेरोना प्रोजेक्ट', 'वेनोना प्रोजेक्ट', 'soviet spies'],
  spellings: ['venona', 'वेरोना'],
  titles: ['Venona Project Ki Kahani - How America Caught Soviet Spies'],
});

async function runAll(list, what) {
  for (const [name, fn] of list) {
    try {
      await fn();
    } catch (e) {
      throw new Error(`${what} — ${name}: ${e.message}`);
    }
  }
}

async function titleMatch() {
  await runAll(TITLE_CASES, 'title ka mel');
  console.log(`title ka mel (titlecheck): ${TITLE_CASES.length} cases — "5 … Laws" par 5 muqadme → title, thumbnail aur Hindi title badle; achha wohi; titleFault / na diya wada / 3 lafz wali tabdeeli rad; ghalti / khaali / der = wohi; owner ka title nahi; makeSeo + Redo SEO ka rasta, sirf script par sawal nahi`);
}

module.exports = { titleMatch, TITLE_CASES };
