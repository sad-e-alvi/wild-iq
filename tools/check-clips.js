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
 * Jo line kahe clip wohi dikhaye (lib/actionfit.js strictFit, malik 2026-12-29, egg-eating snake Short 8cd6: script anda
 * nigalne ki, clip mein leta hua saanp): script ka lafz nahi badalta; kaam wali line par sirf aankh ki tasdeeq wali clip,
 * leta hua janwar kabhi nahi (AI "haan" kahe tab bhi); clip na ho = AWAAZ se pehle ruk + fehrist (kya dikhna chahiye);
 * jaanch band = ruk; do janwar wali Short; visuals wahi pin lagata hai, "Replace clip" par bhi MUST SHOW.
 */
async function actionPart() {
  const F = fail('action fit');
  const A = require('../worker/lib/actionfit');
  const NC = require('../worker/lib/needclips');
  const CF = require('../worker/lib/clipfill');
  const { clipFit } = require('../worker/lib/clipfit');
  const V = require('../worker/steps/visuals');
  const ep = CF.eyePrompt('beaver', 2, 'gnawing a tree');
  if (!/- doing: /.test(ep) || /gnawing a tree/.test(ep) || /- doing: /.test(CF.eyePrompt('beaver', 2))) F('aankh ka sawal: "doing" sirf yahan, aur jo kaam chahiye woh aankh ko nahi batana (warna wahi kehti hai)');

  // code ki rok: leta / rengta saanp anda nahi nigal raha
  const EGG = 'a snake swallowing a whole egg';
  const idle = [
    ['resting coiled on a branch', EGG, true], ['slithering slowly across the sand', EGG, true], ['lying still', 'a snake with an egg-shaped bulge in its neck', true],
    ['swallowing an egg', EGG, false], ['coiled around an egg with its mouth open', EGG, false], ['crawling up a tree', 'a snake climbing a tree', false],
    ['resting on a rock', 'a lizard resting on a rock', false], ['looking around', 'an owl turning its head', true], ['sitting and chewing on wood', 'a beaver gnawing a tree', false],
  ];
  for (const [doing, shows, want] of idle) if (A.idle(doing, shows, 'snake') !== want) F(`idle("${doing}", "${shows}") = ${!want}`);

  const texts = ['This snake swallows an egg whole! Which animal is it: a snake, a lizard or a bird?', 'The egg-eating snake! It is thinner than your finger.', 'Its jaws stretch around the shell.', 'Then it spits out the crushed shell.', 'It has no teeth at all.', 'Would you hold one? Yes or no?'];
  const make = () => ({
    kind: 'short', title_working: 'The Snake That Swallows Whole Eggs', title_en: 'x', hook: 'SWALLOWS EGGS WHOLE', shorts: [{ title_roman: 'x', hook: 'x', from: 'L1', to: 'L6' }],
    lines: texts.map((t, i) => ({ id: `L${i + 1}`, section: i ? 'body' : 'hook', text_ur: t, text_roman: t, mood: 'calm', visual: { type: 'scene', scene: 'A snake' }, ...(i ? {} : { quiz: { head: 'WILD IQ QUIZ', q: 'WHICH ANIMAL?', options: ['SNAKE', 'LIZARD', 'BIRD'], answer: 0 } }) })),
  });
  const row = (id, shows, must, o = {}) => ({ id, animal: 'egg-eating snake', shows, must, scene: shows ? `${shows} on dry ground` : 'A thin brown snake on a branch', search: [must ? 'snake swallowing egg' : 'egg-eating snake', 'snake egg'], same: '', ...o });
  const needs = { animals: [{ name: 'egg-eating snake', aliases: ['Dasypeltis'], looks: 'a thin brown snake' }], title_action: 'swallowing a whole egg', lines: [row('L1', EGG, true), row('L2', '', false), row('L3', 'a snake with its jaws around an egg', true, { same: 'L1' }), row('L4', 'a snake spitting out a crushed eggshell', true, { search: ['snake spitting eggshell', 'snake egg'] }), row('L5', 'the open mouth of a snake', false), row('L6', '', false)] };

  // jawab ki safai
  const lines0 = make().lines;
  const n0 = A.readNeeds(needs, lines0);
  if (n0.rows[2].same !== 'L1' || A.shotsOf(n0.rows).length !== 5 || A.shotsOf(n0.rows)[0].lines.join() !== 'L1,L3') F(`manzar: ${JSON.stringify(A.shotsOf(n0.rows).map((s) => s.lines))}`);
  const soft = A.readNeeds({ ...needs, lines: needs.lines.map((x) => (x.id === 'L1' ? { ...x, must: false, shows: '' } : x)) }, lines0);
  if (!soft.rows[0].must || !/swallowing a whole egg/.test(soft.rows[0].shows)) F('title ka kaam pehli line par lazmi nahi bana');
  if (A.readNeeds({ ...needs, lines: needs.lines.slice(1) }, lines0) !== null || A.readNeeds({}, lines0) !== null || A.readNeeds({ animals: [], lines: [] }, lines0).animals.length) F('adhoora / bina janwar jawab');

  const doings = { b1: 'resting coiled on a branch', b2: 'crawling on sand', e1: 'swallowing a white egg', e2: 'spitting out a broken eggshell' };
  const ioOf = (ids, o = {}) => ({
    pixabay: async (q, { page }) => (page === 1 ? ids.map((id) => ({ provider: 'Pixabay', id, url: `https://cdn.example.com/${id}.mp4`, dur: 20, w: 1080, h: 1920, credit: 'x', tags: 'snake' })) : []),
    more: async () => [], sheet: async () => ({ mime: 'image/jpeg', data: 'x', dur: 0 }),
    eye: async (g, subject, action) => { if (!action || /egg whole|swallow/.test(action)) F('aankh ko chaha hua kaam bata diya'); return { verdicts: g.map((x, n) => ({ n, animal: true, text: false, people: false, quality: 8, doing: doings[x.id] })) }; },
    see: async (g) => ({ verdicts: g.map((x, n) => ({ n, sees: doings[/\/(\w+)$/.exec(x.id || '')?.[1]] || x.sees || '', shown: true })) }),
    ...o,
  });
  const mem = () => ({ get: async () => null, set: async () => {} });
  const llmOf = (pictures, data = needs) => {
    const kinds = [];
    return Object.assign(async ({ kind, prompt }) => {
      kinds.push(kind);
      if (kind === 'actneeds') { if (!texts.every((t) => prompt.includes(t))) F('actneeds: lines nahi gayin'); return { data }; }
      if (kind === 'actshow') return { data: { pictures: pictures(prompt) } };
      throw new Error(`unexpected ${kind}`);
    }, { kinds });
  };
  const base = { db: mem(), usedBy: async () => null };
  const numOf = (prompt, doing) => Number((new RegExp(`^(\\d+) — [^:]+: ${doing}`, 'm').exec(prompt) || [])[1]);
  const show = (list) => list.map((x) => ({ id: x[0], clips: x[1] }));
  const where = (s) => s.lines.map((l) => `${l.id}:${l.visual.pin?.clip_id || '-'}${/#t=/.test(l.visual.pin?.url || '') ? '+' : ''}`).join(' ');

  // 1) har kaam ki clip hai: script wahi, kaam wali lines par wahi clip, baqi par us janwar ki koi bhi
  const s1 = make();
  const g1 = llmOf((p) => show([['P1', [numOf(p, 'swallowing')]], ['P2', [numOf(p, 'spitting')]], ['P3', []]]));
  const seen = [];
  const { out: r1 } = await quiet(() => A.strictFit({ id: 'v' }, s1, { ...base, llm: g1, io: ioOf(['b1', 'b2', 'e1', 'e2'], { see: async (g) => (seen.push(...g.map((x) => x.need.shows)), { verdicts: g.map((x, n) => ({ n, sees: x.need.lines[0] === 'L1' ? 'swallowing an egg' : 'spitting out a shell', shown: true })) }) }) }));
  if (s1.lines.map((l) => l.text_roman).join('|') !== texts.join('|') || r1.title_working !== make().title_working || g1.kinds.join() !== 'actneeds,actshow') F(`script badli: ${g1.kinds}`);
  if (!/^L1:e1 L2:b\d L3:e1\+ L4:e2 L5:b\d\+? L6:b\d\+?$/.test(where(r1))) F(`clips lines par: ${where(r1)}`);
  if (seen.length !== 2 || r1.clipfit.ok !== 6 || r1.clipfit.missing.length || !r1.clipfit.strict || !r1.clipfit.action.shown.includes(EGG) || r1.lines[0].visual.must !== true) F(`record: ${JSON.stringify(r1.clipfit)} / aankh ${seen.length}`);

  // 2) asli waqia: sirf leta hua saanp, AI aur aankh dono "haan" kehte hain → phir bhi nahi lagta, robot rukta hai
  const stop = (io, pictures, data) => quiet(() => A.strictFit({ id: 'v' }, make(), { ...base, llm: llmOf(pictures, data), io })).then(() => null, (e) => e);
  const e2 = await stop(ioOf(['b1'], { see: async (g) => ({ verdicts: g.map((x, n) => ({ n, sees: 'a snake resting on a branch', shown: true })) }) }), () => show([['P1', [0]], ['P2', [0]], ['P3', [0]]]));
  if (!e2?.user || e2.status !== 503 || !/AWAAZ banane se pehle/.test(e2.message) || !e2.clips) F(`ruka nahi: ${e2 && e2.message}`);
  if (e2.clips.groups.map((g) => g.ids.join('+')).join(' ') !== 'L1+L3 L4' || e2.clips.script.lines[1].visual.pin?.clip_id !== 'b1' || e2.clips.script.lines[0].visual.pin) F(`fehrist: ${JSON.stringify(e2.clips.groups)} ${where(e2.clips.script)}`);
  // aankh "nahi" kahe (likhai milti ho tab bhi)
  const e2b = await stop(ioOf(['b1', 'e1'], { see: async (g) => ({ verdicts: g.map((x, n) => ({ n, sees: 'blurry snake', shown: false })) }) }), (p) => show([['P1', [numOf(p, 'swallowing')]], ['P2', []], ['P3', []]]));
  if (!e2b?.clips || e2b.clips.script.lines[0].visual.pin) F('aankh ki "nahi" ke baad bhi clip lagi');

  // 2c) asli Short 8cd6 (2026-12-29): likhai "swallowing an egg", doosri nazar mein chhipkali → woh clip bina kaam wali line
  //     par bhi nahi; letay hue saanp ki clip wahan theek
  const e2c = await stop(ioOf(['b1', 'e1'], { see: async (g) => ({ verdicts: g.map((x, n) => ({ n, sees: 'a snake swallowing a lizard with legs sticking out', shown: false })) }) }), (p) => show([['P1', [numOf(p, 'swallowing')]], ['P2', []], ['P3', []]]));
  if (!e2c?.clips || e2c.clips.script.lines.some((l) => l.visual.pin?.clip_id === 'e1') || e2c.clips.script.lines[1].visual.pin?.clip_id !== 'b1') F(`chhipkali wali clip lagi: ${where(e2c.clips.script)}`);
  //     purani fehrist (is se pehle bani): malik ki clips aate hi woh line bhi malik ki clip par
  const v2c = { id: 'v2c', kind: 'short', status: 'failed', idea: {}, steps: {} };
  const s2c = JSON.parse(JSON.stringify(e2.clips.script));
  s2c.lines[1].visual.pin = { kind: 'video', url: 'https://cdn.example.com/bad.mp4', clip_id: 'bad', doing: 'african egg eating snake swallowing an egg' };
  v2c.need_clips = NC.build(v2c, { ...e2.clips, script: s2c });
  for (const l of v2c.need_clips.lines) v2c.need_clips.got = { ...v2c.need_clips.got, [l.id]: { url: `/files/${l.id}.mp4`, dur: 8, w: 1080, h: 1920, ai: true, at: '2026-12-29T00:00:00.000Z' } };
  NC.take(v2c);
  if (v2c.script.lines.some((l) => l.visual.pin?.clip_id === 'bad') || !v2c.script.lines[1].visual.pin?.own || v2c.script.lines[4].visual.pin?.clip_id !== 'b1') F(`purani fehrist ki ghalat clip rahi: ${where(v2c.script)}`);
  for (const [doing, want] of [['african egg eating snake swallowing an egg', true], ['resting coiled on a branch', false], ['flicking its tongue', false]]) if (A.claims(doing, EGG, 'egg-eating snake') !== want) F(`claims("${doing}") = ${!want}`);

  // 3) fehrist → malik ki clips → lines
  const v3 = { id: 'v3', kind: 'short', status: 'failed', idea: {}, steps: {} };
  v3.need_clips = NC.build(v3, e2.clips);
  const n3 = v3.need_clips;
  if (!n3.strict || n3.want !== 2 || n3.lines.length !== 2 || n3.have !== 3 || n3.lines[0].shows !== EGG || !n3.lines[0].text.includes('jaws stretch') || !/swallowing a whole egg on dry ground/.test(n3.lines[0].prompt) || n3.lines[0].q !== 'snake swallowing egg') F(`need_clips: ${JSON.stringify({ ...n3, script: 0 }).slice(0, 700)}`);
  const own = (dur) => ({ url: '/files/own.mp4', dur, w: 1080, h: 1920, ai: true, at: '2026-12-29T00:00:00.000Z' });
  n3.got = { L1: own(8) };
  if (NC.leftOf(v3) !== 1) F('strict: ek clip par bhi tayyar gina');
  n3.got.L4 = own(4);
  if (NC.leftOf(v3) !== 0 || NC.take(v3) !== 2) F('strict: dono clips par bhi tayyar nahi');
  const p3 = (n) => v3.script.lines[n - 1].visual.pin;
  if (!/own\.mp4$/.test(p3(1).url) || !/#t=\d/.test(p3(3).url) && p3(3).url !== '/files/own.mp4' || p3(3).clip_id !== p3(1).clip_id || !p3(4).ai || v3.script.clipfit.missing.length || !v3.script.clipfit.action.shown.includes('a snake spitting out a crushed eggshell')) F(`malik ki clips: ${where(v3.script)} ${JSON.stringify(v3.script.clipfit)}`);

  // 4) is janwar ki koi clip hi nahi: baqi lines unhi clips par sawar, kam se kam clips maango
  const e4 = await stop(ioOf([]), () => show([]));
  if (e4?.clips?.groups.map((g) => g.ids.join('+')).join(' ') !== 'L1+L3 L2+L4 L5+L6' || e4.clips.groups[2].any !== true) F(`khaali talash: ${JSON.stringify(e4?.clips?.groups)} ${e4?.message}`);

  // 5) jaanch band / adhoori: ruk, clip nahi, fehrist bhi nahi (Retry)
  for (const [llm, what] of [[async () => { throw new Error('busy'); }, 'Gemini band'], [async () => ({ data: { animals: 'x' } }), 'adhoora jawab']]) {
    const e = await quiet(() => A.strictFit({ id: 'v' }, make(), { ...base, llm, io: ioOf(['b1']) })).then(() => null, (x) => x);
    if (!e?.user || e.status !== 503 || e.clips || !/Retry/.test(e.message)) F(`${what}: ${e && e.message}`);
  }

  // 6) muqabla (do janwar): har line par us ka apna janwar
  const two = { animals: [{ name: 'cheetah', aliases: [], looks: 'spotted cat' }, { name: 'horse', aliases: [], looks: 'a horse' }], title_action: '', lines: ['cheetah', 'cheetah', 'horse', 'cheetah', 'horse', 'cheetah'].map((animal, i) => ({ id: `L${i + 1}`, animal, shows: '', must: false, scene: `A ${animal} running`, search: [animal], same: '' })) };
  const both = ioOf([], { pixabay: async (q, { page }) => (page === 1 ? [1, 2].map((n) => ({ provider: 'Pixabay', id: `${q}${n}`, url: `https://cdn.example.com/${q}${n}.mp4`, dur: 20, w: 1, h: 2, credit: 'x', tags: q })) : []), eye: async (g) => ({ verdicts: g.map((x, n) => ({ n, animal: true, quality: 8, doing: 'running' })) }) });
  const { out: r6 } = await quiet(() => A.strictFit({ id: 'v' }, make(), { ...base, llm: llmOf(() => [], two), io: both }));
  if (r6.lines.map((l) => l.visual.pin.clip_id.replace(/\d/, '')).join() !== two.lines.map((x) => x.animal).join() || r6.clipfit.action.animals.length !== 2) F(`do janwar: ${where(r6)}`);
  if (r6.lines.some((l, i) => i && l.visual.pin.clip_id === r6.lines[i - 1].visual.pin.clip_id)) F(`saath wali lines par wohi clip: ${where(r6)}`);

  // 7) clipfit: Short (malik ki script samait) isi raaste se; null = aam talash; lambi video par nahi
  let calls = 0;
  const action = async (v, s) => (calls++, v.id.endsWith('-null') ? null : { ...s, clipfit: { ok: s.lines.length, strict: true } });
  const asked = [];
  const stock = { queries: async (items) => (asked.push(...items.map((x) => x.id)), new Map(items.map((x) => [x.id, { q: [`q ${x.id}`], gist: '', wide: -1 }]))), search: async (q) => [{ id: `n ${q}`, url: `https://cdn.example.com/${q}.mp4`, dur: 20 }], usedBy: async () => null };
  const fitIo = { stock, llm: async () => ({ data: {} }), judge: null, action };
  const { out: c1 } = await quiet(() => clipFit({ id: `${RUN}-act`, kind: 'short', idea: {} }, make(), {}, fitIo));
  await quiet(() => clipFit({ id: `${RUN}-act3`, kind: 'short', idea: {}, own_script: { text: 'x' } }, make(), {}, fitIo));
  if (!c1.clipfit.strict || asked.length || calls !== 2) F(`clipfit: ${calls} ${asked}`);
  const { out: c2 } = await quiet(() => clipFit({ id: `${RUN}-null`, kind: 'short', idea: {} }, make(), {}, fitIo));
  await quiet(() => clipFit({ id: `${RUN}-act2`, kind: 'video', idea: {} }, make(), {}, fitIo));
  if (calls !== 3 || c2.clipfit.ok !== 6 || c2.clipfit.strict) F(`lambi video / bina janwar: ${calls} ${JSON.stringify(c2.clipfit)}`);

  // 8) visuals: pin wali line wahi clip, aankh nahi; hatai hui clip dobara nahi, aur nayi par bhi wohi kaam lazmi
  const pinned = [1, 2].map((n) => line(n, 'body1', `Scene number ${n} of a beaver`));
  Object.assign(pinned[0].visual, { must: true, shows: 'a beaver swimming', pin: { kind: 'video', url: 'https://cdn.example.com/b9.mp4', source: 'Pixabay', credit: 'Pixabay / x', dur: 20, clip_id: 'b9', query: 'beaver', doing: 'swimming' } });
  const lib = library({ L1: ['q one'], L2: ['q two'] }, { 'q one': [clip('o1')], 'q two': [clip('b9'), clip('o2')] });
  const set = { channel: {}, clips: { ai_month_usd: 0 } };
  const { out: v1, said } = await quiet(() => V.pickVisuals(videoOf('pin', pinned), null, set, { sheet, stock: lib, vision: eye().vision }));
  if (by(v1, 'L1').shots[0].clip_id !== 'b9' || by(v1, 'L1').url !== 'https://cdn.example.com/b9.mp4' || by(v1, 'L2').shots[0].clip_id !== 'o2' || !lib.marked.includes('b9')) F(`visuals pin: ${v1.lines.map((l) => l.shots[0]?.clip_id)}`);
  if (!said.some((x) => /visuals L1 asli clip .*janwar: swimming/.test(x))) F('visuals ki log line mein janwar ka kaam nahi');
  // "Rewrite script": purani script ki clip pari ho to bhi nayi pin lagti hai
  const stale = JSON.parse(JSON.stringify(v1));
  Object.assign(stale.lines[0], { url: 'https://cdn.example.com/old.mp4', shots: [{ ...stale.lines[0].shots[0], url: 'https://cdn.example.com/old.mp4', clip_id: 'old' }] });
  const { out: v0 } = await quiet(() => V.pickVisuals({ ...videoOf('pin', pinned), visuals: stale }, null, set, { sheet, stock: lib, vision: eye().vision }));
  if (by(v0, 'L1').shots[0]?.clip_id !== 'b9') F(`purani clip nayi pin par bhari: ${by(v0, 'L1').shots[0]?.clip_id}`);
  const cleared = JSON.parse(JSON.stringify(v1));
  Object.assign(cleared.lines[0], { rejected: ['https://cdn.example.com/b9.mp4'], shots: [], url: '' });
  const musts = [];
  const look = eye().vision;
  const { out: v2 } = await quiet(() => V.pickVisuals({ ...videoOf('pin', pinned), visuals: cleared }, null, set, { sheet, stock: lib, vision: (items) => (musts.push(...items.map((x) => x.must || '')), look(items)) }));
  if (by(v2, 'L1').shots[0]?.clip_id !== 'o1' || !musts.includes('a beaver swimming')) F(`hatai hui clip: ${by(v2, 'L1').shots[0]?.clip_id} / ${musts}`);
  const vp = require('../worker/lib/scenes').visionPrompt([{ clip: 'stock', gist: 'x', must: 'a beaver swimming' }]);
  if (!/MUST SHOW: a beaver swimming/.test(vp) || !/A picture with MUST SHOW fails/.test(vp) || /MUST SHOW/.test(require('../worker/lib/scenes').visionPrompt([{ clip: 'stock', gist: 'x' }]))) F('aankh ka MUST SHOW qaida');
  console.log('action fit: script ka lafz nahi badalta; kaam wali line par sirf woh clip jis mein kaam nazar aaye (leta hua janwar kabhi nahi, AI "haan" kahe tab bhi), clip na ho = AWAAZ se pehle ruk + "kya dikhna chahiye" ki fehrist (ek clip 2 lines tak), har clip lazmi; jaanch band = ruk; do janwar; visuals wahi pin, Replace clip par bhi MUST SHOW');
}

/**
 * "Clips needed" (lib/needclips.js, malik 2026-12-28): kam clips par ruki video ki fehrist (kitni, links, AI ki likhai),
 * dashboard se clip upload (tukron mein), hatana, "Build with my clips", "Stop" par sab wapas; robot isi script se aage
 * barhta hai aur clips ka qadam di hui clip lagata hai; AI clip par YouTube ka "altered content" Yes.
 */
/** Lambi video: har line ki clip wohi dikhaye (lib/longfit.js, malik 2026-12-29 "bnao"). Nakli library + nakli AI. */
async function longPart() {
  const F = fail('long fit');
  const L = require('../worker/lib/longfit');
  const NC = require('../worker/lib/needclips');
  const CF = require('../worker/lib/clipfill');
  const { clipFit } = require('../worker/lib/clipfit');
  const NUM = ['one', 'two', 'three', 'four', 'five', 'six'];
  // har janwar: naam, 2 kaam (jo clip mein dikhne chahiyen), 1 aam baat
  const ZOO = {
    octopus: ['opening a jar', 'squirting ink'], cheetah: ['chasing a gazelle', 'purring loudly'], eagle: ['catching a fish', 'tearing bark'], beaver: ['gnawing a trunk', 'slapping its tail'],
    owl: ['rotating its head', 'swallowing a mouse'], gecko: ['licking its eye', 'dropping its tail'], lion: ['roaring loudly', 'shaking its mane'], frog: ['catching a fly', 'puffing its throat'],
  };
  const LIST = ['octopus', 'cheetah', 'eagle', 'beaver', 'owl', 'gecko'];
  const cap = (x) => x[0].toUpperCase() + x.slice(1);
  const lineOf = (a, act) => `The ${a} is ${act} right now.`;
  const make = (list = LIST, hookOn = 'octopus') => {
    const rows = [['hook', lineOf(hookOn, ZOO[hookOn][0])], ['intro', 'These animals will surprise you.']];
    list.forEach((a, i) => {
      const k = `body${i + 1}`;
      rows.push([k, `Number ${NUM[i]}: ${cap(a)}.`], [k, lineOf(a, ZOO[a][0])], [k, lineOf(a, ZOO[a][1])], [k, `One ${a} weighs less than your phone.`]);
      if (i === 2) rows.push(['cta', 'Subscribe for more animal facts.']);
    });
    rows.push(['recap', 'Which one surprised you most?'], ['outro', 'See you in the next video.']);
    const lines = rows.map(([section, t], i) => ({ id: `L${i + 1}`, section, text_ur: t, text_roman: t, mood: 'calm', visual: { type: 'scene', scene: 'An animal' } }));
    const firsts = lines.filter((l) => /^Number/.test(l.text_roman));
    return { title_working: `${list.length} Animals That Sound Made Up`, title_en: `${list.length} Animals That Sound Made Up`, lines, chapters: firsts.map((l, i) => ({ line: l.id, label: `${i + 1}. ${cap(list[i])}` })), shorts: firsts.slice(0, 4).map((l) => ({ title_roman: 'x', hook: 'x', from: l.id, to: `L${Number(l.id.slice(1)) + 3}` })) };
  };
  const world = (o = {}) => {
    const kinds = [];
    const animalIn = (t) => Object.keys(ZOO).find((a) => new RegExp(`\\b${a}`, 'i').test(t));
    const missing = new Set(o.missing || []); // "owl:rotating its head"
    const llm = async ({ kind, prompt }) => {
      kinds.push(kind);
      if (o.down) throw new Error('busy');
      if (kind === 'actneeds') {
        if (/title_action/.test(prompt) || !/Everything the whole video talks about/.test(prompt)) F('lambi video ke sawal mein title ka kaam / poori fehrist');
        let last = '';
        const lines = [...prompt.matchAll(/^(L\d+): "(.*)"$/gm)].map(([, id, t]) => {
          const a = animalIn(t) || last || LIST[0];
          last = a;
          const act = (ZOO[a] || []).find((x) => t.includes(x));
          return { id, animal: a, shows: act ? `a ${a} ${act}` : '', must: Boolean(act), scene: `A ${a} in the wild`, search: [act ? `${a} ${act}` : a, a], same: '' };
        });
        return { data: { animals: [...new Set(lines.map((x) => x.animal))].map((name) => ({ name, aliases: [], looks: 'x' })), lines } };
      }
      if (kind === 'actshow') {
        const clips = [...prompt.matchAll(/^(\d+) — ([^:]+): (.*)$/gm)].map((m) => ({ n: Number(m[1]), animal: m[2], doing: m[3] }));
        return { data: { pictures: [...prompt.matchAll(/^(P\d+) — ([^:]+): "a \w+ (.*)"$/gm)].map((m) => ({ id: m[1], clips: clips.filter((c) => c.animal === m[2] && c.doing === m[3]).map((c) => c.n) })) } };
      }
      if (kind === 'clipfit-hack') return { data: o.hack?.(prompt) || {} };
      throw new Error(`unexpected ${kind}`);
    };
    const doingOf = (id) => id.split('|')[1];
    const io = {
      pixabay: async (q, { page }) => {
        const a = animalIn(q);
        if (page > 1 || !a) return [];
        const mk = (doing, n, tall) => ({ provider: 'Pixabay', id: `${a}|${doing}|${n}`, url: `https://cdn.example.com/${a}-${n}.mp4`, dur: 20, w: tall ? 1080 : 1920, h: tall ? 1920 : 1080, credit: 'x', tags: a });
        return [mk('running around', 0, true), ...ZOO[a].filter((x) => !missing.has(`${a}:${x}`)).map((x, n) => mk(x, n + 1)), mk('resting on a rock', 8), mk('walking slowly', 9)];
      },
      more: async () => [], sheet: async () => ({ mime: 'image/jpeg', data: 'x', dur: 0 }),
      eye: async (g) => ({ verdicts: g.map((x, n) => ({ n, animal: true, text: false, people: false, quality: 8, doing: doingOf(x.id) })) }),
      see: async (g) => ({ verdicts: g.map((x, n) => ({ n, sees: x.need.shows, shown: true })) }),
    };
    return { kinds, o: { llm, io, db: { get: async () => null, set: async () => {} }, usedBy: async () => null, safety: async () => ({ keep: new Set(['H1']), dropped: [] }) } };
  };
  const run = async (script, w, v = {}) => {
    try {
      return { ...(await quiet(() => L.longFit({ id: 'lv', kind: 'video', research: {}, ...v }, script, w.o))), e: null };
    } catch (e) {
      return { out: null, e, said: e.said || [] };
    }
  };
  const right = (s) => s.lines.every((l) => !l.visual.must || !l.visual.pin || l.visual.shows.endsWith(l.visual.pin.clip_id.split('|')[1]));
  const own = (s) => s.lines.every((l) => !l.visual.pin || !/Number|weighs/.test(l.text_roman) || new RegExp(l.visual.pin.clip_id.split('|')[0], 'i').test(l.text_roman));

  // 1) sab clips hain: script ka lafz wahi, har line par clip, kaam wali line par wohi kaam, khari clip kabhi nahi
  const w1 = world();
  const s1 = make();
  const r1 = await run(s1, w1);
  if (r1.e) F(`sab clips hon to ruka: ${r1.e.message}`);
  if (r1.out.lines.some((l) => !l.visual.pin) || !right(r1.out) || !own(r1.out) || r1.out.lines.map((l) => l.text_roman).join() !== s1.lines.map((l) => l.text_roman).join()) F(`clips: ${r1.out.lines.map((l) => `${l.id}:${l.visual.pin?.clip_id}`).join(' ')}`);
  if (r1.out.lines.some((l) => l.visual.pin.h > l.visual.pin.w)) F('khari clip lambi video mein');
  if (w1.kinds.filter((k) => k === 'actneeds').length !== 4 || !r1.out.clipfit.strict || r1.out.clipfit.action.animals.length !== 6 || r1.out.clipfit.action.animal) F(`sawal ${w1.kinds} / ${JSON.stringify(r1.out.clipfit.action)}`);

  // 2) 3 kaam ki clips nahi: awaaz se pehle ruk, aik hi fehrist, pehle minute wali upar, janwar nahi badla
  const w2 = world({ missing: ['octopus:opening a jar', 'eagle:tearing bark', 'gecko:dropping its tail'] });
  const r2 = await run(make(), w2);
  const g2 = r2.e?.clips?.groups;
  if (!r2.e?.user || r2.e.status !== 503 || !/AWAAZ banane se pehle/.test(r2.e.message) || !g2) F(`ruka nahi: ${r2.e?.message}`);
  if (g2.map((g) => g.shows).join('; ') !== 'a octopus opening a jar; a eagle tearing bark; a gecko dropping its tail' || w2.kinds.includes('clipfit-hack') || !right(r2.e.clips.script)) F(`fehrist: ${JSON.stringify(g2)}`);
  const v2 = { id: 'lv', kind: 'video', status: 'failed', idea: {}, steps: {} };
  v2.need_clips = NC.build(v2, r2.e.clips);
  if (v2.need_clips.tall || !v2.need_clips.strict || v2.need_clips.want !== 3 || v2.need_clips.lines[0].ids.join() !== 'L1,L4' || !/horizontal 16:9/.test(v2.need_clips.lines[0].prompt) || v2.need_clips.links.length) F(`need_clips: ${JSON.stringify({ ...v2.need_clips, script: 0 }).slice(0, 500)}`);
  for (const l of v2.need_clips.lines) v2.need_clips.got[l.id] = { url: `/files/${l.id}.mp4`, dur: 8, w: 1920, h: 1080, ai: true, at: '2026-12-29T00:00:00.000Z' };
  NC.take(v2);
  if (v2.script.lines.some((l) => !l.visual.pin) || !v2.script.lines[0].visual.pin.own) F('malik ki clips ke baad bhi khaali line');

  // 3) 8 se zyada: jis janwar ki clips sab se kam woh badla (research ka lion), number / chapter / Short theek
  const many = [...ZOO.cheetah.map((x) => `cheetah:${x}`), ...ZOO.eagle.map((x) => `eagle:${x}`), ...ZOO.beaver.map((x) => `beaver:${x}`), ...ZOO.owl.map((x) => `owl:${x}`), 'gecko:licking its eye'];
  const hack = (prompt) => {
    const head = (/Line 1 starts exactly with "([^"]+)"/.exec(prompt) || [])[1] || '';
    return { name: 'Lion', animal: 'lion', lines: [`${head} Lion.`, lineOf('lion', ZOO.lion[0]), lineOf('lion', ZOO.lion[1]), 'One lion weighs more than your fridge.'].map((text) => ({ text, scene: 'A lion', q: ['lion'] })) };
  };
  const w3 = world({ missing: many, hack });
  const r3 = await run(make(), w3, { research: { hacks: [{ name: 'Lion', needs: [], steps: [], result: 'x' }, { name: 'Octopus', needs: [], steps: [] }] } });
  const s3 = r3.e?.clips?.script;
  if (!s3 || r3.e.clips.groups.length !== 7 || !/Number two: Lion\./.test(s3.lines[6].text_roman) || s3.chapters[1].label !== '2. Lion' || s3.shorts[1].title_roman !== 'Lion' || s3.lines[7].visual.pin?.clip_id !== 'lion|roaring loudly|1' || s3.clipfit.hacks[0]?.to !== 'Lion') F(`janwar nahi badla: ${r3.e?.message} ${JSON.stringify(s3?.clipfit?.hacks)} ${r3.e?.clips?.groups.length} ${s3?.lines[6].text_roman}`);

  // 4) naya janwar na mile (wahi jo video mein hai): hissa hata, ginti aur title theek, ids nayi, clips apni jagah
  const w4 = world({ missing: many, hack: (p) => ({ ...hack(p), animal: 'octopus', name: 'Octopus' }) });
  const r4 = await run(make(), w4);
  const s4 = r4.e?.clips?.script;
  if (!s4 || s4.lines.some((l, i) => l.id !== `L${i + 1}`) || s4.lines.filter((l) => /^Number/.test(l.text_roman)).map((l) => /Number (\w+)/.exec(l.text_roman)[1]).length !== 5 || !/^5 /.test(s4.title_working) || r4.e.clips.groups.length > L.MAX_ASK || !right(s4) || !own(s4)) F(`hissa nahi hata: ${r4.e?.message} / ${s4?.title_working} / ${r4.e?.clips?.groups.length}`);
  if (r4.e.clips.groups.some((g) => g.ids.some((id) => s4.lines.find((l) => l.id === id).visual.pin))) F('hatane ke baad fehrist ghalat lines par');

  // 5) malik ki apni script: janwar kabhi nahi badalta, sab clips maangi jati hain. Pehle minute ka janwar bhi nahi badalta
  const w5 = world({ missing: many, hack });
  const r5 = await run(make(), w5, { own_script: { text: 'x' } });
  if (w5.kinds.includes('clipfit-hack') || r5.e?.clips?.groups.length !== 9 || r5.e.clips.script.lines.length !== make().lines.length) F(`malik ki script: ${r5.e?.clips?.groups.length}`);
  const w5b = world({ missing: many, hack });
  const r5b = await run(make(LIST, 'cheetah'), w5b);
  if (r5b.e?.clips?.script.clipfit.hacks.some((h) => /cheetah/i.test(h.from))) F('pehle minute ka janwar badal gaya');

  // 6) jaanch band = ruk (Retry), fehrist nahi
  const r6 = await run(make(), world({ down: true }));
  if (!r6.e?.user || r6.e.status !== 503 || r6.e.clips || !/Retry/.test(r6.e.message) || !/video mein nahi lagti/.test(r6.e.message)) F(`jaanch band: ${r6.e?.message}`);

  // 7) clipfit: lambi video isi raaste se, Short nahi; null = purana raasta
  let calls = 0;
  const stock = { queries: async (items) => new Map(items.map((x) => [x.id, { q: [`q ${x.id}`], gist: '', wide: -1 }])), search: async (q) => [{ id: `n ${q}`, url: `https://cdn.example.com/${q}.mp4`, dur: 20 }], usedBy: async () => null };
  const long = async (v, s) => (calls++, v.id.endsWith('null') ? null : { ...s, clipfit: { strict: true } });
  const fit = async (id, kind) => (await quiet(() => clipFit({ id: `${RUN}-${id}`, kind, idea: {} }, make(), {}, { stock, llm: async () => ({ data: {} }), judge: null, long, action: false }))).out;
  if (!(await fit('l1', 'video')).clipfit.strict || (await fit('l2', 'short')).clipfit.strict || (await fit('l3-null', 'video')).clipfit.strict || calls !== 2) F(`clipfit ka raasta: ${calls}`);

  // 8) Commons sirf jab Pixabay kam de (lean), do dafa tak; khari clip bahar (wide)
  let commons = 0;
  const { out: c8 } = await quiet(() => CF.candidates(['owl', 'owl a', 'owl b', 'owl c'], { pixabay: async (q, { page }) => (page === 1 ? [{ id: `${q}1`, dur: 9, w: 9, h: 16, tags: 'owl' }, { id: `${q}2`, dur: 9, w: 16, h: 9, tags: 'owl' }] : []), more: async () => (commons++, []), keys: ['owl'], wide: true, lean: true }));
  if (commons !== 2 || c8.length !== 4 || c8.some((c) => c.h > c.w)) F(`lean / wide: ${commons} ${c8.length}`);
  console.log('long fit: har line ki clip wohi jo awaaz kahe (khari clip nahi), kami par AWAAZ se pehle ek fehrist (pehla minute upar, 16:9), 8 se zyada = janwar badla warna hissa hata (ginti / title / chapters theek), malik ki script nahi badalti, jaanch band = ruk');
}

