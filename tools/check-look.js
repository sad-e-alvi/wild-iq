'use strict';
/**
 * tools/check.js ka hissa (package C, "naya look", 2026-12-18). Malik: "purany chanel ka koi andaz ni achi ab andaz
 * dena hy". Bina sharp / ffmpeg (laptop par mana hai): SVG frames, ffmpeg ke commands aur ASS ki ibaarat. Asli tasveer
 * aur awaaz GitHub ka brand / selftest banata hai (brand_preview_*.jpg).
 *   lookFrames     intro / Bismillah / outro / Short ka card: SVG theek, 8 konon wala sitara (do chokor), naam settings
 *                  se (kahin likha hua nahi), "JazakAllah Khair", Bismillah harf ba harf, channel ke rang, ghanti nahi
 *   lookCards      ayat (quran.arabic / urdu, "Surah Yusuf 12:4", Amiri Quran + Nastaliq), hadees (kitab, number,
 *                  darja), naam ka card (tasveer kabhi nahi), fetchAssets ka rasta, card ka shot aur us ki nakami
 *   lookCaptions   naam aur ehteram (ﷺ, (AS), (RA)) sunehre, ﷺ par \fn switch, ayat wali line par caption nahi
 *   lookSound      ambience on = halki shor ki patti (awaaz se AMB.under dB neeche), off = kuch nahi, music default band
 *   lookFlow       poora renderVideo (nakli ffmpeg): tarteeb cold + intro + Bismillah + main + outro, garm rang,
 *                  ayat ki line, ambience Bismillah tak
 *   shortEndCard   Short ka end card (purane check.js wala, naye look ke saath)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const B = () => require('../worker/lib/brandfx');
const R = () => require('../worker/lib/render');
const C = () => require('../worker/lib/captions');
const F = () => require('../worker/lib/ffmpeg');
const PX = 'data:image/png;base64,AAAA';
const count = (s, re) => (s.match(re) || []).length;
const bare = (svg) => svg.replace(/data:[^"]+/g, '');
const texts = (svg) => [...bare(svg).matchAll(/>([^<>]+)</g)].map((m) => m[1]);
/** SVG ke <text>: { y, size, str } (x / y / font-size attribute se) */
const textEls = (svg) => [...bare(svg).matchAll(/<text [^>]*?y="(-?[\d.]+)"[^>]*?font-size="([\d.]+)"[^>]*>([^<]*)</g)].map((m) => ({ y: Number(m[1]), size: Number(m[2]), str: m[3] }));
/** Sitaron (class "star8") ke sab nuqton mein sab se neecha y */
const starBottom = (svg) => Math.max(...[...svg.matchAll(/<g class="star8"[^>]*>(.*?)<\/g>/g)].flatMap((g) => [...g[1].matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[2]))));

/** Har frame ka SVG: NaN nahi, tags band, sahi size */
function svgOk(what, svg, w, h) {
  if (/NaN|undefined|Infinity/.test(bare(svg))) throw new Error(`look: ${what}: NaN/undefined`);
  if (count(svg, /<g[ >]/g) !== count(svg, /<\/g>/g) || count(svg, /<text[ >]/g) !== count(svg, /<\/text>/g) || !svg.startsWith('<svg') || !svg.endsWith('</svg>') || !svg.includes(`width="${w}" height="${h}"`)) throw new Error(`look: ${what}: tags band nahi ya size ghalat`);
}

/** Sitara: class "star8" ke andar do path, har ek chokor (4 kone, barabar bazu, 90°), doosra pehle se 45° ghooma hua */
function starOk(what, svg) {
  const g = /<g class="star8"[^>]*>(.*?)<\/g>/.exec(svg);
  if (!g) throw new Error(`look: ${what}: 8 konon wala sitara nahi`);
  const sq = [...g[1].matchAll(/<path d="M([^"]+) Z"/g)].map((m) => m[1].split(' L').map((p) => p.split(',').map(Number)));
  if (sq.length !== 2 || sq.some((p) => p.length !== 4)) throw new Error(`look: ${what}: sitare mein do chokor nahi`);
  const ang = [];
  for (const p of sq) {
    const side = p.map((a, i) => Math.hypot(p[(i + 1) % 4][0] - a[0], p[(i + 1) % 4][1] - a[1]));
    const diag = Math.hypot(p[2][0] - p[0][0], p[2][1] - p[0][1]);
    if (Math.max(...side) - Math.min(...side) > 0.6 || Math.abs(diag - side[0] * Math.SQRT2) > 0.8) throw new Error(`look: ${what}: sitare ka hissa chokor nahi (${side.map((x) => x.toFixed(1)).join(', ')})`);
    const cx = p.reduce((n, a) => n + a[0], 0) / 4;
    const cy = p.reduce((n, a) => n + a[1], 0) / 4;
    ang.push((Math.atan2(p[0][1] - cy, p[0][0] - cx) * 180) / Math.PI);
  }
  const d = (((ang[1] - ang[0]) % 90) + 90) % 90;
  if (Math.abs(d - 45) > 0.6) throw new Error(`look: ${what}: doosra chokor 45° ghooma hua nahi (${d.toFixed(1)}°)`);
}

const BISM_CODES = '0628 0650 0633 0652 0645 0650 0020 0671 0644 0644 064e 0651 0647 0650 0020 0671 0644 0631 064e 0651 062d 0652 0645 064e 0670 0646 0650 0020 0671 0644 0631 064e 0651 062d 0650 064a 0645 0650';
const codes = (s) => [...s].map((c) => c.codePointAt(0).toString(16).padStart(4, '0')).join(' ');

