'use strict';
/**
 * tools/check.js ka hissa (2026-12-18, raftaar): shotPool — video ke shots do ek saath (render.js planShot / runShot /
 * runShots / bodyShots, DX_SHOT_JOBS). Shart: viewer ko kuch alag na dikhe — har shot ka ffmpeg command (aur us ki log
 * line) bilkul wohi jo purana code (main a7215f4, shots ek ke baad ek) bhejta tha.
 *   check-speed-golden.json  purane code ka record (tools/make-speed-golden.js: main ki render.js, git show a7215f4,
 *     F.run / F.probe nakli): neeche ki kahani (story) par body ke shots — renderVideo ka purana loop harf ba harf — aur
 *     teen Shorts (poora renderShort); har output file ke saare ffmpeg commands, log lines, rows aur progress. Saath teen
 *     nakami ke daur: nakami1 (naam ke saath tasveer, chalti tasveer → purana zoom → saada → gradient, card ki tasveer,
 *     film, clip, khari tasveer ka naam — sab ka agla shot doosri cheez), nakami2 (lambi tasveer ka khula framing aur
 *     pehli khari tasveer — agla shot wahi tasveer: purane code mein yahan farq tha), nakami3 (khaali shot bhi na bane:
 *     render rukta hai).
 *   shotPool()  naya code DX_SHOT_JOBS=1 aur 2 par wahi kahani: commands, log lines, rows, progress record jaise; nakami
 *     par nakaam shot ka poora silsila purane jaisa aur baqi har shot theek daur jaisa (yaad mein kuch nahi badalta); do
 *     waqt ek saath sach mein do ffmpeg; DX_SHOT_JOBS ka matlab; selftest ka saboot (shotProof) nakli ffmpeg par.
 * Koi asli ffmpeg nahi (laptop par mana hai): asli bytes ka saboot GitHub ka selftest deta hai (render: shots ka saboot).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const GOLDEN = path.join(__dirname, 'check-speed-golden.json');
/*
 * Naya look (package C, 2026-12-18) — record purane code ka hai, teen jaan boojh kar farq:
 *   (1) rang: khaali shot ka gradient, Short ke saade end card ka gradient aur sunehra (saal / naam) naye look ke —
 *       record parhte waqt purane rang naye se badle jate hain (LOOK_COLORS), baqi command harf ba harf wohi.
 *   (2) naam ka card (L7, L8): ab brandfx ki PNG (look_card_*.png) par push-in, tasveer kabhi nahi — purane card ke
 *       commands (textfile=card_) aur naye (look_card_) muqable se bahar (lookOut), un ki log lines bhi (lookLine);
 *       is liye nakami1 mein L8 (card ki tasveer) nakaam nahi hota.
 *   (3) shotSrc ka garm rang (warm) kahani ke haath se bane srcs par nahi lagta: commands wohi.
 */
const LOOK_COLORS = [['c0=0x0b1220:c1=0x1b2f55:c2=0x0e3b4f', 'c0=0x082219:c1=0x0F3D2E:c2=0x155A43'], ['c0=0x0b1220:c1=0x173a5e:nb_colors=2', 'c0=0x082219:c1=0x0F3D2E:nb_colors=2'], ['0xF5B942', '0xE2C25A']];
const readGold = () => JSON.parse(LOOK_COLORS.reduce((t, [a, b]) => t.split(a).join(b), fs.readFileSync(GOLDEN, 'utf8')));
const lookOut = (runs, k) => (runs[k] || []).some((a) => a.some((x) => /textfile=card_|look_card_/.test(String(x))));
const lookLine = (l) => /naam ka card/.test(l);
const RENDER = require.resolve('../worker/lib/render');

/* -------------------------------------------------------------- kahani (purane aur naye code ke liye ek hi) */

