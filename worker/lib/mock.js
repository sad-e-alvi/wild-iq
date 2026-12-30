'use strict';
/**
 * mock.js — MOCK=1: no money, no API. Fake AI answers, fake voice, fake AI pictures and a fake picture check.
 * With ffmpeg (GitHub Actions selftest) real small test pictures / sounds are made so the whole render is tested.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const F = require('./ffmpeg');

const MOCK_DIR = path.join(os.tmpdir(), 'dx-mock');

const IDEAS = [
  { id: 'i1', title_roman: '3 Kitchen Hacks That Save You Time', title_en: '3 Kitchen Hacks That Save You Time', category: 'kitchen', topic: 'Cooking shortcuts', kind: 'evergreen', angle: 'Three quick tricks with things you already have', why_now: 'Everyone wants less time cleaning up', hook: 'Is your kitchen always a mess after cooking?', products: ['microfiber cloth', 'silicone ice cube tray', 'rubber bands'], search_terms: ['kitchen hacks', 'microwave cleaning lemon'], score: 88 },
  { id: 'i2', title_roman: '5 Cleaning Tricks for a Spotless Bathroom', title_en: '5 Cleaning Tricks for a Spotless Bathroom', category: 'cleaning', topic: 'Stain removal tricks', kind: 'evergreen', angle: 'One product at a time, no scrubbing', why_now: '', hook: 'Hard water stains on your tap again?', products: ['baking soda', 'spray bottle'], search_terms: ['bathroom cleaning hacks'], score: 84 },
  { id: 'i3', title_roman: '7 iPhone Features You Never Knew', title_en: '7 iPhone Features You Never Knew', category: 'tech', topic: 'iPhone tricks', kind: 'evergreen', angle: 'Built-in features, no apps', why_now: '', hook: 'Your iPhone can do this?', products: [], search_terms: ['iphone tricks'], score: 78 },
  { id: 'i4', title_roman: '6 Packing Hacks for Carry-On Only', title_en: '6 Packing Hacks for Carry-On Only', category: 'travel', topic: 'Suitcase packing tricks', kind: 'evergreen', angle: 'Fit a week into one bag', why_now: '', hook: 'Can a week of clothes fit in one small bag?', products: ['packing cubes'], search_terms: ['carry on packing hacks'], score: 72 },
  { id: 'i5', title_roman: '5 Money-Saving Habits That Add Up', title_en: '5 Money-Saving Habits That Add Up', category: 'money', topic: 'Daily money-saving tips', kind: 'evergreen', angle: 'Small daily habits', why_now: '', hook: 'Where does your money go every month?', products: [], search_terms: ['money saving tips'], score: 70 },
];

/*
 * Mock script (MOCK, selftest): "3 Kitchen Hacks That Save You Time" — a numbered list: hook, intro, three hacks
 * (body1, body2, climax: each starts with its spoken announcement "Number one: …"), the subscribe line, recap, outro.
 * Step lines carry step 1 / 2 and the card "STEP 1" / "STEP 2"; the result line "AFTER".
 */
