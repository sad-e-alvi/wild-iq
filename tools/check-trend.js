'use strict';
/**
 * check-trend.js — "robot khud dhoond kar banaye" (malik 2026-12-30): Shorts se seekhna, America ki chalti hui Shorts se
 * hamare ideas (naqal nahi), roz ki khud ki Short, baray janwar wali settings, pehli line ki clip. Sab nakli: na net, na paisa.
 * Akela: MOCK=1 node tools/check-trend.js
 */
const fail = (m) => {
  throw new Error(`trend: ${m}`);
};
const quiet = async (fn) => {
  const real = console.log;
  const lines = [];
  console.log = (...a) => lines.push(a.join(' '));
  try {
    return { out: await fn(), lines };
  } finally {
    console.log = real;
  }
};
const day = 864e5;

function learning() {
  const { learnWeights } = require('../worker/steps/analytics');
  const { bestShort } = require('../worker/steps/topics');
  const S = require('../worker/lib/state');
  const now = Date.parse('2026-12-30T10:00:00Z');
  const v = (kind, cat, views, avp, animal = '', at = '2026-12-20T00:00:00Z') => ({ id: `${cat}${views}`, kind, status: 'published', published_at: at, idea: { category: cat }, analytics: { views, avp }, script: { clipfit: { action: { animal } } }, youtube: {} });
  // malik ke apne numbers, 30 Dec 2026
  const real = [
    v('short', 'predators', 1232, 62, 'black panther'), v('short', 'predators', 948, 60, 'honey badger'), v('short', 'versus', 513, 63, 'lion'), v('short', 'versus', 745, 0, 'orca'),
    v('short', 'bugs', 1016, 33, 'wood ant'), v('short', 'danger', 190, 38, 'frog'), v('short', 'cute', 25, 0, 'elephant', '2026-12-29T22:00:00Z'),
    v('', 'predators', 2, 0), v('', 'cute', 24, 30), v('', 'nature', 36, 15),
  ];
  const w = learnWeights(real, now);
  if (!(w.predators > 1.1) || !(w.predators > w.bugs) || !(w.danger < 1) || 'nature' in w || 'cute' in w) fail(`weights: ${JSON.stringify(w)}`);
  // sirf lambi videos (Shorts nahi), bohat kam views: koi faisla nahi. Achhe views hon to ginti mein
  if (Object.keys(learnWeights(real.filter((x) => x.kind !== 'short'), now)).length) fail('2–36 views wali lambi videos se seekha');
  const longs = [v('', 'predators', 5000, 50), v('', 'cute', 900, 30), v('', 'nature', 700, 20)];
  if (!(learnWeights(longs, now).predators > learnWeights(longs, now).nature)) fail('achhe views wali lambi videos ginti mein nahi');
  // lambi video se kati Shorts bhi
  const cut = { ...v('', 'danger', 5, 0), youtube: { shorts: [900, 800, 700].map((n) => ({ publish_at: '2026-12-20T00:00:00Z', stats: { views: n, avp: 60 } })) } };
  if (!learnWeights([cut], now).danger) fail('kati Shorts ginti mein nahi');
  // lambi video ka janwar: ants (33% dekhi gayi) aur band category nahi; panther haan
  const cats = S.bigAnimals().categories;
  if (bestShort(real, now, cats)?.animal !== 'black panther') fail(`bestShort: ${JSON.stringify(bestShort(real, now, cats))}`);
  const noTop = real.filter((x) => !['black panther', 'honey badger'].includes(x.script.clipfit.action.animal));
  if (bestShort([...noTop, v('short', 'predators', 40, 60, 'wolf'), v('short', 'predators', 50, 60, 'fox')], now, cats)?.animal === 'wood ant') fail('ants par lambi video');
  // settings: chaar category, hafte mein ek lambi video; baqi sab waisa hi
  const s = S.deepMerge(S.DEFAULT_SETTINGS, S.bigAnimals());
  const on = Object.entries(s.categories).filter(([, c]) => c.on).map(([k]) => k).sort().join();
  if (on !== 'danger,predators,records,versus' || s.schedule.videos_per_week !== 1 || s.schedule.days.join() !== 'sun' || s.schedule.shorts_per_day !== 2 || s.auto_short.on !== false) fail(`settings: ${on} ${JSON.stringify(s.schedule)}`);
  if (!S.isVideoDay(s, '2027-01-03') || S.isVideoDay(s, '2027-01-01')) fail('Sunday ke siwa bhi video ka din');
}

