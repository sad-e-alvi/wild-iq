'use strict';
/**
 * check-brand.js — Hacky Tips ka naya intro, outro aur Short ka end card (worker/lib/hackyfx.js, 2026-12-21).
 * Bina sharp / ffmpeg: sirf SVG frames aur awaaz ka graph.
 *   brandFrames  har frame theek (NaN nahi, tags band, sahi size); har cheez apne waqt par (naam, tagline, logo,
 *                Subscribe → SUBSCRIBED, "Watch next" ke do khane); purane andaz ka koi nishan nahi (sitara, Bismillah,
 *                JazakAllah, sabz); naam settings se (do alag naam); awaaz: pop, ding, click apne waqt par, koi music file nahi.
 * Akela: node tools/check-brand.js
 */
const H = () => require('../worker/lib/hackyfx');
const PX = 'data:image/png;base64,AAAA';
const count = (s, re) => (s.match(re) || []).length;
const bare = (svg) => svg.replace(/data:[^"]+/g, '');
const texts = (svg) => [...bare(svg).matchAll(/>([^<>]+)</g)].map((m) => m[1].replace(/&amp;/g, '&'));
const fail = (m) => {
  throw new Error(`brand: ${m}`);
};

function svgOk(what, svg, w, h) {
  if (/NaN|undefined|Infinity/.test(bare(svg))) fail(`${what}: NaN/undefined`);
  if (count(svg, /<g[ >]/g) !== count(svg, /<\/g>/g) || count(svg, /<text[ >]/g) !== count(svg, /<\/text>/g) || !svg.startsWith('<svg') || !svg.endsWith('</svg>') || !svg.includes(`width="${w}" height="${h}"`)) fail(`${what}: tags band nahi ya size ghalat`);
  const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  if (new Set(ids).size !== ids.length) fail(`${what}: ek id do dafa`);
  for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) if (!ids.includes(m[1])) fail(`${what}: #${m[1]} ka def nahi`);
  if (/star8|bismillah|JazakAllah|#03130D|#020A07|Amiri/i.test(bare(svg))) fail(`${what}: purane channel ka andaz`);
}

function brandFrames() {
  const x = H();
  let n = 0;
  // intro: do naam, logo ke saath / baghair
  for (const name of ['Hacky Tips', 'Koi Aur Naam']) {
    for (const logo of [PX, null]) {
      const A = { name, tag: 'Small Tricks, Big Difference!', logo, dur: x.I.dur };
      for (let t = 0; t < x.I.dur; t += 1 / 15) {
        const svg = x.introFrame(t, A);
        svgOk(`intro t=${t.toFixed(2)}`, svg, 1920, 1080);
        const tx = texts(svg);
        if (t > 2.8 && t < 3.5 && (!tx.includes(name) || !tx.includes('Small Tricks,') || !tx.includes('Big Difference!'))) fail(`intro t=${t.toFixed(2)}: naam / tagline nahi`);
        if (t < 1.6 && tx.includes(name)) fail(`intro t=${t.toFixed(2)}: naam bohat jaldi`);
        if (t > 1.3 && logo && !svg.includes(`xlink:href="${PX}"`)) fail(`intro t=${t.toFixed(2)}: logo nahi`);
        if (t > 0.5 && t < 0.9 && !svg.includes('<polyline')) fail('intro: bulb ki lakeer nahi banti');
        n++;
      }
    }
  }
  if (x.tagParts('Small Tricks, Big Difference!').join('|') !== 'Small Tricks,|Big Difference!' || x.tagParts('One line only').join('|') !== 'One line only|') fail('tagline ke do hisse ghalat');
  // outro: Thanks, Subscribe → SUBSCRIBED, do "Watch next" khane (YouTube end screen)
  for (const logo of [PX, null]) {
    const A = { logo, teaseLines: ['Try one today and tell me in the comments!'], dur: x.O.dur };
    for (let t = 0; t < x.O.dur; t += 1 / 10) {
      const svg = x.outroFrame(t, A);
      svgOk(`outro t=${t.toFixed(1)}`, svg, 1920, 1080);
      const tx = texts(svg);
      if (t > 1.4 && !tx.includes('Thanks for watching!')) fail(`outro t=${t.toFixed(1)}: "Thanks for watching!" nahi`);
      if (t > 2.2 && t < x.O.sub && !tx.includes('SUBSCRIBE')) fail('outro: click se pehle SUBSCRIBE');
      if (t > x.O.sub + 0.2 && (!tx.includes('SUBSCRIBED') || tx.includes('SUBSCRIBE'))) fail('outro: click ke baad SUBSCRIBED');
      if (tx.includes('Watch next') || svg.includes('stroke-dasharray="18 12"')) fail(`outro t=${t.toFixed(1)}: "Watch next" ka khana nahi hona chahiye (malik)`);
      n++;
    }
  }
  // sab beech mein: Subscribe + bell frame ke beech ke gird
  const mid = (x.O.pill.cx - x.O.pill.w / 2 + x.O.bell.cx + x.O.bell.r) / 2;
  if (x.O.boxes.length || Math.abs(mid - 960) > 20 || x.O.cx !== 960) fail('outro beech mein nahi');
  // Short ka card: Shorts ke nishan neeche (~1500 px) — sab 1400 se upar
  if (x.SE.pill.cy + x.SE.pill.h / 2 > 1400 || x.SE.bell2.cy + x.SE.bell2.r > 1400) fail('Short ka card: button bohat neeche');
  for (let t = 0; t < x.SE.dur; t += 1 / 30) {
    svgOk(`short t=${t.toFixed(2)}`, x.shortEndFrame(t, { circle: PX, name: 'Hacky Tips', line: x.SHORT_END_LINES.solo, dur: x.SE.dur }), 1080, 1920);
    n++;
  }
  // awaaz: pop / ding / click apne waqt par; koi bahar ki file (music) nahi
  const ms = (s) => `adelay=${Math.round(s * 1000)},`;
  const checks = [
    ['intro', x.introSound(), [x.I.lit, x.I.pop]],
    ['outro', x.outroSound(), [x.O.sub, x.O.ring]],
    ['short', x.shortEndSound(), [x.SE.sub, x.SE.bell]],
  ];
  for (const [kind, snd, at] of checks) {
    const k = snd.inputs.length / 4;
    if (!Number.isInteger(k) || !snd.graph.includes(`amix=inputs=${k}:`) || /NaN|undefined|\+-/.test(snd.graph + snd.inputs.join(' '))) fail(`${kind}: awaaz ka graph ghalat`);
    if (snd.inputs.some((v, i) => snd.inputs[i - 1] === '-i' && !/^(aevalsrc|anoisesrc)=/.test(v))) fail(`${kind}: bahar ki awaaz ki file`);
    for (const s of at) if (!snd.graph.includes(ms(s))) fail(`${kind}: ${s}s par awaaz nahi`);
    if (!/afade=t=out/.test(snd.graph) || !/alimiter/.test(snd.graph)) fail(`${kind}: aakhir mein fade / limiter nahi`);
  }
  console.log(`brand: ${n} frames (intro do naam, logo ke saath / baghair; outro beech mein, "Watch next" nahi; Short card 1400 px se upar), naam settings se, purana andaz nahi, awaaz pop / ding / click apne waqt par`);
}

function all() {
  brandFrames();
}

module.exports = { all, brandFrames };
if (require.main === module) {
  try {
    all();
    console.log('CHECK-BRAND OK');
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