const sc = (scene, card = '') => ({ type: 'scene', scene, card });
const LINES = [
  ['hook', 'Is your kitchen always a mess after cooking?', 'curious', 0, sc('Close-up of a messy kitchen counter with dirty bowls and crumbs, bright morning light')],
  ['hook', 'Here are 3 kitchen hacks that save you time every single day.', 'curious', 0, sc('Hands wiping a clean white kitchen counter with a cloth')],
  ['intro', 'All you need are things you already have at home.', 'calm', 0, sc('A lemon, an ice cube tray and rubber bands on a wooden table')],
  ['body1', 'Number one: The lemon microwave clean.', 'curious', 0, sc('Close-up of a lemon cut in half on a cutting board')],
  ['body1', 'Cut a lemon in half and squeeze it into a bowl of water.', 'calm', 1, sc('Hands squeezing half a lemon into a glass bowl of water', 'STEP 1')],
  ['body1', 'Microwave the bowl for 3 minutes, then wipe the steam off with a cloth.', 'calm', 2, sc('Hands wiping the inside of a microwave with a microfiber cloth', 'STEP 2')],
  ['body1', 'The dried stains wipe off in one pass, and it smells fresh.', 'warm', 0, sc('A clean, shiny microwave inside, door open', 'AFTER')],
  ['cta', 'Subscribe if you want a new useful hack every day.', 'warm', 0, sc('A hand tapping a phone screen on a kitchen counter')],
  ['body2', 'Number two: The frozen herb cubes.', 'curious', 0, sc('Fresh green herbs on a white plate')],
  ['body2', 'Chop fresh herbs and put them in an ice cube tray.', 'calm', 1, sc('Hands placing chopped herbs into a silicone ice cube tray', 'STEP 1')],
  ['body2', 'Cover them with olive oil and freeze them for later.', 'calm', 2, sc('Olive oil being poured over herbs in an ice cube tray', 'STEP 2')],
  ['climax', 'Number three: The rubber band jar opener.', 'curious', 0, sc('A glass jar with a stuck metal lid on a counter')],
  ['climax', 'Wrap a thick rubber band around a stuck lid and twist.', 'calm', 1, sc('Hands wrapping a rubber band around a jar lid and twisting it open', 'STEP 1')],
  ['recap', 'The lemon clean and the herb cubes save me the most time.', 'warm', 0, sc('A clean kitchen counter with a bowl of lemons')],
  ['outro', 'Which hack will you try first? See you in the next one.', 'warm', 0, sc('Hands placing a clean plate on a shelf')],
].map((l, i) => ({ id: `L${i + 1}`, section: l[0], text: l[1], text_ur: l[1], text_roman: l[1], mood: l[2], ...(l[3] ? { step: l[3] } : {}), visual: l[4] }));

