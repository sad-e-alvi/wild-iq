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

module.exports = { ownFlow };
if (require.main === module) ownFlow().catch((e) => {
  console.error(e);
  process.exit(1);
});
