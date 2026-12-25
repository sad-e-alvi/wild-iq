'use strict';
// Golden from the OLD code (main a7215f4): runs main's own render.js — and main's own body-shot loop text, cut out of
// main's renderVideo verbatim — with F.run / F.probe stubbed, over the fixture in tools/check-speed.js.
//   node tools/make-speed-golden.js . [out.json]   (repo folder; writes tools/check-speed-golden.json)
process.env.MOCK = '1';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const WT = path.resolve(process.argv[2]);
const OUT = process.argv[3] ? path.resolve(process.argv[3]) : path.join(WT, 'tools', 'check-speed-golden.json');
const MAIN = 'a7215f4';
const src = execFileSync('git', ['show', `${MAIN}:worker/lib/render.js`], { cwd: WT, encoding: 'utf8', maxBuffer: 1 << 26 });
const OLD = path.join(WT, 'worker', 'lib', `render.main-${MAIN}.js`);

// main's body loop, word for word: from "// 1) shots." up to (not including) "for (const r of rows) r.tl.gap"
const a = src.indexOf('  // 1) shots. rows:');
const b = src.indexOf('  for (const r of rows) r.tl.gap');
if (a < 0 || b < a) throw new Error('loop not found in main render.js');
const LOOP = src.slice(a, b);
const AsyncFunction = (async () => {}).constructor;
const oldLoop = new AsyncFunction('assets', 'lineDur', 'splitShots', 'makeShot', 'dir', 'size', 'fonts', 'onProgress', `${LOOP}\nreturn { rows, t };`);

const H = require(path.join(WT, 'tools', 'check-speed.js'));

async function oldFlow(R, dir, { shorts = false } = {}) {
  const assets = H.story();
  R.setPauses(assets);
  const progress = [];
  const { rows } = await oldLoop(assets, R.lineDur, R.splitShots, R.makeShot, dir, R.SIZES.wide, H.FONTS, async (...x) => progress.push(x.join(' ')));
  const res = { rows: rows.map((r) => ({ files: r.files, tl: r.tl })), progress, probe: await H.probes(R, dir) };
  if (shorts) {
    for (const [i, seg] of H.SHORTS.entries()) res[`short${i + 1}`] = await R.renderShort(dir, { assets, timeline: [], seg, brand: H.BRAND, logo: null, fonts: H.FONTS, index: i + 1, music: null });
  }
  return res;
}

/** One line per ffmpeg command, so a diff of the file reads like a diff of commands */
function format(gold) {
  const L = ['{'];
  const keys = Object.keys(gold);
  keys.forEach((k, ki) => {
    const v = gold[k];
    const end = ki < keys.length - 1 ? ',' : '';
    if (typeof v !== 'object' || !v.runs) return L.push(` ${JSON.stringify(k)}: ${JSON.stringify(v)}${end}`);
    L.push(` ${JSON.stringify(k)}: {`, '  "runs": {');
    const outs = Object.keys(v.runs);
    outs.forEach((o, oi) => {
      L.push(`   ${JSON.stringify(o)}: [`);
      v.runs[o].forEach((args, ai) => L.push(`    ${JSON.stringify(args)}${ai < v.runs[o].length - 1 ? ',' : ''}`));
      L.push(`   ]${oi < outs.length - 1 ? ',' : ''}`);
    });
    L.push('  },', '  "logs": [');
    v.logs.forEach((x, i) => L.push(`   ${JSON.stringify(x)}${i < v.logs.length - 1 ? ',' : ''}`));
    L.push('  ],', `  "order": ${JSON.stringify(v.order)},`, `  "res": ${JSON.stringify(v.res)}`, ` }${end}`);
  });
  L.push('}', '');
  return L.join('\r\n');
}

(async () => {
  fs.writeFileSync(OLD, src);
  try {
    const load = () => {
      delete require.cache[OLD];
      return require(OLD);
    };
    const gold = { made: `main ${MAIN} worker/lib/render.js (shots ek ke baad ek) + main ka body loop harf ba harf; ${new Date().toISOString().slice(0, 10)}` };
    // shot file of every line (lineDur needs the gaps of setPauses, as in the flow)
    const s0 = H.story();
    load().setPauses(s0);
    const nm = H.names(load(), s0);
    for (const [scene, opts] of [['theek', { shorts: true }], ['nakami1', {}], ['nakami2', {}], ['nakami3', {}]]) {
      const fail = H.FAILS[scene] ? H.FAILS[scene](nm) : () => false;
      const r = await H.record(load, (R, dir) => oldFlow(R, dir, opts), { fail });
      gold[scene] = { runs: r.runs, logs: r.logs, order: r.order, res: r.res };
      console.error(`${scene}: ${Object.keys(r.runs).length} outputs, ${r.order.length} ffmpeg commands, ${r.logs.length} log lines${r.res.error ? `, error: ${r.res.error}` : ''}`);
    }
    gold.names = nm;
    fs.writeFileSync(OUT, format(gold));
    console.error(`wrote ${OUT} (${fs.statSync(OUT).size} bytes)`);
  } finally {
    fs.rmSync(OLD, { force: true });
    delete require.cache[OLD];
  }
})().catch((e) => {
  console.error('FAILED', e.stack);
  process.exit(1);
});
