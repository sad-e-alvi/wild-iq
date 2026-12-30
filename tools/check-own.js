'use strict';
/**
 * tools/check-own.js — "Paste your script" (2026-12-20): malik ki apni script se video.
 * MOCK: AI (mock.js ownAnswer) har sitar ko ek line banata hai; ayat / hadith ka sirf hawala, matn aur jaanch deen.js ka.
 */
process.env.MOCK = '1';
const fail = (m) => {
  throw new Error(`ownScript: ${m}`);
};

async function ownFlow() {
  const S = require('../worker/lib/state');
  const Sc = require('../worker/steps/script');
  const P = require('../worker/lib/prompts');
  const settings = await S.getSettings();

  // hisse: paragraph ke kinare, had se lamba paragraph jumlon par, kuch gum nahi
  const long = Array.from({ length: 90 }, (_, i) => `Yeh paragraph number ${i + 1} hai aur is mein kahani ki ek baat hai jo aage barhti hai.`).join('\n\n');
  const parts = Sc.ownParts(long);
  if (parts.length < 2 || parts.some((p) => p.length > 3500)) fail(`hisse ghalat: ${parts.map((p) => p.length)}`);
  if (parts.join('\n').replace(/\s+/g, ' ') !== long.replace(/\s+/g, ' ')) fail('hisson mein matn badla ya gum hua');
  const one = Sc.ownParts('Yeh ek lamba jumla hai jo baar baar aata hai۔ '.repeat(200)); // ek hi paragraph, 9,000+ harf
  if (one.length < 3 || one.some((p) => p.length > 3500)) fail('lamba paragraph jumlon par nahi kata');

  // prompt: malik ke alfaz, Bismillah nahi, ayat sirf yaqeeni hawale par
  const pr = P.ownLines({ title: 'Shab-e-Meraj', text: 'Ek line.', part: 2, parts: 3 });
  if (!/do not add, remove, shorten/.test(pr) || !/part 2 of 3/.test(pr) || !/do not start with hook/.test(pr)) fail('ownLines prompt ke qaide');

  // poora raasta: ayat bhari, ghalat hadith hati (aur dikhti), alfaaz malik ke, Shorts / chapters
  const text = [
    'Aaj hum ek mubarak raat ki baat karte hain jis ka zikr Quran mein hai.',
    'Yeh woh raat hai jab Allah ne apne bande ko ek azeem safar karaya.',
    'Allah Ta\'ala Surah Yusuf mein farmata hai:',
    'Jab Yusuf ne apne walid se kaha ke maine khwab dekha. (12:4)',
    'Yeh safar Masjid-e-Haram se Masjid-e-Aqsa tak tha.',
    'Wahan se aasmanon ka safar shuru hua.',
    'Har aasman par Anbiya se mulaqat hui.',
    'Isi safar mein namaz ka tohfa mila.',
    'Sahih Bukhari mein hai:',
    'Is safar mein ek aisi baat hui jo kitab mein nahi. (Bukhari 999999)',
    'Is waqia se sabaq: namaz ki hifazat karein.',
    'Ya Allah humein namaz ka paband bana de, Ameen.',
    'Comments mein batayein aap ne kya seekha. Allah Hafiz.',
  ].join('\n');
  const video = { id: 'own-test', idea: { title_roman: 'Shab-e-Meraj', category: 'seerat' }, own_script: { title: 'Shab-e-Meraj', text } };
  const s = await Sc.writeScript(video, settings, { minMinutes: 0.1 });
  const ay = s.lines.find((l) => l.quran);
  if (!ay || ay.quran.ref !== '12:4' || !ay.fixed || !ay.quran.arabic || ay.text_roman !== ay.quran.arabic) fail(`ayat nahi bhari: ${JSON.stringify(ay)}`);
  if (!s.own) fail('script par own nahi');
  if (s.lines.some((l) => /999999|kitab mein nahi/.test(l.text_roman))) fail('ghalat hadith ki line rahi');
  if (!s.deen?.dropped?.some((d) => /kitab mein nahi/.test(d.text))) fail('hati line deen.dropped mein nahi');
  const said = s.lines.filter((l) => !l.fixed).map((l) => l.text_roman).join(' ');
  for (const w of ['mubarak raat', 'Masjid-e-Aqsa', 'namaz ka tohfa', 'namaz ki hifazat']) if (!said.includes(w)) fail(`malik ke alfaz gum: ${w}`);
  if (!s.shorts.length || !s.chapters.length || !s.comment_question) fail('Shorts / chapters / sawal nahi');
  if (s.title_working !== 'Shab-e-Meraj') fail(`title malik ka nahi: ${s.title_working}`);

  // khaali script: saaf ghalti
  await Sc.writeScript({ ...video, own_script: { title: 'x', text: '   ' } }, settings).then(() => fail('khaali script chali'), () => null);
  // own_script na ho to robot wala raasta (ownScript nahi bulaya jata) — writeScript ki pehli line
  if (!/own_script\?\.text\) return finishScript\(await ownScript/.test(require('fs').readFileSync(require.resolve('../worker/steps/script'), 'utf8'))) fail('writeScript own ka raasta');
  // dashboard ka hukm: title / lambai ki ghalti, matn db mein, job ka naam; phir robot ka startOwn (alag din par, taake
  // aaj ki video "replaced" na ho) — record par own_script, idea ka title malik ka, db ka matn hat jata hai
  const { db } = require('../worker/lib/db');
  const Sys = require('../worker/lib/system');
  require('child_process').spawn = () => ({ unref() {} }); // API robot ko alag se na chalaye
  const call = (body) =>
    new Promise((resolve, reject) => {
      const res = { statusCode: 200, setHeader() {}, end(b) { (res.statusCode < 400 ? resolve : reject)(res.statusCode < 400 ? JSON.parse(b) : new Error(`${res.statusCode} ${b}`)); } };
      require('../api/index.js')({ method: 'POST', url: '/api/run', headers: {}, body }, res);
    });
  const refused = (body) => call(body).then(() => 'chal gaya', (e) => e.message);
  if (!/^400 .*title/.test(await refused({ action: 'make', topic: '', own_text: text }))) fail('title ke baghair chal gaya');
  if (!/^400 .*chhoti/.test(await refused({ action: 'make', topic: 'T', own_text: 'bohat chhoti' }))) fail('chhoti script chal gayi');
  if (!/^400 .*lambi/.test(await refused({ action: 'make', topic: 'T', own_text: 'a'.repeat(30001) }))) fail('had se lambi script chal gayi');
  const big = `${text}\n${'Yeh malik ki script ki aur baatein hain jo video mein aayengi. '.repeat(15)}`;
  const r = await call({ action: 'make', topic: 'Shab-e-Meraj', own_text: big });
  const job = (await Sys.listJobs(10)).find((j) => j.id === r.job);
  if (job?.detail !== 'Own script: Shab-e-Meraj') fail(`job ka naam: ${job?.detail}`);
  await Sys.finishJob(r.job, { ok: true });
  const key = (await db.keys('own:')).pop();
  const saved = key && (await db.get(key));
  if (!saved || saved.title !== 'Shab-e-Meraj' || saved.text !== big.trim()) fail('matn db mein nahi');
  const run = require('../worker/run');
  const v = await run.startFromIdea({ ideaId: key, date: '2030-01-07' });
  if (v.source !== 'own' || v.idea.title_roman !== 'Shab-e-Meraj' || !v.idea.own || v.own_script?.text !== big.trim()) fail(`record ghalat: ${JSON.stringify({ source: v.source, title: v.idea?.title_roman })}`);
  if (await db.get(key)) fail('db ka matn nahi hata');
  await run.startFromIdea({ ideaId: key, date: '2030-01-07' }).then(() => fail('purani (hati) script se video bani'), (e) => (/nahi mili/.test(e.message) ? null : fail(e.message)));
  await S.deleteVideo(v.id);
  await db.del('ideas:2030-01-07');
  console.log(`own script: hisse (${parts.length}), prompt ke qaide, ayat 12:4 bhari (Arabic + Jalandhari), ghalat hadith hati aur dikhti, malik ke alfaz wahi, Shorts / chapters, khaali par ghalti; API (title / lambai, db, job) aur robot ka record (own_script)`);
}