const DATA = {
  seotr: { es: { titles: ['5 trucos de cocina que funcionan'], description: 'Trucos sencillos para tu cocina.' }, hi: { titles: ['रसोई के 5 टिप्स'], description: 'आसान टिप्स।' }, ar: { titles: ['English only'], description: 'x' } }, // ar: ghalat likhai = nahi lagta
  topics: { ideas: IDEAS },
  trending: { ideas: [
    { from: [1], animals: ['lion'], title_en: 'Lion Teeth Are Longer Than Your Finger', category: 'predators', angle: 'How long a lion canine really is.', hook: 'A lion tooth is longer than your finger.', search_terms: ['lion teeth'] },
    { from: [2], animals: ['gorilla', 'bear'], title_en: 'Gorilla vs Grizzly: Who Is Heavier?', category: 'versus', angle: 'The weights side by side.', hook: 'One of them weighs twice as much.', search_terms: ['gorilla vs bear'] },
    { from: [3], animals: ['hippo'], title_en: 'Why Hippo Sweat Looks Red', category: 'danger', angle: 'The red fluid protects the skin.', hook: 'Hippos sweat red.', search_terms: ['hippo facts'] },
  ] },
  entities: { wikipedia: ['Lemon', 'Microwave oven'] },
  plan: {
    title_en: '3 Kitchen Hacks That Save You Time',
    title_changed: false,
    promise: 'Three kitchen hacks with things you already have that save time every day',
    parts: [
      { section: 'hook', heading: 'A messy kitchen', beats: ['The problem', 'Three hacks'], turn: 'What you need' },
      { section: 'intro', heading: 'What you need', beats: ['Things at home'], turn: 'The first hack' },
      { section: 'body1', heading: '1. Lemon microwave clean', beats: ['NUMBER 1: Lemon microwave clean', 'STEP 1: lemon in water', 'STEP 2: microwave 3 minutes and wipe', 'Result: stains wipe off'], turn: 'Next' },
      { section: 'body2', heading: '2. Frozen herb cubes', beats: ['NUMBER 2: Frozen herb cubes', 'STEP 1: herbs in a tray', 'STEP 2: oil and freeze'], turn: 'The last one' },
      { section: 'climax', heading: '3. Rubber band jar opener', beats: ['NUMBER 3: Rubber band jar opener', 'STEP 1: band around the lid and twist'], turn: '' },
      { section: 'recap', heading: 'Recap', beats: ['The two most useful'], turn: '' },
      { section: 'outro', heading: 'Your turn', beats: ['Which one first?', 'Goodbye'], turn: '' },
    ],
    products: ['microfiber cloth', 'silicone ice cube tray', 'rubber bands'],
    comment_question: 'Which kitchen hack will you try first?',
  },
  // write: answered per question from the WRITE NOW sections (writeAnswer below), like a real AI
  fixurdu: { lines: [] },
  clips: { picks: {} },
  // on-screen graphics (lib/fx.js): the opening question, a big number, the list's number cards
  fx: {
    cold_text: 'KITCHEN ALWAYS A MESS?',
    numbers: [{ line: 'L6', num: '3', unit: 'MINUTES', say: '3 minutes' }],
    items: [
      { line: 'L4', n: 1, name: 'LEMON MICROWAVE CLEAN', sub: '' },
      { line: 'L9', n: 2, name: 'FROZEN HERB CUBES', sub: '' },
      { line: 'L12', n: 3, name: 'RUBBER BAND JAR OPENER', sub: '' },
    ],
  },
  research: {
    title_check: { claim: 'Three kitchen hacks that save time', verdict: 'true', explain: 'Lemon steam loosens microwave splatter; frozen herbs in oil keep for months; a rubber band adds grip to a lid.' },
    summary: 'Three simple kitchen hacks: steam-clean a microwave with lemon water, freeze herbs in oil in an ice cube tray, and open a stuck jar with a rubber band for grip.',
    hacks: [
      { name: 'Lemon microwave clean', needs: ['lemon', 'bowl of water', 'cloth'], steps: ['Squeeze a lemon into a bowl of water', 'Microwave 3 minutes', 'Wipe'], result: 'Stains wipe off easily', why: 'The steam softens dried food', safety: 'Let the bowl cool before taking it out', source: 'https://example.org/microwave-lemon', confidence: 'high', myth: false },
      { name: 'Frozen herb cubes', needs: ['herbs', 'ice cube tray', 'olive oil'], steps: ['Chop herbs', 'Put in tray', 'Cover with oil and freeze'], result: 'Ready herbs for months', why: 'Oil protects the leaves from freezer burn', safety: '', source: 'https://example.org/herb-cubes', confidence: 'high', myth: false },
      { name: 'Rubber band jar opener', needs: ['rubber band'], steps: ['Wrap a band around the lid', 'Twist'], result: 'The lid opens', why: 'More grip', safety: '', source: 'https://example.org/jar', confidence: 'high', myth: false },
    ],
    facts: [
      { fact: 'Steam from heated water loosens dried food splatter.', source: 'https://example.org/steam', confidence: 'high' },
      { fact: 'Herbs frozen in oil keep their flavour for months.', source: 'https://example.org/herbs', confidence: 'high' },
    ],
    products: ['microfiber cloth', 'silicone ice cube tray', 'rubber bands'],
    open_questions: [],
    sensitivity: { notes: 'Let hot bowls cool.' },
  },
  script: {
    title_working: '3 Kitchen Hacks That Save You Time',
    lines: LINES,
    chapters: [{ line: 'L1', label: 'A messy kitchen' }, { line: 'L4', label: '1. Lemon microwave clean' }, { line: 'L9', label: '2. Frozen herb cubes' }, { line: 'L12', label: '3. Rubber band jar opener' }],
    shorts: [{ title_roman: 'Clean your microwave with a lemon', hook: 'MICROWAVE CLEAN IN 3 MIN', from: 'L4', to: 'L7' }, { title_roman: 'Frozen herb cubes', hook: 'HERBS THAT LAST MONTHS', from: 'L9', to: 'L11' }],
    products: ['microfiber cloth', 'silicone ice cube tray', 'rubber bands'],
    comment_question: 'Which kitchen hack will you try first?',
  },
  // SEO: lib/suggest.js mock search finds nothing delivered, so main_pick 0 and the AI's own topic_phrase is used
  seo: {
    titles: ['3 Kitchen Hacks That Save You Time', 'How to Clean a Microwave With Just a Lemon', 'Open Any Stuck Jar With a Rubber Band'],
    description: 'These kitchen hacks save you time every day with things you already have.\nLearn the lemon microwave clean, frozen herb cubes and an easy jar opener.\n\nSteam from lemon water loosens dried food, herbs frozen in oil stay fresh, and a rubber band gives you grip.',
    tags: ['kitchen hacks', 'microwave cleaning', 'lemon hack', 'herb storage', 'jar opener', 'life hacks'],
    hashtags: ['#KitchenHacks', '#LifeHacks', '#Kitchen'],
    phrases: [{ n: 1, delivered: false, why: 'about another subject' }, { n: 2, delivered: false, why: 'about another subject' }, { n: 3, delivered: false, why: 'about another subject' }, { n: 4, delivered: false, why: 'about another subject' }],
    main_pick: 0,
    topic_phrase: 'kitchen hacks that save time',
    secondary_phrases: ['clean microwave with lemon', 'freeze herbs in oil', 'open stuck jar'],
    learn: ['Clean a microwave with lemon steam', 'Freeze herbs in oil for months', 'Open a stuck jar with a rubber band'],
    spellings: ['kitchen tips and tricks', 'kitchen life hacks'],
    playlist: 'Kitchen & Cooking Hacks',
    pinned_comment: 'Which kitchen hack will you try first?',
    thumb_texts: ['KITCHEN HACKS', 'TIME SAVERS', 'EASY TRICKS'],
    shorts: [{ title: 'Clean your microwave with a lemon #Shorts', description: 'Steam does the work. Full video on the channel.' }, { title: 'Herbs that last for months #Shorts', description: 'Freeze them in oil. Full video on the channel.' }],
    end_tease: 'Next: 5 cleaning tricks for a spotless bathroom',
  },
};

