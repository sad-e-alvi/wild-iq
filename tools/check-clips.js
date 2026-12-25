'use strict';
/**
 * tools/check.js ka hissa (Hacky Tips, 2026-12-21): "video sirf clips se" — purane channel ke tasveer / deeni qaidon
 * ke tests (tools/check-scenes.js) ki jagah. Bina keys, bina ffmpeg, bina net: nakli clip library, nakli aankh.
 * Akela bhi chalta hai: MOCK=1 node tools/check-clips.js
 *   sceneRules   lib/scenes.js: manzar ki safai (haath / log rehte hain; khatarnak / be-hayai ka hissa kat-ta hai;
 *                likhai ka lafz nikalta hai), saada dobara koshish, khaali line ka manzar, aankh ke qaide aur jawab
 *   clipTerms    lib/clips.js: talash ka sawal angrezi aur life-hacks ka; 3 lafz (theek, saada, khula), mana lafz gaya
 *   clipsOnly    steps/visuals.js: har shot clip (koi khari tasveer nahi); khuli talash ki clip narmi se jaanchi; clip
 *                na mile to saath wali line ki clip wahin se jari (#t=); usi hisse ki line pehle; AI clip sirf hadd ke
 *                andar aur us ki tasveer kabhi shot nahi; key nahi = saaf ghalti; kam clips = ruk; aankh band = ruk;
 *                lambi line 2 clips; dobara chalane par purani clips wohi; "Replace clip" = doosri clip
 *   mockClips    MOCK: bina keys nakli library se poori video ki clips
 */
const fs = require('fs');
const path = require('path');

const fail = (what) => (m) => {
  throw new Error(`${what}: ${m}`);
};
const RUN = `checkclips${Date.now().toString(36)}`;
const ROOT = path.join(__dirname, '..');

async function quiet(fn) {
  const keep = console.log;
  const said = [];
  console.log = (...a) => {
    said.push(a.join(' '));
    if (process.env.CHECK_LOUD) keep(...a);
  };
  try {
    return { out: await fn(), said };
  } catch (e) {
    e.said = said;
    throw e;
  } finally {
    console.log = keep;
  }
}

function sceneRules() {
  const F = fail('scene rules');
  const S = require('../worker/lib/scenes');
  const same = 'Close-up of hands squeezing half a lemon into a glass bowl of water on a white kitchen counter';
  if (S.sanitize(same) !== same) F(`haath wala manzar badal gaya: "${S.sanitize(same)}"`);
  if (S.sanitize('A woman folding a t-shirt on a bed') !== 'A woman folding a t-shirt on a bed') F('aam insaan wala manzar badla');
  const cut = [
    ['Hands lighting a candle with a cigarette lighter, a bowl of lemons on the table', 'A bowl of lemons on the table'],
    ['A woman drinking wine at a party', ''],
    ['A thumb typing a text message on a phone', 'A thumb typing a message on a phone'],
    ['Pills and medicine on a shelf; a clean bathroom sink', 'A clean bathroom sink'],
    ['A lighter laundry basket folded flat on a shelf', 'A lighter laundry basket folded flat on a shelf'],
    ['', ''],
  ];
  for (const [raw, want] of cut) if (S.sanitize(raw) !== want) F(`safai: "${raw}" → "${S.sanitize(raw)}" (chahiye "${want}")`);
  const strict = S.sanitize(same, { strict: true });
  if (/\bhands?\b/i.test(strict) || !/lemon/.test(strict)) F(`saada koshish mein haath rahe: "${strict}"`);
  const p = S.planLine({ id: 'L3', visual: { type: 'scene', scene: '' } }, { i: 0 });
  if (p.type !== 'scene' || p.holy !== false || p.scene !== S.FALLBACK_SCENES[0] || p.shots.length || !p.sig) F(`khaali line ka naqsha: ${JSON.stringify(p)}`);
  if (S.planLine({ id: 'L1', visual: { type: 'ayah', scene: same } }).type !== 'scene') F('purani qism (ayah) ab bhi card ban rahi hai');
  if (S.planLine({ id: 'L1', visual: { scene: same } }).sig === S.planLine({ id: 'L1', visual: { scene: `${same} at night` } }).sig) F('manzar badla par nishan (sig) wohi');
  if (!/^Set in the present day\. /.test(S.styleOf({})) || /desert|ancient|historical|Islamic/i.test(S.styleOf({})) || S.eraOf({}).old !== false) F(`andaaz: ${S.styleOf({})}`);
  if (S.queryOf(same) !== 'squeezing lemon glass' || S.queryOf('A woman drinking wine') !== '') F(`apni talash: "${S.queryOf(same)}" / "${S.queryOf('A woman drinking wine')}"`);
  // aankh: qaide life-hacks channel ke, purane (Islami) qaide nahi
  const q = S.visionPrompt([{ clip: 'stock', gist: 'hands squeezing a lemon', loose: false }, { clip: 'stock', gist: 'cooking in a kitchen', loose: true }, { clip: 'ai', scene: 'A lemon' }, { clip: '', scene: 'A lemon' }]);
  for (const w of ['watermark', 'brand', 'unsafe', 'immodest', 'famous', 'fit', 'STOCK CLIP · LOOSE', 'AI CLIP', 'AI PICTURE', 'People are not needed']) if (!q.includes(w)) F(`aankh ke sawal mein "${w}" nahi`);
  if (/\b(?:holy|prophet|Islamic|Urdu|idol|HOLY LINE|OLD ERA)\b/i.test(`${q} ${S.VISION_SYSTEM}`)) F('aankh ke sawal mein purane channel ke qaide');
  const v = S.readVerdicts({ verdicts: [{ n: 0, ok: true, why: '', people: true }, { n: 1, ok: false, why: 'Watermark in the corner' }, { n: 2, ok: true, why: 'fit' }] }, 4);
  if (!v[0].ok || v[0].people !== true || v[1].ok || v[1].why !== 'watermark' || v[2].ok || v[2].why !== 'fit' || v[3] !== null) F(`aankh ka jawab: ${JSON.stringify(v)}`);
  console.log(`scene rules: haath / log rehte hain, khatarnak aur be-hayai ka hissa kata, likhai ka lafz nikla (${cut.length} jumle), saada koshish bina haath, khaali line = ghar ka manzar, aankh ke ${S.WHY.length} qaide (watermark, brand, unsafe, fit …) — purane qaide nahi`);
}

function clipTerms() {
  const F = fail('clip terms');
  const C = require('../worker/lib/clips');
  const q = C.queryPrompt([{ id: 'L1', roman: 'Cut a lemon in half.', scene: 'Hands cutting a lemon on a board' }], { theme: '3 Kitchen Hacks That Save You Time' });
  if (!q.includes('three search terms') || !q.includes('3 Kitchen Hacks That Save You Time') || !q.includes('L1 — says: "Cut a lemon in half."')) F('talash ka sawal adhoora');
  if (/desert|mosque|minaret|HOLY|Islamic|Urdu|camel/i.test(`${q} ${C.QUERY_SYSTEM}`) || /[\u0600-\u06FF]/.test(q)) F('talash ke sawal mein purane channel ke lafz');
  const got = C.readQueries({ lines: [
    { id: 'L1', q: ['Squeezing LEMON bowl!', 'lemon juice', 'cooking kitchen'], gist: 'hands squeezing a lemon' },
    { id: 'L2', q: ['wine glass', 'kitchen counter', 'wine bar'] },
    { id: 'L3', q: ['wiping microwave', 'cleaning microwave'] },
    { id: 'L4', q: ['beer', 'x'] },
    { id: 'L9', q: ['not asked'] },
  ] }, [{ id: 'L1' }, { id: 'L2' }, { id: 'L3' }, { id: 'L4' }]);
  const show = [...got].map(([id, g]) => `${id}=${g.q.join('|')}@${g.wide}`).join(' ; ');
  if (show !== 'L1=squeezing lemon bowl|lemon juice|cooking kitchen@2 ; L2=kitchen counter@-1 ; L3=wiping microwave|cleaning microwave@-1') F(`talash ke lafz: ${show}`);
  if (C.cleanTerm('Casino party night') !== '' || C.cleanTerm('folding clothes fast and neat') !== 'folding clothes fast and') F('lafz ki safai');
  if (/far away|from behind|flames/.test(C.motionPrompt('Hands squeezing a lemon'))) F(`AI clip ki harkat: ${C.motionPrompt('x')}`);
  console.log('clip terms: sawal life-hacks ka (3 lafz: theek, saada, khula), mana lafz (wine, beer, casino) gaya, khula lafz ka nishan (wide), AI clip ki harkat haathon wali');
}

/* ------------------------------------------------------------------ nakli library / aankh */

const line = (n, section, scene, extra = {}) => ({ id: `L${n}`, section, text_ur: `Line ${n}.`, text_roman: `Line ${n}.`, mood: 'calm', visual: { type: 'scene', scene, card: '' }, ...extra });
const videoOf = (tag, lines, dur = () => 4) => ({ id: `${RUN}-${tag}`, idea: { category: 'kitchen', title_en: '3 Kitchen Hacks' }, script: { title_working: '3 Kitchen Hacks', lines }, audio: { lines: lines.map((l) => ({ id: l.id, dur: dur(l) })) } });
const clip = (id, o = {}) => ({ provider: 'Pixabay', id, url: `https://cdn.example.com/${id}.mp4`, peek: `https://cdn.example.com/${id}-s.mp4`, w: 1920, h: 1080, dur: 20, thumb: `https://cdn.example.com/${id}.jpg`, credit: 'Tester', page: `https://pixabay.com/videos/${id}/`, ...o });
/**
 * Nakli library. terms: { L1: ['exact', 'simple', 'wide'] }; shelf: { 'exact': [clip…] } (jo talash shelf mein nahi us
 * ka natija khaali). Ginti: searches (har talash ek dafa), marked.
 */
function library(terms, shelf) {
  const lib = { searches: [], marked: [], asked: 0 };
  lib.queries = async (items, o) => {
    lib.asked++;
    lib.theme = o?.theme;
    return new Map(items.filter((x) => terms[x.id]).map((x) => [x.id, { q: terms[x.id], gist: `gist ${x.id}`, wide: terms[x.id].length === 3 ? 2 : -1 }]));
  };
  lib.search = async (q) => {
    lib.searches.push(q);
    return (shelf[q] || []).map((c) => ({ ...c }));
  };
  lib.usedBy = async (id) => (id === 'taken-elsewhere' ? 'another-video' : null);
  lib.mark = async (id) => {
    lib.marked.push(id);
  };
  return lib;
}
const sheet = async () => ({ mime: 'image/png', data: 'AA==' });
/** Nakli aankh: bad(item) sach ho to rad (wajah us ka jawab); sab sawal `seen` mein */
function eye(bad = () => '') {
  const seen = [];
  const vision = async (items) => {
    seen.push(...items);
    return { verdicts: items.map((x, n) => ({ n, ok: !bad(x), why: bad(x) || '', people: false })) };
  };
  return { seen, vision };
}
const shotsOf = (rec) => rec.lines.flatMap((l) => l.shots);
const by = (rec, id) => rec.lines.find((l) => l.id === id);