// F.probe ke naap (fetchAssets jaise naam: a<N>.<ext>); baqi files ka naap 0
const DIMS = { 'a5.jpg': { w: 600, h: 800, video: true }, 'a8.png': { w: 156, h: 169, video: true }, 'a9.mp4': { w: 640, h: 480, video: true } };
const FONTS = { bold: '/f/Bold.ttf', boldFamily: 'DejaVu Sans', urdu: '', urduFamily: 'Noto Nastaliq Urdu', dir: 'FONTS', fxFamily: 'DejaVu Sans', fxAnton: false };
const BRAND = { name: 'Sad e Alvi', captions: 'roman', shortEndFile: '' };
// Short 1: pehla shot lambi tasveer (s1_0 yaad saaf karta hai); Short 2: pehla shot khari tasveer (s2_0 khari tasveer ki
// yaad bhi saaf: Short 1 ki aakhri khari tasveer wahi file thi); Short 3: pehla shot aam tasveer — khari tasveer ki yaad
// Short 2 se aati hai (purana rawaiya, wahi rehna chahiye)
const SHORTS = [{ from: 'L4', to: 'L9', hook: 'Short ek' }, { from: 'L5', to: 'L8', hook: 'Short do' }, { from: 'L3', to: 'L6', hook: 'Short teen' }];

/** Render ki lines, fetchAssets ke baad jaisi (srcs), har dafa naye objects */
function story() {
  const img = (n, extra = {}) => ({ kind: 'image', file: `a${n}.jpg`, start: 0, ...extra });
  const line = (id, section, audio, srcs, extra = {}) => ({ id, section, audio_dur: audio, srcs, afile: `v_${id}.mp3`, text_roman: `Line ${id} ki baat`, text_ur: 'لائن کی بات', mood: 'calm', ...extra });
  // mohar ka waqfa: pichhli line ki aakhri tasveer, naam ke baghair (fetchAssets)
  const stamp = (id, section, src) => ({ id, section, stamp: { claim: 'Kya yeh sach hai?', verdict: 'sach' }, hold: 3, srcs: [{ ...src, label: '', label2: '' }], afile: null, text_roman: '', text_ur: '' });
  const C = img(2);
  const E = img(10, { label: 'KIM PHILBY', label2: '1912–1988' }); // shakhs ki pehli tasveer: kone mein naam
  const G = img(12);
  const P = { kind: 'image', file: 'a5.jpg', start: 0, fit: 'pillar', w: 600, h: 800 }; // khari tasveer
  return [
    line('L1', 'hook', 3.1, [img(0)], { cold: true, big: true }), // shuru ka sawal (logo se pehle)
    line('L2', 'hook', 2.6, [img(1)]),
    line('L3', 'body1', 3.4, [C]),
    stamp('S-L3', 'body1', C), // wahi tasveer agle shot mein: camera wahin se aage (hold)
    line('L4', 'body1', 5.6, [img(3)]), // 5 sec se lambi, ek tasveer: khula + qareebi framing
    line('L5', 'body1', 3.8, [{ ...P, label: 'ANTHONY BLUNT', label2: '1907–1983' }]),
    line('L6', 'body1', 3.2, [{ ...P }]), // wahi khari tasveer: push-in wahin se aage
    line('L7', 'body2', 3.0, [{ kind: 'card', name: 'WILLIAM WEISBAND', sub: 'Soviet spy · 1908–1967', file: null, pw: 0, ph: 0 }]),
    line('L8', 'body2', 3.3, [{ kind: 'card', name: 'MORRIS COHEN', sub: 'American-born Soviet spy', file: 'a8.png', pw: 156, ph: 169 }]),
    line('L9', 'body2', 4.0, [{ kind: 'video', file: 'a9.mp4', start: 60, fit: 'pillar', w: 640, h: 480 }]), // 4:3 film
    line('L10', 'body2', 4.4, [{ kind: 'video', file: 'a11.mp4', start: 16 }]), // lambi clip ka agla hissa
    line('L11', 'body3', 2.2, [{ kind: 'none' }]), // kuch nahi mila: gradient
    line('L12', 'body3', 4.1, [E]),
    stamp('S-L12', 'body3', E),
    line('L13', 'body3', 6.0, [{ kind: 'video', file: 'a13.mp4', start: 0 }, G]), // do manzar
    line('L14', 'body3', 2.5, [{ ...G, label: '', label2: '' }]), // saath wali line ki tasveer udhaar (fetchAssets)
    line('L15', 'outro', 5.4, [img(14)]),
  ];
}

/** Har line ke shots ki files: { 'L4': ['shot_0005.mp4', 'shot_0006.mp4'], … } (splitShots se, dono code mein wahi) */
function names(R, assets) {
  const out = {};
  let k = 0;
  for (const a of assets) out[a.id] = R.splitShots(a.srcs, R.lineDur(a)).map(() => `shot_${String(k++).padStart(4, '0')}.mp4`);
  return out;
}