/** write: the lines of the sections under "WRITE NOW" (and the cta line when asked), like a real AI answer */
const writeAnswer = (prompt) => {
  const m = /WRITE NOW: ([^\n—]+)/.exec(String(prompt || ''));
  const want = new Set((m ? m[1] : '').split(',').map((x) => x.trim()).filter(Boolean));
  if (/exactly one line with section "cta"/.test(String(prompt || ''))) want.add('cta');
  const got = LINES.filter((l) => want.has(l.section)).map(({ id, ...l }) => l);
  return { lines: got, shorts: got.length >= 4 ? [{ from: 1, to: Math.min(4, got.length), title_roman: 'Clean your microwave with a lemon', hook: 'MICROWAVE CLEAN IN 3 MIN' }] : [] };
};

/* ---- Short only (worker/steps/short.js) ---- */
const SHORT_LINES = [
  ['hook', 'Your microwave can clean itself in 3 minutes.', 'curious', 0, { ...sc('Close-up of a dirty microwave inside'), card: '3 MIN' }],
  ['body', 'You need one lemon and a bowl of water.', 'calm', 0, sc('A lemon and a glass bowl of water on a counter', 'YOU NEED: LEMON, BOWL')],
  ['body', 'Squeeze the lemon into the water and drop the halves in.', 'calm', 1, sc('Hands squeezing a lemon into a bowl of water', 'STEP 1')],
  ['body', 'Microwave it for 3 minutes and leave the door shut.', 'calm', 2, sc('A bowl of water steaming inside a microwave', 'STEP 2')],
  ['body', 'Wipe the inside with a cloth.', 'calm', 3, sc('Hands wiping a microwave with a microfiber cloth', 'STEP 3')],
  ['payoff', 'The stains come off in one wipe, and it smells fresh.', 'warm', 0, sc('A clean shiny microwave inside', 'AFTER')],
  ['outro', 'Did you know this one?', 'curious', 0, sc('A clean kitchen with a bowl of lemons')],
].map((l) => ({ section: l[0], text: l[1], mood: l[2], ...(l[3] ? { step: l[3] } : {}), visual: l[4] }));
DATA.shortscript = { title_roman: 'Clean Your Microwave With a Lemon', title_en: 'Clean Your Microwave With a Lemon', hook_text: 'MICROWAVE CLEAN IN 3 MIN', category: 'kitchen', lines: SHORT_LINES, products: ['microfiber cloth', 'lemon squeezer'], comment_question: 'Did you know this one?' };
// Quiz wali akeli Short (MOCK_QUIZ=1: selftest "short-quiz" aur tests): pehli line sawal + options jaanwar — render ke
// chalte khane (render.js panels) isi se muft test hote hain. Baatein sach hain (octopus: 3 dil, neela khoon).
const QUIZ_SHORT_LINES = [
  ['hook', 'Guess in 3 seconds: which animal has three hearts? A shark, an octopus or a jellyfish?', 'curious', sc('Three sea animals in clear blue water'), { q: 'WHICH ANIMAL HAS 3 HEARTS?', options: ['SHARK', 'OCTOPUS', 'JELLYFISH'], answer: 1, fact: '3 HEARTS' }],
  ['body', 'The octopus! It has three hearts and blue blood.', 'excited', sc('An octopus swimming over a coral reef')],
  ['body', 'Two of the hearts pump blood through the gills.', 'calm', sc('Close-up of an octopus breathing', 'HOW IT WORKS')],
  ['body', 'The third heart pumps it to the rest of the body.', 'calm', sc('An octopus crawling on the sea floor')],
  ['body', 'That third heart stops when the octopus swims.', 'curious', sc('An octopus jetting through open water', 'DID YOU KNOW?')],
  ['payoff', 'That is why an octopus would rather crawl than swim.', 'warm', sc('An octopus walking across the sand')],
  ['outro', 'Did you guess it right? Tell me in the comments.', 'curious', sc('An octopus looking at the camera')],
].map((l) => ({ section: l[0], text: l[1], mood: l[2], visual: l[3], ...(l[4] ? { quiz: l[4] } : {}) }));
DATA.shortscriptQuiz = { title_roman: 'Why Octopuses Have Three Hearts', title_en: 'Why Octopuses Have Three Hearts', hook_text: 'THREE HEARTS', category: 'ocean', lines: QUIZ_SHORT_LINES, products: [], comment_question: 'Did you guess it right?' };
// True or False? (MOCK_QUIZ=2) aur Who Wins? (MOCK_QUIZ=3): wohi Short, pehli do lines alag
// bani hui Short mein quiz jorna (steps/short.js addQuiz): AI ki ek nayi pehli line
DATA.shortquiz = { text: 'Guess in 3 seconds: which animal has three hearts? A shark, an octopus or a jellyfish?', mood: 'curious', scene: 'An octopus swimming slowly over a coral reef in clear blue water', quiz: { q: 'WHICH ANIMAL HAS 3 HEARTS?', options: ['SHARK', 'OCTOPUS', 'JELLYFISH'], answer: 1, fact: '3 HEARTS' } };
const quizVariant = (first, second, title) => ({ ...DATA.shortscriptQuiz, title_roman: title, title_en: title, lines: [{ ...QUIZ_SHORT_LINES[0], text: first.text, quiz: first.quiz }, { ...QUIZ_SHORT_LINES[1], text: second }, ...QUIZ_SHORT_LINES.slice(2)] });
DATA.shortscriptTf = quizVariant({ text: 'True or false: an octopus has three hearts?', quiz: { q: 'AN OCTOPUS HAS 3 HEARTS?', options: ['TRUE', 'FALSE'], answer: 0 } }, 'True! An octopus has three hearts and blue blood.', 'True or False: Octopus Hearts');
DATA.shortscriptVs = quizVariant({ text: 'Guess in 3 seconds: who has more hearts, the octopus or the shark?', quiz: { q: 'WHO HAS MORE HEARTS?', options: ['OCTOPUS', 'SHARK'], answer: 0, fact: '3 HEARTS' } }, 'The octopus! It has three hearts and blue blood.', 'Octopus vs Shark: Hearts');
const QUIZ_KEY = { 1: 'shortscriptQuiz', 2: 'shortscriptTf', 3: 'shortscriptVs' };
const LONG_QUIZ = {
  4: { q: 'WHICH ANIMAL HAS 3 HEARTS?', options: ['SHARK', 'OCTOPUS', 'JELLYFISH'], answer: 1, fact: '3 HEARTS' },
  5: { q: 'WHO HAS MORE HEARTS?', options: ['OCTOPUS', 'SHARK'], answer: 0, fact: '3 HEARTS' },
  6: { q: 'AN OCTOPUS HAS 3 HEARTS?', options: ['TRUE', 'FALSE'], answer: 0 },
};
DATA.shortseo = {
  title: 'Clean Your Microwave With Just a Lemon',
  description: 'Clean a microwave in 3 minutes with lemon steam, no scrubbing.\nDid you know this one?',
  hashtags: ['#Shorts', '#KitchenHacks', '#LifeHacks', '#CleaningHacks'],
  tags: ['microwave cleaning hack', 'lemon hack', 'kitchen hacks', 'cleaning tips', 'life hacks', 'how to clean microwave'],
  pinned_comment: 'Did you know this one?',
};