async function ideas() {
  const T = require('../worker/lib/trending');
  const { db } = require('../worker/lib/db');
  const S = require('../worker/lib/state');
  const now = Date.parse('2026-12-30T10:00:00Z');
  const settings = S.deepMerge(S.DEFAULT_SETTINGS, S.bigAnimals());
  const at = (d) => new Date(now - d * day).toISOString();
  const X = (id, title, views, o = {}) => ({ id, title, channel: 'Other', channel_id: 'o', at: at(10), views, secs: 30, ...o });
  const asked = [];
  const search = async (q) => {
    asked.push(q);
    if (asked.length === 2) throw new Error('ek talash nakam');
    return asked.length > 1 ? [X('a1', 'Same again lion', 9e6)] : [
      X('a1', 'Lions Can Hear You From 5 Miles #shorts', 3e6), X('a2', 'Tiger Bite Force Is Unreal', 2e6, { at: at(2) }), X('a3', 'शेर की ताकत देखो lion', 9e6), X('a4', 'Lion Cartoon For Kids', 9e6),
      X('a5', 'Wolf Pack Secrets You Never Knew', 1000), X('a6', 'Bear Documentary Full Length', 9e6, { secs: 170 }), X('a7', 'Grizzly Bear Runs Faster Than A Horse', 6e5), X('a8', 'My own gorilla Short here', 9e6, { channel_id: 'me' }),
    ];
  };
  const groups = require('../worker/lib/categories').CATEGORIES.filter((c) => S.BIG_ANIMALS.includes(c.id));
  const { out: list } = await quiet(() => T.running(groups, { io: { search }, now, mine: 'me' }));
  if (list.map((x) => x.id).join() !== 'a2,a1,a7' || list[0].per_day !== 1e6 || asked.length !== 4) fail(`chalti Shorts: ${JSON.stringify(list.map((x) => [x.id, x.per_day]))} ${asked}`);

  const mineV = [{ id: 'm', kind: 'short', idea: {}, seo: { titles: ['Why Bears Smell So Well'] }, script: { clipfit: { action: { animals: ['grizzly bear'] } } } }];
  const I = (o) => ({ from: [1], animals: ['tiger'], title_en: 'Why Tigers Have Striped Skin', category: 'predators', angle: 'Skin has stripes too.', hook: 'A tiger is striped under its fur.', search_terms: ['tiger facts'], ...o });
  const only = (x, vids = []) => T.cleanIdeas({ ideas: [x] }, { list, groups, videos: vids, date: '2026-12-30' });
  const good = only(I()).ideas[0];
  if (!good || good.kind !== 'trend' || good.trend.views !== 2e6 || !/^tr-20261230-/.test(good.id) || good.animal !== 'tiger' || !(good.score > 90)) fail(`achha idea: ${JSON.stringify(good)}`);
  for (const [what, x, vids, why] of [
    ['naqal', I({ title_en: 'Unreal Tiger Bite Force' }), [], /title jaisa/],
    ['band category', I({ category: 'bugs' }), [], /band/],
    ['jhoota saboot', I({ from: [3] }), [], /chalti Short/],
    ['title mein janwar nahi', I({ title_en: 'This Cat Has Striped Skin' }), [], /janwar nahi/],
    ['abhi bani', I({ from: [3], animals: ['bear'], title_en: 'Bears Can Outrun Every Human' }), mineV, /abhi abhi/],
  ]) {
    const r = only(x, vids);
    if (r.ideas.length || !why.test(r.dropped[0] || '')) fail(`${what}: ${JSON.stringify(r)}`);
  }
  if (T.cleanIdeas({ ideas: [I(), I({ title_en: 'Tiger Tongues Can Strip Paint' })] }, { list, groups }).ideas.length !== 1) fail('ek janwar do dafa');

  // sawal: naqal na karne ka hukm, hamare purane title, sirf chalu categories
  let prompt = '';
  asked.length = 0;
  const llm = async (o) => ((prompt = o.prompt), { data: { ideas: [I({ from: [1] })] } });
  const date = '2030-02-01';
  const { out: pack } = await quiet(() => T.findTrending({ settings, videos: mineV, date, io: { search, llm }, now }));
  if (pack.ideas.length !== 1 || pack.note || !/NEVER copy/.test(prompt) || !/Why Bears Smell So Well/.test(prompt) || /- bugs:/.test(prompt) || /undefined|NaN/.test(prompt)) fail(`findTrending: ${JSON.stringify(pack)} ${prompt.slice(0, 900)}`);
  if ((await T.ideaById(pack.ideas[0].id))?.title_en !== pack.ideas[0].title_en) fail('idea id se nahi mila');
  // agli talash nakam: aaj ki achhi fehrist rehti hai; pehli dafa hi nakam: khaali + wajah, ghalti nahi
  const bad = { search: async () => { throw new Error('quotaExceeded'); }, llm };
  const { out: keep } = await quiet(() => T.findTrending({ settings, date, io: bad, now }));
  const { out: none } = await quiet(() => T.findTrending({ settings, date: '2030-02-02', io: bad, now }));
  if (keep.ideas.length !== 1 || none.ideas.length || !/quotaExceeded/.test(none.note)) fail(`nakam talash: ${JSON.stringify([keep, none])}`);
  if ((await T.latest())?.date !== '2030-02-02') fail('dashboard ki fehrist');
  for (const k of ['trend:2030-02-01', 'trend:2030-02-02', 'trend-latest']) await db.del(k);
  return { settings, idea: good };
}