/** Nakami ke daur: kaunsa ffmpeg command nakaam ho (out = output file, args = poora command). nm = names() */
const FAILS = {
  nakami1: (nm) => (out, args) => {
    const s = args.join(' ');
    return (out === nm.L12[0] && s.includes('textfile=cap_')) || // naam ke saath tasveer → bina naam, wahi harkat
      (out === nm.L2[0] && !s.includes('gradients=')) || // chalti tasveer → purana zoom → saada → gradient (agla shot doosri tasveer)
      (out === nm.L8[0] && args.includes('a8.png')) || // card ki tasveer → card bina tasveer
      (out === nm.L9[0] && args.includes('-filter_complex')) || // film beech mein → aam clip
      (out === nm.L10[0] && s.includes('saturation=1.08')) || // clip ka pan → saada clip
      (out === nm.L5[0] && s.includes('textfile=cap_')); // khari tasveer ka naam → bina naam (agla shot wahi tasveer)
  },
  nakami2: (nm) => (out, args) => (out === nm.L4[0] && !args.join(' ').includes('gradients=')) || (out === nm.L5[0] && args.includes('-filter_complex')),
  nakami3: (nm) => (out) => out === nm.L11[0], // khaali shot (gradient) bhi nahi: render rukta hai
};
const failed = (scene, nm) => ({ nakami1: [nm.L12[0], nm.L2[0], nm.L9[0], nm.L10[0], nm.L5[0]], nakami2: [nm.L4[0], nm.L5[0]], nakami3: [nm.L11[0]] })[scene] || [];

/* -------------------------------------------------------------- nakli ffmpeg */

const hashOf = (s) => crypto.createHash('sha1').update(String(s)).digest().readUInt32BE(0);
const stamp = (line) => String(line).replace(/^\[\d\d:\d\d:\d\d\] /, '');

/**
 * F.run / F.probe / console.log nakli, render ka taza module (kisi pichhle render ki yaad nahi), fn(R, dir) chalao.
 * Wapas { runs: { out: [args, …] }, logs, most (ek waqt mein zyada se zyada kitne ffmpeg), order (shuru ki tarteeb), res }.
 * delay: har kamyab command 1–4 ms (tarteeb out ke naam se, tay shuda) — do ek saath chalein to waqai saath aur ulti
 * tarteeb mein khatam hon. Nakaam command foran (bina intezar) phenkta hai.
 */