// title check (lib/titlecheck.js): the mock titles are true — every one "ok"
DATA.titlecheck = { titles: [1, 2, 3].map((n) => ({ n, ok: true, why: '', fix: '' })), thumbs: [1, 2, 3].map((n) => ({ n, ok: true, why: '', fix: '' })) };

/*
 * The safety second pass (lib/safety.js): every hack "H<n>: name — text" in the question is ok, except one whose text
 * says MOCKUNSAFE (tests use it to see a hack dropped), and one whose text says MOCKTIP gets a safety tip.
 */
const safetyAnswer = (prompt) => ({
  checks: [...String(prompt || '').matchAll(/^(H\d+): (.*)$/gm)].map((m) => {
    const bad = /MOCKUNSAFE/.test(m[2]);
    return { id: m[1], works: !bad, safe: !bad, ok: !bad, why: bad ? 'mock: not safe' : '', fix: /MOCKTIP/.test(m[2]) ? 'let the bowl cool before you take it out' : '' };
  }),
});

/* ---- the owner's own script ("Paste your script", steps/script.js ownScript): one line per text line, words kept ---- */
const ownAnswer = (prompt) => {
  const text = (/<<<\n([\s\S]*?)\n>>>/.exec(String(prompt || '')) || [])[1] || '';
  const first = /This is part 1 of|^(?![\s\S]*This is part)/.test(String(prompt || ''));
  return {
    lines: text.split('\n').map((t) => t.trim()).filter(Boolean).map((t, i) => {
      const plain = t.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      return { section: first && i < 2 ? 'hook' : 'body1', text: plain, mood: 'calm', visual: { type: 'scene', scene: 'Close-up of hands working on a bright kitchen counter', card: '' } };
    }),
  };
};
/* ---- the owner's own Short (steps/short.js writeOwn): only the fields around the owner's lines ---- */
const ownShortAnswer = (prompt) => ({
  hook_text: 'CROWS NEVER FORGET', category: 'birds', products: ['bird book'], comment_question: 'Would you trust a crow?', quiz: null,
  lines: [...String(prompt || '').matchAll(/^(L\d+): /gm)].map((m) => ({ id: m[1], mood: 'curious', scene: 'An American crow looking at the camera on a branch', card: m[1] === 'L4' ? 'DID YOU KNOW?' : '' })),
});
DATA.ownextras = { title_working: '', chapters: [{ line: 'L1', label: 'Start' }, { line: 'L5', label: 'The hack' }], shorts: [{ title_roman: 'First Short', hook: 'A QUICK HACK', from: 'L1', to: 'L4' }], products: ['microfiber cloth'], comment_question: 'Will you try this?' };