async function autoShort({ settings, idea }) {
  const run = require('../worker/run');
  const S = require('../worker/lib/state');
  const { db } = require('../worker/lib/db');
  const date = '2030-02-03';
  const pack = { ideas: [idea, { ...idea, id: 'tr-2', title_en: 'Second Topic About Wolves' }, { ...idea, id: 'tr-3', title_en: 'Third' }] };
  const on = { ...settings, auto_short: { on: true } };
  const made = [];
  const usage = async () => ({ used: 1000, limit: 40000 });
  const clips = () => Object.assign(new Error('clips'), { clips: {} });
  const go = (st, p, io = {}) => quiet(() => run.autoShort(st, date, p, { usage, make: async (id, o) => (made.push([id, o]), { status: 'ready' }), ...io })).then((r) => r.out);
  // laptop ke db mein purani 'ready' Shorts ho sakti hain: ginti yahan se
  const realList = S.listVideos;
  let shelf = [];
  S.listVideos = async () => shelf;
  const wipe = async () => {
    for (const [id] of made.splice(0)) await S.deleteVideo(id);
    await db.del(`run:${date}`);
  };
  // band (default): kuch nahi
  if ((await go(settings, pack)).video_id || made.length) fail('switch band tha, Short phir bhi bani');
  if (!/Paused/.test((await go({ ...on, schedule: { ...on.schedule, paused: true } }, pack)).note) || made.length) fail('Paused mein bani');
  if (!/characters kam/.test((await go(on, pack, { usage: async () => ({ used: 39900, limit: 40000 }) })).note) || made.length) fail('characters kam par bani');
  if (!/number nahi mila/.test((await go(on, pack, { usage: async () => null })).note) || made.length) fail('meter ke baghair bani');
  shelf = [1, 2, 3].map((n) => ({ id: `w${n}`, kind: 'short', status: 'ready' }));
  if (!/3 Shorts pehle se/.test((await go(on, pack)).note) || made.length) fail('3 Shorts intezar mein thin, phir bhi bani');
  shelf = [{ id: 'w1', kind: 'short', status: 'ready' }, { id: 'w2', kind: 'short', status: 'published', youtube: { video_id: 'x' } }];
  // on: pehla mauzu, din mein ek hi
  const a = await go(on, pack);
  const v = await S.getVideo(a.video_id);
  if (made.length !== 1 || v.kind !== 'short' || v.source !== 'auto' || v.idea.id !== idea.id || v.idea.style !== 'weird' || made[0][1].quietClips !== true) fail(`pehli: ${JSON.stringify([a, made])}`);
  if ((await go(on, pack)).video_id || made.length !== 1) fail('ek din mein do');
  await wipe();
  // pehle ki clip nahi: doosra banta hai, pehla chhup jata hai
  const b = await go(on, pack, { make: async (id, o) => { made.push([id, o]); if (made.length === 1) throw clips(); return { status: 'ready' }; } });
  if (made.length !== 2 || b.video_id !== made[1][0] || !(await S.getVideo(made[0][0])).replaced) fail(`doosra mauzu: ${JSON.stringify([b, made])}`);
  await wipe();
  // dono ki nahi: ruk jata hai (teesra nahi), pehla malik se clips maangta hai
  const c = await go(on, pack, { make: async (id, o) => { made.push([id, o]); throw clips(); } });
  if (made.length !== 2 || c.video_id || !/Clips needed/.test(c.note) || (await S.getVideo(made[0][0])).replaced || !(await S.getVideo(made[1][0])).replaced) fail(`dono nahi: ${JSON.stringify([c, made])}`);
  await wipe();
  // aur ghalti: doosra mauzu nahi (awaaz do dafa na bane)
  const d = await go(on, pack, { make: async (id, o) => { made.push([id, o]); throw new Error('voice toot gayi'); } });
  if (made.length !== 1 || !/voice toot/.test(d.note)) fail('awaaz ki ghalti par doosri Short');
  await wipe();
  S.listVideos = realList;
}