async function record(load, fn, { fail = () => false, delay = false, write = null } = {}) {
  const F = require('../worker/lib/ffmpeg');
  const B = require('../worker/lib/brandfx');
  const keep = { run: F.run, probe: F.probe, log: console.log, card: B.cardPng };
  const runs = {};
  const logs = [];
  const order = [];
  let busy = 0;
  let most = 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-speed-'));
  try {
    B.cardPng = async (spec, file) => (fs.writeFileSync(file, 'card'), { file, pango: [], fallback: [] }); // card ki PNG (sharp yahan nahi)
    F.probe = async (file) => ({ dur: 0, w: 0, h: 0, audio: false, video: false, ...(DIMS[path.basename(String(file))] || {}) });
    F.run = async (args, cwd) => {
      const out = String(args[args.length - 1]);
      (runs[out] = runs[out] || []).push([...args]);
      order.push(out);
      if (fail(out, args)) throw new Error(`nakli ghalti: ${out} nahi bana`);
      busy++;
      most = Math.max(most, busy);
      try {
        if (delay) await new Promise((r) => setTimeout(r, 1 + (hashOf(out) % 4)));
        if (write) fs.writeFileSync(path.join(cwd, out), write(out, args)); // nakli output (shotProof ke sha1 ke liye)
      } finally {
        busy--;
      }
      return '';
    };
    console.log = (...a) => logs.push(stamp(a.join(' ')));
    const R = load();
    let res;
    try {
      res = await fn(R, dir);
    } catch (e) {
      res = { error: e.message };
    }
    return { runs, logs, most, order, res };
  } finally {
    F.run = keep.run;
    F.probe = keep.probe;
    B.cardPng = keep.card;
    console.log = keep.log;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** render.js ka taza module (pichhle render ki yaad lastPhoto / lastPillar ke baghair) */
const fresh = () => {
  delete require.cache[RENDER];
  return require(RENDER);
};

/**
 * Body ke baad do aur shots (makeShot, dono code mein): body ki aakhri tasveer (a14) aur khari tasveer (a5). In ki
 * harkat / push-in render ki yaad (lastPhoto, lastPillar) se aati hai — ffmpeg chalte waqt yaad badli ho to yeh badlein.
 */
async function probes(R, dir) {
  const one = (n, src) => R.makeShot({ dir, src, dur: 3, out: `probe_${n}.mp4`, size: R.SIZES.wide, zoomIn: true, index: 99 + n, fadeIn: false, font: FONTS.bold });
  return [await one(0, { kind: 'image', file: 'a14.jpg', start: 0 }), await one(1, { kind: 'image', file: 'a5.jpg', start: 0, fit: 'pillar', w: 600, h: 800 })];
}

/** Naya code: body ke shots (bodyShots) + do jaanch ke shots + Shorts (renderShort) */
async function newFlow(R, dir, { shorts = false } = {}) {
  const assets = story();
  R.setPauses(assets);
  const progress = [];
  const { rows } = await R.bodyShots(dir, assets, R.SIZES.wide, FONTS.bold, async (...a) => progress.push(a.join(' ')));
  const res = { rows: rows.map((r) => ({ files: r.files, tl: r.tl })), progress, probe: await probes(R, dir) };
  if (shorts) {
    for (const [i, seg] of SHORTS.entries()) {
      const s = await R.renderShort(dir, { assets, timeline: [], seg, brand: BRAND, logo: null, fonts: FONTS, index: i + 1, music: null });
      res[`short${i + 1}`] = s;
    }
  }
  return res;
}

/* -------------------------------------------------------------- shotPool */

const fail = (m) => {
  throw new Error(`shotPool: ${m}`);
};
const SUMMARY = /^render: (shots|Short \S+ ke shots) — (\d+) shots, (\d+) ek saath \(cpu \d+\), \d+s$/;
const shotOf = (line) => (/^shot (\S+?)[: ]/.exec(line) || [])[1]; // "shot 5: …", "shot 5 (image, …) nahi bana" → "5"
const idxOf = (out) => String(Number(/^shot_(\d+)\.mp4$/.exec(out)[1]));
const body = (line) => /^\d+$/.test(shotOf(line) || ''); // body ka shot (Short ke s1_0 nahi)

/** Kaun si output files ke commands alag (only: sirf yeh files) */
function diffRuns(a, b, only = null) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (!only || only.includes(k)) && !lookOut(a, k) && !lookOut(b, k));
  return keys.filter((k) => JSON.stringify(a[k] || null) !== JSON.stringify(b[k] || null));
}
/** Pehla farq parhne layaq: "shot_0005.mp4 koshish 1, lafz 12: '…' ≠ '…'" */
function firstDiff(a, b, out) {
  const x = a[out] || [];
  const y = b[out] || [];
  if (x.length !== y.length) return `${out}: ${x.length} koshishein (chahiye ${y.length})`;
  for (let i = 0; i < x.length; i++) {
    for (let j = 0; j < Math.max(x[i].length, y[i].length); j++) {
      if (x[i][j] !== y[i][j]) return `${out} koshish ${i + 1}, lafz ${j}:\n    naya   ${String(x[i][j]).slice(0, 300)}\n    purana ${String(y[i][j]).slice(0, 300)}`;
    }
  }
  return out;
}
const sameList = (got0, want0, what) => {
  const got = got0.filter((l) => !lookLine(l));
  const want = want0.filter((l) => !lookLine(l));
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  const i = got.findIndex((x, k) => x !== want[k]);
  fail(`${what}: line ${i} alag (${got.length} / ${want.length} lines)\n    naya   ${got[i]}\n    purana ${want[i]}`);
};