/**
 * "Paste your script" → Create Short (2026-12-29): malik ki paste ki hui poori script (title, Style, Hook, Main story, Ending,
 * instruction, advice). Bolne ke lafz bilkul malik ke, baqi kabhi bola nahi jata; hidayat clips tak pahunchti hai.
 */
const CROW = `American Crows Can Remember Human Faces for Years! 🐦😱

Style: Ajeeb Janwar / Animal Intelligence
Duration: 35–45 seconds
English script (AI ko dein)
Hook:

"What if a bird could recognize your face and remember you for years?"

Main story:

"Meet the American crow!

These incredibly intelligent birds can recognize individual human faces.

Scientists discovered that crows can remember people they consider dangerous, even years after an encounter.

But here's the amazing part...

They can also warn other crows about those people!

That means one crow's memory can influence an entire group.

Would you be careful around a bird that never forgets your face?"

Ending question: Would you trust a crow?

AI ke liye important instruction: Use real American crow footage throughout the video. Avoid using ravens or other unrelated birds.

Meri advice: Is baar first 2 seconds mein crow ka close-up zaroor dikhayein.`;
const CROW_SAID = [
  'What if a bird could recognize your face and remember you for years?',
  'Meet the American crow!',
  'These incredibly intelligent birds can recognize individual human faces.',
  'Scientists discovered that crows can remember people they consider dangerous, even years after an encounter.',
  "But here's the amazing part...",
  'They can also warn other crows about those people!',
  "That means one crow's memory can influence an entire group.",
  'Would you be careful around a bird that never forgets your face?',
  'Would you trust a crow?',
];