function firstClip() {
  const A = require('../worker/lib/actionfit');
  const far = { id: 'far', animal: 'tiger', doing: 'lying on the grass', dur: 12, url: 'u1', provider: 'Pixabay' };
  const near = { id: 'near', animal: 'tiger', doing: 'looking at the camera', close: true, dur: 12, url: 'u2', provider: 'Pixabay' };
  const runs = { id: 'runs', animal: 'tiger', doing: 'running through water', dur: 12, url: 'u3', provider: 'Pixabay' };
  if (!(A.opener(near) > A.opener(runs)) || !(A.opener(runs) > A.opener(far))) fail(`opener: ${[near, runs, far].map(A.opener)}`);
  const lines = ['L1', 'L2', 'L3'].map((id) => ({ id, text_roman: 'A tiger is a very big cat' }));
  const rows = lines.map((l) => ({ id: l.id, animal: 'tiger', must: false }));
  const got = A.assign(lines, rows, [far, runs, near], new Map());
  if (got.get('L1').clip_id !== 'near' || new Set([...got.values()].map((x) => x.clip_id)).size !== 3) fail(`pehli line: ${[...got.values()].map((x) => x.clip_id)}`);
  // jis line ka kaam dikhna lazmi hai wahan pakki clips hi, un mein se qareeb wali
  const must = rows.map((r, i) => ({ ...r, must: i === 0 }));
  if (A.assign(lines, must, [far, runs, near], new Map([['L1', [0, 1]]])).get('L1').clip_id !== 'runs') fail('must wali pehli line');
  const { eyePrompt } = require('../worker/lib/clipfill');
  if (!/close: true only/.test(eyePrompt('tiger', 2, 'x')) || /close: true/.test(eyePrompt('tiger', 2))) fail('aankh ka sawal');
}