async function cleanup() {
  const { db } = require('../worker/lib/db');
  for (const p of ['scene:', 'aiclip:']) {
    for (const k of await db.keys(p).catch(() => [])) {
      const v = await db.get(k).catch(() => null);
      if (String(v?.url || '').includes(RUN)) await db.del(k).catch(() => {});
    }
  }
  for (const k of await db.keys(`scenes-n:${RUN}`).catch(() => [])) await db.del(k).catch(() => {});
  const dir = path.join(ROOT, '.data', 'files', 'videos');
  for (const d of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (d.startsWith(RUN)) fs.rmSync(path.join(dir, d), { recursive: true, force: true });
}

async function clipsOnly() {
  const F = fail('clips only');
  const V = require('../worker/steps/visuals');
  const settings = { channel: {}, clips: { ai_month_usd: 0 } };
  const run = (video, io) => quiet(() => V.pickVisuals(video, null, settings, { sheet, ...io }));
  try {
    // 1) sab lines ki apni clip: har shot clip, koi tasveer nahi, credits, library par nishan
    const L1 = [line(1, 'hook', 'A messy kitchen counter'), line(2, 'body1', 'Hands cutting a lemon'), line(3, 'body1', 'Hands wiping a microwave'), line(4, 'outro', 'A clean kitchen')];
    const lib1 = library({ L1: ['messy kitchen', 'dirty kitchen', 'kitchen'], L2: ['cutting lemon', 'lemon', 'cooking'], L3: ['wiping microwave', 'microwave', 'cleaning'], L4: ['clean kitchen', 'kitchen counter', 'home'] },
      { 'messy kitchen': [clip('a1')], 'cutting lemon': [clip('b1')], 'wiping microwave': [clip('c1')], 'clean kitchen': [clip('d1')] });
    const e1 = eye();
    const { out: r1 } = await run(videoOf('all', L1), { stock: lib1, vision: e1.vision });
    if (r1.v !== V.SCENE_V || shotsOf(r1).length !== 4 || shotsOf(r1).some((s) => s.kind !== 'video') || r1.lines.some((l) => l.picked !== 'clip' || l.kind !== 'video') || r1.missing) F(`sab clips: ${r1.lines.map((l) => `${l.id}:${l.picked}:${l.kind}`).join(' ')}`);
    const s1 = by(r1, 'L2').shots[0];
    if (s1.url !== 'https://cdn.example.com/b1.mp4' || s1.source !== 'Pixabay' || s1.credit !== 'Pixabay / Tester' || s1.clip_id !== 'b1' || s1.query !== 'cutting lemon' || s1.dur !== 20 || by(r1, 'L2').poster !== 'https://cdn.example.com/b1.jpg') F(`clip ka shot: ${JSON.stringify(s1)}`);
    if (r1.sources.join() !== 'Pixabay' || r1.photo_credits.length || r1.counts.clips !== 4 || lib1.marked.sort().join() !== 'a1,b1,c1,d1' || lib1.theme !== '3 Kitchen Hacks' || lib1.asked !== 1) F(`record: ${JSON.stringify({ s: r1.sources, c: r1.counts, m: lib1.marked, t: lib1.theme })}`);
    if (e1.seen.some((x) => x.clip !== 'stock' || !/^gist L/.test(x.gist))) F('aankh ko clip ke saath line ka maani nahi gaya');

    // 2) theek talash ki clip rad (fit), khuli talash ki clip narmi se pass; doosri video mein lagi clip nahi
    const lib2 = library({ L1: ['jar lid', 'glass jar', 'kitchen'] }, { 'jar lid': [clip('taken-elsewhere'), clip('j1'), clip('j2')], 'glass jar': [clip('g1')], kitchen: [clip('k1')] });
    const e2 = eye((x) => (x.loose ? '' : 'fit'));
    const { out: r2, said: said2 } = await run(videoOf('loose', [line(1, 'body1', 'Hands opening a jar with a rubber band')]), { stock: lib2, vision: e2.vision });
    const s2 = by(r2, 'L1').shots[0];
    if (s2.clip_id !== 'k1' || s2.query !== 'kitchen' || e2.seen.map((x) => `${x.q}:${x.loose}`).join() !== 'jar lid:false,jar lid:false,glass jar:false,kitchen:true') F(`khuli talash: ${s2.clip_id} / ${e2.seen.map((x) => `${x.q}:${x.loose}`)}`);
    if (!said2.some((x) => /rad \(fit\)/.test(x))) F('rad hone ki wajah log mein nahi');

    // 2b) doosri video mein lagi clip (malik 2026-12-23): nayi clip pehle; nayi na ho to wohi clip lagti hai (shot par
    //     shared), ek video ke andar do dafa kabhi nahi; settings.video.reuse_clips false = purana qaida (kabhi nahi)
    const LS = [line(1, 'body1', 'Ants walking on a tree'), line(2, 'body1', 'An ant hill in a forest'), line(3, 'body1', 'Ants carrying a leaf')];
    const libS = () => library({ L1: ['ants tree'], L2: ['ant hill'], L3: ['ants leaf'] }, { 'ants tree': [clip('taken-elsewhere'), clip('n1')], 'ant hill': [clip('taken-elsewhere')], 'ants leaf': [clip('taken-elsewhere'), clip('n3')] });
    const { out: rS, said: saidS } = await run(videoOf('share', LS), { stock: libS(), vision: eye().vision });
    const idS = (r) => r.lines.map((l) => `${l.id}:${l.picked}:${l.shots[0]?.clip_id || ''}:${l.shots[0]?.shared || ''}`).join(' ');
    if (idS(rS) !== 'L1:clip:n1: L2:clip:taken-elsewhere:another-video L3:clip:n3:') F(`doosri video ki clip: ${idS(rS)}`);
    if (!saidS.some((x) => /yeh clip video another-video mein bhi lagi hai/.test(x)) || !saidS.some((x) => /1 clips kisi aur video mein bhi lagi hain/.test(x))) F('doosri video ki clip ki log line nahi');
    const strict = { ...settings, video: { reuse_clips: false } };
    const { out: rS0 } = await quiet(() => V.pickVisuals(videoOf('share0', LS), null, strict, { sheet, stock: libS(), vision: eye().vision }));
    if (by(rS0, 'L2').picked !== 'near' || shotsOf(rS0).some((s) => s.shared) || by(rS0, 'L1').shots[0].clip_id !== 'n1') F(`reuse_clips false par bhi doosri video ki clip lagi: ${idS(rS0)}`);

    // 3) clip na mile: usi hisse ki line ki clip wahin se jari; doosre hisse ki qareeb line baad mein; phir shuru se
    const L3 = [line(1, 'body1', 'Hands cutting a lemon'), line(2, 'body2', 'A tray of herbs'), line(3, 'body2', 'Oil poured on herbs'), line(4, 'body2', 'A freezer door'), line(5, 'body2', 'Frozen cubes'), line(6, 'body2', 'A pan with a cube'), line(7, 'body2', 'A plate of food'), line(8, 'recap', 'A clean kitchen'), line(9, 'outro', 'Hands placing a plate on a shelf')];
    const lib3 = library({ L1: ['cutting lemon'], L2: ['herbs tray'], L3: ['nothing here'], L4: ['nothing there'], L5: ['none'], L6: ['none 2'], L7: ['none 3'], L8: ['clean kitchen'], L9: ['plate shelf'] }, { 'cutting lemon': [clip('lem', { dur: 30 })], 'herbs tray': [clip('herb', { dur: 20 })], 'clean kitchen': [clip('rec')], 'plate shelf': [clip('end')] });
    const { out: r3, said: said3 } = await run(videoOf('near', L3), { stock: lib3, vision: eye().vision });
    const urls3 = r3.lines.map((l) => `${l.id}:${l.picked}:${(l.shots[0]?.url || '').replace('https://cdn.example.com/', '')}`).join(' ');
    // herb (20 s; aankh ne pehle 14 s dekhe): L2 0–4, L3 4 se, L4 8 se, L5 par 12 + 2.5 > 14 → shuru se, L6 4 se, L7 8 se
    if (urls3 !== 'L1:clip:lem.mp4 L2:clip:herb.mp4 L3:near:herb.mp4#t=4 L4:near:herb.mp4#t=8 L5:near:herb.mp4 L6:near:herb.mp4#t=4 L7:near:herb.mp4#t=8 L8:clip:rec.mp4 L9:clip:end.mp4') F(`saath wali clip: ${urls3}`);
    if (by(r3, 'L3').near !== 'L2' || by(r3, 'L3').shots[0].kind !== 'video' || !by(r3, 'L3').shots[0].near || r3.counts.near !== 5 || r3.counts.clips !== 4 || r3.missing) F(`near record: ${JSON.stringify({ n: by(r3, 'L3').near, c: r3.counts })}`);
    if (!said3.some((x) => /L3 L2 ki clip jari \(4s se\)/.test(x)) || !said3.some((x) => /koi khari tasveer nahi/.test(x))) F('near ki log line nahi');
    // doosre hisse se: akeli line ke hisse mein koi clip nahi → qareeb ki line (NEAR tak); L2 phir L1 se (zanjeer)
    const L3b = [line(1, 'hook', 'A messy kitchen'), line(2, 'intro', 'Things on a table'), line(3, 'body1', 'Hands cutting a lemon'), line(4, 'body1', 'A bowl of water')];
    const lib3b = library({ L1: ['x1'], L2: ['x2'], L3: ['cutting lemon'], L4: ['bowl water'] }, { 'cutting lemon': [clip('lem2')], 'bowl water': [clip('bowl')] });
    const { out: r3b } = await run(videoOf('near2', L3b), { stock: lib3b, vision: eye().vision });
    if (by(r3b, 'L1').near !== 'L3' || by(r3b, 'L2').near !== 'L1' || by(r3b, 'L1').picked !== 'near' || by(r3b, 'L2').shots[0].clip_id !== 'lem2') F(`doosre hisse se: L1←${by(r3b, 'L1').near} L2←${by(r3b, 'L2').near}`);

    // 4) clips ki key nahi (aur AI clips band): saaf ghalti, kuch nahi banta
    const e4 = await run(videoOf('nokey', L1), { stock: null, vision: eye().vision }).then(() => null, (e) => e);
    if (!e4 || !e4.user || e4.status !== 400 || !/Pixabay/.test(e4.message)) F(`key ke baghair: ${e4 && e4.message}`);

    // 5) bohat kam clips: 6 mein se 1 → ruk (slideshow jaisi video nahi banti)
    const L5 = [1, 2, 3, 4, 5, 6].map((n) => line(n, 'body1', `Scene number ${n} with a lemon`));
    const lib5 = library(Object.fromEntries(L5.map((l) => [l.id, [`q ${l.id}`]])), { 'q L1': [clip('only')] });
    const e5 = await run(videoOf('few', L5), { stock: lib5, vision: eye().vision }).then(() => null, (e) => e);
    if (!e5 || !e5.user || e5.status !== 503 || !/sirf 1 ki apni clip/.test(e5.message)) F(`kam clips par bhi video bani: ${e5 && e5.message}`);

    // 6) aankh band (status wali ghalti): qadam ruk jata hai — bina jaanch koi clip nahi
    const down = async () => {
      throw Object.assign(new Error('quota'), { status: 429 });
    };
    const e6 = await run(videoOf('down', L1), { stock: library({ L1: ['messy kitchen'], L2: ['a'], L3: ['b'], L4: ['c'] }, { 'messy kitchen': [clip('z1')] }), vision: down }).then(() => null, (e) => e);
    if (!e6 || e6.status !== 503 || !/jaanch/.test(e6.message)) F(`aankh band par bhi clip lagi: ${e6 && e6.message}`);

    // 7) AI clip: sirf hadd ke andar (cap 1), us ki tasveer kabhi shot nahi, nishan (ai / source / credit) rehte hain
    const mock = require('../worker/lib/mock');
    const anim = { cap: 1, month_usd: 5, model: 'hailuo', spent: 0, sent: 0 };
    anim.price = async () => 0.27;
    anim.reserve = async (usd) => ((anim.spent += usd), true);
    anim.refund = async (usd) => {
      anim.spent -= usd;
    };
    anim.clip = async (o) => {
      anim.sent++;
      if (!Buffer.isBuffer(o.buf) || !/small natural movement/.test(o.prompt)) throw new Error('fal ko tasveer / prompt nahi mila');
      return { buf: Buffer.alloc(20000, 1), model: 'fal-ai/minimax/hailuo-02/standard/image-to-video', name: 'Hailuo-02', secs: 6 };
    };
    const L7 = [line(1, 'hook', 'A messy kitchen counter'), line(2, 'body1', 'Hands cutting a lemon'), line(3, 'body1', 'A rare gadget nobody filmed'), line(4, 'body1', 'Another rare gadget')];
    const lib7 = library({ L1: ['messy kitchen'], L2: ['cutting lemon'], L3: ['rare'], L4: ['rare 2'] }, { 'messy kitchen': [clip('m7')], 'cutting lemon': [clip('l7')] });
    const e7 = eye();
    const { out: r7 } = await run(videoOf('ai', L7), { stock: lib7, vision: e7.vision, anim, draw: (o) => mock.draw(o), model: 'mock' });
    const ai = r7.lines.filter((l) => l.picked === 'ai-clip');
    const a = ai[0]?.shots[0];
    if (ai.length !== 1 || !a || a.kind !== 'video' || a.ai !== true || !/^fal\.ai \(Hailuo-02\)$/.test(a.source) || a.credit !== 'AI clip' || !/\.jpg/.test(a.from) || !/\.mp4/.test(a.url) || a.dur !== 6 || !ai[0].anim) F(`AI clip ka shot: ${JSON.stringify(a)}`);
    const other = r7.lines.find((l) => ['L3', 'L4'].includes(l.id) && l.picked !== 'ai-clip');
    if (other.picked !== 'near' || shotsOf(r7).some((s) => s.kind !== 'video') || anim.sent !== 1 || Math.abs(anim.spent - 0.27) > 1e-9 || r7.counts.ai_clips !== 1 || r7.counts.ai_usd !== 0.27) F(`hadd: ${other.id}:${other.picked}, bheji ${anim.sent}, $${anim.spent}, ${JSON.stringify(r7.counts)}`);
    if (!e7.seen.some((x) => x.clip === '') || !e7.seen.some((x) => x.clip === 'ai')) F('AI clip ki tasveer / clip aankh se nahi guzri');
    // dobara: AI clip yaad se (paisa dobara nahi), asli clips wohi (koi nayi talash nahi)
    const lib7b = library({}, {});
    const { out: r7b } = await run({ ...videoOf('ai', L7), visuals: r7 }, { stock: lib7b, vision: eye().vision, anim, draw: (o) => mock.draw(o), model: 'mock' });
    if (anim.sent !== 1 || by(r7b, ai[0].id).shots[0].url !== a.url || by(r7b, 'L1').shots[0].clip_id !== 'm7' || lib7b.searches.some((q) => ['messy kitchen', 'cutting lemon'].includes(q))) F(`dobara chalane par: bheji ${anim.sent}, talash ${lib7b.searches}`);

    // 8) lambi line (9 s): do clips; "Replace clip": hatayi hui clip dobara nahi, agli clip
    const L8 = [line(1, 'body1', 'Hands cutting a lemon'), line(2, 'body1', 'A bowl of water')];
    const shelf8 = { 'cutting lemon': [clip('p1'), clip('p2'), clip('p3')], 'bowl water': [clip('w1')] };
    const { out: r8 } = await run(videoOf('long', L8, (l) => (l.id === 'L1' ? 10 : 4)), { stock: library({ L1: ['cutting lemon'], L2: ['bowl water'] }, shelf8), vision: eye().vision });
    if (by(r8, 'L1').shots.map((s) => s.clip_id).join() !== 'p1,p2' || by(r8, 'L2').shots.length !== 1) F(`lambi line: ${by(r8, 'L1').shots.map((s) => s.clip_id)}`);
    const shot = JSON.parse(JSON.stringify(r8));
    const l1 = by(shot, 'L1');
    l1.rejected = [...l1.shots.map((s) => s.url)];
    l1.shots = [];
    const lib8b = library({ L1: ['never asked'] }, shelf8);
    const { out: r8b } = await run({ ...videoOf('long', L8, (l) => (l.id === 'L1' ? 10 : 4)), visuals: shot }, { stock: lib8b, vision: eye().vision });
    if (by(r8b, 'L1').shots[0].clip_id !== 'p3' || by(r8b, 'L1').round !== 1 || by(r8b, 'L2').shots[0].clip_id !== 'w1' || lib8b.asked !== 0) F(`Replace clip: ${by(r8b, 'L1').shots.map((s) => s.clip_id)} round ${by(r8b, 'L1').round}, sawal ${lib8b.asked}`);

    // 9) AI ne talash ke lafz na diye: manzar ke apne lafzon se talash
    const lib9 = library({}, { 'cutting lemon board': [clip('own1')] });
    const { out: r9 } = await run(videoOf('ownq', [line(1, 'body1', 'Hands cutting a lemon on a board')]), { stock: lib9, vision: eye().vision });
    if (by(r9, 'L1').shots[0]?.clip_id !== 'own1') F(`apni talash: ${lib9.searches}`);
  } finally {
    await cleanup();
  }
  console.log('clips only: har shot clip (koi khari tasveer nahi), khuli talash narmi se, clip na mile = saath wali clip wahin se jari (#t=, usi hisse ki pehle), key nahi / kam clips / aankh band = ruk, AI clip hadd ke andar aur us ki tasveer shot nahi, yaad se dobara muft, lambi line 2 clips, Replace clip = agli clip');
}

async function mockClips() {
  const F = fail('mock clips');
  if (!require('../worker/lib/core').MOCK) return console.log('mock clips: MOCK=1 nahi — chhor diya');
  const V = require('../worker/steps/visuals');
  const mock = require('../worker/lib/mock');
  const lines = mock.LINES.map((l) => ({ ...l }));
  const video = { ...videoOf('mock', lines), idea: mock.IDEAS[0] };
  try {
    const { out: r } = await quiet(() => V.pickVisuals(video, null, { channel: {} }));
    if (r.lines.length !== lines.length || shotsOf(r).some((s) => s.kind !== 'video') || r.lines.some((l) => !l.shots.length) || r.missing || !r.sources.includes('Pixabay')) F(`nakli video: ${r.lines.map((l) => `${l.id}:${l.picked}`).join(' ')}`);
    // thumbnails take the clips' posters (lib/thumb.js sceneCandidates): each must be a link that really downloads
    const cands = require('../worker/lib/thumb').sceneCandidates({ ...video, visuals: r });
    if (!cands.length) F('thumbnail ke liye koi poster nahi');
    const tmp = path.join(require('os').tmpdir(), `${RUN}-poster.png`);
    try {
      for (const c of cands.slice(0, 3)) {
        await require('../worker/lib/stock').fetchTo(c.url, tmp).catch((e) => F(`poster nahi utra (${String(c.url).slice(0, 40)}): ${e.message}`));
        if (!fs.existsSync(tmp) || fs.statSync(tmp).size < 50) F('poster ki file khali');
      }
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    const { out: tall } = await quiet(() => V.pickVisuals({ ...video, id: `${RUN}-tall`, kind: 'short' }, null, { channel: {} }));
    if (tall.lines.some((l) => !(l.shots[0]?.h > l.shots[0]?.w))) F('Short ki nakli clips khari nahi');
  } finally {
    await cleanup();
  }
  console.log(`mock clips: bina keys ${lines.length} lines ki clips nakli library se (Short: khari clips)`);
}

/**
 * clipFit (lib/clipfit.js): awaaz se pehle har line ki nayi clip. Nakli library: kuch lafzon par clips, ek clip doosri
 * video mein lagi hui; nakli Gemini: ek achhi nayi line, ek khatarnak (chemicals), ek bohat lambi, ek jis ki clip nahi.
 */
async function clipFitPart() {
  const F = fail('clip fit');
  const { clipFit } = require('../worker/lib/clipfit');
  // har hisse mein zyada se zyada 1 line bina clip: yahan sirf line ka tareeqa (hack badalna neeche hackSwap mein)
  const L = (id, text, scene, section) => ({ id, section, text_ur: text, text_roman: text, mood: 'calm', visual: { type: 'scene', scene } });
  const lines = () => [
    L('L1', 'Number one: cut a lemon in half.', 'Hands cutting a lemon on a board', 'body1'),
    L('L2', 'Put it in a glass jar with a lid.', 'Hands closing a glass jar', 'body1'),
    L('L3', 'Spray the oven with the cleaner.', 'Hands spraying an oven', 'body2'),
    L('L4', 'Label it with a label maker.', 'Hands using a label maker', 'body3'),
    L('L5', 'Fold the towel in three.', 'Hands folding a towel', 'body3'),
    L('L6', 'Wipe the steel sink dry.', 'Hands wiping a steel sink', 'body4'),
  ];
  const T = { L1: ['cutting lemon', 'lemon', 'kitchen'], L2: ['glass jar lid', 'glass jar', 'kitchen'], L3: ['spraying oven', 'oven', 'kitchen'], L4: ['label maker', 'labels', 'home office'], L5: ['folding towel', 'towel', 'laundry'], L6: ['wiping sink', 'steel sink', 'kitchen'] };
  const lib = { 'cutting lemon': ['a1'], 'plastic box lid': ['b1'], 'folding towel': ['c1', 'c2'], 'marker pen writing': ['d1'], kitchen: ['k1', 'k2', 'k3'], 'wiping sink': ['u1'] };
  const searched = [];
  const stock = {
    queries: async (items) => new Map(items.map((x) => [x.id, { q: T[x.id], gist: '', wide: 2 }])),
    search: async (q) => (searched.push(q), (lib[q] || []).map((id) => ({ id, url: `https://cdn.example.com/${id}.mp4`, dur: 20, w: 1920, h: 1080 }))),
    usedBy: async (id) => (id === 'u1' ? 'other-video' : null), // L6 ki clip doosri video mein lag chuki
  };
  const asked = [];
  const llm = async ({ prompt }) => {
    asked.push(prompt);
    return { data: { lines: [
      { id: 'L2', text: 'Put it in a plastic box with a lid.', scene: 'Hands closing a plastic box', q: ['plastic box lid', 'plastic box', 'kitchen'] },
      { id: 'L3', text: 'Mix bleach and vinegar and spray the oven.', scene: 'Hands spraying', q: ['cutting lemon'] },
      { id: 'L4', text: 'Write the date on it with a marker pen so you always know exactly when you made it and when it should be used up.', scene: 'Hands writing', q: ['marker pen writing'] },
      { id: 'L6', text: 'Wipe the sink dry with a cloth.', scene: 'Hands wiping', q: ['wiping sink'] },
    ] } };
  };
  const video = { id: `${RUN}-fit`, kind: 'video', idea: { title_en: '6 Kitchen Hacks' } };
  const { out: r } = await quiet(() => clipFit(video, { lines: lines(), title_working: 'x' }, {}, { stock, llm, rounds: 2, judge: null }));
  const by = (id) => r.lines.find((l) => l.id === id);
  if (by('L2').text_roman !== 'Put it in a plastic box with a lid.' || by('L2').text_ur !== by('L2').text_roman || !/plastic box/.test(by('L2').visual.scene) || by('L2').clipfit?.from !== 'Put it in a glass jar with a lid.') F(`achhi nayi line nahi lagi: ${JSON.stringify(by('L2'))}`);
  if (/bleach/i.test(by('L3').text_roman) || by('L3').text_roman !== 'Spray the oven with the cleaner.') F('chemicals wali nayi line lag gayi');
  if (by('L4').text_roman !== 'Label it with a label maker.') F('bohat lambi nayi line lag gayi');
  // L6 ki clip (u1) doosri video mein lagi hai: ab woh bhi ginti hai (nayi na mile to wohi clip — malik 2026-12-23), line nahi badalti
  if (by('L6').text_roman !== 'Wipe the steel sink dry.' || by('L6').clipfit) F('doosri video ki clip wali line badal gayi');
  if (by('L1').text_roman !== 'Number one: cut a lemon in half.' || by('L5').text_roman !== 'Fold the towel in three.') F('theek lines badal gayin');
  if (r.clipfit.checked !== 6 || r.clipfit.ok !== 4 || r.clipfit.rewritten.map((x) => x.id).join() !== 'L2' || r.clipfit.missing.join() !== 'L3,L4') F(`ginti: ${JSON.stringify(r.clipfit)}`);
  if (asked.length !== 2 || !asked[0].includes('L3 —') || asked[0].includes('L6 —') || asked[1].includes('L2 —')) F(`do baari: ${asked.length}`);
  if (searched.includes('kitchen')) F('khula lafz (kitchen) bhi gina gaya');
  // purana qaida (settings.video.reuse_clips false): doosri video ki clip nahi ginti — L6 bhi bina clip, us ki nayi line (wohi clip) rad
  asked.length = 0;
  const { out: r0 } = await quiet(() => clipFit({ ...video, id: `${RUN}-fit0` }, { lines: lines(), title_working: 'x' }, { video: { reuse_clips: false } }, { stock, llm, rounds: 2, judge: null }));
  const l6 = r0.lines.find((l) => l.id === 'L6');
  if (l6.text_roman !== 'Wipe the steel sink dry.' || r0.clipfit.ok !== 3 || r0.clipfit.missing.join() !== 'L3,L4,L6' || !asked[0].includes('L6 —')) F(`reuse_clips false: ${JSON.stringify(r0.clipfit)}`);
  // malik ki apni script: lafz kabhi nahi badalte; clips ki key nahi: wohi script
  asked.length = 0;
  const { out: own } = await quiet(() => clipFit({ ...video, own_script: { text: 'x' } }, { lines: lines() }, {}, { stock, llm, judge: null }));
  if (asked.length || own.lines[1].text_roman !== 'Put it in a glass jar with a lid.' || own.clipfit.missing.join() !== 'L2,L3,L4') F(`malik ki script badal gayi: ${JSON.stringify(own.clipfit)}`);
  // 2026-12-23 (Amazon video): nayi line doosri line ki naqal nahi ("Thank you for watching" do dafa); aakhir (outro) kabhi nahi badalta
  const { sameLine } = require('../worker/lib/clipfit');
  if (!sameLine('Thank you for watching Wild IQ, and we will see you on the next wildlife adventure.', 'Thank you for watching Wild IQ and we will see you on the next adventure!') || sameLine('The eel makes 860 volts.', 'The jaguar swims across rivers.')) F('sameLine ghalat');
  const dupLines = () => [L('L1', 'Number one: cut a lemon in half.', 'Hands cutting a lemon', 'body1'), L('L2', 'Put it in a glass jar with a lid.', 'Hands closing a jar', 'body1'), L('L3', 'Tell me in the comments.', 'A kitchen', 'outro'), L('L4', 'Thank you for watching, see you next time.', 'A kitchen', 'outro')];
  const dupLlm = async () => ({ data: { lines: [{ id: 'L2', text: 'Number one: cut a lemon in half today.', scene: 'Hands cutting', q: ['cutting lemon'] }, { id: 'L3', text: 'Thank you for watching, see you next time.', scene: 'x', q: ['kitchen'] }] } });
  const { out: dup } = await quiet(() => clipFit({ ...video, id: `${RUN}-dup` }, { lines: dupLines() }, {}, { stock, llm: dupLlm, rounds: 1, judge: null }));
  if (dup.lines[1].text_roman !== 'Put it in a glass jar with a lid.' || dup.lines[2].text_roman !== 'Tell me in the comments.') F(`naqal wali / aakhir ki line badal gayi: ${dup.lines.map((l) => l.text_roman).join(' | ')}`);
  const plain = { lines: lines() };
  const { out: none } = await quiet(() => clipFit(video, plain, {}, { stock: null, llm }));
  if (none !== plain) F('key ke baghair script badli');
  console.log('clip fit: awaaz se pehle har line ki clip (nayi pehle, phir doosri video mein lagi hui) — na mile to line dobara (plastic box), chemicals / lambi nayi line nahi, reuse_clips false = doosri video ki clip nahi ginti, khula lafz nahi ginta, do baari, malik ki script nahi badalti');
  await hackSwap();
}

/**
 * Hack ki 2+ lines bina clip = poora hack naya (malik 2026-12-21): research ka bacha hua hack, wahi "Number two:" sira,
 * utni hi lines, safety (pehli koshish bleach = rad), clips pehle; bachi 1 line phir line ke tareeqe se. Short mein nahi.
 */
async function hackSwap() {
  const F = fail('hack swap');
  const { clipFit } = require('../worker/lib/clipfit');
  const L = (id, text, section) => ({ id, section, text_ur: text, text_roman: text, mood: 'calm', visual: { type: 'scene', scene: 'Hands' } });
  const lines = () => [
    L('L1', 'Here are two quick kitchen hacks.', 'hook'),
    L('L2', 'Number one: The lemon trick.', 'body1'),
    L('L3', 'Cut a lemon and rub the board.', 'body1'),
    L('L4', 'Number two: The wax jar seal.', 'body2'),
    L('L5', 'Melt wax over a glass jar lid.', 'body2'),
    L('L6', 'Press a ribbon into the wax.', 'body2'),
  ];
  const T = { L1: ['hook talk', 'kitchen', 'kitchen'], L2: ['lemon close', 'lemon', 'kitchen'], L3: ['cutting lemon', 'lemon', 'kitchen'], L4: ['jar shelf', 'jar', 'kitchen'], L5: ['melting wax jar', 'wax', 'kitchen'], L6: ['ribbon wax', 'ribbon', 'kitchen'] };
  const lib = { 'hook talk': ['h1'], 'lemon close': ['h2'], 'cutting lemon': ['h3'], 'jar shelf': ['h4'], 'grapes bowl': ['g1'], 'washing grapes': ['g2'], 'grapes freezer bag': ['g3'], kitchen: ['k1'] };
  const stock = {
    queries: async (items) => new Map(items.map((x) => [x.id, { q: T[x.id], gist: '', wide: 2 }])),
    search: async (q) => (lib[q] || []).map((id) => ({ id, url: `https://cdn.example.com/${id}.mp4`, dur: 20, w: 1920, h: 1080 })),
    usedBy: async () => null,
  };
  const asked = [];
  const llm = async ({ kind, prompt }) => {
    asked.push({ kind, prompt });
    if (kind === 'clipfit-hack' && asked.filter((x) => x.kind === kind).length === 1) return { data: { name: 'Oven shine', lines: [
      { text: 'Number two: Oven shine.', scene: 'Oven', q: ['grapes bowl'] },
      { text: 'Mix bleach and vinegar in a bowl.', scene: 'Bowl', q: ['washing grapes'] },
      { text: 'Spray it on the oven door.', scene: 'Oven', q: ['grapes freezer bag'] },
    ] } };
    if (kind === 'clipfit-hack') return { data: { name: 'Freeze grapes', lines: [
      { text: 'Freeze grapes for a cold snack.', scene: 'A bowl of grapes', q: ['grapes bowl', 'grapes'] },
      { text: 'Wash the grapes and dry them well.', scene: 'Hands washing grapes', q: ['washing grapes'] },
      { text: 'Freeze them flat on a tray.', scene: 'A tray in a freezer', q: ['grapes on tray'] },
    ] } };
    if (kind === 'clipfit') return { data: { lines: [{ id: 'L6', text: 'Keep them in a freezer bag.', scene: 'A freezer bag', q: ['grapes freezer bag'] }] } };
    throw new Error(`unexpected ${kind}`);
  };
  let checked = 0;
  const safety = async (h) => (checked++, { keep: new Set(h.map((x) => x.id)), dropped: [] });
  const video = { id: `${RUN}-swap`, kind: 'video', idea: { title_en: '2 Kitchen Hacks' }, research: { hacks: [{ name: 'The lemon trick', needs: ['lemon'], steps: ['rub'], result: 'clean' }, { name: 'Freeze grapes', needs: ['grapes'], steps: ['wash', 'freeze'], result: 'cold snack' }] } };
  const script = { lines: lines(), chapters: [{ line: 'L2', label: '1. The lemon trick' }, { line: 'L4', label: '2. The wax jar seal' }], shorts: [{ title_roman: 'Wax seal', hook: 'The wax jar seal', from: 'L4', to: 'L6' }] };
  const { out: r } = await quiet(() => clipFit(video, script, {}, { stock, llm, safety, judge: null }));
  const by = (id) => r.lines.find((l) => l.id === id);
  const hk = asked.filter((x) => x.kind === 'clipfit-hack');
  if (hk.length !== 2) F(`naya hack ${hk.length} dafa manga`);
  if (!hk[0].prompt.includes('"Freeze grapes" (animals') || hk[0].prompt.includes('"The lemon trick" (animals')) F('research ke bache hue hack nahi diye (ya pehle se laga hack diya)');
  if (!hk[0].prompt.includes('exactly 3 lines') || !hk[0].prompt.includes('"Number two:"')) F('lines ki ginti / sira prompt mein nahi');
  if (!/not used: safety ka qaida/.test(hk[1].prompt)) F('doosri koshish mein pichhli wajah nahi');
  if (!/already tried and rejected[^\n]*"Oven shine"/.test(hk[1].prompt) || /already tried/.test(hk[0].prompt)) F('rad hue naam agle sawal mein nahi');
  if (checked !== 1) F(`AI safety jaanch ${checked} dafa (bleach wala code qaide par hi rukna chahiye)`);
  if (by('L4').text_roman !== 'Number two: Freeze grapes for a cold snack.' || by('L4').text_ur !== by('L4').text_roman) F(`sira nahi laga: ${by('L4').text_roman}`);
  if (by('L5').text_roman !== 'Wash the grapes and dry them well.' || by('L5').clipfit?.hack !== 'Freeze grapes') F('naye hack ki line nahi lagi');
  if (by('L6').text_roman !== 'Keep them in a freezer bag.') F(`bachi line line-tareeqe se nahi badli: ${by('L6').text_roman}`);
  if (by('L2').text_roman !== 'Number one: The lemon trick.' || by('L1').text_roman !== 'Here are two quick kitchen hacks.') F('doosre hisse badal gaye');
  if (r.clipfit.hacks.length !== 1 || r.clipfit.hacks[0].to !== 'Freeze grapes' || r.clipfit.rewritten.map((x) => x.id).join() !== 'L6' || r.clipfit.missing.length) F(`ginti: ${JSON.stringify(r.clipfit)}`);
  if (r.chapters[1].label !== 'Freeze grapes' || r.chapters[0].label !== '1. The lemon trick' || r.shorts[0].title_roman !== 'Freeze grapes' || script.chapters[1].label !== '2. The wax jar seal') F('chapters / Shorts ke naam');
  if (r.lines.length !== 6 || r.lines.map((l) => l.id).join() !== 'L1,L2,L3,L4,L5,L6') F('ids hil gayin');
  // naya hack us janwar ka jo video mein pehle se hai (a8d5: macaw do dafa) = nahi
  const again = async ({ kind }) => (kind === 'clipfit-hack' ? { data: { name: 'Shiny board', animal: 'fresh lemons', lines: [{ text: 'Shiny board.', q: ['grapes bowl'] }, { text: 'Wash it well.', q: ['washing grapes'] }, { text: 'Dry it flat.', q: ['grapes freezer bag'] }] } } : { data: { lines: [] } });
  const { out: dup, said: dupLog } = await quiet(() => clipFit({ ...video, id: `${RUN}-dup` }, { lines: lines(), chapters: script.chapters.map((c) => ({ ...c })), shorts: [] }, {}, { stock, llm: again, safety, judge: null }));
  if (dup.clipfit.hacks.length || !dupLog.some((x) => /"fresh lemons" is video mein pehle se hai/.test(x))) F(`wohi janwar dobara aa gaya: ${JSON.stringify(dup.clipfit.hacks)}`);
  // 2 hack lagatar na badlein = teesre ko chherte hi nahi (topic ki clips kam: waqt aur Gemini ki hadd)
  const many = [L('L1', 'Number one: A.', 'body1'), L('L2', 'a2.', 'body1'), L('L3', 'Number two: B.', 'body2'), L('L4', 'b2.', 'body2'), L('L5', 'Number three: C.', 'body3'), L('L6', 'c2.', 'body3')];
  const none = { queries: async (items) => new Map(items.map((x) => [x.id, { q: ['nothing here', 'none'], gist: '', wide: 2 }])), search: async () => [], usedBy: async () => null };
  let hackAsks = 0;
  const bad = async ({ kind }) => (kind === 'clipfit-hack' ? (hackAsks++, { data: { name: 'X', lines: [{ text: 'one line only' }] } }) : { data: { lines: [] } });
  await quiet(() => clipFit(video, { lines: many }, {}, { stock: none, llm: bad, safety, judge: null }));
  if (hackAsks !== 4) F(`2 hack fail hone ke baad bhi teesra chhera (${hackAsks} sawal, 4 chahiye the)`);
  // Short: poora hack kabhi nahi badalta
  asked.length = 0;
  await quiet(() => clipFit({ ...video, kind: 'short' }, { lines: lines() }, {}, { stock, llm, safety, judge: null }));
  if (asked.some((x) => x.kind === 'clipfit-hack')) F('Short ka hack badalne ki koshish');
  console.log('hack swap: hack ki 2+ lines bina clip = research ka bacha hua hack (wahi sira, utni lines, safety, clips pehle), bachi line line-tareeqe se; chapters / Shorts naye naam; Short mein nahi');
  await eyeFit();
}

/**
 * Aankh awaaz se pehle (malik 2026-12-21: "clips bilkul us hack k sath k hon"): clip tab hi "mili" jab aankh pass kare;
 * pehli 2 rad = agli 2; rad line dobara likhi; faisla db mein, visuals wahi clip dobara Gemini ko nahi dikhata.
 */
async function eyeFit() {
  const F = fail('eye fit');
  const { clipFit } = require('../worker/lib/clipfit');
  const V = require('../worker/steps/visuals');
  const { db } = require('../worker/lib/db');
  const L = (id, text, section) => ({ id, section, text_ur: text, text_roman: text, mood: 'calm', visual: { type: 'scene', scene: 'Hands' } });
  const T = { L1: ['cutting lemon', 'lemon', 'kitchen'], L2: ['rubbing board', 'board', 'kitchen'] };
  const lib = { 'cutting lemon': ['x1', 'x2'], lemon: ['x3', 'x4'], 'rubbing board': ['y1'], 'lemon on board': ['r1'], kitchen: ['k1'] };
  const stock = {
    queries: async (items) => new Map(items.map((x) => [x.id, { q: T[x.id], gist: 'g', wide: 2 }])),
    search: async (q) => (lib[q] || []).map((id) => ({ id, url: `https://cdn.example.com/${id}.mp4`, dur: 20, w: 1920, h: 1080 })),
    usedBy: async () => null,
  };
  const shown = [];
  const judge = async (cands) => {
    for (const c of cands) {
      shown.push(c);
      c.verdict = ['x2', 'r1'].includes(c.id) ? { ok: true, why: '', people: false } : { ok: false, why: 'fit', people: false };
      c.dur = 6;
    }
  };
  const llm = async ({ kind }) => {
    if (kind === 'clipfit') return { data: { lines: [{ id: 'L2', text: 'Rub the lemon on the board.', scene: 'Hands rubbing a lemon on a board', q: ['lemon on board'] }] } };
    throw new Error(`unexpected ${kind}`);
  };
  const video = { id: `${RUN}-eye`, kind: 'video', idea: { title_en: 'Lemon hacks' } };
  const { out: r } = await quiet(() => clipFit(video, { lines: [L('L1', 'Number one: cut a lemon.', 'body1'), L('L2', 'Scrub the board with it.', 'body1')] }, {}, { stock, llm, judge }));
  const ids = shown.map((c) => c.id).join();
  if (ids !== 'x1,y1,x3,x2,r1') F(`aankh ko yeh clips dikhayi: ${ids}`);
  if (shown.some((c) => c.loose || c.clip !== 'stock' || !c.line || !c.scene)) F('aankh ko sakht (loose nahi) aur line ke saath nahi dikhaya');
  if (r.lines[1].text_roman !== 'Rub the lemon on the board.' || r.clipfit.ok !== 2 || r.clipfit.missing.length) F(`rad line nahi badli: ${JSON.stringify(r.clipfit)}`);
  await new Promise((ok) => setTimeout(ok, 50));
  const saved = await db.get(V.judgedKey(video.id, 'x2', 'Number one: cut a lemon.')).catch(() => null);
  if (!saved?.ok || saved.dur !== 6) F(`faisla db mein nahi: ${JSON.stringify(saved)}`);
  // visuals: wohi clip, wohi line → Gemini nahi; rad wali (x1) bhi yaad, sirf khuli talash (loose) ki rad dobara dekhi jati
  let asked = 0;
  const ctx = { video: { id: video.id, script: { lines: r.lines } }, sheet: async () => { asked++; return { mime: 'image/png', data: 'AA==' }; }, vision: async (items) => (asked++, { verdicts: items.map((_, n) => ({ n, ok: true, why: '' })) }), seen: { n: 0, ok: 0, why: {} } };
  const a = { clip: 'stock', id: 'x2', line: 'L1', loose: false };
  const b = { clip: 'stock', id: 'x1', line: 'L1', loose: false };
  const c = { clip: 'stock', id: 'x1', line: 'L1', loose: true };
  await quiet(() => V.judge(ctx, [a, b, c]));
  if (!a.verdict?.ok || a.dur !== 6 || b.verdict?.ok !== false || !c.verdict?.ok || asked !== 2 || ctx.seen.n !== 3) F(`visuals ne yaad nahi barti: ${JSON.stringify({ a: a.verdict, b: b.verdict, c: c.verdict, asked, seen: ctx.seen })}`);
  // aankh band: sirf talash se ginti, script phir bhi chalti
  const { out: off } = await quiet(() => clipFit({ ...video, id: `${RUN}-eye2` }, { lines: [L('L1', 'Number one: cut a lemon.', 'body1')] }, {}, { stock, llm, judge: async () => { throw new Error('vision down'); } }));
  if (off.clipfit.ok !== 1) F('aankh band par script ruk gayi');
  console.log('eye fit: awaaz se pehle aankh — sirf line ki cheez + kaam wali clip ginti hai (ek ek, 4 tak), rad line dobara likhi, faisla yaad (visuals dobara Gemini nahi), aankh band = sirf talash');
}

/** Wikimedia Commons: sirf jaiz licence, sahi file, Pixabay ke BAAD (khatam hone par), CC BY ka naam description mein */
async function wikimediaPart() {
  const F = fail('wikimedia');
  const C = require('../worker/lib/clips');
  const T = require('../worker/lib/seotext');
  const V = require('../worker/steps/visuals');
  const { clipFit } = require('../worker/lib/clipfit');
  const md = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
  // 1) licence: CC0 / public domain / CC BY haan; SA, NC, ND, GFDL, pabandi, non-free, anjaan nahi
  const cases = [
    [{ LicenseShortName: 'CC BY-SA 4.0', License: 'cc-by-sa-4.0' }, null], [{ LicenseShortName: 'CC BY 4.0', License: 'cc-by-4.0' }, 'CC BY 4.0'],
    [{ LicenseShortName: 'CC BY 3.0' }, 'CC BY 3.0'], [{ LicenseShortName: 'CC0', License: 'cc0' }, 'CC0'], [{ LicenseShortName: 'Public domain', License: 'pd' }, 'Public domain'],
    [{ LicenseShortName: 'CC BY-NC 4.0' }, null], [{ LicenseShortName: 'CC BY-ND 2.0' }, null], [{ LicenseShortName: 'GFDL' }, null], [{ LicenseShortName: 'CC BY-SA 3.0', License: 'cc-by-sa-3.0' }, null],
    [{ LicenseShortName: 'CC BY 4.0', Restrictions: 'trademarked' }, null], [{ LicenseShortName: 'CC BY 4.0', NonFree: 'true' }, null], [{}, null], [{ LicenseShortName: 'Copyrighted free use' }, null],
  ];
  for (const [m, want] of cases) if ((C.wmLicence(md(m))?.name || null) !== want) F(`licence ${JSON.stringify(m)} → ${JSON.stringify(C.wmLicence(md(m)))}`);
  // 2) safhe se clip: 1080p transcode (4K asal file had se bari), chhoti 480p aankh ke liye, awaaz ki file nahi, naam saaf
  const page = (o = {}) => ({ pageid: 77, index: 1, title: 'File:Electric_eel_(Electrophorus).webm', videoinfo: [{ url: 'https://upload.wikimedia.org/o/eel.webm', width: 3840, height: 2160, duration: 30.5, mime: 'video/webm', mediatype: 'VIDEO', thumburl: 'https://upload.wikimedia.org/t/eel.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Electric_eel_(Electrophorus).webm',
    extmetadata: md({ LicenseShortName: 'CC BY 4.0', License: 'cc-by-4.0', Artist: '<a href="//x">Jane &amp; Co</a>', ...o }),
    derivatives: [{ src: 'https://upload.wikimedia.org/t/1080.webm', type: 'video/webm; codecs="vp9"', width: 1920, height: 1080 }, { src: 'https://upload.wikimedia.org/t/480.webm', type: 'video/webm', width: 854, height: 480 }, { src: 'https://upload.wikimedia.org/t/a.ogg', type: 'audio/ogg', width: 0, height: 0 }] }] });
  const c = C.wmClip(page());
  if (!c || c.provider !== 'Wikimedia Commons' || c.id !== 'wm:77' || c.url !== 'https://upload.wikimedia.org/t/1080.webm' || c.peek !== 'https://upload.wikimedia.org/t/480.webm' || c.w !== 1920 || c.dur !== 30.5 || c.credit !== 'Jane & Co' || c.licence !== 'CC BY 4.0' || c.title !== 'Electric eel (Electrophorus)' || !/commons\.wikimedia\.org/.test(c.page)) F(`clip: ${JSON.stringify(c)}`);
  if (C.wmClip(page({ LicenseShortName: 'CC BY-SA 4.0', License: 'cc-by-sa-4.0' }))) F('CC BY-SA ki clip li gayi');
  const only4k = page();
  only4k.videoinfo[0].derivatives = [];
  if (C.wmClip(only4k)) F('had se bari (4K) file li gayi');
  const old = page({ LicenseShortName: 'Public domain', License: 'pd' });
  Object.assign(old.videoinfo[0], { url: 'https://upload.wikimedia.org/o/old.ogv', width: 640, height: 480, mime: 'application/ogg', derivatives: [] });
  const tiny = page();
  Object.assign(tiny.videoinfo[0], { width: 400, height: 300, derivatives: [] });
  if (C.wmClip(old)?.url !== 'https://upload.wikimedia.org/o/old.ogv' || C.wmClip(old).licence !== 'Public domain' || C.wmClip(tiny)) F('purani 640x480 file nahi li / 400x300 li');

  // 3) visuals: Pixabay ki clip aankh ne rad ki → usi lafz ki Commons clip, licence shot par, Footage mein Commons, CC BY naam description mein
  const W = (id, o = {}) => clip(id, { provider: 'Wikimedia Commons', licence: 'CC BY 4.0', title: `Eel ${id}`, credit: 'Jane', page: `https://commons.wikimedia.org/wiki/File:${id}.webm`, ...o });
  const lib = library({ L1: ['electric eel'], L2: ['river fish'] }, { 'electric eel': [clip('p1')], 'river fish': [clip('p2')] });
  const asked = [];
  lib.more = async (q) => (asked.push(q), q === 'electric eel' ? [W('w1')] : []);
  const e = eye((x) => (JSON.stringify(x.img || '').includes('p1') ? 'fit' : '')); // sheet ki tasveer mein clip ka naam
  const L1 = [line(1, 'body1', 'An electric eel in dark water'), line(2, 'body1', 'Fish in a river')];
  const { out: r } = await quiet(() => V.pickVisuals(videoOf('wm', L1), null, { channel: {}, clips: { ai_month_usd: 0 } }, { sheet: async (c) => ({ mime: 'image/png', data: String(c.id) }), stock: lib, vision: e.vision }));
  const s = by(r, 'L1').shots[0];
  if (!s || s.clip_id !== 'w1' || s.source !== 'Wikimedia Commons' || s.licence !== 'CC BY 4.0' || s.author !== 'Jane' || s.title !== 'Eel w1') F(`Commons clip nahi lagi: ${JSON.stringify(s)}`);
  if (by(r, 'L2').shots[0]?.clip_id !== 'p2' || asked.join() !== 'electric eel') F(`Pixabay pehle nahi / Commons bila wajah poocha: ${asked.join()}`);
  if (!r.sources.includes('Wikimedia Commons') || !r.sources.includes('Pixabay')) F(`footage: ${r.sources}`);
  const block = T.creditsBlock({ video: { visuals: r } });
  if (!block.includes('Clips (Wikimedia Commons):\n"Eel w1" by Jane, CC BY 4.0, https://commons.wikimedia.org/wiki/File:w1.webm') || !/Footage: .*Wikimedia Commons/.test(block)) F(`credit: ${block}`);
  // CC0 / public domain: naam lazmi nahi; quiz clips (lambi video + Short) bhi gine jate hain, ek clip ek dafa
  const vis = { lines: [{ shots: [{ ...s, licence: 'CC0' }] }], quizzes: { L5: [{ id: 'wm:9', source: 'Wikimedia Commons', licence: 'CC BY 3.0', title: 'Owl', author: 'Ali', page: 'https://c/owl' }, { id: 'pixabay:1', source: 'Pixabay' }] }, quiz: { clips: [{ id: 'wm:9', source: 'Wikimedia Commons', licence: 'CC BY 3.0', title: 'Owl', author: 'Ali', page: 'https://c/owl' }] } };
  if (T.clipCredits(vis).join('|') !== '"Owl" by Ali, CC BY 3.0, https://c/owl') F(`clipCredits: ${JSON.stringify(T.clipCredits(vis))}`);
  if (T.creditsBlock({ video: { visuals: { lines: [{ shots: [{ source: 'Pixabay', clip_id: 'p' }] }] } } }).includes('Clips (Wikimedia')) F('sirf Pixabay par Commons ka credit');

  // 4) clip check (awaaz se pehle): Pixabay mein kuch nahi → Commons ki clip ginti hai, line nahi badalti
  const stock = { queries: async (items) => new Map(items.map((x) => [x.id, { q: ['electric eel'], gist: '', wide: -1 }])), search: async () => [], more: async (q) => (q === 'electric eel' ? [{ id: 'wm:5', url: 'https://upload.wikimedia.org/t/5.webm', dur: 20, w: 1920, h: 1080 }] : []), usedBy: async () => null };
  const Lf = { id: 'L1', section: 'body1', text_ur: 'Number one: the electric eel.', text_roman: 'Number one: the electric eel.', mood: 'calm', visual: { type: 'scene', scene: 'An electric eel' } };
  const llm = async () => F('line dobara likhi gayi, Commons ki clip thi');
  const { out: f } = await quiet(() => clipFit({ id: `${RUN}-wmfit`, kind: 'video', idea: { title_en: 'Eels' } }, { lines: [Lf], title_working: 'x' }, {}, { stock, llm, rounds: 1, judge: null }));
  if (f.clipfit.ok !== 1 || f.lines[0].text_roman !== Lf.text_roman) F(`clip check: ${JSON.stringify(f.clipfit)}`);
  await cleanup();
  console.log('wikimedia: CC0 / public domain / CC BY hi (SA, NC, ND, GFDL, pabandi nahi), 1080p tak ki file, Pixabay khatam hone par hi Commons, CC BY ka naam + licence + link description mein, clip check bhi Commons ginta hai');
}

/** Ek dafa ki photos (lib/photofill.js, action "photos"): aankh ka faisla, saath wali lines par alag photo, credit */
async function photoFillPart() {
  const F = fail('photofill');
  const PF = require('../worker/lib/photofill');
  const T = require('../worker/lib/seotext');
  const ph = (id, w, h, licence = 'CC BY 4.0') => ({ id: `wmimg:${id}`, url: `https://upload.wikimedia.org/x/1920px-${id}.jpg`, w, h, licence, title: `Eel ${id}`, author: 'Ana', page: `https://c/${id}` });
  const list = [ph(1, 1920, 1280), ph(2, 1920, 1080), ph(3, 1280, 1920, 'CC0'), ph(4, 1920, 1280), ph(5, 1920, 1280)];
  // aankh: 2 = likhai, 4 = murda namoona (rad); 3 khari (pillar)
  const eye = async (group) => ({ verdicts: group.map((p, n) => ({ n, real: true, animal: p.id !== 'wmimg:4', text: p.id === 'wmimg:2', people: false, quality: p.id === 'wmimg:5' ? 9 : 6 })) });
  const { out: good } = await quiet(() => PF.goodPhotos('electric eel', { find: async () => list, peek: async () => ({ mime: 'image/jpeg', data: '' }), eye }));
  if (good.map((p) => p.id).join(',') !== 'wmimg:5,wmimg:1,wmimg:3') F(`theek photos / tarteeb: ${good.map((p) => p.id)}`);
  if (good.some((p) => 'img' in p)) F('photo ke saath aankh ki tasveer record mein');
  const { error } = await quiet(() => PF.goodPhotos('electric eel', { find: async () => list, peek: async () => ({}), eye: async () => { throw new Error('busy'); } })).catch((e) => ({ error: e }));
  if (!error?.user) F('aankh na chale to bhi photos lag gayi');
  const v = { visuals: { sources: ['Pixabay'], lines: ['L1', 'L2', 'L3', 'L4'].map((id) => ({ id, kind: 'video', url: `https://pixabay/${id}.mp4`, shots: [{ kind: 'video', url: `https://pixabay/${id}.mp4#t=2` }] })) } };
  const n = PF.apply(v, ['L2', 'L3', 'L4'], good, 'electric eel', '2026-12-23T00:00:00Z');
  const [l1, l2, l3, l4] = v.visuals.lines;
  if (n !== 3 || l1.kind !== 'video' || l1.shots[0].kind !== 'video') F('dosri line badal gayi');
  if (![l2, l3, l4].every((l) => l.kind === 'image' && l.shots.length === 1 && l.shots[0].kind === 'image' && l.shots[0].source === 'Wikimedia Commons')) F(`photo shot: ${JSON.stringify(l2)}`);
  if (l2.shots[0].url === l3.shots[0].url || l3.shots[0].url === l4.shots[0].url) F('saath wali lines par wohi photo');
  if (l4.shots[0].fit !== 'pillar' || l2.shots[0].fit) F('khari photo pillar nahi / chauri pillar');
  if (!l2.rejected.includes('https://pixabay/L2.mp4') || !l2.rejected.includes('https://pixabay/L2.mp4#t=2')) F('purani clip rejected mein nahi');
  if (!v.visuals.sources.includes('Wikimedia Commons') || v.visuals.photo_fill?.photos !== 3) F(`visuals: ${JSON.stringify(v.visuals.photo_fill)}`);
  const cr = T.clipCredits(v.visuals);
  if (cr.length !== 2 || !cr.some((c) => c.includes('"Eel 5" by Ana, CC BY 4.0, https://c/5')) || cr.some((c) => c.includes('CC0'))) F(`credit: ${JSON.stringify(cr)}`);
  console.log('photofill: aankh ki rad photos nahi lagti, aankh na chale to kuch nahi, chauri photos pehle, saath wali lines par alag photo, khari photo pillar, purani clip rejected, CC BY credit');
}

/** Ek dafa ki gehri clip talash (lib/clipfill.js, action "clipfill"): kai naam, aankh sirf janwar, visuals naya bhi */
async function clipFillPart() {
  const F = fail('clipfill');
  const CF = require('../worker/lib/clipfill');
  const t = CF.parseTopic('black panther=an all-black leopard or jaguar|black leopard| black jaguar ');
  if (t.subject !== 'black panther (an all-black leopard or jaguar)' || t.terms.join(',') !== 'black panther,black leopard,black jaguar') F(`topic: ${JSON.stringify(t)}`);
  const clip = (id, dur = 20, provider = 'Pixabay', tags = 'black panther, big cat') => ({ provider, id, url: `https://cdn/${id}.mp4`, w: 1920, h: 1080, dur, thumb: '', credit: 'x', page: `https://p/${id}`, tags });
  // p0: "black" wala kachra (tags mein panther / leopard / jaguar nahi) — aankh tak nahi jata
  const pages = { 'black panther': [[clip('p0', 20, 'Pixabay', 'black, clouds, sky'), clip('p1'), clip('p2'), clip('p3', 2)]], 'black leopard': [[clip('p2'), clip('p4')]], 'black jaguar': [[clip('p5')]] };
  const io = {
    pixabay: async (q, { page }) => (pages[q] || [])[page - 1] || [],
    more: async (q) => (q === 'black jaguar' ? [{ ...clip('wm:9', 12, 'Wikimedia Commons', ''), title: 'Black jaguar in a zoo' }] : []),
    sheet: async () => ({ mime: 'image/jpeg', data: '', dur: 0 }),
    eye: async (group) => (group.some((c) => c.id === 'p0') ? F('kachra clip aankh tak gayi') : { verdicts: group.map((c, n) => ({ n, animal: c.id !== 'p4', text: c.id === 'p5', people: false, quality: c.id === 'p1' ? 9 : 6 })) }),
  };
  const { out: good } = await quiet(() => CF.goodClips('black panther=an all-black leopard or jaguar|black leopard|black jaguar', io));
  // p2 do dafa aayi (ek hi gini), p3 bohat chhoti, p4 janwar nahi, p5 likhai
  if (good.map((c) => c.id).join(',') !== 'p1,p2,wm:9') F(`theek clips: ${good.map((c) => c.id)}`);
  // pixabay:<id> (malik ki website par dekhi clip): naam ka filter nahi, aankh phir bhi; "animation" (AI / cartoon) nahi
  const ioId = { ...io, pixabay: async (q, { page, id }) => (id === '7' ? [{ ...clip('pixabay:7', 8, 'Pixabay', 'big cat'), type: 'film' }] : id === '8' ? [{ ...clip('pixabay:8', 8, 'Pixabay', 'black panther'), type: 'animation' }] : id ? [] : (pages[q] || [])[page - 1] || []) };
  const { out: g2, said: s2 } = await quiet(() => CF.goodClips('black panther=an all-black leopard|pixabay:7|pixabay:8|pixabay:9', ioId));
  const g2ids = g2.map((c) => c.id);
  if (!g2ids.includes('pixabay:7') || g2ids.includes('pixabay:8') || !g2ids.includes('p1')) F(`id wali clips: ${g2ids}`);
  if (!s2.some((x) => /Pixabay 8 — animation/.test(x)) || !s2.some((x) => /Pixabay 9 nahi mili/.test(x))) F('id wali clip ki log line nahi');
  // own:<jagah>/<naam> (malik ki khud utari clip, robot ki storage mein — 2026-12-24): naam ka filter nahi, aankh phir bhi;
  // lambai / size frame se; storage mein na ho ya bohat chhoti ho to nahi; "only" = naam par koi talash nahi
  const o = CF.ownOf('own:Pexels/15817645.mp4');
  if (o.id !== 'own:pexels/15817645' || o.file !== 'own/pexels/15817645.mp4' || o.provider !== 'Pexels') F(`ownOf: ${JSON.stringify(o)}`);
  let searched = 0;
  const ioOwn = {
    ...io,
    pixabay: async (q, o2) => (o2?.id ? [] : (searched++, [])),
    more: async () => (searched++, []),
    own: async (file) => (file === 'own/pexels/a1.mp4' ? '/gh/1.x/own/pexels/a1.mp4' : file === 'own/pexels/a2.mp4' ? '/gh/2.x/own/pexels/a2.mp4' : ''),
    sheet: async (c) => ({ mime: 'image/jpeg', data: '', dur: c.id === 'own:pexels/a2' ? 2 : 11, w: 3840, h: 2160 }),
    eye: async (group) => ({ verdicts: group.map((c, n) => ({ n, animal: true, text: false, people: false, quality: 8 })) }),
  };
  const { out: g3, said: s3 } = await quiet(() => CF.goodClips('black panther=an all-black leopard|own:pexels/a1|own:pexels/a2|own:pexels/a3|only', ioOwn));
  if (g3.length !== 1 || g3[0].id !== 'own:pexels/a1' || g3[0].provider !== 'Pexels' || g3[0].dur !== 11 || g3[0].w !== 3840 || g3[0].url !== '/gh/1.x/own/pexels/a1.mp4') F(`apni clips: ${JSON.stringify(g3)}`);
  if (searched) F('"only" ke saath naam par talash hui');
  if (!s3.some((x) => /a3\.mp4 storage mein nahi mili/.test(x)) || !s3.some((x) => /a2 bohat chhoti/.test(x))) F('apni clip ki log line nahi');
  const ownShot = CF.shotOf(g3[0], 5);
  if (ownShot.url !== '/gh/1.x/own/pexels/a1.mp4#t=5' || ownShot.source !== 'Pexels' || ownShot.credit !== 'Pexels' || ownShot.clip_id !== 'own:pexels/a1') F(`apni clip ka shot: ${JSON.stringify(ownShot)}`);
  // "only" ke baghair: apni clips aur naam par talash dono
  const { out: g4 } = await quiet(() => CF.goodClips('black panther=an all-black leopard|own:pexels/a1', { ...io, own: ioOwn.own, sheet: ioOwn.sheet }));
  if (!g4.some((c) => c.id === 'own:pexels/a1') || !g4.some((c) => c.id === 'p1')) F(`apni + talash: ${g4.map((c) => c.id)}`);
  const { error } = await quiet(() => CF.goodClips('black panther', { ...io, eye: async () => { throw new Error('busy'); } })).catch((e) => ({ error: e }));
  if (!error?.user) F('aankh na chale to bhi clips lag gayi');
  // qadam ruka tha (visuals nahi): naya visuals, har line ko clip, saath wali lines par alag, dobara aaye to aage se
  const v = { script: { lines: ['L1', 'L2', 'L3', 'L4', 'L5'].map((id) => ({ id, text_roman: 'x' })) }, audio: { lines: ['L1', 'L2', 'L3', 'L4', 'L5'].map((id) => ({ id, dur: 4 })) } };
  const n = CF.apply(v, ['L1', 'L2', 'L3', 'L4', 'L5'], good, 'black panther', '2026-12-23T00:00:00Z');
  const sh = v.visuals.lines.map((l) => l.shots[0]);
  if (n !== 5 || v.visuals.missing !== 0 || !v.visuals.script_key || sh.some((s) => s.kind !== 'video')) F(`visuals: ${JSON.stringify(v.visuals).slice(0, 300)}`);
  if (sh.some((s, i) => i && s.clip_id === sh[i - 1].clip_id)) F('saath wali lines par wohi clip');
  if (sh[3].url !== 'https://cdn/p1.mp4#t=4' || sh[4].url !== 'https://cdn/p2.mp4#t=4') F(`dobara wali clip aage se nahi: ${sh[3].url} ${sh[4].url}`);
  if (!v.visuals.sources.includes('Wikimedia Commons') || v.visuals.clip_fill?.clips !== 3) F(`sources / clip_fill: ${JSON.stringify(v.visuals.clip_fill)}`);
  console.log('clipfill: kai naam (ek clip ek dafa), chhoti / likhai / doosra janwar rad, aankh na chale to kuch nahi, visuals naya, saath wali lines par alag clip, dobara aaye to aage ke second se, apni clip (own:) storage se');
}

/**
 * Gehri talash khud-ba-khud (lib/deepclips.js, malik 2026-12-23 "KRDO"): janwaron ki fehrist saaf; ek clip zyada se
 * zyada 3 lines (aage ke second se), saath wali lines par alag; kamzor janwar (1 line) sirf force par; natija yaad (db)
 * se dobara bina aankh; is video ki clip nahi, doosri video wali baad mein; aankh band = eyeDown. clipfit: gehri talash
 * ki lines ginti mein, phir bhi kam = AWAAZ se pehle ruk (UserError); MOCK = purana raasta. visuals: bina clip line ko
 * gehri talash ka shot (picked clip, deep), force jab clips kam.
 */
async function deepPart() {
  const F = fail('deep clips');
  const D = require('../worker/lib/deepclips');
  // 1) janwaron ki fehrist
  const A = D.readAnimals({ animals: [
    { name: 'Black panther', aliases: ['black leopard', 'black|jaguar', 'Black panther', ''], looks: 'an all-black leopard or jaguar', lines: ['L1', 'L2', 'L3', 'L9'] },
    { name: 'black panther', lines: ['L4'] },
    { name: 'Lion', aliases: ['Panthera leo'], looks: 'a lion', lines: ['L3', 'L4'] },
    { name: '', lines: ['L5'] },
    { name: 'Owl', lines: ['L9'] },
  ] }, ['L1', 'L2', 'L3', 'L4', 'L5']);
  const want = '[{"name":"Black panther","aliases":["black leopard","black jaguar"],"looks":"an all-black leopard or jaguar","lines":["L1","L2","L3"]},{"name":"Lion","aliases":["Panthera leo"],"looks":"a lion","lines":["L4"]}]';
  if (JSON.stringify(A) !== want) F(`fehrist: ${JSON.stringify(A)}`);
  if (D.topicOf(A[0]) !== 'Black panther=an all-black leopard or jaguar|black leopard|black jaguar') F(`topic: ${D.topicOf(A[0])}`);
  const ap = D.animalsPrompt([{ id: 'L1', text_roman: 'A black panther hides.' }], 'Black panther facts');
  if (!ap.includes('L1: "A black panther hides."') || !ap.includes('aliases') || !ap.includes('Never a different animal')) F('fehrist ka sawal adhoora');

  // 2) plan
  const c = (id, dur = 20, tags = 'black panther, big cat') => ({ provider: 'Pixabay', id, url: `https://cdn/${id}.mp4`, dur, credit: 'x', page: `https://p/${id}`, thumb: '', w: 1920, h: 1080, tags });
  const urls = (m) => [...m].map(([id, s]) => `${id}:${s.url.replace('https://cdn/', '')}`).join(' ');
  const three = new Map(['L1', 'L2', 'L3', 'L4'].map((id) => [id, 3]));
  if (urls(D.plan(['L1', 'L2', 'L3', 'L4'], [c('a')], three)) !== 'L1:a.mp4 L2:a.mp4#t=3 L3:a.mp4#t=6') F(`ek clip 3 lines se zyada: ${urls(D.plan(['L1', 'L2', 'L3', 'L4'], [c('a')], three))}`);
  if (urls(D.plan(['L1', 'L2', 'L3'], [c('a'), c('b')])) !== 'L1:a.mp4 L2:b.mp4 L3:a.mp4#t=4') F(`do clips: ${urls(D.plan(['L1', 'L2', 'L3'], [c('a'), c('b')]))}`);
  if (urls(D.plan(['L1', 'L2'], [c('s', 6)])) !== 'L1:s.mp4') F('chhoti clip ka dekha hissa khatam par bhi dobara lagi');
  const sh = D.plan(['L1'], [c('a')]).get('L1');
  if (sh.kind !== 'video' || sh.clip_id !== 'a' || sh.source !== 'Pixabay' || sh.page !== 'https://p/a') F(`shot: ${JSON.stringify(sh)}`);

  // 3) forLines
  const mem = new Map();
  const dbx = { get: async (k) => mem.get(k) ?? null, set: async (k, v) => mem.set(k, v) };
  let eyes = 0;
  const shelf = { 'black panther': [c('p1'), c('p2'), c('used-here')], lion: [c('l1', 20, 'lion, big cat')] };
  const io = {
    pixabay: async (q, { page }) => (page === 1 ? (shelf[q.toLowerCase()] || []).map((x) => ({ ...x })) : []),
    more: async () => [],
    sheet: async () => ({ mime: 'image/jpeg', data: '', dur: 0 }),
    eye: async (group) => {
      eyes++;
      return { verdicts: group.map((x, n) => ({ n, animal: true, text: false, people: false, quality: 7 })) };
    },
  };
  const video = { id: 'vid-deep', script: { title_working: 'Black panther', lines: ['L1', 'L2', 'L3', 'L4'].map((id) => ({ id, text_roman: id })) } };
  const base = { animals: A, db: dbx, io, taken: new Set(['used-here']), usedBy: async (id) => (id === 'p2' ? 'other-vid' : null) };
  const { out: r1, said: s1 } = await quiet(() => D.forLines(video, ['L1', 'L2', 'L4'], base));
  const show = (r) => [...r.shots].map(([id, x]) => `${id}:${x.shot.clip_id}:${x.shot.shared || ''}:${x.animal}`).join(' ');
  if (show(r1) !== 'L1:p1::Black panther L2:p2:other-vid:Black panther' || r1.searched.join() !== 'Black panther' || r1.eyeDown) F(`bina force: ${show(r1)} / ${r1.searched}`);
  if (!s1.some((x) => /"Lion" ki sirf 1 line bina clip/.test(x))) F('kamzor janwar ki log line nahi');
  const e1 = eyes;
  const { out: r2, said: s2 } = await quiet(() => D.forLines(video, ['L1', 'L2', 'L4'], { ...base, force: true }));
  if (show(r2) !== 'L1:p1::Black panther L2:p2:other-vid:Black panther L4:l1::Lion' || r2.searched.join() !== 'Lion' || eyes !== e1 + 1) F(`force / yaad: ${show(r2)} / ${r2.searched} / aankh ${eyes - e1}`);
  if (!s2.some((x) => /"Black panther" — yaad se 3 clips/.test(x))) F('yaad wali log line nahi');
  // fehrist na di ho: Gemini se (llm), ek hi sawal
  let asked = 0;
  const llm = async () => (asked++, { data: { animals: [{ name: 'Lion', aliases: [], looks: 'a lion', lines: ['L4'] }] } });
  const { out: r3 } = await quiet(() => D.forLines(video, ['L4'], { ...base, animals: null, llm, force: true }));
  if (asked !== 1 || show(r3) !== 'L4:l1::Lion' || r3.animals[0].name !== 'Lion') F(`Gemini wali fehrist: ${asked} / ${show(r3)}`);
  // aankh band
  const down = { ...base, db: { get: async () => null, set: async () => {} }, io: { ...io, eye: async () => { throw new Error('busy'); } }, force: true };
  const { out: r4 } = await quiet(() => D.forLines(video, ['L1', 'L2'], down));
  if (!r4.eyeDown || r4.shots.size) F('aankh band par bhi clip lagi');

  // 4) clipFit: aam talash ke baad kam → gehri talash; phir bhi kam → AWAAZ se pehle ruk
  const { clipFit } = require('../worker/lib/clipfit');
  const L = (id) => ({ id, section: 'body1', text_ur: `Black panther fact ${id}.`, text_roman: `Black panther fact ${id}.`, mood: 'calm', visual: { type: 'scene', scene: 'A black panther' } });
  const lines = () => ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'].map(L);
  const stock = {
    queries: async (items) => new Map(items.map((x) => [x.id, { q: [`q ${x.id}`], gist: '', wide: -1 }])),
    search: async (q) => (q === 'q L1' ? [{ id: 'n1', url: 'https://cdn/n1.mp4', dur: 20, w: 1080, h: 1920 }] : []),
    usedBy: async () => null,
  };
  const deepOf = (ids, eyeDown = false) => {
    const seen = {};
    return {
      seen,
      forLines: async (v, left, o) => {
        Object.assign(seen, { left, force: o.force, taken: [...o.taken] });
        return { shots: new Map(ids.map((id) => [id, { shot: { clip_id: `d-${id}`, url: `https://cdn/d-${id}.mp4` }, animal: 'Black panther' }])), animals: [{ name: 'Black panther', aliases: [], looks: '', lines: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'] }], searched: [], eyeDown };
      },
    };
  };
  const vShort = { id: `${RUN}-deepfit`, kind: 'short', idea: { title_en: 'Black panther' } };
  const nollm = async () => ({ data: { lines: [] } });
  const d1 = deepOf(['L2', 'L3']);
  const { out: f1 } = await quiet(() => clipFit(vShort, { lines: lines() }, {}, { stock, llm: nollm, judge: null, deep: d1 }));
  if (f1.clipfit.ok !== 3 || f1.clipfit.missing.join() !== 'L4,L5,L6' || f1.clipfit.deep?.lines.join() !== 'L2,L3' || f1.clipfit.deep?.animals[0]?.name !== 'Black panther') F(`clipfit gehri: ${JSON.stringify(f1.clipfit)}`);
  if (d1.seen.left.join() !== 'L2,L3,L4,L5,L6' || d1.seen.force !== true || d1.seen.taken.join() !== 'n1') F(`gehri talash ko kya gaya: ${JSON.stringify(d1.seen)}`);
  // 6 lines ki Short: hadd ceil(6/3)+1 = 3; sirf 2 = ruk (awaaz se pehle)
  const e2 = await quiet(() => clipFit(vShort, { lines: lines() }, {}, { stock, llm: nollm, judge: null, deep: deepOf(['L2']) })).then(() => null, (e) => e);
  if (!e2?.user || e2.status !== 503 || !/AWAAZ banane se pehle ruk gaya/.test(e2.message) || !/sirf 2 ki clip/.test(e2.message)) F(`kam clips par awaaz se pehle nahi ruka: ${e2 && e2.message}`);
  // aankh band (eyeDown) ya MOCK (deep nahi diya): purana raasta, rukna nahi
  const { out: f3 } = await quiet(() => clipFit(vShort, { lines: lines() }, {}, { stock, llm: nollm, judge: null, deep: deepOf([], true) }));
  const { out: f4 } = await quiet(() => clipFit(vShort, { lines: lines() }, {}, { stock, llm: nollm, judge: null }));
  if (f3.clipfit.ok !== 1 || f4.clipfit.ok !== 1 || f4.clipfit.deep) F('aankh band / MOCK par bhi ruka ya gehri talash chali');

  // 5) visuals: bina clip line → gehri talash ka shot
  const V = require('../worker/steps/visuals');
  const L5 = [1, 2, 3, 4, 5, 6].map((n) => line(n, 'body1', `Scene number ${n} with a panther`));
  const lib5 = library(Object.fromEntries(L5.map((l) => [l.id, [`q ${l.id}`]])), { 'q L1': [clip('only')] });
  const got = {};
  const deep = async (ids, o) => {
    Object.assign(got, { ids, force: o.force, taken: [...o.taken], durs: o.durs instanceof Map });
    return { shots: new Map(ids.slice(0, 2).map((id, k) => [id, { shot: { kind: 'video', url: `https://cdn.example.com/deep${k}.mp4`, source: 'Pixabay', credit: 'Pixabay / x', page: '', dur: 20, poster: '', clip_id: `deep${k}`, query: 'black leopard' }, animal: 'Black panther' }])) };
  };
  const { out: v5, said: vs } = await quiet(() => V.pickVisuals(videoOf('deep', L5), null, { channel: {}, clips: { ai_month_usd: 0 } }, { sheet, stock: lib5, vision: eye().vision, deep }));
  if (got.ids.join() !== 'L2,L3,L4,L5,L6' || got.force !== true || got.taken.join() !== 'only' || !got.durs) F(`visuals ne gehri talash ko kya diya: ${JSON.stringify(got)}`);
  if (by(v5, 'L2').picked !== 'clip' || by(v5, 'L2').deep !== 'Black panther' || by(v5, 'L3').shots[0].clip_id !== 'deep1' || v5.counts.deep !== 2 || !lib5.marked.includes('deep0')) F(`visuals gehri shot: ${v5.lines.map((l) => `${l.id}:${l.picked}:${l.shots[0]?.clip_id}`).join(' ')} / ${JSON.stringify(v5.counts)}`);
  if (!vs.some((x) => /visuals L2 asli clip \(Pixabay, "black leopard", gehri talash: Black panther\)/.test(x)) || !vs.some((x) => /gehri talash se 2 lines/.test(x))) F('visuals ki gehri talash wali log line nahi');
  console.log('deep clips: janwaron ki fehrist saaf, ek clip 3 lines tak (aage se), kamzor janwar sirf force par, yaad se bina aankh, is video ki clip nahi, aankh band = rukna nahi; clipfit kam clips par AWAAZ se pehle ruka; visuals ko gehri talash ka shot');
}

/**
 * Title jo kahe janwar wohi kare (lib/actionfit.js, malik 2026-12-24, beaver Short bd2d): wada kisi clip mein nahi → title /
 * hook / lines clips ke mutabiq; phir bhi nahi → AWAAZ se pehle ruk; har line ko milti clip (line.visual.pin), visuals wahi
 * lagata hai, "Replace clip" ke baad nahi; quiz ka sawal nahi tootta; Gemini band = purana raasta.
 */
async function actionPart() {
  const F = fail('action fit');
  const A = require('../worker/lib/actionfit');
  const CF = require('../worker/lib/clipfill');
  const { clipFit } = require('../worker/lib/clipfit');
  const V = require('../worker/steps/visuals');
  const ep = CF.eyePrompt('beaver', 2, 'gnawing a tree');
  if (!/- doing: /.test(ep) || /gnawing a tree/.test(ep) || /- doing: /.test(CF.eyePrompt('beaver', 2))) F('aankh ka sawal: "doing" sirf yahan, aur jo kaam chahiye woh aankh ko nahi batana (warna wahi kehti hai)');

  const texts = ['Beavers cut down huge trees with orange teeth! Which animal is it: a beaver, an otter or a fox?', 'The beaver! It cuts trees with four front teeth.', 'Iron makes the enamel hard.', 'It swims home with a branch.', 'Would you visit a beaver dam?'];
  const make = () => ({
    kind: 'short', title_working: 'How Beavers Cut Trees With Iron Teeth', title_en: 'x', hook: 'BEAVERS CUT TREES', shorts: [{ title_roman: 'x', hook: 'x', from: 'L1', to: 'L5' }],
    lines: texts.map((t, i) => ({ id: `L${i + 1}`, section: i ? 'body' : 'hook', text_ur: t, text_roman: t, mood: 'calm', visual: { type: 'scene', scene: 'A beaver' }, ...(i ? {} : { quiz: { head: 'WILD IQ QUIZ', q: 'WHICH ANIMAL?', options: ['BEAVER', 'OTTER', 'FOX'], answer: 0 } }) })),
  });
  const doings = { b1: 'swimming in a pond', b2: 'carrying a branch', b3: 'sitting on ice', t1: 'x' };
  const seenQ = [];
  const io = {
    pixabay: async (q, { page }) => { seenQ.push(q); return page === 1 && q === 'beaver gnawing tree' ? Object.keys(doings).map((id) => ({ provider: 'Pixabay', id, url: `https://cdn.example.com/${id}.mp4`, dur: 20, w: 1080, h: 1920, credit: 'x', tags: id === 't1' ? 'tree, forest' : 'beaver, water' })) : []; },
    more: async () => [], sheet: async () => ({ mime: 'image/jpeg', data: '', dur: 0 }),
    eye: async (g, subject, action) => { if (!action) F('aankh ko kaam wala sawal nahi gaya'); return { verdicts: g.map((x, n) => ({ n, animal: true, text: false, people: false, quality: 8, doing: doings[x.id] })) }; },
  };
  const mem = () => ({ get: async () => null, set: async () => {} });
  const promise = { animal: 'beaver', aliases: ['North American beaver'], looks: 'a brown beaver', action: 'gnawing a tree', terms: ['beaver gnawing tree'] };
  const rows = [['L1', [1, 0]], ['L2', [1, 2]], ['L3', [2]], ['L4', [1, 0]], ['L5', []]].map(([id, clips]) => ({ id, clips, ok: id !== 'L1' }));
  const llmOf = (oks, rewrite) => {
    const kinds = [];
    const f = async ({ kind, prompt }) => {
      kinds.push(kind);
      if (kind === 'actpromise') return { data: promise };
      if (kind === 'actmatch') { if (!/1: carrying a branch/.test(prompt) || /tree, forest/.test(prompt)) F(`clips ki fehrist: ${prompt.slice(-900)}`); return { data: { title_ok: oks.shift(), lines: rows } }; }
      if (kind === 'actrewrite') { if (!/carrying a branch/.test(prompt) || !/BEAVER, OTTER, FOX/.test(prompt)) F('naye title ka sawal adhoora'); return { data: rewrite }; }
      throw new Error(`unexpected ${kind}`);
    };
    return Object.assign(f, { kinds });
  };
  const good = { title: 'Why Beaver Teeth Are Orange', hook: 'orange iron teeth', lines: [
    { id: 'L1', text: 'Orange teeth full of iron! Which animal is it?', scene: 'A beaver' }, // options gaye: nahi leni
    { id: 'L2', text: 'The beaver! It has four orange front teeth.', scene: 'A beaver carrying a branch' },
    { id: 'L3', text: 'Iron makes the enamel hard.', scene: 'A beaver on ice' }] };
  const base = { io, db: mem(), usedBy: async () => null };

  // 1) wada clip mein hai: kuch nahi badalta, sirf clips
  const s1 = make();
  const g1 = llmOf([true]);
  const { out: r1 } = await quiet(() => A.actionFit({ id: 'v' }, s1, { ...base, llm: g1 }));
  const ids = (r) => [...r.pins].map(([id, s]) => `${id}:${s.clip_id}${(/#t=.*/.exec(s.url) || [''])[0] ? '+' : ''}`).join(' ');
  if (s1.title_working !== 'How Beavers Cut Trees With Iron Teeth' || r1.rewritten.length || g1.kinds.join() !== 'actpromise,actmatch') F(`theek title badla: ${s1.title_working} ${g1.kinds}`);
  // L2 ki pasand b2 saath wali line par hai: doosri pasand; L4 par b2 aage ke second se; L5 khaali
  if (ids(r1) !== 'L1:b2 L2:b3 L4:b2+') F(`clips lines par: ${ids(r1)}`);
  if (r1.pins.get('L1').doing !== 'carrying a branch' || !r1.info.shown.includes('swimming in a pond')) F('clip mein janwar kya karta hai: record par nahi');

  // 2) wada kisi clip mein nahi: naya title, quiz ka sawal wahi
  const s2 = make();
  const { out: r2 } = await quiet(() => A.actionFit({ id: 'v' }, s2, { ...base, llm: llmOf([false, true], good) }));
  if (s2.title_working !== 'Why Beaver Teeth Are Orange' || s2.title_en !== s2.title_working || s2.hook !== 'ORANGE IRON TEETH' || s2.shorts[0].title_roman !== s2.title_working || r2.info.title_from !== 'How Beavers Cut Trees With Iron Teeth') F(`title nahi badla: ${JSON.stringify(s2).slice(0, 200)}`);
  if (s2.lines[0].text_roman !== texts[0] || !s2.lines[0].quiz || !/four orange/.test(s2.lines[1].text_ur) || r2.rewritten.map((x) => x.id).join() !== 'L2') F(`lines: ${s2.lines.map((l) => l.text_roman).join(' | ')}`);

  // 3) naya title bhi wada tore: awaaz se pehle ruk
  const g3 = llmOf([false, false, false], good);
  const e3 = await quiet(() => A.actionFit({ id: 'v' }, make(), { ...base, llm: g3 })).then(() => null, (e) => e);
  if (!e3?.user || e3.status !== 503 || !/AWAAZ banane se pehle/.test(e3.message) || g3.kinds.filter((k) => k === 'actrewrite').length !== A.TRIES) F(`ruka nahi: ${e3 && e3.message}`);
  // 4) Gemini band: null
  const { out: r4 } = await quiet(() => A.actionFit({ id: 'v' }, make(), { ...base, llm: async () => { throw new Error('busy'); } }));
  if (r4 !== null) F('Gemini band par purana raasta nahi');

  // 5) clipfit: pakki lines dobara talash nahi hotin, pin line par; lambi video aur malik ki script par nahi chalta
  let calls = 0;
  const action = async (v, s) => (calls++, { pins: new Map([['L1', { kind: 'video', url: 'https://cdn.example.com/b1.mp4', source: 'Pixabay', clip_id: 'b1', dur: 20, doing: 'swimming' }]]), rewritten: [], info: { animal: 'beaver', action: '', shown: ['swimming'] } });
  const asked = [];
  const stock = { queries: async (items) => (asked.push(...items.map((x) => x.id)), new Map(items.map((x) => [x.id, { q: [`q ${x.id}`], gist: '', wide: -1 }]))), search: async (q) => [{ id: `n ${q}`, url: `https://cdn.example.com/${q}.mp4`, dur: 20 }], usedBy: async () => null };
  const fitIo = { stock, llm: async () => ({ data: {} }), judge: null, action };
  const { out: c1 } = await quiet(() => clipFit({ id: `${RUN}-act`, kind: 'short', idea: {} }, make(), {}, fitIo));
  if (asked.join() !== 'L2,L3,L4,L5' || c1.lines[0].visual.pin?.clip_id !== 'b1' || c1.clipfit.ok !== 5 || c1.clipfit.action?.animal !== 'beaver') F(`clipfit: ${asked} ${JSON.stringify(c1.clipfit)}`);
  await quiet(() => clipFit({ id: `${RUN}-act2`, kind: 'video', idea: {} }, make(), {}, fitIo));
  await quiet(() => clipFit({ id: `${RUN}-act3`, kind: 'short', idea: {}, own_script: { text: 'x' } }, make(), {}, fitIo));
  if (calls !== 1) F('lambi video / malik ki script par bhi chala');

  // 6) visuals: pin wali line wahi clip, aankh nahi; hatai hui clip dobara nahi
  const pinned = [1, 2].map((n) => line(n, 'body1', `Scene number ${n} of a beaver`));
  pinned[0].visual.pin = { kind: 'video', url: 'https://cdn.example.com/b9.mp4', source: 'Pixabay', credit: 'Pixabay / x', dur: 20, clip_id: 'b9', query: 'beaver', doing: 'swimming' };
  const lib = library({ L1: ['q one'], L2: ['q two'] }, { 'q one': [clip('o1')], 'q two': [clip('b9'), clip('o2')] });
  const set = { channel: {}, clips: { ai_month_usd: 0 } };
  const { out: v1, said } = await quiet(() => V.pickVisuals(videoOf('pin', pinned), null, set, { sheet, stock: lib, vision: eye().vision }));
  if (by(v1, 'L1').shots[0].clip_id !== 'b9' || by(v1, 'L1').url !== 'https://cdn.example.com/b9.mp4' || by(v1, 'L2').shots[0].clip_id !== 'o2' || !lib.marked.includes('b9')) F(`visuals pin: ${v1.lines.map((l) => l.shots[0]?.clip_id)}`);
  if (!said.some((x) => /visuals L1 asli clip .*janwar: swimming/.test(x))) F('visuals ki log line mein janwar ka kaam nahi');
  const cleared = JSON.parse(JSON.stringify(v1));
  Object.assign(cleared.lines[0], { rejected: ['https://cdn.example.com/b9.mp4'], shots: [], url: '' });
  const { out: v2 } = await quiet(() => V.pickVisuals({ ...videoOf('pin', pinned), visuals: cleared }, null, set, { sheet, stock: lib, vision: eye().vision }));
  if (by(v2, 'L1').shots[0]?.clip_id !== 'o1') F(`hatai hui clip wapis: ${by(v2, 'L1').shots[0]?.clip_id}`);
  console.log('action fit: title ka wada clips se milta hai, warna title + lines naye (quiz ka sawal wahi), phir bhi nahi = AWAAZ se pehle ruk; milti clip har line par, visuals wahi lagata hai, hatai hui dobara nahi');
}

async function all() {
  sceneRules();
  clipTerms();
  await clipsOnly();
  await mockClips();
  await clipFitPart();
  await wikimediaPart();
  await photoFillPart();
  await clipFillPart();
  await deepPart();
  await actionPart();
}

module.exports = { all, sceneRules, clipTerms, clipsOnly, mockClips, clipFitPart, hackSwap, eyeFit, wikimediaPart, photoFillPart, clipFillPart, deepPart, actionPart };

if (require.main === module) {
  all().then(() => console.log('CHECK-CLIPS OK'), (e) => {
    console.error('FAIL', e.message);
    for (const x of (e.said || []).slice(-25)) console.error('   ', x);
    process.exit(1);
  });
}