async function lookFrames() {
  const b = B();
  const fail = (m) => {
    throw new Error(`look frames: ${m}`);
  };
  // rang (Hacky Tips logo): kaala, peela, safed
  if (b.LOOK.green !== '#0B0B0C' || b.LOOK.gold !== '#FFC814' || b.LOOK.cream !== '#FFFFFF' || b.assColor('#E2C25A') !== '&H5AC2E2&') fail(`rang ghalat: ${JSON.stringify(b.LOOK)}`);
  // naam kabhi likha hua nahi: brandfx / render / run.js mein channel ka naam nahi (settings.channel.name se)
  const run = fs.readFileSync(path.join(__dirname, '..', 'worker/run.js'), 'utf8');
  const part = (a, z) => run.slice(run.indexOf(a), run.indexOf(z));
  for (const [f, src] of [...['worker/lib/brandfx.js', 'worker/lib/render.js', 'worker/steps/render.js'].map((x) => [x, fs.readFileSync(path.join(__dirname, '..', x), 'utf8')]), ['run.js brand()', part('async function brand()', 'async function reshoot(')], ['run.js selftest()', part('async function selftest()', 'async function work()')]]) {
    if (src.length < 200 || /Hacky[- ]?Tips|Sad(a|aa)?[- ]?e[- ]?Alvi/i.test(src.replace(/^\s*(\*|\/\/).*$/gm, ''))) fail(`${f} mein channel ka naam likha hua hai (settings.channel.name se parhna tha)`);
  }
  let n = 0;
  // intro: naam (do alag naam — jo settings mein ho wohi), logo ke saath / baghair
  for (const name of ['Hacky Tips', 'Koi Aur Naam']) {
    for (const logo of [PX, null]) {
      const A = { name, tag: 'Small Tricks, Big Difference!', logo, dur: 5 };
      for (let t = 0; t < 5; t += 1 / 15) {
        const svg = b.introFrame(t, A);
        svgOk(`intro t=${t.toFixed(2)}`, svg, 1920, 1080);
        const tx = texts(svg);
        if (t > 3.0 && (!tx.includes(name) || !tx.includes(A.tag))) fail(`intro t=${t.toFixed(2)}: naam / tagline nahi`);
        if (t > 2.4 && logo && !svg.includes(`xlink:href="${PX}"`)) fail('intro: logo nahi');
        if (/SACH|RAAZ|AFSANA|#ff0000|#e50914|red/i.test(tx.join(' ') + svg.replace(/data:[^"]+/g, ''))) fail('intro mein purana andaz (SACH / RAAZ / laal)');
        n++;
      }
      const mid = b.introFrame(2.5, A);
      starOk('intro', mid);
      if (!mid.includes(b.LOOK.green) || !mid.includes(b.LOOK.gold) || !mid.includes('id="lat"')) fail('intro: sabz / sunehra / jaali nahi');
      // sitara khud ko kheenchta hai: shuru mein dash poora chhupa, baad mein poora dikhta
      const off = (svg) => Number((/class="star8"[^>]*><path [^>]*stroke-dashoffset="([\d.]+)"/.exec(svg) || [])[1] ?? 0);
      if (!(off(b.introFrame(0.3, A)) > 100) || /class="star8"[^>]*><path [^>]*stroke-dashoffset/.test(b.introFrame(2.5, A))) fail('intro: sitara khud ko kheenchta nahi');
    }
  }
  // "noor" wala manzar (2026-12-19): pas-e-manzar ki tasveer (art) aur haala (rays) ke saath bhi har frame theek;
  // tasveer na bane (sharp / filter nakam) to wohi frame saade gradient par
  const ART = 'data:image/jpeg;base64,BBBB';
  const RAYS = 'data:image/png;base64,CCCC';
  for (const [what, w, h, frame] of [
    ['intro', 1920, 1080, (t, x) => b.introFrame(t, { name: 'Hacky Tips', tag: 'Small Tricks, Big Difference!', logo: PX, dur: 5, ...x })],
    ['outro', 1920, 1080, (t, x) => b.outroFrame(t, { logo: PX, teaseLines: ['Subscribe for more easy hacks'], dur: 10, ...x })],
    ['short', 1080, 1920, (t, x) => b.shortEndFrame(t, b.shortEndLook({ circle: PX, name: 'Hacky Tips', line: b.SHORT_END_LINES.video, ...x }))],
  ]) {
    for (const t of [0.05, 0.6, 1.2, 1.9]) {
      const full = frame(t, { art: ART, rays: RAYS });
      svgOk(`${what} (noor) t=${t}`, full, w, h);
      if (/red/i.test(bare(full))) fail(`${what} (noor): laal rang`);
      n++;
    }
    const full = frame(1.9, { art: ART, rays: RAYS });
    const plain = frame(1.9, {});
    if (!full.includes(`xlink:href="${ART}"`) || !full.includes(`xlink:href="${RAYS}"`)) fail(`${what}: pas-e-manzar ki tasveer / haala frame mein nahi`);
    if (plain.includes(ART) || plain.includes(RAYS) || !plain.includes('fill="url(#bg)"')) fail(`${what}: tasveer na ho to saada gradient hona chahiye`);
  }
  // outro: logo, JazakAllah Khair, Subscribe → SUBSCRIBED, bell ka nishan; "agli video" ka khana nahi
  for (const logo of [PX, null]) {
    const A = { logo, teaseLines: ['Subscribe for more easy hacks'], dur: 10 };
    for (let t = 0; t < 10; t += 1 / 10) {
      const svg = b.outroFrame(t, A);
      svgOk(`outro t=${t.toFixed(1)}`, svg, 1920, 1080);
      const tx = texts(svg);
      if (t > 1.7 && !tx.includes(b.THANKS)) fail(`outro t=${t.toFixed(1)}: "JazakAllah Khair" nahi`);
      if (t > 2.2 && t < b.O.sub && !tx.includes('SUBSCRIBE')) fail('outro: click se pehle SUBSCRIBE');
      if (t > b.O.sub + 0.1 && !tx.includes('SUBSCRIBED')) fail('outro: click ke baad SUBSCRIBED');
      if (/agli video|next video|NEXT/i.test(tx.join(' '))) fail('outro mein agli video ka khana');
      n++;
    }
  }
  if (b.THANKS !== 'Thanks for watching!') fail('shukriya ki line');
  starOk('outro', b.outroFrame(3, { logo: PX, teaseLines: [], dur: 10 }));
  // sitara "JazakAllah Khair" tak nahi pohanchta (selftest 2026-12-18: 245 px ka sitara sarkhi ke peeche se guzarta tha)
  for (let t = 1.7; t < 9; t += 0.37) {
    const svg = b.outroFrame(t, { logo: PX, teaseLines: ['Subscribe for more easy hacks', 'doosri line'], dur: 10 });
    const els = textEls(svg);
    const thanks = els.filter((e) => e.str === b.THANKS);
    const capTop = Math.min(...thanks.map((e) => e.y - 0.75 * e.size));
    const teaseLow = Math.max(...els.filter((e) => /Subscribe for more|doosri line/.test(e.str)).map((e) => e.y + 0.3 * e.size));
    if (!thanks.length || !(starBottom(svg) + 16 <= capTop)) fail(`outro t=${t.toFixed(2)}: sitara (neeche ${starBottom(svg).toFixed(0)}) "JazakAllah Khair" (oopar ${capTop.toFixed(0)}) ke qareeb / peeche`);
    if (!(teaseLow + 16 <= b.O.pill.cy - b.O.pill.h / 2)) fail(`outro: end line (${teaseLow.toFixed(0)}) Subscribe button ke upar chadhi`);
  }
  // awaaz: ghanti ki awaaz nahi (aecho / lambi sur), sirf hawa + whoosh + chhote click; intro mein music nahi
  for (const [kind, snd] of [['intro', b.introSound(5)], ['outro', b.outroSound(10)], ['short', b.shortEndSound()]]) {
    const k = snd.inputs.length / 4;
    if (!Number.isInteger(k) || !snd.graph.includes(`amix=inputs=${k}:`) || /NaN|undefined|\+-/.test(snd.graph + snd.inputs.join(' '))) fail(`${kind}: awaaz ka graph ghalat`);
    if (/aecho/.test(snd.graph)) fail(`${kind}: ghanti / goonj ki awaaz (bell ki awaaz nahi honi chahiye)`);
    const tones = snd.inputs.filter((x) => String(x).startsWith('aevalsrc=')).map((x) => Number(/:d=([\d.]+)/.exec(x)[1]));
    if (tones.some((d) => d > 0.2)) fail(`${kind}: lambi sur (music jaisi) — sirf chhote click chahiye`);
    if (!snd.inputs.some((x) => String(x).startsWith('anoisesrc='))) fail(`${kind}: hawa nahi`);
  }
  // intro mein koi sur nahi (sirf hawa); outro / Short mein sur sirf do chhote click (Subscribe, bell)
  const tonesOf = (snd) => snd.inputs.filter((x) => String(x).startsWith('aevalsrc=')).length;
  if (tonesOf(b.introSound(5)) !== 0 || tonesOf(b.outroSound(10)) !== 2 || tonesOf(b.shortEndSound()) !== 2) fail('awaaz: intro mein sur ya outro / Short mein do se zyada click');
  console.log(`look frames: ${n} frames (intro do naam, logo ke saath / baghair; outro; Short) — kaala / peela / safed, sitara 2 chokor 45°, naam settings se, "Thanks for watching!", ghanti ki awaaz nahi`);
}

/* ------------------------------------------------------------------ cards */

const QURAN = { ref: '12:4', surah_no: 12, ayah_from: 4, ayah_to: 4, surah_name: 'Yusuf', arabic: '\u0625\u0650\u0630\u0652 \u0642\u064E\u0627\u0644\u064E \u064A\u064F\u0648\u0633\u064F\u0641\u064F', urdu: '\u062C\u0628 \u06CC\u0648\u0633\u0641 \u0646\u06D2 \u06A9\u06C1\u0627', translator: 'Fateh Muhammad Jalandhari', source: 'test' };
const HADITH = { book: 'bukhari', book_name: 'Sahih Bukhari', number: 1, grade: 'Sahih', grader: 'Imam Bukhari', text_en: 'x', url: 'https://sunnah.com/bukhari:1' };

async function quiet(fn) {
  const keep = console.log;
  const logs = [];
  console.log = (...a) => logs.push(a.join(' ').replace(/^\[\d\d:\d\d:\d\d\] /, ''));
  try {
    return { res: await fn(), logs };
  } finally {
    console.log = keep;
  }
}

async function lookCards() {
  const b = B();
  const r = R();
  const fail = (m) => {
    throw new Error(`look cards: ${m}`);
  };
  const W = { w: 1920, h: 1080 };
  const T = { w: 1080, h: 1920 };
  // ayat: data line.quran se; Arabic Amiri Quran, Urdu Nastaliq (Pango), hawala chhota sunehra
  for (const size of [W, T]) {
    const a = b.ayahSpec(QURAN, size);
    svgOk(`ayat ${size.w}`, a.svg, size.w, size.h);
    const [ar, ur] = a.texts;
    if (!texts(a.svg).includes('Surah Yusuf 12:4') || a.ref !== 'Surah Yusuf 12:4' || ar.text !== QURAN.arabic || ar.font !== 'Amiri Quran' || ur.text !== QURAN.urdu || ur.font !== 'Noto Nastaliq Urdu' || !texts(a.svg).some((x) => x.includes('Jalandhari'))) fail(`ayat ka card ghalat: ${JSON.stringify({ ref: a.ref, t: a.texts.map((x) => [x.role, x.font, x.text]) })}`);
    if (ur.box.y < ar.box.y + ar.box.h || a.texts.some((t) => t.box.x < a.box.x || t.box.x + t.box.w > a.box.x + a.box.w || t.box.y < a.box.y || t.box.y + t.box.h > a.box.y + a.box.h)) fail('ayat: Urdu Arabic ke neeche nahi / panel se bahar');
    if (/<text[^>]*>[^<]*[\u0600-\u06FF]/.test(a.svg)) fail('ayat: Arabic / Urdu SVG mein (Pango se likhna tha)');
    // lambi ayat: likhai chhoti (k), phir bhi panel ke andar
    const long = b.ayahSpec({ ...QURAN, arabic: Array(12).fill(QURAN.arabic).join(' '), urdu: Array(12).fill(QURAN.urdu).join(' ') }, size);
    if (!(long.k < 1) || long.texts.some((t) => t.box.y + t.box.h > long.box.y + long.box.h) || !(long.texts[0].px < ar.px)) fail(`lambi ayat chhoti nahi hui: k ${long.k}`);
  }
  if (b.ayahRef({ ref: '12:4-5', surah_name: 'Yusuf' }) !== 'Surah Yusuf 12:4–5' || b.ayahRef({ surah_no: 2, ayah_from: 255, surah_name: 'Al-Baqarah' }) !== 'Surah Al-Baqarah 2:255') fail('ayat ka hawala ghalat');
  // Pango ki likhai: markup ke khaas harf escape
  // hadees: kitab, number, darja (aur darja dene wala), parchment
  for (const size of [W, T]) {
    const h = b.hadithSpec(HADITH, size);
    svgOk(`hadees ${size.w}`, h.svg, size.w, size.h);
    const tx = texts(h.svg);
    if (!tx.includes('Sahih Bukhari') || !tx.includes('Hadees No. 1') || !tx.includes('Darja: Sahih') || !tx.includes('(Imam Bukhari)') || !h.svg.includes('class="parchment"')) fail(`hadees ka card ghalat: ${tx.join(' | ')}`);
    const band = C().fxEvents.freeBand(size.h, size.h > size.w);
    if (h.box.y < band.top || h.box.y + h.box.h > band.bottom) fail('hadees ka panel captions / hook title par');
  }
  if (!texts(b.hadithSpec({ book: 'muslim', number: 2114, grade: 'Sahih' }).svg).includes('Sahih Muslim')) fail('kitab ka naam (muslim → Sahih Muslim) nahi');
  // har likhai kinari (andar wali lakeer) se kam az kam 20 px door (selftest 2026-12-18: "(Imam Bukhari)" neeche ki lakeer par)
  for (const size of [W, T]) {
    for (const hd of [HADITH, { ...HADITH, grader: '' }, { book: 'muslim', number: 2114, grade: '' }, { book: 'tirmidhi', number: '', grade: 'Hasan', grader: 'Imam Tirmidhi' }]) {
      const h = b.hadithSpec(hd, size);
      const inn = h.inner;
      const els = textEls(h.svg).filter((e) => e.y > h.panel.y);
      const bad = els.filter((e) => e.y + 0.3 * e.size + 20 > inn.y + inn.h || e.y - 0.8 * e.size - 20 < inn.y);
      if (!els.length || bad.length || h.panel.h + 14 !== h.box.h) fail(`hadees (${size.w}): likhai kinari ke qareeb: ${bad.map((e) => `${e.str}@${e.y}`).join(', ')} — andar ki lakeer ${inn.y}..${inn.y + inn.h}`);
    }
  }
  // naam ka card: naam sunehra, tasveer kabhi nahi, ﷺ Amiri mein
  const nm = b.nameSpec({ name: 'Rasool Allah \uFDFA', sub: 'Makkah · 570' }, W);
  svgOk('naam', nm.svg, 1920, 1080);
  if (/<image/.test(nm.svg) || !nm.svg.includes(`<tspan font-family="${b.ARABIC}">\uFDFA</tspan>`) || !texts(nm.svg).includes('Makkah · 570')) fail('naam ka card: tasveer / ﷺ ka font / chhoti line');

  // fetchAssets: ayah / hadith / card ke shots — koi download nahi, naam ke card par tasveer kabhi nahi
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-look-'));
  try {
    const lines = [
      { id: 'L1', quran: QURAN, shots: [{ kind: 'ayah', url: 'ayah:12:4' }] },
      { id: 'L2', hadith: HADITH, shots: [{ url: 'hadith:bukhari:1' }] },
      { id: 'L3', visual: { name: 'Hazrat Yaqub (AS)' }, shots: [{ kind: 'card', url: 'card:Hazrat%20Yaqub%20(AS)', photo: 'https://example.com/face.jpg' }] },
      { id: 'L4', quran: { ...QURAN, arabic: '' }, shots: [{ kind: 'ayah', url: 'ayah:12:4' }] },
    ];
    const fa = await quiet(() => r.fetchAssets(tmp, lines));
    const s = fa.res.map((a) => a.srcs[0]);
    if (s[0].kind !== 'ayah' || s[0].quran !== QURAN || s[1].kind !== 'hadith' || s[1].hadith !== HADITH || s[2].kind !== 'card' || s[2].name !== 'Hazrat Yaqub (AS)' || 'file' in s[2] || s[3].kind !== 'none' || !fa.logs.some((x) => /L4 — KHABARDAR: ayat ka card nahi/.test(x)) || fs.readdirSync(tmp).length) fail(`fetchAssets ke card ghalat: ${JSON.stringify(s)} | ${fa.logs.join(' | ')}`);
    if (!r.cardBox([s[1]], W) || !r.cardBox([s[2]], T) || r.cardBox([{ kind: 'image', file: 'a.jpg' }], W) !== null) fail('cardBox');

    // card ka shot: PNG par halka push-in, vignette nahi; card na bane → khaali sabz shot; ffmpeg na chale → saada → sabz
    const f = F();
    const keep = { run: f.run, card: b.cardPng };
    const runs = [];
    let failOn = () => false;
    try {
      b.cardPng = async (spec, file) => (fs.writeFileSync(file, 'png'), { file, pango: ['arabic'], fallback: [] });
      f.run = async (args) => {
        runs.push(args);
        if (failOn(args)) throw new Error('nakli ghalti');
        return '';
      };
      const plan = (src, out, index = 3) => quiet(() => r.planShot({ dir: tmp, src, dur: 4, out, size: W, index }));
      const p = await plan(s[0], 'a.mp4');
      const vf = p.res.ready.args[p.res.ready.args.indexOf('-vf') + 1];
      if (p.res.way !== 'look' || !/^look_card_[0-9a-f]{12}\.png$/.test(p.res.png) || p.res.ready.args[1] !== p.res.png || !vf.includes('zoompan=') || vf.includes('vignette') || !p.logs.some((x) => x === `shot 3: ayat ka card "Surah Yusuf 12:4" (${p.res.png})`) || !p.logs.some((x) => /render: ayat ka card Surah Yusuf 12:4 — Arabic \+ Urdu Pango se/.test(x))) fail(`ayat ke card ka shot ghalat: ${p.res.way} ${vf} | ${p.logs.join(' | ')}`);
      const p2 = await plan(s[2], 'c.mp4');
      if (p2.res.way !== 'look' || !p2.logs.some((x) => x.startsWith('shot 3: naam ka card "Hazrat Yaqub (AS)"'))) fail('naam ke card ka shot');
      // dono nakam: pehle saada (bina harkat), phir khaali sabz shot; job.lost (ayat ki line par caption wapas)
      failOn = (args) => args.includes(p.res.png);
      runs.length = 0;
      const lost = await quiet(() => r.runShot(p.res));
      const tried = runs.map((a) => (a.includes('-loop') ? 'saada' : a.includes(p.res.png) ? 'harkat' : a.join(' ').includes(`gradients=s=1920x1080:${r.GRADIENT}`) ? 'sabz' : '?'));
      if (tried.join(',') !== 'harkat,saada,sabz' || !p.res.lost || r.ayahShown([p.res])) fail(`card ke shot ki nakami ka silsila ghalat: ${tried.join(',')} | ${lost.logs.join(' | ')}`);
      // card ki PNG hi na bane: khaali sabz shot + KHABARDAR
      b.cardPng = async () => {
        throw new Error('nakli: sharp nahi');
      };
      const p3 = await plan({ kind: 'hadith', hadith: { ...HADITH, number: 99 } }, 'h.mp4');
      if (p3.res.way !== 'shot' || p3.res.src.kind !== 'none' || !p3.logs.some((x) => /KHABARDAR — hadees ka card nahi bana \(nakli: sharp nahi\)/.test(x))) fail('card ki PNG na bani to khaali sabz shot nahi');
      // garm rang: asli tasveer / clip / AI tasveer par (shotSrc.warm), khaali shot par nahi; gradient sabz
      failOn = () => false;
      const warm = r.shotSrc({ kind: 'image', url: 'x.jpg', ai: true }, 'x.jpg');
      const img = await plan(warm, 'i.mp4', 5);
      const ivf = img.res.ready.vf;
      const plainImg = await plan({ kind: 'image', file: 'x.jpg', start: 0 }, 'j.mp4', 6);
      if (!warm.warm || !r.shotSrc({ kind: 'video', url: 'v.mp4' }, 'v.mp4').warm || !ivf.includes(`${r.WARM},vignette`) || plainImg.res.ready.vf.includes('colorbalance') || r.WARM.split(':').some((kv) => Math.abs(Number(kv.split('=').pop())) > 0.05)) fail(`garm rang ghalat: ${ivf}`);
    } finally {
      f.run = keep.run;
      b.cardPng = keep.card;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log('look cards: ayat (Arabic + Urdu Pango se, "Surah Yusuf 12:4", lambi ayat chhoti), hadees (kitab, number, darja), naam ka card (tasveer kabhi nahi), fetchAssets, card ka shot + nakami, garm rang');
}

/* ------------------------------------------------------------------ captions */

function lookCaptions() {
  const c = C();
  const b = B();
  const fail = (m) => {
    throw new Error(`look captions: ${m}`);
  };
  if (c.CAP_GOLD !== b.assColor(b.LOOK.light) || c.GOLD !== c.CAP_GOLD) fail(`captions ka sunehra channel ka nahi: ${c.CAP_GOLD} / ${c.GOLD}`);
  const flags = (t) => c.goldFlags(t.split(' ')).map((x) => (x ? 1 : 0)).join('');
  const cases = [
    ['Hazrat Yusuf (AS) ne kaha', '11100'], // line ke shuru mein bhi naam + (AS)
    ['Phir Rasool Allah \uFDFA ne farmaya', '011100'],
    ['Hazrat Umar (RA), aur Bilal (RA) aaye', '111011' + '0'],
    ['Aap sallallahu alaihi wasallam ne farmaya', '0111' + '00'],
    ['Woh Makkah gaye', '010'], // aam naam: pehle jaisa
    ['The Old Man And The Sea Story', '0000000'], // Title Case rok: pehle jaisi
    ['The Old Man And The Sea Story Rasool Allah \uFDFA', '0000000' + '111'], // rok ke bawajood ehteram sunehra
    // hawala hamesha sunehra (2026-12-19, malik: "ref ko high light krna"): Surah + naam + number, kitab + number
    ['Surah Aal-i-Imran 3:134 mein', '1110'],
    ['Sunan Abu Dawood 4782 mein aata hai', '1111000'],
    ['Sahih Bukhari ki hadees number 6114 mein', '1111110'],
    ['Sahih Bukhari ki is baat se', '110000'],
    ['Har muslim ko 2 minute', '00000'],
  ];
  for (const [t, want] of cases) if (flags(t) !== want) fail(`"${t}": ${flags(t)} (chahiye ${want})`);
  const tl = [
    { id: 'L1', start: 0, end: 4, text_roman: 'Hazrat Yusuf (AS) ne khwab dekha', text_ur: '\u06CC\u0648\u0633\u0641 \u0639\u0644\u06CC\u06C1 \u0627\u0644\u0633\u0644\u0627\u0645 \u0646\u06D2' },
    { id: 'L2', start: 4, end: 8, text_roman: 'Rasool Allah \uFDFA ne farmaya', text_ur: '\u0631\u0633\u0648\u0644 \u0627\u0644\u0644\u06C1 \uFDFA \u0646\u06D2' },
    { id: 'L3', start: 8, end: 12, text_roman: 'Jab Yusuf ne apne walid se kaha', text_ur: '\u062C\u0628 \u06CC\u0648\u0633\u0641', ayah: true, pop: { num: '11', unit: 'SITARE', share: 0.2 } },
  ];
  const ev = (ass) => ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  const ro = ev(c.buildAss(tl, { lang: 'roman', capLong: { family: 'Montserrat', weight: 700 }, honor: 'Amiri', fxAnton: true }));
  const l2 = ro.filter((l) => l.includes(',Cap,') && l.includes('farmaya'));
  const big = Math.round(84 * c.HONOR.scale);
  if (l2.length !== 2 || l2.some((l) => !l.includes(`{\\fnAmiri\\fs${big}}\uFDFA{\\fnMontserrat\\fs84}`)) || !l2[1].includes(`{\\1c${c.CAP_GOLD}}Rasool Allah {\\fnAmiri\\fs${big}}\uFDFA`)) fail(`ﷺ ka font switch / sunehra nahi: ${l2.join(' || ')}`);
  if (!ro.some((l) => l.includes(`{\\1c${c.CAP_GOLD}}Hazrat Yusuf (AS) {\\1c&HFFFFFF&}ne`))) fail(`"Hazrat Yusuf (AS)" poora sunehra nahi: ${ro.join(' || ')}`);
  if (ro.some((l) => /walid|SITARE|\b11\b/.test(l)) || ro.length !== 4) fail('ayat wali line par caption / bara number aaya');
  // honor na ho to bhi "Amiri"; Urdu mein bhi switch aur ehteram sunehra
  const fsOld = Math.round(84 * c.MONT.pitch); // Montserrat na ho: purane font ka size
  if (!c.buildAss([tl[1]], { lang: 'roman' }).includes(`{\\fnAmiri\\fs${Math.round(fsOld * c.HONOR.scale)}}\uFDFA{\\fnNoto Sans\\fs${fsOld}}`)) fail('honor ke baghair \\fnAmiri nahi');
  const ur = ev(c.buildAss(tl, { lang: 'urdu', fontUrdu: 'Noto Nastaliq Urdu' }));
  if (ur.length !== 2 || !ur[0].includes(`{\\1c${c.CAP_GOLD}}\u0639\u0644\u06CC\u06C1 \u0627\u0644\u0633\u0644\u0627\u0645{\\1c&HFFFFFF&}`) || !ur[1].includes('{\\fnAmiri}\uFDFA{\\fnNoto Nastaliq Urdu}')) fail(`Urdu ehteram: ${ur.join(' || ')}`);
  // ﷺ ki chaurai (Amiri ka chaura nishan): aam harf se zyada
  // ﷺ ka size Amiri ke naap se (libass: size = winAscent + winDescent): nishan ki unchai bare huroof ki 1.0–1.4 guna, chaurai usi size par
  const A = c.AMIRI;
  const tallK = (((A.top - A.bottom) / A.win) * c.HONOR.scale) / c.MONT.cap;
  if (!(tallK >= 1 && tallK <= 1.4) || c.HONOR_W !== Math.round((A.adv / A.win) * 1000 * c.HONOR.scale) || Math.abs(c.capWidth('\uFDFA', 100) - c.HONOR_W / 10) > 1e-9) fail(`ﷺ ka size / chaurai: unchai ${tallK.toFixed(2)} × bare huroof, HONOR_W ${c.HONOR_W}`);
  // SRT par asar nahi (YouTube ki file saada)
  if (/\\fn|\{/.test(c.buildSrt(tl, 'roman'))) fail('SRT mein ASS ke tag');
  console.log('look captions: naam + ﷺ / (AS) / (RA) / Roman jumle sunehre (line ke shuru mein bhi, Title Case rok ke bawajood), ﷺ par \\fnAmiri dono tahon mein (Urdu bhi), ayat wali line par caption aur bara number nahi');
}

/* ------------------------------------------------------------------ awaaz */

async function lookSound() {
  const b = B();
  const r = R();
  const f = F();
  const fail = (m) => {
    throw new Error(`look sound: ${m}`);
  };
  // music default band, ambience settings se (steps/render.js brandOf)
  const { brandOf } = require('../worker/steps/render');
  const S = require('../worker/lib/state');
  const def = S.deepMerge(S.DEFAULT_SETTINGS, {});
  const v = { seo: {} };
  const bo = brandOf(def, v, { mood: 'calm' });
  if (bo.music !== false || bo.ambience !== true || bo.name !== def.channel.name || brandOf(S.deepMerge(def, { video: { music: true, ambience: false } }), v, {}).music !== true || brandOf(S.deepMerge(def, { video: { ambience: false } }), v, {}).ambience !== false) fail(`brand ki music / ambience ghalat: ${JSON.stringify(bo)}`);
  if (b.ambienceKind('epic') !== 'desert' || b.ambienceKind('serious') !== 'rain' || b.ambienceKind('calm') !== 'wind' || b.ambienceKind(undefined) !== 'wind') fail('ambience ki qisam');
  for (const k of Object.keys(b.AMB_KINDS)) if (!b.ambienceSource(k, 10).src.startsWith('anoisesrc=d=10:')) fail(`${k}: anoisesrc nahi`);
  const g = b.ambienceGain({ voiceDb: -20, ambDb: -20 });
  if (Math.abs(g.gain - 10 ** (-b.AMB.under / 20)) > 1e-6 || !g.measured || b.ambienceGain({}).gain !== b.AMB.plain || b.ambienceGain({ voiceDb: -10, ambDb: -60 }).gain !== b.AMB.max || !(b.AMB.under >= 24)) fail(`ambience ki satah ghalat: ${JSON.stringify(g)}`);

  const keep = { run: f.run, log: console.log };
  const runs = [];
  let bad = () => false;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-amb-'));
  try {
    f.run = async (args) => {
      runs.push(args);
      if (bad(args)) throw new Error('nakli ghalti');
      return args.join(' ').includes('volumedetect') ? 'mean_volume: -20.0 dB' : '';
    };
    const mix = async (o) => {
      runs.length = 0;
      const q = await quiet(() => r.mixAudio(tmp, { voice: 'v.m4a', dur: 30, out: 'm.m4a', ...o }));
      return { last: runs[runs.length - 1], logs: q.logs };
    };
    const on = await mix({ music: null, amb: { mood: 'calm' } });
    const graph = on.last[on.last.indexOf('-filter_complex') + 1];
    const want = (10 ** (-b.AMB.under / 20)).toFixed(4);
    if (!on.last.includes('-f') || !on.last.some((x) => String(x).startsWith('anoisesrc=d=30:c=brown')) || !graph.includes(`volume=${want}`) || !graph.includes('amix=inputs=2:duration=first:normalize=0') || !on.logs.some((x) => x.startsWith(`render: ambience wind (m.m4a) — awaaz ausat -20 dB, hawa -20 dB → ${want} (awaaz se ${b.AMB.under} dB neeche); music nahi`))) fail(`ambience on: ${on.last.join(' ')} | ${on.logs.join(' | ')}`);
    const off = await mix({ music: null, amb: null });
    if (off.last.some((x) => String(x).includes('anoisesrc')) || off.last.join(' ') !== '-i v.m4a -af apad=whole_dur=30.000,atrim=0:30.000 ' + f.ENC_A.join(' ') + ' m.m4a') fail(`ambience off: ${off.last.join(' ')}`);
    const withMusic = await mix({ music: 'track.mp3', amb: { mood: 'calm' } });
    if (runs.some((a) => a.some((x) => String(x).includes('anoisesrc'))) || !withMusic.last.includes('track.mp3')) fail('music ho to ambience nahi (music ka rasta pehle jaisa)');
    bad = (args) => args.some((x) => String(x).startsWith('anoisesrc=d=30'));
    const broke = await mix({ music: null, amb: { mood: 'epic' } });
    if (!broke.logs.some((x) => x.startsWith('render: KHABARDAR — ambience nahi lagi')) || !broke.last.includes('apad=whole_dur=30.000,atrim=0:30.000')) fail('ambience na bane to sirf awaaz');
  } finally {
    f.run = keep.run;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`look sound: music default band (settings), ambience on = anoisesrc ki patti awaaz se ${b.AMB.under} dB neeche (naap na ho to ${b.AMB.plain}), off = sirf awaaz, music ho to ambience nahi, nakami par sirf awaaz`);
}

/* ------------------------------------------------------------------ poora render */

async function lookFlow() {
  const r = R();
  const b = B();
  const f = F();
  const fail = (m) => {
    throw new Error(`look flow: ${m}`);
  };
  const thumb = require('../worker/lib/thumb');
  const FONTS = { bold: '/f/Bold.ttf', boldFamily: 'DejaVu Sans', urdu: '', urduFamily: 'Noto Nastaliq Urdu', fxFamily: 'DejaVu Sans', fxAnton: false };
  const keep = { run: f.run, probe: f.probe, need: f.need, fonts: f.fonts, font: thumb.displayFontFile, bism: b.bismillah, card: b.cardPng, log: console.log };
  const DUR = { 'intro_n.mp4': 5, 'bismillah.mp4': 2, 'final.mp4': 40 };
  const go = async (brand) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-flow-'));
    const runs = [];
    const bism = [];
    const logs = [];
    try {
      f.need = () => {};
      f.fonts = async () => ({ ...FONTS, dir: path.join(dir, 'fonts') });
      thumb.displayFontFile = async () => '';
      b.bismillah = async (d, o) => (bism.push(o), o.out);
      b.cardPng = async (spec, file) => (fs.writeFileSync(file, 'png'), { file, pango: ['arabic', 'urdu'], fallback: [] });
      f.run = async (args) => {
        runs.push(args);
        return args.join(' ').includes('volumedetect') ? 'mean_volume: -20.0 dB' : '';
      };
      f.probe = async (file) => ({ dur: DUR[path.basename(String(file))] || 0, w: 0, h: 0, audio: false, video: false });
      console.log = (...a) => logs.push(a.join(' ').replace(/^\[\d\d:\d\d:\d\d\] /, ''));
      fs.writeFileSync(path.join(dir, 'v.mp3'), 'awaaz');
      fs.writeFileSync(path.join(dir, 'p.jpg'), 'tasveer');
      const rv = path.join(dir, 'rv');
      fs.mkdirSync(rv);
      const L = (id, extra) => ({ id, section: 'body', audio_url: path.join(dir, 'v.mp3'), audio_dur: 3, text_roman: `line ${id}`, text_ur: '', mood: 'calm', ...extra });
      const pic = [{ kind: 'image', url: path.join(dir, 'p.jpg'), ai: true }];
      const lines = [
        L('L1', { cold: true, shots: pic, text_roman: 'Kya aap jante hain?' }),
        L('L2', { shots: pic, text_roman: 'Cut a lemon in half and squeeze it into water.' }),
        L('L3', { shots: pic, text_roman: 'Microwave the bowl for three minutes.' }),
      ];
      const res = await r.renderVideo(rv, lines, { logoFile: '', captions: 'roman', name: 'Check', introFile: 'in.mp4', outroFile: 'out.mp4', mood: 'calm', ...brand });
      const list = fs.readFileSync(path.join(rv, 'final.mp4.txt'), 'utf8');
      const ass = fs.existsSync(path.join(rv, 'main_caps.ass')) ? fs.readFileSync(path.join(rv, 'main_caps.ass'), 'utf8') : '';
      return { res, runs, bism, logs, list, ass };
    } finally {
      Object.assign(f, { run: keep.run, probe: keep.probe, need: keep.need, fonts: keep.fonts });
      Object.assign(b, { bismillah: keep.bism, cardPng: keep.card });
      thumb.displayFontFile = keep.font;
      console.log = keep.log;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const on = await go({ ambience: true });
  const order = [...on.list.matchAll(/file '([^']+)'/g)].map((m) => m[1]).join(' + ');
  // Hacky Tips: Bismillah ka card nahi, ayat / hadees / naam ke card nahi (2026-12-20)
  if (order !== 'cold_full.mp4 + intro_n.mp4 + main_full.mp4 + outro_n.mp4' || on.res.introDur !== 5 || on.res.bismDur !== 0 || on.res.logoDur !== 5 || on.bism.length) fail(`tarteeb / waqt ghalat: ${order} | intro ${on.res.introDur}`);
  const fin = r.finalTimes(on.res.timeline, on.res.introDur);
  if (fin[0].start !== 0 || Math.abs(fin[1].start - (on.res.coldDur + 5)) > 1e-6) fail(`finalTimes intro ke baad nahi: ${JSON.stringify(fin.slice(0, 2))}`);
  if (!on.ass.includes('Microwave the bowl') || on.runs.some((a) => a.some((x) => /^look_card_/.test(String(x))))) fail(`main ki captions / card ka shot:\n${on.ass}`);
  const ambMix = on.runs.filter((a) => a.some((x) => String(x).startsWith('anoisesrc=')));
  if (ambMix.map((a) => a[a.length - 1]).join(',') !== 'cold_mix.m4a,main_mix.m4a' || !on.logs.some((x) => x === 'render: awaaz — music nahi, bahut halki ambience') || on.res.music) fail(`ambience on: ${ambMix.map((a) => a[a.length - 1])}`);
  if (!on.logs.some((x) => x === `render: tarteeb — ${order}`)) fail('tarteeb ki log line nahi');
  const off = await go({ ambience: false });
  if (off.runs.some((a) => a.some((x) => String(x).includes('anoisesrc'))) || !off.logs.some((x) => x === 'render: awaaz — music nahi, ambience nahi (sirf awaaz)')) fail('ambience off: shor ki patti');
  console.log(`look flow: tarteeb ${order} (intro ${on.res.introDur}s, Bismillah nahi), card shots nahi, ambience cold + main (off = kuch nahi), music nahi`);
}

/* ------------------------------------------------------------------ Short ka end card */

/**
 * Short ka end card (2026-12-15, naya look 2026-12-18). Bina ffmpeg / sharp: (1) har frame ka SVG (dono lines, logo ke
 * saath aur baghair): koi NaN nahi, tags band, 1080x1920, har likhai apne waqt par, sitara; (2) awaaz: whoosh, Subscribe
 * aur bell par click (ghanti ki awaaz nahi), aakhir mein fade; (3) brand action: jo card na bane us ki setting khaali
 * (Short phir saada card lagati hai); (4) renderShort nakli ffmpeg ke saath: card nahi → saada card (sabz) aur lines ki
 * hadd 56 sec; theek card → normalizeClip ke baad jurta hai, hadd 59 − card; card na jure, jori hui file ghalat, card
 * leta hua ya bohat lamba → saada card; (5) storage se card na utre → saada.
 */
async function shortEndCard() {
  const b = B();
  const hx = require('../worker/lib/hackyfx');
  const r = R();
  const f = F();
  const fail = (m) => {
    throw new Error(`short end card: ${m}`);
  };

  // (1) frames
  let n = 0;
  for (const [kind, line] of Object.entries(b.SHORT_END_LINES)) {
    for (const circle of [PX, null]) {
      const A = b.shortEndLook({ circle, name: 'Hacky Tips', line, dur: hx.SE.dur });
      for (let t = 0; t < hx.SE.dur; t += 1 / 30) {
        const svg = hx.shortEndFrame(t, A);
        const at = `${kind} t=${t.toFixed(2)}`;
        svgOk(at, svg, 1080, 1920);
        const tx = texts(svg);
        if (t > hx.SE.sub + 0.2 && (!tx.includes(line) || !tx.includes('Hacky Tips') || !tx.includes('SUBSCRIBED') || tx.includes('SUBSCRIBE'))) fail(`${at}: line / naam / "SUBSCRIBED" nahi`);
        if (t > 1.0 && t < hx.SE.sub && (!tx.includes('SUBSCRIBE') || tx.includes('SUBSCRIBED'))) fail(`${at}: click se pehle "SUBSCRIBE" hona chahiye`);
        if (t < 0.75 && tx.includes(line)) fail(`${at}: line bohat jaldi`);
        if (circle && t > hx.SE.land && !svg.includes(`xlink:href="${PX}"/>`)) fail(`${at}: gol logo nahi`);
        n++;
      }
    }
  }
  // card mein likhi line wahi ho jo saada card likhta (renderShort ka endLine / short.js END_LINE)
  if (b.SHORT_END_LINES.video !== 'Full video on the channel' || b.SHORT_END_LINES.solo !== require('../worker/steps/short').END_LINE) fail('card ki lines renderShort / short.js ki lines se alag');

  // (2) awaaz: click Subscribe aur bell par, ghanti nahi, aakhir mein fade
  const snd = hx.shortEndSound();
  const ms = (s) => `adelay=${Math.round(s * 1000)},`;
  for (const t of [hx.SE.sub, hx.SE.bell]) if (!snd.graph.includes(ms(t))) fail(`awaaz mein ${t.toFixed(2)}s par click nahi`);
  if (/aecho/.test(snd.graph) || !snd.graph.includes(`afade=t=out:st=${Math.round((hx.SE.dur - 0.3) * 100) / 100}:d=0.3,alimiter=limit=0.95`)) fail('aakhir mein fade nahi');

  const real = { run: f.run, probe: f.probe, log: console.log, shortEnd: b.shortEnd };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-se-'));
  const said = [];
  try {
    console.log = (...a) => said.push(a.join(' ').replace(/^\[\d\d:\d\d:\d\d\] /, ''));
    // (3) brand action: "video" wala card bana, "solo" wala nahi → us ki setting khaali aur KHABARDAR
    b.shortEnd = async (d, o) => {
      if (o.kind === 'solo') throw new Error('nakli ghalti: font nahi mila');
      fs.writeFileSync(path.join(d, o.out), Buffer.alloc(2048));
    };
    const ends = await require('../worker/run').shortEnds(dir, { logo: '', name: 'Hacky Tips', stamp: 77 });
    if (!/^\/files\/brand\/short-end-video\.mp4\?v=.+\?v=77$/.test(ends.video) || ends.solo !== '' || !said.some((x) => x.includes('KHABARDAR — Short ka end card (solo) nahi bana (nakli ghalti'))) fail(`brand action ka natija ghalat: ${JSON.stringify(ends)}`);
    b.shortEnd = real.shortEnd;

    // (5) storage se: link nahi → '', link ki file nahi → '' (log), theek link → folder mein file
    const got = [await r.fetchShortEnd(dir, ''), await r.fetchShortEnd(dir, '/files/brand/short-end-nahi-hai.mp4?v=1', 'a.mp4'), await r.fetchShortEnd(dir, ends.video, 'b.mp4')];
    if (got.join('|') !== '||b.mp4' || !fs.existsSync(path.join(dir, 'b.mp4')) || !said.some((x) => x.includes('short end card: storage se nahi utra'))) fail(`storage se card: ${got.join('|')}`);
    await require('../worker/lib/files').delFiles([ends.video]);

    // (4) renderShort: 10 lines × 5.0 s + 1 line 5.8 s = 55.8 s — saade card (hadd 56) mein 11 lines, 3.4 s wale card
    // (hadd 55.6) mein 10 (aakhri boli hui line ka waqfa 0.5 s tak: 50.3 s)
    let runs = [];
    const probes = {};
    f.run = async (args) => {
      runs.push(args);
      if (args.includes('bad_card.mp4')) throw new Error('nakli ghalti: Invalid data found when processing input');
      return '';
    };
    f.probe = async (file) => probes[file] || { dur: 0, w: 0, h: 0, audio: false, video: false };
    const fonts = { bold: '', boldFamily: 'DejaVu Sans', urduFamily: 'Noto Nastaliq Urdu', dir, fxFamily: 'DejaVu Sans', fxAnton: false };
    const row = (id, audio, gap) => ({ id, audio_dur: audio, gap, srcs: [{ kind: 'none' }], afile: 'silence.mp3', section: 'a', text_roman: `line ${id}` });
    const assets = () => [...Array.from({ length: 10 }, (_, i) => row(`L${i + 1}`, 4.8, 0.2)), row('L11', 5.3, 0.5)];
    const tall = (dur) => ({ dur, w: 1080, h: 1920, video: true, audio: true });
    const short = async (file, extra = {}) => {
      runs = [];
      said.length = 0;
      Object.assign(probes, extra);
      const s = await r.renderShort(dir, { assets: assets(), timeline: [], seg: { from: 'L1', to: 'L11', hook: 'HOOK' }, brand: { name: 'Hacky Tips', captions: 'roman', shortEndFile: file }, logo: null, fonts, index: 1, music: null });
      for (const k of Object.keys(extra)) delete probes[k];
      const last = (name) => runs.find((a) => a[a.length - 1] === name);
      return { s, simple: last('s1_end.mp4'), norm: last('s1_endn.mp4'), list: fs.readFileSync(path.join(dir, 'short_1.mp4.txt'), 'utf8'), said: said.join(' | ') };
    };
    const near = (a, x) => Math.abs(a - x) < 0.01;

    const none = await short('');
    if (none.s.end !== 'saada' || none.s.lines.length !== 11 || !near(none.s.duration, 58.8) || !none.simple || none.norm || !none.simple.join(' ').includes('gradients=s=1080x1920:c0=0x000000:c1=0x0B0B0C') || !none.simple.join(' ').includes('fontcolor=0xFFD84A') || !/s1_full\.mp4'\nfile 's1_end\.mp4'/.test(none.list) || !none.said.includes('end card saada (brand wala card setting mein nahi')) fail(`card ke baghair: ${JSON.stringify(none.s)} | ${none.said}`);

    const good = await short('card.mp4', { 'card.mp4': tall(3.4), 'short_1.mp4': tall(53.7) });
    const vf = good.norm ? good.norm[good.norm.indexOf('-vf') + 1] : '';
    if (good.s.end !== 'brand' || good.s.lines.length !== 10 || !near(good.s.duration, 53.7) || good.simple || vf !== 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p' || good.norm[1] !== 'card.mp4' || !good.norm.includes('0:a:0') || !/s1_full\.mp4'\nfile 's1_endn\.mp4'/.test(good.list) || !good.said.includes('short 1: end card brand wala (3.4s) — Short 53.7s')) fail(`theek card: ${JSON.stringify(good.s)} | vf ${vf} | ${good.said}`);

    const broken = await short('bad_card.mp4', { 'bad_card.mp4': tall(3.4) });
    const wrongLen = await short('card.mp4', { 'card.mp4': tall(3.4), 'short_1.mp4': tall(50.3) });
    for (const [name, x] of [['card na jura', broken], ['jori hui file ki lambai ghalat', wrongLen]]) {
      if (x.s.end !== 'saada' || x.s.lines.length !== 10 || !near(x.s.duration, 53.3) || !x.simple || !/s1_full\.mp4'\nfile 's1_end\.mp4'/.test(x.list) || !x.said.includes('short 1: KHABARDAR — brand wala end card nahi juda')) fail(`${name}: saada card nahi laga: ${JSON.stringify(x.s)} | ${x.said}`);
    }
    for (const [name, p] of [['leta hua (1920x1080)', { dur: 3.4, w: 1920, h: 1080, video: true, audio: true }], ['bohat lamba (8 s)', tall(8)], ['video nahi', { dur: 3.4, w: 0, h: 0, video: false, audio: true }]]) {
      const x = await short('odd.mp4', { 'odd.mp4': p });
      if (x.s.end !== 'saada' || x.s.lines.length !== 11 || x.norm || !x.said.includes('short end card: file theek nahi')) fail(`card ${name}: ${JSON.stringify(x.s)} | ${x.said}`);
    }
  } finally {
    f.run = real.run;
    f.probe = real.probe;
    b.shortEnd = real.shortEnd;
    console.log = real.log;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const st = require('../worker/lib/state').DEFAULT_SETTINGS;
  if (!('short_end_url' in st.channel) || !('short_end_solo_url' in st.channel)) fail('settings mein card ke links nahi');
  console.log(`short end card: ${n} frames (dono lines, logo ke saath / baghair, sitara), awaaz (do click, ghanti nahi), brand action ki khaali setting, card ke saath ${r.SHORT_MAX} − 3.4 sec ki hadd, aur card nahi / na jura / ghalat lambai / leta hua / lamba / bina video → saada sabz card`);
}

/** Sab (tools/check.js isi ko bulata hai) */
async function lookAll() {
  // intro / outro / Short card ka naya design (2026-12-21): tools/check-brand.js — purane sitare wale frames ka test nahi
  require('./check-brand').brandFrames();
  // lookCards: ayat / hadees ke card Hacky Tips par nahi (2026-12-20)
  lookCaptions();
  await lookSound();
  await lookFlow();
  await shortEndCard();
}

module.exports = { lookAll, lookFrames, lookCards, lookCaptions, lookSound, lookFlow, shortEndCard, svgOk, starOk, BISM_CODES };