const llm = (kind, { prompt } = {}) => {
  const data = kind === 'write' ? writeAnswer(prompt) : kind === 'safety' ? safetyAnswer(prompt) : kind === 'ownlines' ? ownAnswer(prompt) : kind === 'ownshort' ? ownShortAnswer(prompt) : JSON.parse(JSON.stringify(DATA[kind === 'shortscript' && QUIZ_KEY[process.env.MOCK_QUIZ] ? QUIZ_KEY[process.env.MOCK_QUIZ] : kind] || {}));
  // lambi video ke quiz ka muft test (selftest "long-animal" / "long-vs" / "long-tf"): har cheez ke elaan ke baad wali
  // line par quiz — render ke chalte khane (saath saath) aur paimana isi se test hote hain
  const lq = LONG_QUIZ[process.env.MOCK_QUIZ];
  if (lq && (kind === 'write' || kind === 'script') && Array.isArray(data.lines)) data.lines = data.lines.map((l) => (/^body[12]$/.test(l.section) && l.step === 1 ? { ...l, quiz: lq } : l));
  return { data, sources: kind === 'research' ? [{ url: 'https://en.wikipedia.org/wiki/Lemon', title: 'Wikipedia' }] : [], model: 'mock' };
};

/** Fake net: nothing is fetched in MOCK (every URL answers 404) */
async function fetch() {
  const body = 'not found';
  return { status: 404, ok: false, text: async () => body, json: async () => JSON.parse('{}') };
}