async function ownShortFlow() {
  const { parseOwn } = require('../worker/lib/ownshort');
  const Short = require('../worker/steps/short');
  const A = require('../worker/lib/actionfit');
  const S = require('../worker/lib/state');
  const settings = await S.getSettings();
  const said = (r) => r.lines.map((l) => l.text);
  const TITLE = 'American Crows Can Remember Human Faces for Years!';

  // 1. malik wali paste: lafz wahi, title / notes / Style alag
  const r = parseOwn(CROW);
  if (JSON.stringify(said(r)) !== JSON.stringify(CROW_SAID)) fail(`Short: lines ${JSON.stringify(said(r))}`);
  if (r.why || r.title !== TITLE) fail(`Short: title "${r.title}" ${r.why}`);
  if (!/Avoid using ravens/.test(r.notes) || !/close-up/.test(r.notes)) fail(`Short: hidayat "${r.notes}"`);
  if (r.skipped.length !== 2 || r.lines[0].section !== 'hook' || r.lines[8].section !== 'outro') fail('Short: Style / Duration ya hisse');
  // title upar ke khane mein bhi likha ho, ya paste mein ho hi na
  if (JSON.stringify(said(parseOwn(CROW, TITLE))) !== JSON.stringify(CROW_SAID)) fail('Short: title dono jagah');
  if (parseOwn(CROW.split('\n').slice(2).join('\n'), 'Crow').title !== 'Crow') fail('Short: khane wala title');

  // 2. doosri shaklein: markdown, waqt, scene, [hidayat], hashtags, quiz wala hook ek hi line
  const x = parseOwn('**Title:** The Octopus Has 3 Hearts 🐙\n\n**[0–3 sec] Hook:**\n"Three hearts in one body! Guess the animal: a shark, an octopus or a jellyfish?"\n\n**Scene 1 (3-8s)**\nVisual: octopus swimming\nNarration: "The octopus! Two hearts push blood through the gills."\n\n**Scene 2**\n[octopus crawling]\nWow! When it swims, one heart stops.\n\n**CTA:** Would you swim with one? Yes or no?\n\nHashtags: #octopus\nDescription: An octopus fact.\nMore text.');
  const want = ['Three hearts in one body! Guess the animal: a shark, an octopus or a jellyfish?', 'The octopus! Two hearts push blood through the gills.', 'Wow! When it swims, one heart stops.', 'Would you swim with one? Yes or no?'];
  if (JSON.stringify(said(x)) !== JSON.stringify(want) || x.title !== 'The Octopus Has 3 Hearts' || !/swimming octopus crawling/.test(x.notes)) fail(`Short: scene wali script ${JSON.stringify([x.title, said(x), x.notes])}`);
  // heading ke baghair saadi script: colon wala jumla heading nahi
  const y = parseOwn('Guess the animal: a rhino, an elephant, or a hippo? A baby born weighing 100 kg (220 lb)! Dr. Smith says that this is the biggest baby on land.\n\nWould you hug one?', 'Baby');
  if (y.why || y.lines.length !== 4 || y.lines[1].text !== 'A baby born weighing 100 kg (220 lb)!') fail(`Short: saadi script ${JSON.stringify(said(y))}`);
  // ghalat: khaali, chhoti, lambi, urdu huroof
  const long = Array(20).fill('The crow is a very smart bird that can solve hard puzzles.').join(' ');
  for (const [t, re] of [['', /paste/], ['Hook: Crows are smart.', /chhoti/], [long, /lambi.*kam karein/], [`${CROW_SAID.join('\n')}\nکوا`, /English/]]) if (!re.test(parseOwn(t, 'x').why)) fail(`Short: ghalti nahi aayi (${re}): ${parseOwn(t, 'x').why}`);

  // 3. robot: AI jo bhi bheje, lafz malik ke; quiz sirf jab malik ki line khud options bole; jhooti baat par awaaz se pehle ruko
  const video = { id: 'own-short', kind: 'short', idea: { title_roman: TITLE }, own_script: { title: TITLE, text: CROW } };
  const asked = [];
  const llm = async (q) => {
    asked.push(q);
    if (q.kind === 'safety') return { data: { checks: [{ id: 'H1', works: true, safe: true, ok: true }] } };
    return { data: { hook_text: 'crows never forget your face', category: 'birds', lines: CROW_SAID.map((_, i) => ({ id: `L${i + 1}`, text: 'AI KE LAFZ', mood: 'curious', scene: 'An American crow close up', card: 'WOW' })), quiz: { q: 'WHO?', options: ['CROW', 'OWL'], answer: 0 } } };
  };
  const { script, idea } = await Short.writeScript(video, settings, { llm });
  if (JSON.stringify(script.lines.map((l) => l.text_roman)) !== JSON.stringify(CROW_SAID)) fail('Short: AI ne lafz badal diye');
  if (script.lines.some((l) => l.quiz) || script.segment || !script.own || script.hook !== 'CROWS NEVER FORGET YOUR FACE' || script.title_working !== TITLE) fail(`Short: script ${JSON.stringify({ seg: script.segment, own: script.own, hook: script.hook, t: script.title_working })}`);
  if (script.lines[0].visual.card || script.lines[8].visual.card || script.lines[3].visual.card !== 'WOW') fail('Short: card pehli / aakhri line par');
  if (!idea.category || script.shorts[0].to !== 'L9' || asked.some((q) => /Duration|Ajeeb/.test(q.prompt))) fail('Short: record / prompt');
  if (!asked.some((q) => q.kind === 'ownshort' && /Avoid using ravens/.test(q.prompt))) fail('Short: hidayat AI tak nahi gayi');
  if (!/Avoid using ravens/.test(A.needsPrompt({ title: TITLE, hook: '', lines: script.lines, notes: script.notes })) || /owner's wishes/.test(A.needsPrompt({ title: TITLE, hook: '', lines: script.lines }))) fail('Short: hidayat clips tak nahi gayi');
  // asli crow Short 1737: "show crows looking around" se 3 lines lazmi ban gayin, 22 clips hote hue robot ne malik se clips maangi
  const crowNeeds = A.readNeeds({ animals: [{ name: 'American crow' }], title_action: 'crow looking around', lines: script.lines.map((l, i) => ({ id: l.id, animal: 'American crow', must: [0, 2, 3, 5].includes(i), shows: ['an American crow turning its head and looking directly into the camera', 'an American crow', 'an American crow tilting its head while observing its surroundings', 'an American crow staring intently with a sharp gaze', '', 'an American crow calling out with its beak open'][i] || 'an American crow' })) }, script.lines, { promise: `${TITLE} ${script.hook}` });
  if (crowNeeds.action || crowNeeds.rows.filter((z) => z.must).map((z) => z.id).join() !== 'L6') fail(`Short: hidayat ne line lazmi kar di: ${JSON.stringify([crowNeeds.action, crowNeeds.rows.filter((z) => z.must).map((z) => z.id)])}`);
  for (const [s, t, a] of [['an owl turning its head', 'An owl can turn its head 270 degrees.', 'owl'], ['an elephant calf standing on wobbly legs shortly after birth', 'The baby is on its feet within minutes.', 'elephant'], ['a snake with an egg-shaped bulge in its neck', 'The egg slides down.', 'snake'], ['a crow looking at a snake and swallowing an egg', 'It eats eggs.', 'crow'], ['a snail sleeping in its shell', 'It sleeps for years.', 'snail']]) if (A.onlyGlance(s, t, a)) fail(`Short: asli kaam lazmi nahi raha: ${s}`);
  const q = await Short.writeScript({ ...video, own_script: { title: 'Octopus', text: `Hook: Three hearts in one body! Is it a shark, an octopus or a jellyfish?\nMain story: The octopus! Two hearts push blood through the gills. The third heart sends it to the whole body.\nEnding: Would you swim with one?` } }, settings, { llm: async (z) => (z.kind === 'safety' ? llm(z) : { data: { quiz: { q: 'WHO HAS 3 HEARTS?', options: ['SHARK', 'OCTOPUS', 'JELLYFISH'], answer: 1, fact: '3 HEARTS' }, lines: [] } }) });
  if (q.script.lines[0].quiz?.options.length !== 3 || q.script.segment !== 'quiz') fail('Short: malik ka apna quiz nahi laga');
  const bad = await Short.writeScript(video, settings, { llm: async (z) => (z.kind === 'safety' ? { data: { checks: [{ id: 'H1', works: false, safe: true, ok: false, why: 'not true' }] } } : llm(z)) }).then(() => '', (e) => e.message);
  if (!/not true/.test(bad) || !/koi paisa nahi laga/.test(bad)) fail(`Short: jhooti baat chal gayi: ${bad}`);
  if (!(await Short.research(video, settings)).own) fail('Short: apni script par research chali');

  // 4. title: malik ka apna rehta hai (sahi ho to), tags asli searches se
  const make = (own) => require('../worker/lib/shortseo').make({ idea: {}, script: { ...script, clipfit: { action: { animal: 'American crow' } } }, own_script: own }, settings, { ask: async () => ({ main_pick: 1, titles: ['Crow Memory: Birds That Know Your Face'], description: 'd', tags: [] }), io: { lookup: async () => ({ found: [{ text: 'crow memory' }] }), top: async () => [] } });
  if ((await make({ title: TITLE })).data.title !== TITLE) fail('Short: malik ka title badal gaya');
  if ((await make(undefined)).data.title === TITLE) fail('Short: robot ki script par title ka raasta badla');

  // 5. dashboard: preview, ghalti, hukm; phir robot ka record
  const { db } = require('../worker/lib/db');
  const Sys = require('../worker/lib/system');
  require('child_process').spawn = () => ({ unref() {} });
  const call = (url, body) =>
    new Promise((resolve, reject) => {
      const res = { statusCode: 200, setHeader() {}, end(b) { (res.statusCode < 400 ? resolve : reject)(res.statusCode < 400 ? JSON.parse(b) : new Error(`${res.statusCode} ${b}`)); } };
      require('../api/index.js')({ method: 'POST', url, headers: {}, body }, res);
    });
  const pre = await call('/api/own/preview', { title: '', own_text: CROW });
  if (pre.lines.length !== 9 || pre.title !== TITLE) fail('Short: preview');
  if (!/^400 .*chhoti/.test(await call('/api/run', { action: 'short', own_text: 'Hook: hi' }).then(() => 'chal gaya', (e) => e.message))) fail('Short: chhoti script ka hukm chal gaya');
  const run1 = await call('/api/run', { action: 'short', topic: '', own_text: CROW });
  if ((await Sys.listJobs(10)).find((j) => j.id === run1.job)?.detail !== `Own Short: ${TITLE}`) fail('Short: job ka naam');
  await Sys.finishJob(run1.job, { ok: true });
  const key = (await db.keys('own:')).pop();
  const run = require('../worker/run');
  const v = await run.startShort({ ideaId: key, date: '2030-01-08' });
  if (v.kind !== 'short' || v.source !== 'own' || v.idea.title_roman !== TITLE || v.own_script?.text !== CROW || (await db.get(key))) fail(`Short: record ${JSON.stringify({ kind: v.kind, source: v.source, title: v.idea?.title_roman })}`);
  await run.startShort({ ideaId: key, date: '2030-01-08' }).then(() => fail('Short: purani script se bani'), (e) => (/nahi mili/.test(e.message) ? null : fail(e.message)));
  await S.deleteVideo(v.id);
  console.log('own Short: malik ki paste (9 lines, lafz wahi), scene / markdown / saadi script, had, quiz sirf malik ka, jhooti baat par ruk, title malik ka, hidayat clips tak, preview + hukm + record');
}

module.exports = { ownFlow, ownShortFlow };
if (require.main === module) ownFlow().then(ownShortFlow).catch((e) => {
  console.error(e);
  process.exit(1);
});