async function shotPool() {
  const gold = readGold();
  const nm = gold.names;
  const keepEnv = process.env.DX_SHOT_JOBS;
  const orig = require.cache[RENDER];
  const told = [];
  try {
    // 0) kitne ek saath: DX_SHOT_JOBS (0 ya 1 = band, 4 tak), ghalat / khaali = 2 (core kam hon to utne)
    const R0 = fresh();
    const def = Math.max(1, Math.min(2, os.cpus().length));
    const jobsOf = (v) => {
      if (v === undefined) delete process.env.DX_SHOT_JOBS;
      else process.env.DX_SHOT_JOBS = v;
      return R0.shotJobs();
    };
    const got = [undefined, '', 'abc', '0', '-2', '2.5', '1', '2', '3', '9'].map(jobsOf).join(' ');
    const want = [def, def, def, 1, def, def, 1, 2, 3, 4].join(' '); // 0 = band (ek ek kar ke), jaise 1
    if (got !== want) fail(`DX_SHOT_JOBS ka matlab ghalat: ${got} (chahiye ${want})`);
    const s0 = story();
    R0.setPauses(s0);
    if (JSON.stringify(names(R0, s0)) !== JSON.stringify(nm)) fail('kahani ke shots ki files record se alag (splitShots / lineDur badle?)');
    const goldBody = gold.theek.logs.filter(body); // body ke shots + jaanch ke do shots (99, 100)
    const goldShots = goldBody.filter((l) => Number(shotOf(l)) < 99); // sirf body
    const PROBES = ['probe_0.mp4', 'probe_1.mp4'];

    for (const n of [1, 2]) {
      process.env.DX_SHOT_JOBS = String(n);
      // 1) theek daur: body + teen Shorts — har command, har log line, rows, Shorts, progress purane jaise
      const ok = await record(fresh, (R, dir) => newFlow(R, dir, { shorts: true }), { delay: true });
      if (ok.res.error) fail(`jobs ${n}: theek daur ruk gaya: ${ok.res.error}`);
      const d = diffRuns(ok.runs, gold.theek.runs);
      if (d.length) fail(`jobs ${n}: ${d.length} files ke ffmpeg command purane code se alag (${d.join(', ')}) — ${firstDiff(ok.runs, gold.theek.runs, d[0])}`);
      sameList(ok.logs.filter((l) => !SUMMARY.test(l)), gold.theek.logs, `jobs ${n}: log lines (tarteeb samait)`);
      const sums = ok.logs.filter((l) => SUMMARY.test(l)).map((l) => SUMMARY.exec(l).slice(1, 4).join(' '));
      if (sums.join(' | ') !== `shots 20 ${n} | Short 1 ke shots 7 ${n} | Short 2 ke shots 4 ${n} | Short 3 ke shots 6 ${n}`) fail(`jobs ${n}: shots ki khulasa lines ghalat: ${sums.join(' | ')}`);
      if (JSON.stringify(ok.res) !== JSON.stringify(gold.theek.res)) fail(`jobs ${n}: rows / Shorts / progress purane se alag`);
      if (ok.most !== n) fail(`jobs ${n}: ek waqt mein ${ok.most} ffmpeg chale (chahiye ${n})`);

      // 2) nakami: nakaam shot ka poora silsila purane jaisa; baqi har shot theek daur jaisa (yaad mein kuch nahi badla)
      for (const scene of ['nakami1', 'nakami2']) {
        const bad = failed(scene, nm);
        const idx = bad.map(idxOf);
        const r = await record(fresh, (R, dir) => newFlow(R, dir), { delay: true, fail: FAILS[scene](nm) });
        if (r.res.error) fail(`jobs ${n} ${scene}: ruk gaya: ${r.res.error}`);
        const d1 = diffRuns(r.runs, gold[scene].runs, bad);
        if (d1.length) fail(`jobs ${n} ${scene}: nakaam shot ka silsila purane se alag — ${firstDiff(r.runs, gold[scene].runs, d1[0])}`);
        const others = Object.keys(gold.theek.runs).filter((o) => /^shot_/.test(o) && !bad.includes(o));
        const d2 = diffRuns(r.runs, gold.theek.runs, others);
        if (d2.length) fail(`jobs ${n} ${scene}: nakami ne doosre shot badal diye (${d2.join(', ')}) — ${firstDiff(r.runs, gold.theek.runs, d2[0])}`);
        // body ke baad ki yaad (jaanch ke do shots): ffmpeg chalte waqt kuch nahi badla — theek daur jaisi
        const d4 = diffRuns(r.runs, gold.theek.runs, PROBES);
        if (d4.length) fail(`jobs ${n} ${scene}: nakami ke baad render ki yaad badli (${d4.join(', ')}) — ${firstDiff(r.runs, gold.theek.runs, d4[0])}`);
        if (Object.keys(r.runs).some((o) => !/^(shot_\d+|probe_\d)\.mp4$/.test(o))) fail(`jobs ${n} ${scene}: body ke ilawa kuch chala`);
        const mine = (l) => idx.includes(shotOf(l));
        sameList(r.logs.filter((l) => body(l) && !mine(l)), goldBody.filter((l) => !mine(l)), `jobs ${n} ${scene}: doosre shots ki log lines`);
        sameList(r.logs.filter(mine).sort(), gold[scene].logs.filter(mine).sort(), `jobs ${n} ${scene}: nakaam shots ki log lines`);
        if (['rows', 'progress', 'probe'].some((k) => JSON.stringify(r.res[k]) !== JSON.stringify(gold.theek.res[k]))) fail(`jobs ${n} ${scene}: rows / progress badle`);
        // purane code se poora muqabla: nakami1 mein koi farq nahi; nakami2 mein sirf likha hua farq — agla shot wahi tasveer
        // (lambi tasveer ka qareebi framing, doosri khari tasveer) aur body ke baad ki khari tasveer ki yaad (probe_1)
        const vsOld = diffRuns(r.runs, gold[scene].runs).sort();
        const expect = scene === 'nakami1' ? [] : [nm.L4[1], nm.L6[0], 'probe_1.mp4'].sort();
        if (JSON.stringify(vsOld) !== JSON.stringify(expect)) fail(`jobs ${n} ${scene}: purane code se farq ${vsOld.join(', ') || 'koi nahi'} (chahiye ${expect.join(', ') || 'koi nahi'})`);
        if (n === 2 && scene === 'nakami2') told.push(`nakami2 mein purane code se farq sirf ${expect.join(', ')} (lambi tasveer ka qareebi framing, doosri khari tasveer, baad ki yaad: ab theek daur jaise)`);
      }

      // 3) koi shot bilkul na bane (gradient bhi nahi): wohi ghalti, us ke baad koi shot shuru nahi
      const stop = await record(fresh, (R, dir) => newFlow(R, dir), { delay: true, fail: FAILS.nakami3(nm) });
      if (stop.res.error !== gold.nakami3.res.error) fail(`jobs ${n} nakami3: ghalti "${stop.res.error}" (chahiye "${gold.nakami3.res.error}")`);
      const d3 = diffRuns(stop.runs, gold.nakami3.runs);
      if (d3.length) fail(`jobs ${n} nakami3: ruke hue render ke command purane se alag (${d3.join(', ')})`);
      // (naqsha pehle banta hai: baad ke shots ki log lines bhi chhap chuki hoti hain — sirf is rukne wale haal mein farq)
      sameList(stop.logs, [...goldShots, ...gold.nakami3.logs.filter((l) => /nahi bana/.test(l))], `jobs ${n} nakami3: log`);
    }

    // 4) selftest ka saboot (shotProof): har qisam ka ek shot ek ek kar ke dobara, sha1 milta hai; alag ho to KHABARDAR
    process.env.DX_SHOT_JOBS = '2';
    const bytes = (out, args) => crypto.createHash('sha1').update(args.slice(0, -1).join('\u0000')).digest(); // wohi command → wohi bytes
    const proofOf = async (write) =>
      record(fresh, async (R, dir) => {
        const assets = story();
        R.setPauses(assets);
        const { jobs } = await R.bodyShots(dir, assets, R.SIZES.wide, FONTS.bold);
        const p = await R.shotProof(dir, jobs);
        return { ...p, left: fs.readdirSync(dir).filter((f) => f.startsWith('proof_')) };
      }, { delay: true, write });
    // naam ka card (8) aur khaali (12) nahi: ffmpeg ka gradients har dafa random — un ka sha1 kabhi nahi milta
    const PICKS = '0 harkat, 1 harkat, 2 harkat, 3 hold, 4 harkat, 5 qareeb, 6 khari, 10 film, 11 clip, 13 naam';
    const pr = await proofOf(bytes);
    const line = pr.logs.find((l) => l.startsWith('render: shots ka saboot') || l.includes('KHABARDAR'));
    if (line !== `render: shots ka saboot — 10/10 bilkul wahi (ek ek kar ke dobara bane: ${PICKS})` || pr.res.bad.length || pr.res.left.length) fail(`saboot: ${line} | ${JSON.stringify(pr.res)}`);
    const proofRuns = Object.keys(pr.runs).filter((o) => o.startsWith('proof_'));
    for (const o of proofRuns) {
      const real = o.slice('proof_'.length);
      if (JSON.stringify(pr.runs[o].map((a) => a.slice(0, -1))) !== JSON.stringify(pr.runs[real].map((a) => a.slice(0, -1)))) fail(`saboot ka command asli se alag: ${o}`);
    }
    if (proofRuns.length !== 10 || pr.logs.filter(body).length !== goldShots.length) fail(`saboot: ${proofRuns.length} dobara bane shots, ${pr.logs.filter(body).length} shot lines (log line dobara nahi chhapni chahiye)`);
    const pb = await proofOf((out, args) => (out.startsWith('proof_') ? 'alag' : bytes(out, args)));
    const warn = pb.logs.find((l) => l.includes('shots ka saboot'));
    if (!warn || !warn.startsWith(`render: KHABARDAR — shots ka saboot: 10/10 shot akele bane to alag — ${PICKS}`)) fail(`saboot ka KHABARDAR: ${warn}`);

    // 5) poora renderVideo (nakli ffmpeg, laptop ki files): shots ki khulasa line; saboot sirf opts.proof par (selftest)
    const F = require('../worker/lib/ffmpeg');
    const thumb = require('../worker/lib/thumb');
    const whole = (opts) =>
      record(fresh, async (R, dir) => {
        const B = require('../worker/lib/brandfx');
        const keep = { need: F.need, fonts: F.fonts, font: thumb.displayFontFile, bism: B.bismillah };
        F.need = () => {};
        B.bismillah = async (d, o) => o.out; // Bismillah ka card (sharp yahan nahi)
        F.fonts = async () => ({ ...FONTS, dir: path.join(dir, 'fonts') });
        thumb.displayFontFile = async () => '';
        try {
          fs.writeFileSync(path.join(dir, 'have.mp3'), 'awaaz');
          fs.writeFileSync(path.join(dir, 'p.jpg'), 'tasveer');
          const lines = ['L1', 'L2', 'L3', 'L4'].map((id, i) => ({ id, section: 'body', audio_url: path.join(dir, 'have.mp3'), audio_dur: 3, shots: [{ kind: i === 2 ? 'video' : 'image', url: path.join(dir, i === 2 ? 'have.mp3' : 'p.jpg') }], text_roman: 'x', text_ur: 'x' }));
          const r = await R.renderVideo(path.join(dir, 'rv'), lines, { logoFile: '', music: false, captions: 'none', name: 'Check', introFile: 'in.mp4', outroFile: 'out.mp4' }, undefined, opts);
          return { shots: r.shots };
        } finally {
          Object.assign(F, { need: keep.need, fonts: keep.fonts });
          thumb.displayFontFile = keep.font;
          B.bismillah = keep.bism;
        }
      }, { write: bytes });
    for (const [opts, want] of [[undefined, 0], [{ proof: true }, 1]]) {
      const w = await whole(opts);
      const sum = w.logs.filter((l) => SUMMARY.test(l));
      const proofs = w.logs.filter((l) => l.includes('shots ka saboot'));
      if (w.res.error || w.res.shots !== 4 || sum.length !== 1 || !sum[0].startsWith('render: shots — 4 shots, 2 ek saath') || proofs.length !== want || (want && !/^render: shots ka saboot — 4\/4 bilkul wahi \(ek ek kar ke dobara bane: 0 harkat, 1 hold, 2 clip, 3 harkat\)$/.test(proofs[0]))) fail(`poora renderVideo (proof ${Boolean(opts)}): ${w.res.error || ''} ${sum.join(' | ')} | ${proofs.join(' | ')}`);
    }
  } finally {
    if (keepEnv === undefined) delete process.env.DX_SHOT_JOBS;
    else process.env.DX_SHOT_JOBS = keepEnv;
    if (orig) require.cache[RENDER] = orig;
    else delete require.cache[RENDER];
  }
  console.log(`shotPool: 20 body shots + 3 Shorts (${Object.keys(gold.theek.runs).length} ffmpeg files) DX_SHOT_JOBS=1 aur 2 par main ${gold.made.split(' ')[1]} ke record jaise — har command aur log line; nakami par nakaam shot ka silsila purana, baqi shots theek daur jaise; ${told.join('; ')}; ruka render wahi ghalti; saboot 10/10 aur KHABARDAR`);
}

module.exports = { GOLDEN, RENDER, DIMS, FONTS, BRAND, SHORTS, story, names, FAILS, failed, record, fresh, newFlow, probes, stamp, shotPool };