const signals = () => ({
  trends: [{ title: 'Pakistan vs India', traffic: '200K+' }, { title: 'GTA 6', traffic: '100K+' }],
  competitors: [{ channel: 'Reality Tv', title: 'Scary Videos that you should Not Watch Alone', views: 221046, ratio: 1.9 }, { channel: 'Haider Tv', title: 'Why No Super Cars In Pakistan?', views: 554102, ratio: 2.9 }],
  news: [{ title: 'Karachi mein barish', source: 'BBC Urdu' }],
  wiki: [{ title: 'Malaysia Airlines Flight 370', views: 90000 }],
  yt_trending: [],
  at: new Date().toISOString(),
});

const voices = () => [
  { id: 'mock-narr-1', name: 'Adam', gender: 'male', age: 'middle_aged', accent: 'American', use: 'narrative_story', style: 'friendly', english: true, preview: '' },
  { id: 'mock-narr-2', name: 'Liam', gender: 'male', age: 'young', accent: 'British', use: 'conversational', style: 'warm', english: true, preview: '' },
  { id: 'mock-f', name: 'Sarah', gender: 'female', age: 'young', accent: 'American', use: 'narrative_story', style: 'clear', english: true, preview: '' },
  { id: 'mock-es', name: 'Mateo', gender: 'male', age: 'young', accent: 'Spanish', use: 'narrative_story', style: 'warm', english: false, preview: '' },
];

/* ------------------------------------------------- nakli media (ffmpeg ho to asli chhoti files) */