async function needClipsPart() {
  const F = fail('need clips');
  const NC = require('../worker/lib/needclips');
  const G = require('../worker/lib/guards');
  const S = require('../worker/lib/state');
  const Sys = require('../worker/lib/system');
  const { db } = require('../worker/lib/db');
  const { clipFit } = require('../worker/lib/clipfit');
  const V = require('../worker/steps/visuals');
  const Y = require('../worker/lib/ytmeta');

  // 1) clipfit: ghalti ke saath script, khaali lines, lafz; gehri talash ki clip pin
  const L = (n) => ({ id: `L${n}`, section: n === 1 ? 'hook' : 'body1', text_ur: `Snake fact ${n}.`, text_roman: `Snake fact ${n}.`, mood: 'calm', visual: { type: 'scene', scene: `An egg-eating snake on a branch, number ${n}` } });
  const lines = () => [1, 2, 3, 4, 5, 6].map(L);
  const stock = { queries: async (items) => new Map(items.map((x) => [x.id, { q: [`snake ${x.id}`], gist: '', wide: -1 }])), search: async (q) => (q === 'snake L1' ? [{ id: 'n1', url: 'https://cdn.example.com/n1.mp4', dur: 20, w: 1080, h: 1920 }] : []), usedBy: async () => null };
  const deep = { forLines: async () => ({ shots: new Map([['L2', { shot: { kind: 'video', clip_id: 'd2', url: 'https://cdn.example.com/d2.mp4', source: 'Pixabay', dur: 9 }, animal: 'Egg-eating snake' }]]), animals: [{ name: 'Egg-eating snake', lines: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6'] }], searched: [], eyeDown: false }) };
  const vid = { id: `${RUN}-need`, kind: 'short', idea: { title_roman: 'Egg-eating snake' } };
  const e1 = await quiet(() => clipFit(vid, { title_working: 'How Snakes Eat Eggs', lines: lines() }, {}, { stock, llm: async () => ({ data: { lines: [] } }), judge: null, deep })).then(() => null, (e) => e);
  if (!e1?.clips || e1.clips.ids.join() !== 'L3,L4,L5,L6' || e1.clips.have !== 2 || e1.clips.need !== 3 || e1.clips.script.lines[1].visual.pin?.clip_id !== 'd2' || !/Clips needed/.test(e1.message)) F(`clipfit: ${e1 && e1.message} ${JSON.stringify(e1?.clips || null).slice(0, 300)}`);
  const n1 = NC.build(vid, e1.clips);
  if (n1.want !== 1 || n1.total !== 6 || n1.lines.length !== 4 || n1.step !== 'script' || n1.animal !== 'Egg-eating snake' || n1.lines[0].q !== 'snake L3') F(`fehrist: ${JSON.stringify({ ...n1, script: 0 }).slice(0, 400)}`);
  if (n1.lines[0].links.map((x) => x.name).join() !== 'Pexels,Pixabay,Wikimedia' || n1.lines[0].links[0].url !== 'https://www.pexels.com/search/videos/snake%20L3/') F(`links: ${JSON.stringify(n1.lines[0].links)}`);
  if (!/vertical 9:16/.test(n1.lines[0].prompt) || !n1.lines[0].prompt.includes('An egg-eating snake on a branch, number 3.') || !/no text/i.test(n1.lines[0].prompt)) F(`AI ki likhai: ${n1.lines[0].prompt}`);
  if (!/horizontal 16:9/.test(NC.build({ ...vid, kind: 'video' }, e1.clips).lines[0].prompt)) F('lambi video ki AI likhai khari');
  // dobara ruki: wahi line, wahi likhai = di hui clip rehti hai; badli hui line ki nahi
  const again = JSON.parse(JSON.stringify(e1.clips));
  again.script.lines[3].text_roman = 'A new line.';
  const g = { url: '/files/x.mp4', dur: 8, w: 1080, h: 1920, at: '2026-12-28T00:00:00.000Z' };
  if (Object.keys(NC.build({ ...vid, need_clips: { ...n1, got: { L3: g, L4: g } } }, again).got).join() !== 'L3') F('dobara rukne par di hui clips');

  // 2) purane record (zaroori line, 2026-12-28): un mein se kam az kam ek ki clip lazmi, aur woh upar
  const n2 = NC.build(vid, { ...JSON.parse(JSON.stringify(e1.clips)), ids: ['L1', 'L3', 'L4'], first: ['L4'] });
  if (n2.strict || !n2.lines[0].key || n2.lines[0].id !== 'L4' || n2.lines.some((l) => l.key && l.id !== 'L4')) F(`zaroori line: ${JSON.stringify(n2.lines[0])}`);
  if (NC.leftOf({ need_clips: { ...n2, want: 1, got: { L3: g } } }) !== 1 || NC.leftOf({ need_clips: { ...n2, want: 1, got: { L4: g } } }) !== 0) F('zaroori line ki clip ke baghair tayyar gina');

  // 3) dashboard: upload (2 tukre), ghalat file, chhoti clip, hatana, kam clips par inkaar, chalana
  const cp = require('child_process');
  const spawnWas = cp.spawn;
  cp.spawn = () => ({ unref() {} });
  const api = require('../api/index.js');
  const { Readable } = require('stream');
  const call = (method, url, body, raw) => new Promise((resolve) => {
    const req = raw ? Object.assign(Readable.from([raw]), { method, url, headers: { 'content-type': 'application/octet-stream' } }) : { method, url, headers: {}, body: body || {} };
    const res = { statusCode: 200, setHeader() {}, end(b) { resolve({ status: res.statusCode, ...JSON.parse(b || '{}') }); } };
    api(req, res);
  });
  const id = `${RUN}-need`;
  const idea = { id: 'i1', title_roman: 'How Snakes Eat Eggs', title_en: 'How Snakes Eat Eggs', category: 'reptiles' };
  const long = Buffer.alloc(4e6 + 500, 7);
  long.write('ftypisom', 4, 'latin1');
  const up = (line, part, of, buf, o = '') => call('POST', `/api/videos/${id}/clip?line=${line}&part=${part}&of=${of}&dur=8&w=1080&h=1920&ai=0${o}`, null, buf);
  try {
    await quiet(async () => {
      const now = new Date().toISOString();
      const fresh = { ...vid, date: '2026-12-28', created_at: now, status: 'failed', step: 'script', error: `script: ${e1.message}`, idea: { title_roman: 'typed topic' }, research: { hacks: [] }, steps: { research: { status: 'done' }, script: { status: 'failed', error: 'x' } } };
      await db.set(`video:${id}`, { ...fresh, need_clips: { ...NC.build(vid, { ...e1.clips, need: 4, idea }), got: {} } });
      if (!(await S.getVideo(id))?.need_clips) F('record nahi bana (db ki chaabi)');
      const bad = [
        [await up('L9', 1, 1, long.subarray(0, 4e6)), 400, 'gum line'],
        [await up('L3', 1, 1, Buffer.from('<html>not a video at all</html>')), 415, 'ghalat file'],
        [await call('POST', `/api/videos/${id}/clip?line=L3&part=1&of=1&dur=1&w=1080&h=1920`, null, long.subarray(0, 1000)), 400, 'chhoti clip'],
        [await call('POST', `/api/videos/${id}/clip?line=L3&part=1&of=1&dur=8&w=320&h=240`, null, long.subarray(0, 1000)), 400, 'kharab quality'],
        [await up('L3', 1, 99, long.subarray(0, 1000)), 413, 'bohat bari'],
        [await up('L3', 2, 2, long.subarray(4e6)), 409, 'pehla tukra nahi'],
      ];
      for (const [r, want, what] of bad) if (r.status !== want) F(`${what}: ${r.status} ${r.error || ''}`);
      await up('L3', 1, 2, long.subarray(0, 4e6));
      const r1 = await up('L3', 2, 2, long.subarray(4e6));
      if (r1.status !== 200 || r1.left !== 1) F(`upload: ${JSON.stringify(r1)}`);
      const file = await require('../worker/lib/files').readBytes(r1.url);
      if (Buffer.compare(file, long)) F(`tukre ghalat jure: ${file.length} / ${long.length}`);
      if ((await call('POST', `/api/videos/${id}/clips-go`)).status !== 409) F('kam clips par bhi chal gaya');
      const r2 = await up('L5', 1, 1, long.subarray(0, 4e6), '&ai=1'.replace('&ai=1', ''));
      if (r2.left !== 0) F(`doosri clip: ${JSON.stringify(r2)}`);
      const rm = await call('POST', `/api/videos/${id}/clip-remove`, { line: 'L5' });
      if (rm.left !== 1 || (await S.getVideo(id)).need_clips.got.L5) F('clip nahi hati');
      await call('POST', `/api/videos/${id}/clip?line=L5&part=1&of=1&dur=8&w=1080&h=1920&ai=1`, null, long.subarray(0, 4e6));
      // di hui clips: roz ka run is video ko na chhere, na us din nayi banaye
      const held = await S.getVideo(id);
      if (G.dailyPlan({ ...held, kind: 'video' }) !== 'wait' || G.holdReason({ settings: await S.getSettings().then((s) => ({ ...s, schedule: { ...s.schedule, paused: false } })), today: { ...held, kind: 'video' } }) !== G.HOLD_CLIPS) F('roz ka run clips wali video ko chherta hai');
      const go = await call('POST', `/api/videos/${id}/clips-go`);
      if (go.status !== 200) F(`chala nahi: ${JSON.stringify(go)}`);
      const v = await S.getVideo(id);
      const pin = (n) => v.script.lines[n - 1].visual.pin;
      if (v.status !== 'queued' || v.need_clips || v.steps.script.status !== 'done' || v.idea.category !== 'reptiles' || pin(2)?.clip_id !== 'd2' || pin(3)?.source !== 'Stock clips' || pin(3).ai || pin(5)?.ai !== true || v.own_clips.length !== 2) F(`record: ${v.status} ${JSON.stringify(v.script?.lines?.map((l) => l.visual.pin))}`);
      // robot shuru hone se pehle "Stop": clips samait wapas, phir dobara chal jata hai
      await G.markVideoStopped(id);
      const back = await S.getVideo(id);
      if (back.status !== 'failed' || Object.keys(back.need_clips?.got || {}).join() !== 'L3,L5' || back.steps.script.status !== 'failed' || back.need_clips.script.lines[2].visual.pin) F(`Stop ke baad: ${back.status} ${JSON.stringify(back.need_clips?.got)}`);
      for (const j of await Sys.activeJobs()) if (j.video_id === id) await Sys.finishJob(j.id, { ok: true });
      if ((await call('POST', `/api/videos/${id}/clips-go`)).status !== 200) F('Stop ke baad dobara nahi chala');
      for (const j of await Sys.activeJobs()) if (j.video_id === id) await Sys.finishJob(j.id, { ok: true });
      // robot: script dobara nahi likhta, seedha manzoori par rukta hai
      const was = JSON.stringify((await S.getVideo(id)).script.lines);
      if (G.approvalOn(await S.getSettings())) {
        await require('../worker/run').make(id);
        const r = await S.getVideo(id);
        if (r.status !== 'review' || JSON.stringify(r.script.lines) !== was || r.need_clips) F(`robot: ${r.status} ${r.error}`);
      }
      // clips ka qadam: di hui clip usi line par, bina aankh; AI clip = "altered content"
      const lib = { ...stock, search: async (q) => [{ id: `s ${q}`, url: `https://cdn.example.com/${encodeURIComponent(q)}.mp4`, dur: 20, w: 1080, h: 1920, provider: 'Pixabay' }], mark: async () => {}, more: async () => [] };
      const vis = await V.pickVisuals(await S.getVideo(id), null, { channel: {}, clips: { ai_month_usd: 0 } }, { sheet: async () => ({ mime: 'image/png', data: 'iVBORw0KGgo=', dur: 20, w: 1080, h: 1920 }), stock: lib, vision: eye().vision }).catch((e) => F(`clips ka qadam: ${e.message}`));
      const by = (x) => vis.lines.find((l) => l.id === x);
      if (by('L3').shots[0].url !== pin(3).url || by('L5').shots[0].url !== pin(5).url || !by('L5').pinned) F(`visuals: ${vis.lines.map((l) => l.shots[0]?.clip_id)}`);
      if (Y.details && !Y.longMeta({ ...v, visuals: vis, seo: { titles: ['x'] } }, {}).synthetic) F('AI clip par YouTube ka "altered content" nahi');
    });
  } finally {
    cp.spawn = spawnWas;
    await call('DELETE', `/api/videos/${id}`).catch(() => {});
  }
  if (await S.getVideo(id)) F('test video nahi hati');

  // 4) awaaz ke baad ruki (clips ka qadam): awaaz aur script wahi, sirf clips dobara
  const v4 = { id: 'v4', kind: 'video', status: 'failed', idea: { title_roman: 'Snake facts' }, script: { lines: lines() }, audio: { lines: [] }, steps: { script: { status: 'done' }, voice: { status: 'done' }, visuals: { status: 'failed' } } };
  v4.need_clips = NC.build(v4, { step: 'visuals', ids: ['L2', 'L3'], have: 1, need: 2, tried: {} });
  if (v4.need_clips.script || v4.need_clips.want !== 1 || !v4.need_clips.lines[0].q) F(`visuals ki fehrist: ${JSON.stringify(v4.need_clips)}`);
  v4.need_clips.got = { L3: g };
  NC.take(v4);
  if (v4.steps.voice.status !== 'done' || v4.steps.visuals.status || !v4.script.lines[2].visual.pin || v4.need_clips) F('awaaz ke baad wali: qadam ghalat');
  console.log('need clips: kam clips par script + fehrist (kitni, links, AI ki likhai), title ka kaam wali line zaroori; upload tukron mein, 6 inkaar, hatana, kam par 409; "Build with my clips" → isi script se manzoori, Stop par clips wapas; clips ka qadam di hui clip lagata hai, AI clip = altered content');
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
  await longPart();
  await needClipsPart();
}

module.exports = { all, sceneRules, clipTerms, clipsOnly, mockClips, clipFitPart, hackSwap, eyeFit, wikimediaPart, photoFillPart, clipFillPart, deepPart, actionPart, longPart, needClipsPart };

if (require.main === module) {
  all().then(() => console.log('CHECK-CLIPS OK'), (e) => {
    console.error('FAIL', e.message);
    for (const x of (e.said || []).slice(-25)) console.error('   ', x);
    process.exit(1);
  });
}