/** Andaz topic ke hisab se; dashboard (app.js guessStyle) aur robot ek hi jawab dein */
function styles() {
  const Seg = require('../worker/lib/segments');
  const fs = require('fs');
  const src = /function guessStyle[\s\S]*?\n}\n/.exec(fs.readFileSync(require('path').join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n'))[0];
  const guess = new Function('state', `${src}; return guessStyle;`)({ data: { segments: JSON.parse(JSON.stringify({ style_rules: Seg.STYLE_RULES, style_groups: Seg.STYLE_GROUPS })) } });
  for (const [title, category, want] of [
    ['Lion Roars: How Far Can You Hear Them?', 'predators', 'record'], ['Lion vs Tiger: Who Is Heavier?', 'versus', 'versus'], ['Gorilla or Grizzly: Who Is Stronger?', 'versus', 'versus'],
    ['Tiger Bite Force: How Strong Is It?', 'predators', 'record'], ['The Fastest Big Cat on Earth', 'records', 'record'], ['Why Hippos Are So Dangerous', 'danger', 'danger'],
    ['Never Touch This Frog', '', 'danger'], ['Baby Elephant Standing Minutes After Birth', '', 'baby'], ['Why Do Cats Knead You?', '', 'pets'], ['Why Hippo Sweat Looks Red', 'danger', 'weird'],
    ['Why Tigers Have Striped Skin', 'predators', 'weird'], ['Big Cats of Africa', 'predators', ''], ['The Quiet Life of Hippos', 'danger', 'danger'], ['Octopuses Have Three Hearts', '', 'weird'],
  ]) {
    const got = Seg.styleFor({ title_en: title, category });
    if (got !== want || guess(title, category) !== want) fail(`andaz "${title}": robot ${got || 'Auto'}, dashboard ${guess(title, category) || 'Auto'}, chahiye ${want || 'Auto'}`);
  }
  if (Seg.STYLE_RULES.some(([id]) => !Seg.styleById(id)) || Object.values(Seg.STYLE_GROUPS).some((id) => !Seg.styleById(id))) fail('andaz ka naam ghalat');
}

/** Miles, pounds, mph (malik 2026-12-30: sher wali Short ka title "8 Kilometers" tha) */
async function units() {
  const U = require('../worker/lib/units');
  for (const [a, b] of [
    ['Lion Roaring Can Be Heard 8 Kilometers Away', 'Lion Roaring Can Be Heard 5 Miles Away'], ['It hits 110 km/h (68 mph).', 'It hits 68 mph.'], ['It hits 68 mph (110 km/h).', 'It hits 68 mph.'],
    ['How fast? 50, 80 or 110 km/h?', 'How fast? 31, 50 or 68 mph?'], ['110 KM/H', '68 MPH'], ['an 8-kilometer walk', 'a 5-mile walk'], ['weighs 190 kg (420 lb)', 'weighs 420 pounds'],
    ['150 to 250 kg', '330 to 550 pounds'], ['150 cm tall', '5 feet tall'], ['-40°C or 40 degrees Celsius', '-40°F or 104 degrees Fahrenheit'], ['5 million km', '3 million miles'],
    ['In 2019, 80 km/h winds', 'In 2019, 50 mph winds'], ['2°C warmer', '2°C warmer'], ['70 kg/cm²', '70 kg/cm²'], ['3 hearts, 650 psi, 5 miles, 13,000 feet', '3 hearts, 650 psi, 5 miles, 13,000 feet'],
  ]) {
    if (U.toUS(a) !== b) fail(`"${a}" → "${U.toUS(a)}", chahiye "${b}"`);
    if (U.toUS(b) !== b) fail(`dobara chalane par badla: "${b}" → "${U.toUS(b)}"`);
  }
  // sawal mein khud km / kg ki misaal na ho (AI misaal ki naqal karta hai)
  const P = require('../worker/lib/prompts');
  const Seg = require('../worker/lib/segments');
  const S = require('../worker/lib/state');
  const idea = { title_en: 'Lion Roars', category: 'predators', style: 'versus', segment: 'versus' };
  const r = { hacks: [], facts: [{ fact: 'A roar is heard 5 miles away.' }] };
  const metric = /\d\s?(?:km|kg|cm|kilomet|kilogram|celsius|°C)/i;
  const asks = [P.shortScript({ idea, research: r, settingsCats: S.DEFAULT_SETTINGS.categories, segment: 'quiz' }), P.fx({ title: 'x', research: r, lines: [{ id: 'L1', text_roman: 'x' }] }), P.write({ idea, plan: { parts: [] }, research: r, sections: ['body1'], wordsTarget: 100, prevLines: [] }), ...['quiz', 'versus', 'record'].flatMap((id) => [Seg.promptRule(id), Seg.shortRule(id), Seg.styleRule(id)])];
  asks.forEach((a, i) => {
    const m = metric.exec(a || '');
    if (m) fail(`sawal ${i} mein metric misaal: "${a.slice(Math.max(0, m.index - 40), m.index + 30)}"`);
  });
  if (!/US units only/.test(P.system({}))) fail('AI ko miles / pounds ka qaida nahi mila');
  // poora raasta: research aur script dono metric mein aayein to video US mein; malik ke apne lafz waise hi
  const Short = require('../worker/steps/short');
  const raw = {
    title_roman: 'Lion vs Tiger: 190 kg Fight', hook_text: '190 KG CAT', versus: { what: 'WEIGHT', a: { name: 'LION', value: '190 KG', num: 190 }, b: { name: 'TIGER', value: '220 KG', num: 220 }, winner: 'b' },
    lines: ['This cat weighs 220 kg! Who is heavier: a lion or a tiger?', 'The tiger! A big male weighs 220 kg.', 'A male lion weighs about 190 kg.', 'Its roar is heard 8 km away.', 'Tigers need big muscles to hunt alone in the thick forest.', 'That is as heavy as three grown men standing on one scale.', 'Lions hunt in a group, so each one can stay a little lighter.', 'Which big cat is your favorite, lion or tiger?'].map((text, i) => ({ section: i ? 'body' : 'hook', text, mood: 'curious', step: 0, visual: { type: 'scene', scene: 'a tiger walks', card: '' }, ...(i ? {} : { quiz: { q: 'WHO IS HEAVIER?', options: ['LION', 'TIGER'], answer: 1, fact: '220 KG' } }) })),
  };
  const llm = async ({ kind }) => ({ data: kind === 'shortscript' ? raw : { checks: [{ id: 'H1', works: true, safe: true, ok: true, why: '', fix: '' }] } });
  const { out } = await quiet(() => Short.writeScript({ id: 't', idea, research: r }, S.DEFAULT_SETTINGS, { llm }));
  const all = JSON.stringify(out.script);
  if (/\d\s?(?:km|kg)\b/i.test(all) || !/420 pounds/.test(all) || out.script.versus?.a.value !== '420 POUNDS' || out.script.versus.a.num !== 420 || !/5 miles away/.test(all)) fail(`script mein metric: ${all.slice(0, 900)}`);
  const own = require('../worker/lib/ownshort').parseOwn('A lion roars at 8 km.\nIt weighs 190 kg.\nIt runs 80 km/h.\nIt is loud.\nWould you run?', 'Lion');
  if (!JSON.stringify(own).includes('8 km')) fail('malik ke apne lafz badal gaye');
}

async function trendFlow() {
  await units();
  styles();
  learning();
  const x = await ideas();
  await autoShort(x);
  firstClip();
  console.log('trend: Shorts se seekhna (panther upar, ants par lambi video nahi), chalti Shorts → apne ideas (naqal / band category / jhoota saboot rad), roz ki khud ki Short (switch band by default, din mein ek, clips na hon to doosra mauzu), pehli line par qareeb wali clip; km / kg → miles / pounds code se, malik ke lafz waise hi');
}

module.exports = { trendFlow };
if (require.main === module) trendFlow().then(() => process.exit(0), (e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