function wavSilence(sec) {
  const rate = 8000;
  const n = Math.round(sec * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

async function tts(text) {
  const sec = Math.max(1.5, Math.min(12, String(text).split(/\s+/).length * 0.42));
  if (!F.available()) return { buffer: wavSilence(sec), model: 'mock' };
  fs.mkdirSync(MOCK_DIR, { recursive: true });
  const out = `tts_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.mp3`;
  // dono siron par 0.3s khamoshi (asli awaaz ki files ki tarah), taake selftest mein render ki "awaaz ki safai" kuch kaate
  const tone = (sec - 0.6).toFixed(2);
  await F.run(['-f', 'lavfi', '-i', `sine=frequency=${180 + (text.length % 7) * 20}:sample_rate=44100:duration=${tone}`, '-t', sec.toFixed(2), '-af', 'volume=0.25,tremolo=f=3.5:d=0.6,adelay=300,apad=pad_dur=0.3', '-c:a', 'libmp3lame', '-b:a', '96k', out], MOCK_DIR);
  const buffer = fs.readFileSync(path.join(MOCK_DIR, out));
  fs.unlinkSync(path.join(MOCK_DIR, out));
  return { buffer, model: 'mock' };
}

/* ------------------------------------------------- nakli AI tasveerein (package B, 2026-12-18) */

const zlib = require('zlib');
/** CRC32 (PNG ke tukron ke liye) */
function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
/**
 * ffmpeg ke baghair (laptop ka check) chhoti asli PNG: rangeen khane (test pattern), har n par rang alag — taake
 * "nakli tasveer" dekhte hi pehchani jaye. 64x36.
 */
function testPng(n = 0) {
  const w = 64;
  const h = 36;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  const hue = [[200, 60, 60], [60, 160, 90], [70, 90, 200], [200, 170, 60]][n % 4];
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const on = (Math.floor(x / 8) + Math.floor(y / 6)) % 2 === 0;
      const o = y * (w * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = on ? hue[k] : 240;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bit
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const made = new Map();
/** ffmpeg ho to 1024x576 ki asli JPEG (testsrc2 + rang + "AI scene n"), ek dafa bana kar rakhi hui */
function testJpeg(n, label) {
  const name = `scene_${label}_${n}.jpg`;
  if (!made.has(name)) {
    made.set(name, (async () => {
      fs.mkdirSync(MOCK_DIR, { recursive: true });
      if (!fs.existsSync(path.join(MOCK_DIR, name))) await F.run(['-f', 'lavfi', '-i', 'testsrc2=s=1024x576:r=1:d=1', '-vf', `hue=h=${n * 90},drawtext=text='${label} ${n}':fontsize=56:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2`, '-frames:v', '1', '-q:v', '4', name], MOCK_DIR);
      return path.join(MOCK_DIR, name);
    })());
  }
  return made.get(name);
}
const pick = (s) => parseInt(require('crypto').createHash('sha1').update(String(s)).digest('hex').slice(0, 4), 16) % 4;

/** AI.drawScene ki jagah: prompt ke hisaab se 4 mein se ek test pattern. Net nahi, kharch nahi (neurons 0). */
async function draw({ prompt, width = 1024, height = 576 } = {}) {
  const n = pick(prompt);
  const buf = F.available() ? fs.readFileSync(await testJpeg(n, 'AI scene')) : testPng(n);
  return { buf, model: 'mock', neurons: 0, width, height };
}

/** Tasveer ki jaanch (Gemini vision) ki jagah: sab theek, koi insaan nahi */
function vision(items) {
  return { verdicts: (items || []).map((_, n) => ({ n, ok: true, why: '', people: false })) };
}

/** stock.placePhotos ki jagah: ffmpeg ho to ek nakli "jagah ki photo" (file: link), warna kuch nahi (phir AI ki tasveer) */
async function placePhotos(place) {
  if (!F.available() || !String(place || '').trim()) return [];
  const file = await testJpeg(pick(place), 'place photo');
  return [{ kind: 'image', url: `file:${file}`, w: 1024, h: 576, thumb: '', title: `${place}.jpg`, source: 'Wikimedia Commons', credit: 'test, CC0', page: '' }];
}

/** YouTube ki nakli "chalti hui Shorts" (youtube.runningShorts MOCK mein) */
function runningShorts() {
  const at = new Date(Date.now() - 6 * 864e5).toISOString();
  return [
    { id: 'mocktrend01', title: 'This Lion Scared Everyone #shorts', channel: 'Mock Wild', channel_id: 'c1', at, views: 2400000, secs: 31 },
    { id: 'mocktrend02', title: 'Could a Gorilla Beat a Bear?', channel: 'Mock Wild', channel_id: 'c1', at, views: 910000, secs: 44 },
    { id: 'mocktrend03', title: 'Never Swim Near a Hippo', channel: 'Mock Zoo', channel_id: 'c2', at, views: 330000, secs: 28 },
  ];
}

module.exports = { runningShorts, llm, fetch, signals, voices, tts, draw, vision, placePhotos, testPng, IDEAS, LINES, MOCK_DIR };
