'use strict';
/**
 * brandfx.js — Sad e Alvi ki pehchan (package C, "naya look", 2026-12-18). Malik: "purany chanel ka koi andaz ni
 * achi ab andaz dena hy" — purana dhuan / chingariyan / boom / ghanti sab khatam.
 * Rang (LOOK, Hacky Tips logo): kaala #0B0B0C, peela #FFC814, safed #FFFFFF. Video par likhai ka peela zara halka: #FFD84A
 * (LOOK.light) — tasveer par saaf parha jata hai (captions.js CAP_GOLD).
 * Har frame ek SVG (sharp / librsvg se JPG), ffmpeg jorta hai (build):
 *   manzar ("noor", 2026-12-19; malik: "100X professional, koi kami na rahe"): gehre sabz badal (fractal shor), oopar
 *                   se utarti roshni ki kirnein, logo ke peeche ghoomta haala, udti sunehri gard — yeh sab ek dafa
 *                   tasveer mein (artBackdrop), frames mein sirf hilta hai. Sona dhaat jaisa (ring, sitara, 3D likhai).
 *   intro (5 s)     andhere se roshni aati hai; sunehra 8 konon wala sitara (do chokor) khud ko kheenchta hai; roshni
 *                   phoot-ti hai aur gol logo dhaat ki ring mein zahir hota hai (ring par roshni daurti hai); channel ka
 *                   naam (settings ka channel.name — kabhi likha hua nahi) ubhri hui sunehri likhai mein khulta hai, us
 *                   par se chamak guzarti hai; lakeer, tagline. Awaaz sirf hawa (uthti hawa, naram saans, whoosh).
 *   bismillah (2 s) BISMILLAH (Amiri Quran) usi manzar par, pur-sukoon. Sirf ambience (hawa) ya khamoshi.
 *   outro (10 s)    logo dhaat ki ring mein, "JazakAllah Khair", cursor aa kar Subscribe dabata hai ("SUBSCRIBED") aur
 *                   bell ka NISHAN (jhoolta hai). Bell ki awaaz nahi (Sahih Muslim 2114: ghanti shaitan ka saaz) — sirf
 *                   do naram click. "Agli video" ka khana nahi.
 *   shortEnd        Short ka end card (1080x1920, SE.dur) isi manzar mein.
 *   cards           ayat (ayahSpec), hadees (hadithSpec), naam (nameSpec): poore frame ki tasveer (cardPng); render.js
 *                   us par halka push-in chalata hai. Arabic / Urdu Pango se (sharp ka text: HarfBuzz shaping, RTL).
 *   ambience        hawa / registan / barish ki bahut halki awaaz (anoisesrc + filters), awaaz se AMB.under dB neeche
 *                   (render.js mixAudio). Kabhi qari, nasheed ya music nahi.
 * Kuch bhi fail ho to render.js saada version bana deta hai (video kabhi nahi rukti).
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { log, escXml, pool, MOCK } = require('./core');
const F = require('./ffmpeg');

const W = 1920;
const H = 1080;

/** Channel ke rang. light = video par likhai ka sunehra (gehre sabz par saaf), pale = chamak */
// Hacky Tips (logo se, 2026-12-20): kaala pas-e-manzar, chamakdar peela, safed likhai. Naam purane rahe (green = pas-e-manzar,
// gold = peela, cream = safed) taa ke baqi code wohi rahe.
const LOOK = { green: '#0B0B0C', deep: '#000000', mid: '#1C1C1F', gold: '#FFC814', light: '#FFD84A', pale: '#FFF0B3', cream: '#FFFFFF', parch: '#F4F4F2', parch2: '#DADAD6', ink: '#141414', inkGold: '#B38600' };
/** "#E2C25A" → ASS ka rang "&H5AC2E2&" (BGR) */
const assColor = (hex) => `&H${String(hex).replace('#', '').match(/../g).reverse().join('').toUpperCase()}&`;
/** Bismillah, harf ba harf (Contract: kabhi AI se nahi, kabhi tasveer nahi — code se, Amiri Quran mein) */
const BISMILLAH = '\u0628\u0650\u0633\u0652\u0645\u0650 \u0671\u0644\u0644\u064E\u0651\u0647\u0650 \u0671\u0644\u0631\u064E\u0651\u062D\u0652\u0645\u064E\u0670\u0646\u0650 \u0671\u0644\u0631\u064E\u0651\u062D\u0650\u064A\u0645\u0650';
const THANKS = 'Thanks for watching!';
const BISM = { dur: 2 };

/* --------------------------------------------------------------- fonts */

// Google Fonts (OFL). ~/.local/share/fonts fontconfig khud dekhta hai (librsvg, Pango, libass); har font do jagah se.
const FONT_DIR = path.join(os.homedir(), '.local', 'share', 'fonts');
const GF = 'https://github.com/google/fonts/raw/main/ofl';
const JD = 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl';
const FONT_FILES = [
  { file: 'CormorantGaramond.ttf', family: 'Cormorant Garamond', at: 'cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf' },
  { file: 'PlayfairDisplay.ttf', family: 'Playfair Display', at: 'playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf' },
  { file: 'Montserrat.ttf', family: 'Montserrat', at: 'montserrat/Montserrat%5Bwght%5D.ttf' },
  { file: 'PermanentMarker-Regular.ttf', family: 'Permanent Marker', at: 'permanentmarker/PermanentMarker-Regular.ttf', lic: 'apache' },
  { file: 'Anton-Regular.ttf', family: 'Anton', at: 'anton/Anton-Regular.ttf' },
];
// Hacky Tips: brush likhai (logo jaisi) naam ke liye, mota sans baqi sab ke liye
const SERIF = "Montserrat, 'Noto Sans', 'DejaVu Sans', sans-serif";
const DISPLAY = "'Permanent Marker', Anton, Montserrat, 'Noto Sans', sans-serif";
const SANS = "Montserrat, 'Noto Sans', 'DejaVu Sans', sans-serif";
const QURAN = "'Amiri Quran', Amiri, 'Noto Naskh Arabic', serif";
const ARABIC = "Amiri, 'Amiri Quran', 'Noto Naskh Arabic', serif";
const fontFile = (name) => path.join(FONT_DIR, name);
let fontsOnce = null;
/** Saare fonts ek dafa (laptop ke MOCK mein — ffmpeg nahi — kuch nahi utarta) */
function brandFonts() {
  fontsOnce =
    fontsOnce ||
    (async () => {
      if (MOCK && !F.available()) return;
      const { downloadTo } = require('./files');
      for (const f of FONT_FILES) {
        const file = fontFile(f.file);
        for (const base of [GF, JD]) {
          if (fs.existsSync(file) && fs.statSync(file).size > 10000) break;
          await downloadTo(`${f.lic ? base.replace(/\/ofl$/, `/${f.lic}`) : base}/${f.at}`, file).catch((e) => log(`brand font ${f.family}: ${base.split('/')[2]} — ${String(e.message).slice(0, 120)}`));
        }
      }
      try {
        spawnSync('fc-cache', ['-f', FONT_DIR], { windowsHide: true, timeout: 60e3 });
      } catch {
        /* fc-cache na ho to fontconfig khud dhoond leta hai */
      }
      log(`brand: fonts — ${FONT_FILES.map((f) => `${f.family} ${fs.existsSync(fontFile(f.file)) ? 'OK' : 'NAHI'}`).join(', ')}`);
    })();
  return fontsOnce;
}

/* --------------------------------------------------------------- helpers */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const prog = (t, start, len) => clamp01((t - start) / len);
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const f2 = (n) => (Math.round(n * 100) / 100).toString();
const rad = (deg) => (deg * Math.PI) / 180;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const uri = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

/** Lafzon ke hisaab se lines (har line max `max` haroof) */
function wrapText(text, max) {
  const lines = [];
  let cur = '';
  for (const w of clean(text).split(' ').filter(Boolean)) {
    if (cur && (cur + ' ' + w).length > max) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}
/** Likhai ka size: chaurai maxW mein samaye (em = ek harf ki ausat chaurai, font ke hisse mein), base se bara nahi */
const fitSize = (str, maxW, base, em = 0.5) => Math.min(base, maxW / Math.max(1, String(str).length * em));

/* --------------------------------------------------------------- naqsh (SVG ke hisse) */

const open = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;

/** Do chokor ka mila hua bahar ka kinara (16 kone) — chhote bhare hue sitare aur jaali ke liye */
function starPoly(cx, cy, r, rot = 0) {
  const inner = (r * Math.cos(rad(45))) / Math.cos(rad(22.5));
  const pts = [];
  for (let k = 0; k < 16; k++) {
    const a = rad(rot + k * 22.5);
    const rr = k % 2 ? inner : r;
    pts.push(`${f1(cx + rr * Math.cos(a))},${f1(cy + rr * Math.sin(a))}`);
  }
  return `M${pts.join(' L')} Z`;
}

/**
 * 8 konon wala sitara: do chokor, ek 45° ghooma hua (class "star8"). draw 0 → 1: lakeer khud ko kheenchti hai (har
 * chokor ki apni lambai: 4 · r · √2).
 */
function star8(cx, cy, r, { draw = 1, width = 3, color = 'url(#gold)', opacity = 1, rot = 0, fill = 'none' } = {}) {
  const sq = [0, 45].map((a0) => {
    const pts = [0, 1, 2, 3].map((k) => {
      const a = rad(a0 + 45 + k * 90 + rot);
      return `${f1(cx + r * Math.cos(a))},${f1(cy + r * Math.sin(a))}`;
    });
    const len = 4 * r * Math.SQRT2;
    const dash = draw < 1 ? ` stroke-dasharray="${f1(len)}" stroke-dashoffset="${f1(len * (1 - clamp01(draw)))}"` : '';
    return `<path d="M${pts.join(' L')} Z" fill="${fill}" stroke="${color}" stroke-width="${f1(width)}" stroke-linejoin="miter"${dash}/>`;
  });
  return `<g class="star8" opacity="${f2(opacity)}">${sq.join('')}</g>`;
}

/** Sitara aur salib (star-and-cross) ki jaali: har khane mein ek sitara, us ki nokon se khane ke kinaron tak lakeerein */
function latticePattern(S = 120, color = LOOK.gold, width = 1.4) {
  const c = S / 2;
  const r = S * 0.3;
  const lines = [[c, c - r, c, 0], [c, c + r, c, S], [c - r, c, 0, c], [c + r, c, S, c]].map(([a, b, x, y]) => `M${f1(a)},${f1(b)} L${f1(x)},${f1(y)}`).join(' ');
  return `<pattern id="lat" width="${S}" height="${S}" patternUnits="userSpaceOnUse"><path d="${starPoly(c, c, r)} ${lines}" fill="none" stroke="${color}" stroke-width="${width}"/></pattern>`;
}

/** Mushtarka rang: pas-e-manzar, roshni, sunehri likhai, kinaron ka andhera, jaali; shine = chamak ki lakeer kahan (x) */
function defs({ lattice = 120, shine = null, latColor = LOOK.gold } = {}) {
  return `<defs>
<radialGradient id="bg" cx="50%" cy="44%" r="78%"><stop offset="0" stop-color="${LOOK.mid}"/><stop offset="0.55" stop-color="${LOOK.green}"/><stop offset="1" stop-color="${LOOK.deep}"/></radialGradient>
<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${LOOK.light}" stop-opacity="0.24"/><stop offset="1" stop-color="${LOOK.light}" stop-opacity="0"/></radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${LOOK.pale}"/><stop offset="0.5" stop-color="${LOOK.light}"/><stop offset="1" stop-color="${LOOK.gold}"/></linearGradient>
<radialGradient id="vig" cx="50%" cy="50%" r="72%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.5"/></radialGradient>
${shine !== null ? `<linearGradient id="shine" gradientUnits="userSpaceOnUse" x1="${f1(shine - 240)}" y1="0" x2="${f1(shine + 240)}" y2="0"><stop offset="0" stop-color="${LOOK.light}"/><stop offset="0.5" stop-color="#FFF8DD"/><stop offset="1" stop-color="${LOOK.light}"/></linearGradient>` : ''}
${latticePattern(lattice, latColor)}
</defs>`;
}

/** Sabz pas-e-manzar + jaali (opacity) + kinaron ka andhera */
const backdrop = (w, h, lat = 0.1) => `<rect width="${w}" height="${h}" fill="url(#bg)"/><rect width="${w}" height="${h}" fill="url(#lat)" opacity="${f2(lat)}"/><rect width="${w}" height="${h}" fill="url(#vig)"/>`;

/** Beech mein heera (chhota ghooma hua chokor) aur dono taraf lakeer; open 0 → 1 lakeerein phailti hain */
function rule(cx, y, half, openK = 1, { color = 'url(#gold)', opacity = 1 } = {}) {
  const L = 16 + half * clamp01(openK);
  return `<g opacity="${f2(opacity)}"><path d="M${f1(cx - 16)},${f1(y)} L${f1(cx - L)},${f1(y)} M${f1(cx + 16)},${f1(y)} L${f1(cx + L)},${f1(y)}" stroke="${color}" stroke-width="2.4"/><path d="M${f1(cx)},${f1(y - 9)} L${f1(cx + 9)},${f1(y)} L${f1(cx)},${f1(y + 9)} L${f1(cx - 9)},${f1(y)} Z" fill="${color}"/></g>`;
}

/**
 * Sunehri kinari (class "lookframe"): do lakeerein (bahar moti, andar patli) aur konon mein sitara. box = { x, y, w, h };
 * corners: [upar-baayan, upar-daayan, neeche-daayan, neeche-baayan] — false wale kone mein sirf lakeerein (thumbnail
 * ka neeche-daayan kona YouTube ki lambai ke liye khaali).
 */
function frameSvg(box, { color = LOOK.gold, width = 4, gap = 10, star = 22, corners = [true, true, true, true], opacity = 1 } = {}) {
  const { x, y, w, h } = box;
  const i = gap;
  let s = `<g class="lookframe" opacity="${f2(opacity)}"><rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="none" stroke="${color}" stroke-width="${f1(width)}"/>`;
  s += `<rect x="${f1(x + i)}" y="${f1(y + i)}" width="${f1(w - 2 * i)}" height="${f1(h - 2 * i)}" fill="none" stroke="${color}" stroke-width="${f1(Math.max(1.2, width / 3))}" opacity="0.85"/>`;
  [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].forEach(([cx, cy], k) => {
    if (!corners[k]) return;
    s += `<rect x="${f1(cx - star * 0.95)}" y="${f1(cy - star * 0.95)}" width="${f1(star * 1.9)}" height="${f1(star * 1.9)}" fill="${LOOK.deep}"/>`;
    s += `<path d="${starPoly(cx, cy, star, 22.5)}" fill="${LOOK.deep}" stroke="${color}" stroke-width="2.2"/><path d="${starPoly(cx, cy, star * 0.45, 22.5)}" fill="${color}"/>`;
  });
  return `${s}</g>`;
}

/** Likhai (SVG text) — escXml ke saath */
function text(str, { x, y, size, family = SERIF, weight = 600, fill = 'url(#gold)', anchor = 'middle', ls = 0, opacity = 1, extra = '' }) {
  return `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}" font-family="${family}" font-weight="${weight}" font-size="${f1(size)}"${ls ? ` letter-spacing="${f1(ls)}"` : ''} fill="${fill}" opacity="${f2(opacity)}"${extra}>${richText(str)}</text>`;
}
/** ﷺ Latin font mein nahi hota: us ke liye Amiri ka tspan (baqi likhai jaisi thi) */
const richText = (str) => escXml(str).replace(/\uFDFA/g, `<tspan font-family="${ARABIC}">\uFDFA</tspan>`);
/** Likhai ke peeche halka saya (parhne mein aasani) */
const shadowText = (str, o) => text(str, { ...o, fill: '#000', opacity: (o.opacity ?? 1) * 0.45, x: o.x + 3, y: o.y + 4 }) + text(str, o);

/** Gol logo (data URI) sunehri ring ke saath */
function logoSvg(logoUri, cx, cy, r, { opacity = 1, scale = 1, ring = 1 } = {}) {
  const rr = r * scale;
  let s = `<g opacity="${f2(opacity)}"><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr + 14)}" fill="${LOOK.deep}" opacity="0.6"/>`;
  if (logoUri) s += `<image x="${f1(cx - rr)}" y="${f1(cy - rr)}" width="${f1(2 * rr)}" height="${f1(2 * rr)}" xlink:href="${logoUri}"/>`;
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr + 6)}" fill="none" stroke="url(#gold)" stroke-width="5" opacity="${f2(ring)}"/><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr + 15)}" fill="none" stroke="url(#gold)" stroke-width="1.5" opacity="${f2(0.7 * ring)}"/></g>`;
  return s;
}

/* --------------------------------------------------------------- manzar (intro / outro / Short ke card ki gehrai) */

/*
 * Malik, 2026-12-19: "100X professional aur acha banao, koi kami na rahe". Saada sabz gradient par patli lakeeron ki
 * jagah ab ek "noor" wala manzar (apna andaz — purane channel ka dhuan / chingari / boom / ghanti ab bhi nahi):
 *   - sabz badal (artBackdrop: fractal shor se ek dafa bani tasveer, beech mein sunehri roshni) jo dheere dheere qareeb aate hain
 *   - oopar se utarti roshni ki kirnein (masjid ke roshandaan jaisi), logo ke peeche haala, udti sunehri gard
 *   - 8 konon wala sitara dhaat (metal) jaisi sunehri lakeer mein, gehri sabz takhti par; logo ke gird dhaat ki ring jis
 *     par roshni daurti hai; naam ubhri hui (3D) sunehri likhai, us par se chamak guzarti hai
 * Har cheez sirf gradients se (har frame mein koi SVG filter nahi: tez), chamak ffmpeg ka GLOW deta hai.
 */

/** Har dafa ek jaisa "random" (frames ek doosre se milte rahein) */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCENES = new Map();
/** Frame ke size ke liye udti gard ke zarre (ek dafa, har frame mein wahi) */
function sceneOf(w, h) {
  const key = `${w}x${h}`;
  if (SCENES.has(key)) return SCENES.get(key);
  const R = rng(w * 7 + h * 13);
  const n = Math.round((w * h) / 24000);
  const dust = [];
  for (let i = 0; i < n; i++) dust.push({ x: R() * w, y: R() * h, r: 1 + R() * 2.6, v: 10 + R() * 34, o: 0.25 + R() * 0.6, amp: 6 + R() * 20, f: 0.2 + R() * 0.6, ph: R() * 6.28, tw: 0.8 + R() * 2.4, pale: R() < 0.35 });
  // chand bare dhundle daire (bokeh): gehrai ka ehsaas
  for (let i = 0; i < Math.round(n / 7); i++) dust.push({ x: R() * w, y: R() * h, r: 16 + R() * 34, v: 3 + R() * 8, o: 0.04 + R() * 0.07, amp: 10 + R() * 20, f: 0.1 + R() * 0.2, ph: R() * 6.28, tw: 0.3, pale: R() < 0.5 });
  const s = { dust };
  SCENES.set(key, s);
  return s;
}

const ARTS = new Map();
/**
 * Pas-e-manzar ki do tasveerein (ek dafa banti hain; dhundli hain, is liye chhote size par):
 *   art  — gehre sabz "badal" (fractal shor), roshni ke markaz (cx, cy = logo) ke gird sunehri garmi, aur oopar se
 *          utarti roshni ki naram kirnein (masjid ke roshandaan jaisi). Frames mein dheere dheere zoom hoti hai.
 *   rays — markaz se nikalti naram kirnein (haala), transparent PNG: frames mein dheere dheere ghoomti hai.
 * Wapas { art, rays } (data URI); sharp na ho / na bane to null (frame saada gradient par ban jata hai).
 */
function artBackdrop(w = W, h = H, cx = w / 2, cy = h / 2) {
  const key = `${w}x${h}@${Math.round(cx)},${Math.round(cy)}`;
  if (!ARTS.has(key)) {
    ARTS.set(
      key,
      (async () => {
        const sharp = require('sharp');
        const R = rng(w * 3 + h * 5 + 1);
        const aw = Math.round(w / 2);
        const ah = Math.round(h / 2);
        const ax = cx / 2;
        const ay = cy / 2;
        // fractal shor → ek rang ke badal: alpha = gain * shor + cut
        const cloud = (id, freq, oct, seed, col, gain, cut) =>
          `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}"/><feColorMatrix type="matrix" values="0 0 0 0 ${col[0]}  0 0 0 0 ${col[1]}  0 0 0 0 ${col[2]}  ${gain} 0 0 0 ${cut}"/></filter>`;
        const box = `width="${aw}" height="${ah}"`;
        // oopar se kirnein: sarchashma frame ke oopar, markaz ke seedh mein
        const sy = -0.3 * Math.min(aw, ah);
        const len = ah * 1.6;
        let shafts = '';
        for (const a of [-40, -29, -19, -10, -2, 7, 17, 28, 39]) {
          const mid = a + (R() - 0.5) * 6;
          const wd = 3.5 + R() * 6.5;
          const a1 = rad(90 + mid - wd / 2);
          const a2 = rad(90 + mid + wd / 2);
          shafts += `<polygon points="${f1(ax)},${f1(sy)} ${f1(ax + len * Math.cos(a1))},${f1(sy + len * Math.sin(a1))} ${f1(ax + len * Math.cos(a2))},${f1(sy + len * Math.sin(a2))}" fill="url(#shaft)" opacity="${f2(0.35 + R() * 0.65)}"/>`;
        }
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" ${box}><defs>
${cloud('n1', '0.0030 0.0052', 5, 7, ['0.045', '0.300', '0.215'], 2.1, -0.72)}
${cloud('n2', '0.0055 0.0095', 5, 31, ['0.090', '0.470', '0.330'], 2.4, -1.15)}
${cloud('n3', '0.0026 0.0046', 4, 53, ['0.890', '0.720', '0.260'], 2.6, -1.0)}
<radialGradient id="warm" gradientUnits="userSpaceOnUse" cx="${f1(ax)}" cy="${f1(ay)}" r="${f1(Math.max(aw, ah) * 0.5)}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
<radialGradient id="shaft" gradientUnits="userSpaceOnUse" cx="${f1(ax)}" cy="${f1(sy)}" r="${f1(len)}"><stop offset="0" stop-color="${LOOK.pale}" stop-opacity="0.42"/><stop offset="0.55" stop-color="${LOOK.light}" stop-opacity="0.13"/><stop offset="1" stop-color="${LOOK.gold}" stop-opacity="0"/></radialGradient>
<mask id="mid"><rect ${box} fill="url(#warm)"/></mask></defs>
<rect ${box} fill="#03130D"/><rect ${box} filter="url(#n1)" opacity="0.9"/><rect ${box} filter="url(#n2)" opacity="0.42"/>
<g mask="url(#mid)"><rect ${box} filter="url(#n3)" opacity="0.34"/></g>${shafts}</svg>`;
        const art = await sharp(Buffer.from(svg)).blur(10).jpeg({ quality: 86 }).toBuffer();
        // haala: markaz se nikalti kirnein, chhoti chokor tasveer (frame mein phaila kar ghoomti hai)
        const q = 640;
        let spokes = '';
        for (let i = 0; i < 26; i++) {
          const mid = i * (360 / 26) + (R() - 0.5) * 9;
          const wd = 1.6 + R() * 4.6;
          const a1 = rad(mid - wd / 2);
          const a2 = rad(mid + wd / 2);
          spokes += `<polygon points="${q / 2},${q / 2} ${f1(q / 2 + q * Math.cos(a1))},${f1(q / 2 + q * Math.sin(a1))} ${f1(q / 2 + q * Math.cos(a2))},${f1(q / 2 + q * Math.sin(a2))}" fill="url(#sp)" opacity="${f2(0.3 + R() * 0.7)}"/>`;
        }
        const raySvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${q}" height="${q}"><defs><radialGradient id="sp" gradientUnits="userSpaceOnUse" cx="${q / 2}" cy="${q / 2}" r="${q / 2}"><stop offset="0" stop-color="${LOOK.pale}" stop-opacity="0.5"/><stop offset="0.45" stop-color="${LOOK.light}" stop-opacity="0.2"/><stop offset="1" stop-color="${LOOK.gold}" stop-opacity="0"/></radialGradient></defs>${spokes}</svg>`;
        const rays = await sharp(Buffer.from(raySvg)).blur(5).png().toBuffer();
        return { art: `data:image/jpeg;base64,${art.toString('base64')}`, rays: uri(rays) };
      })().catch((e) => {
        log(`brand: pas-e-manzar ki tasveer nahi bani (${String(e.message).slice(0, 160)}) — saada gradient`);
        return null;
      }),
    );
  }
  return ARTS.get(key);
}

// Dhaat jaisa sona (ring, sitare ki lakeer, 3D likhai ke kinare)
const METAL = { hi: '#FFF6CF', dark: '#7A5A12', deep: '#3D2B07', side: '#6B4E10' };

/**
 * Manzar ke mushtarka rang. o: { w, h, cx, cy (roshni ka markaz = logo), metalR, metalA (ring ki chamak ka zaviya),
 * goldY0 / goldY1 (3D likhai ka oopar / neeche), shine (chamak ki lakeer ka x; null = nahi), extra (aur defs) }.
 * "gold" aur "lat" wohi ids jo saade defs() mein hain (star8, rule, text unhi se rang lete hain).
 */
function fxDefs(o = {}) {
  const { w = W, h = H, cx = w / 2, cy = h / 2 } = o;
  const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const R = o.metalR || 300;
  const stop = (off, col, op) => `<stop offset="${off}" stop-color="${col}"${op == null ? '' : ` stop-opacity="${op}"`}/>`;
  return `<defs>
<radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(far)}">${stop(0, LOOK.mid)}${stop(0.5, LOOK.green)}${stop(0.82, LOOK.deep)}${stop(1, '#020A07')}</radialGradient>
<radialGradient id="shade" gradientUnits="userSpaceOnUse" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(far)}">${stop(0, '#020A07', 0)}${stop(0.42, '#020A07', 0.3)}${stop(1, '#000000', 0.9)}</radialGradient>
<radialGradient id="halo">${stop(0, METAL.hi, 0.55)}${stop(0.32, LOOK.light, 0.22)}${stop(1, LOOK.gold, 0)}</radialGradient>
<radialGradient id="dg">${stop(0, LOOK.pale)}${stop(0.4, LOOK.light, 0.55)}${stop(1, LOOK.gold, 0)}</radialGradient>
<radialGradient id="dw">${stop(0, '#ffffff')}${stop(0.4, '#ffffff', 0.55)}${stop(1, '#ffffff', 0)}</radialGradient>
<radialGradient id="vig" gradientUnits="userSpaceOnUse" cx="${f1(w / 2)}" cy="${f1(h / 2)}" r="${f1(Math.hypot(w, h) * 0.56)}">${stop(0.5, '#000', 0)}${stop(1, '#000', 0.82)}</radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">${stop(0, LOOK.pale)}${stop(0.5, LOOK.light)}${stop(1, LOOK.gold)}</linearGradient>
<linearGradient id="metal" gradientUnits="userSpaceOnUse" x1="${f1(cx - R)}" y1="${f1(cy)}" x2="${f1(cx + R)}" y2="${f1(cy)}" gradientTransform="rotate(${f1(o.metalA || 0)} ${f1(cx)} ${f1(cy)})">${stop(0, METAL.dark)}${stop(0.16, METAL.hi)}${stop(0.34, LOOK.gold)}${stop(0.5, '#ffffff')}${stop(0.66, LOOK.gold)}${stop(0.84, METAL.hi)}${stop(1, METAL.dark)}</linearGradient>
<linearGradient id="g3" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(o.goldY0 || 0)}" x2="0" y2="${f1(o.goldY1 || 100)}">${stop(0, '#FFFBE6')}${stop(0.3, LOOK.pale)}${stop(0.52, LOOK.light)}${stop(0.6, '#B98D1F')}${stop(0.72, LOOK.gold)}${stop(1, LOOK.pale)}</linearGradient>
<linearGradient id="btn" x1="0" y1="0" x2="0" y2="1">${stop(0, METAL.hi)}${stop(0.45, LOOK.light)}${stop(1, '#A8841C')}</linearGradient>
<linearGradient id="lnL" x1="0" x2="1" y1="0" y2="0">${stop(0, LOOK.gold, 0)}${stop(1, LOOK.pale)}</linearGradient>
<linearGradient id="lnR" x1="0" x2="1" y1="0" y2="0">${stop(0, LOOK.pale)}${stop(1, LOOK.gold, 0)}</linearGradient>
<linearGradient id="shine" gradientUnits="userSpaceOnUse" x1="${f1((o.shine ?? -9999) - 150)}" y1="0" x2="${f1((o.shine ?? -9999) + 150)}" y2="60">${stop(0, '#fff', 0)}${stop(0.5, '#fff', 0.9)}${stop(1, '#fff', 0)}</linearGradient>
<linearGradient id="sheen" x1="0" x2="1" y1="0" y2="0">${stop(0, '#fff', 0)}${stop(0.5, '#fff', 0.5)}${stop(1, '#fff', 0)}</linearGradient>
<linearGradient id="wg" x1="0" x2="1" y1="0" y2="0">${stop(0, '#000')}${stop(0.12, '#fff')}${stop(0.88, '#fff')}${stop(1, '#000')}</linearGradient>
<radialGradient id="streak">${stop(0, '#ffffff')}${stop(0.25, METAL.hi, 0.75)}${stop(1, LOOK.gold, 0)}</radialGradient>
<radialGradient id="flash">${stop(0, '#ffffff', 0.9)}${stop(0.3, LOOK.pale, 0.32)}${stop(1, LOOK.gold, 0)}</radialGradient>
<radialGradient id="latg" gradientUnits="userSpaceOnUse" cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(far)}">${stop(0.22, '#000')}${stop(0.7, '#fff')}</radialGradient>
<mask id="latm" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="url(#latg)"/></mask>
${latticePattern(o.lattice || 120, LOOK.gold)}
${o.extra || ''}</defs>`;
}

/**
 * Pas-e-manzar: sabz badal aur oopar se utarti kirnein (A.art; na ho to gradient) → jaali (kinaron par) → logo ke peeche
 * dheere dheere ghoomta haala (A.rays) → udti gard. o: { lit 0..1 (roshni kitni aa chuki), zoom, halo, dust, lat, spin }.
 */
function fxBackdrop(t, A, o = {}) {
  const { w = W, h = H, cx = w / 2, cy = h / 2 } = A;
  const { lit = 1, zoom = 1.1, halo = 1, dust = 1, lat = 0.1, spin = 2.4 } = o;
  const S = sceneOf(w, h);
  let s = `<rect width="${w}" height="${h}" fill="url(#bg)"/>`;
  if (A.art && lit > 0.004) {
    s += `<image opacity="${f2(lit)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" transform="translate(${f1(cx)} ${f1(cy)}) scale(${zoom.toFixed(4)}) translate(${f1(-cx)} ${f1(-cy)})" xlink:href="${A.art}"/>`;
    s += `<rect width="${w}" height="${h}" fill="url(#shade)"/>`;
  }
  if (lat > 0.004) s += `<rect width="${w}" height="${h}" fill="url(#lat)" opacity="${f2(lat)}" mask="url(#latm)"/>`;
  if (A.rays && halo > 0.004) {
    const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) * 1.02;
    s += `<image opacity="${f2(halo)}" x="${f1(cx - far)}" y="${f1(cy - far)}" width="${f1(2 * far)}" height="${f1(2 * far)}" transform="rotate(${f2(t * spin)} ${f1(cx)} ${f1(cy)})" xlink:href="${A.rays}"/>`;
  }
  if (dust > 0.004) {
    const span = h + 80;
    for (const p of S.dust) {
      const y = ((((p.y - p.v * t) % span) + span) % span) - 40;
      const x = p.x + Math.sin(t * p.f + p.ph) * p.amp;
      const op = p.o * (0.65 + 0.35 * Math.sin(t * p.tw + p.ph)) * dust;
      if (op > 0.004) s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(p.r)}" fill="url(#${p.pale ? 'dw' : 'dg'})" opacity="${f2(op)}"/>`;
    }
  }
  return s;
}

/** Sitare jaisi chamak (lens ki "glint"): chaar lambi kirnein + chaar chhoti */
function glint(x, y, size, op, rot = 0) {
  if (op < 0.02 || size < 2) return '';
  const star = (l, w) => `M0,${f1(-l)} L${f1(w)},${f1(-w)} L${f1(l)},0 L${f1(w)},${f1(w)} L0,${f1(l)} L${f1(-w)},${f1(w)} L${f1(-l)},0 L${f1(-w)},${f1(-w)} Z`;
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(rot)})" opacity="${f2(Math.min(1, op))}"><path d="${star(size, size * 0.035)}" fill="#fff"/><path d="${star(size * 0.36, size * 0.05)}" fill="#fff" opacity="0.75" transform="rotate(45)"/><circle r="${f1(size * 0.2)}" fill="url(#dw)"/></g>`;
}

/**
 * 8 konon wala sitara, dhaat jaisa: gehri sabz takhti (plate), neeche saya, phir sunehri lakeer (class "star8": wohi do
 * chokor), us ke andar patla doosra sitara aur nokon par chhote nageene. draw / draw2 0 → 1: lakeerein khud ko kheenchti hain.
 */
function starFx(cx, cy, r, { draw = 1, draw2 = 1, rot = 0, width = 4.5, tips = 1, t = 0, inner = 0.845 } = {}) {
  let s = `<path d="${starPoly(cx, cy, r, rot)}" fill="${LOOK.deep}" opacity="${f2(0.42 * draw * draw * draw)}"/>`;
  s += star8(cx, cy + 3, r, { draw, width: width + 3, color: '#03110B', opacity: 0.55, rot }).replace('class="star8"', 'class="starshade"');
  s += star8(cx, cy, r, { draw, width, color: 'url(#metal)', rot });
  s += star8(cx, cy, r, { draw, width: 1, color: '#ffffff', opacity: 0.35, rot }).replace('class="star8"', 'class="starline"');
  if (draw2 > 0.001) s += star8(cx, cy, r * inner, { draw: draw2, width: 1.5, color: LOOK.light, opacity: 0.6, rot: rot + 22.5 }).replace('class="star8"', 'class="starline"');
  // lakeer kheenchti hui nok par chamak (dono chokor)
  if (draw > 0.01 && draw < 0.99) {
    for (const a0 of [0, 45]) {
      const p = draw * 4;
      const i = Math.min(3, Math.floor(p));
      const v = (j) => [cx + r * Math.cos(rad(a0 + 45 + j * 90 + rot)), cy + r * Math.sin(rad(a0 + 45 + j * 90 + rot))];
      const [x1, y1] = v(i);
      const [x2, y2] = v(i + 1);
      const x = x1 + (x2 - x1) * (p - i);
      const y = y1 + (y2 - y1) * (p - i);
      s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="16" fill="url(#dw)" opacity="0.9"/>${glint(x, y, 30, 0.9, t * 40)}`;
    }
  }
  if (tips > 0.01) {
    for (let k = 0; k < 8; k++) {
      const a = rad(k * 45 + rot);
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      const pop = clamp01(tips * 8 - k * 0.6); // ek ke baad ek
      if (pop <= 0) continue;
      s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(7 * pop)}" fill="url(#gold)" stroke="${METAL.deep}" stroke-width="1"/>`;
      s += glint(x, y, 16 + 9 * Math.sin(t * 2.2 + k * 1.7), 0.55 * pop * (0.6 + 0.4 * Math.sin(t * 2.2 + k * 1.7)));
    }
  }
  return s;
}

/**
 * Gol logo dhaat ki ring mein (markaz cx, cy; r = logo ka radius). o: { op, sc, glow (peeche ka haala), ring 0..1 (ring
 * banti hui), bezel 0..1 (ghoomti nishaniyan), comet (ring par daurti roshni ka zaviya, darje; null = nahi), cometOp,
 * sheen (logo par se guzarti chamak 0..1; null = nahi), clip (clipPath ka id) }.
 */
function logoFx(t, logoUri, cx, cy, r, o = {}) {
  const { op = 1, sc = 1, glow = 1, ring = 1, bezel = 1, comet = null, cometOp = 1, sheen = null, clip = 'lc' } = o;
  if (op <= 0.001) return '';
  const rr = r + 9; // ring ka radius
  const circ = 2 * Math.PI * rr;
  let s = `<g transform="translate(${f1(cx)} ${f1(cy)}) scale(${sc.toFixed(4)}) translate(${f1(-cx)} ${f1(-cy)})" opacity="${f2(op)}">`;
  if (glow > 0.01) s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r * 2.5)}" fill="url(#halo)" opacity="${f2(Math.min(1, glow))}"/>`;
  if (bezel > 0.01) {
    const rb = rr + 22;
    const c1 = 2 * Math.PI * rb;
    s += `<g opacity="${f2(bezel)}" transform="rotate(${f2(t * 6)} ${f1(cx)} ${f1(cy)})">`;
    s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rb)}" fill="none" stroke="${LOOK.light}" stroke-opacity="0.55" stroke-width="7" stroke-dasharray="2 ${(c1 / 72 - 2).toFixed(3)}"/>`;
    s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rb + 1)}" fill="none" stroke="${METAL.hi}" stroke-opacity="0.9" stroke-width="12" stroke-dasharray="3 ${(c1 / 8 - 3).toFixed(3)}"/>`;
    s += '</g>';
  }
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr + 4)}" fill="${LOOK.deep}" opacity="0.85"/>`;
  if (logoUri) s += `<image x="${f1(cx - r)}" y="${f1(cy - r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" xlink:href="${logoUri}"/>`;
  else s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${LOOK.green}"/><path d="${starPoly(cx, cy, r * 0.5, 22.5)}" fill="url(#gold)" opacity="0.9"/>`;
  if (sheen !== null && sheen > 0 && sheen < 1) {
    const bx = cx - r - 260 + (2 * r + 520) * easeInOut(sheen);
    s += `<g clip-path="url(#${clip})"><rect x="${f1(bx - 85)}" y="${f1(cy - r - 20)}" width="170" height="${f1(2 * r + 40)}" fill="url(#sheen)" transform="skewX(-18)"/></g>`;
  }
  if (ring > 0.001) {
    const dash = ring < 0.999 ? ` stroke-linecap="round" stroke-dasharray="${f1(circ)}" stroke-dashoffset="${f1(circ * (1 - ring))}" transform="rotate(-90 ${f1(cx)} ${f1(cy)})"` : '';
    const at = `cx="${f1(cx)}" cy="${f1(cy)}" fill="none"`;
    s += `<circle ${at} r="${f1(rr)}" stroke="${METAL.deep}" stroke-width="13"${dash}/>`;
    s += `<circle ${at} r="${f1(rr)}" stroke="url(#metal)" stroke-width="8.5"${dash}/>`;
    s += `<circle ${at} r="${f1(rr - 2.6)}" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1"${dash}/>`;
  }
  if (comet !== null && cometOp > 0.02) {
    s += `<g opacity="${f2(cometOp)}">`;
    for (const [len, wd, o2] of [[0.2, 3, 0.22], [0.11, 4, 0.45], [0.04, 5, 0.95]]) {
      s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr)}" fill="none" stroke="#ffffff" stroke-opacity="${o2}" stroke-width="${wd}" stroke-linecap="round" stroke-dasharray="${f1(circ * len)} ${f1(circ * (1 - len))}" transform="rotate(${f2(comet - len * 360)} ${f1(cx)} ${f1(cy)})"/>`;
    }
    const hx = cx + rr * Math.cos(rad(comet));
    const hy = cy + rr * Math.sin(rad(comet));
    s += `<circle cx="${f1(hx)}" cy="${f1(hy)}" r="22" fill="url(#dw)" opacity="0.9"/>${glint(hx, hy, 28 + 6 * Math.sin(t * 9), 0.95)}</g>`;
  }
  return s + '</g>';
}

/**
 * Sunehri ubhri hui (3D) likhai: neeche gehre rang ki tehein (ubhaar), oopar dhaat jaisa gradient (fxDefs ka #g3:
 * goldY0 / goldY1 isi likhai ke oopar / neeche), aur chahein to us par se guzarti chamak (fxDefs ka shine).
 */
function goldText(str, { x, y, size, ls = 3, weight = 700, depth = 4, opacity = 1, family = SERIF, shine = false }) {
  let s = '';
  for (let k = depth; k >= 1; k--) s += text(str, { x, y: y + k, size, family, weight, ls, fill: k === depth ? '#000000' : METAL.side, opacity: (k === depth ? 0.5 : 1) * opacity });
  s += text(str, { x, y, size, family, weight, ls, fill: 'url(#g3)', opacity });
  if (shine) s += text(str, { x, y, size, family, weight, ls, fill: 'url(#shine)', opacity });
  return s;
}
/** goldText ke liye fxDefs ke goldY0 / goldY1 */
const goldSpan = (y, size) => ({ goldY0: y - size * 0.7, goldY1: y + size * 0.24 });

/** Do sunehri lakeerein jo kinaron par ghul jati hain, beech mein heera; open 0 → 1 phailti hain */
function flankRule(cx, y, half, openK = 1, opacity = 1) {
  const len = half * clamp01(openK);
  if (opacity < 0.01) return '';
  return `<g opacity="${f2(opacity)}"><rect x="${f1(cx - 18 - len)}" y="${f1(y - 1.2)}" width="${f1(len)}" height="2.4" fill="url(#lnL)"/><rect x="${f1(cx + 18)}" y="${f1(y - 1.2)}" width="${f1(len)}" height="2.4" fill="url(#lnR)"/><path d="M${f1(cx)},${f1(y - 9)} L${f1(cx + 9)},${f1(y)} L${f1(cx)},${f1(y + 9)} L${f1(cx - 9)},${f1(y)} Z" fill="url(#gold)"/></g>`;
}

const easeBack = (p) => 1 + 2.6 * Math.pow(p - 1, 3) + 1.6 * Math.pow(p - 1, 2); // halka sa aage ja kar wapas
/** Button dabne ka ehsaas: foran chhota, phir uchhal kar wapas */
function press(t, at) {
  const d = t - at;
  if (d < 0 || d > 0.42) return 1;
  return d < 0.09 ? 1 - 0.07 * (d / 0.09) : 0.93 + 0.07 * easeBack((d - 0.09) / 0.33);
}
/** Bell ka jhoolna (darje): tez hil kar dheere dheere ruk jati hai — sirf tasveer, awaaz kabhi nahi */
const swing = (d, amp) => (d < 0 ? 0 : amp * Math.sin(2 * Math.PI * 3.6 * d) * Math.exp(-2.5 * d));

/** Cursor ka raasta: K = [[waqt, x, y], …] — un ke beech naram chaal; raaste se bahar null */
function glide(t, K) {
  if (t <= K[0][0] || t >= K[K.length - 1][0]) return null;
  let i = 0;
  while (t > K[i + 1][0]) i++;
  const e = easeInOut((t - K[i][0]) / (K[i + 1][0] - K[i][0]));
  return { x: K[i][1] + (K[i + 1][1] - K[i][1]) * e, y: K[i][2] + (K[i + 1][2] - K[i][2]) * e };
}
/** Cursor (teer): cur = { x, y, op }; clicks = dabne ke waqt (us lamhe zara chhota); k = size */
function cursorSvg(t, cur, clicks, k = 1.25) {
  if (!cur || cur.op <= 0.01) return '';
  const down = clicks.some((at) => t >= at - 0.05 && t < at + 0.12) ? 0.86 : 1;
  const arrow = 'M0,0 L0,46 L12,35 L20,54 L28,50 L20,32 L36,32 Z';
  return `<g opacity="${f2(cur.op)}" transform="translate(${f1(cur.x)} ${f1(cur.y)}) scale(${(k * down).toFixed(3)})"><path d="${arrow}" fill="#000" opacity="0.45" transform="translate(4 6)"/><path d="${arrow}" fill="#ffffff" stroke="${LOOK.deep}" stroke-width="2.5" stroke-linejoin="round"/></g>`;
}
/** Click ki phailti lehrein: list = [[waqt, { x, y }]] */
function clickWaves(t, list, size = 90) {
  let s = '';
  for (const [at, { x, y }] of list) {
    const p = (t - at) / 0.5;
    if (p > 0 && p < 1) s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(10 + size * easeOut(p))}" fill="none" stroke="${METAL.hi}" stroke-width="${f1(4 * (1 - p) + 0.5)}" opacity="${f2(0.85 * (1 - p))}"/>`;
  }
  return s;
}

/**
 * Subscribe ka button: sunehra → click (at) par gehra sabz + "SUBSCRIBED". p = { cx, cy, w, h }; e = aane ki pragati
 * (neeche se uthta hai); idle = click se pehle ki halki dhadkan; k = scale.
 */
function subscribeBtn(t, p, { at, e, idle = 1, k = 1 }) {
  const { cx, cy, w, h } = p;
  if (e <= 0.001) return '';
  const sub = prog(t, at + 0.02, 0.14);
  const box = `x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}"`;
  let s = `<g opacity="${f2(e)}" transform="translate(${f1(cx)} ${f1(cy + 34 * (1 - e))}) scale(${(press(t, at) * idle * k).toFixed(4)})">`;
  s += `<rect x="${f1(-w / 2)}" y="${f1(-h / 2 + 9)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}" fill="#000" opacity="0.4"/>`;
  if (sub < 1) {
    s += `<g opacity="${f2(1 - sub)}"><rect ${box} fill="url(#btn)" stroke="${METAL.dark}" stroke-width="1.5"/><rect x="${f1(-w / 2 + 12)}" y="${f1(-h / 2 + 6)}" width="${f1(w - 24)}" height="${f1(h / 2 - 8)}" rx="${f1(h / 4 - 4)}" fill="#fff" opacity="0.26"/>`;
    s += `${text('SUBSCRIBE', { x: 2, y: h * 0.135, size: h * 0.37, family: SANS, weight: 800, fill: LOOK.deep, ls: 4 })}</g>`;
  }
  if (sub > 0) {
    s += `<g opacity="${f2(sub)}"><rect ${box} fill="${LOOK.deep}" stroke="url(#gold)" stroke-width="4"/>`;
    s += `<path d="M${f1(-w / 2 + h * 0.42)},${f1(h * 0.02)} l${f1(h * 0.12)},${f1(h * 0.13)} l${f1(h * 0.24)},${f1(-h * 0.27)}" fill="none" stroke="${LOOK.light}" stroke-width="${f1(h * 0.07)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `${text('SUBSCRIBED', { x: h * 0.2, y: h * 0.125, size: h * 0.33, family: SANS, weight: 700, fill: LOOK.light, ls: 3 })}</g>`;
  }
  return s + '</g>';
}

/**
 * Bell ka nishan (sirf tasveer — awaaz nahi: Sahih Muslim 2114): click (at) par sunehra ho kar jhoolta hai.
 * b = { cx, cy, r }; swings = [[waqt, zaviya]]; e = aane ki pragati; k = scale.
 */
function bellBtn(t, b, { at, e, swings = [], k = 1 }) {
  const { cx, cy, r } = b;
  if (e <= 0.001) return '';
  const on = prog(t, at + 0.02, 0.14);
  const ang = swings.reduce((a, [s0, amp]) => a + swing(t - s0, amp), 0);
  let s = `<g opacity="${f2(e)}" transform="translate(${f1(cx)} ${f1(cy + 34 * (1 - e))}) scale(${(press(t, at) * k).toFixed(4)})">`;
  s += `<circle cy="8" r="${f1(r)}" fill="#000" opacity="0.4"/>`;
  s += `<circle r="${f1(r)}" fill="${LOOK.deep}" stroke="url(#gold)" stroke-width="4"/>`;
  if (on > 0) s += `<circle r="${f1(r)}" fill="url(#btn)" opacity="${f2(on)}"/>`;
  s += `<g transform="translate(0 -3) rotate(${f2(ang)} 0 -24) scale(${f2((r / 48) * 0.8)})" fill="${on > 0.5 ? LOOK.deep : LOOK.light}">`;
  s += '<path d="M0,-30 c-3.5,0 -6,2.5 -6,6 v1.5 c-10,3.5 -16,12.5 -16,24 v13 l-7,9 v3 h58 v-3 l-7,-9 v-13 c0,-11.5 -6,-20.5 -16,-24 v-1.5 c0,-3.5 -2.5,-6 -6,-6 z"/><path d="M-8,30 a8,8 0 0 0 16,0 z"/></g>';
  // hilne ki lehrein (dono taraf): sirf nazar aati hain
  for (const [s0] of swings) {
    for (let j = 0; j < 3; j++) {
      const p = (t - s0 - 0.04 - 0.13 * j) / 0.85;
      if (p <= 0 || p >= 1) continue;
      const rr = r + 14 + 50 * p;
      for (const mid of [-28, 208]) {
        const a1 = rad(mid - 26);
        const a2 = rad(mid + 26);
        s += `<path d="M${f1(rr * Math.cos(a1))},${f1(rr * Math.sin(a1))} A${f1(rr)},${f1(rr)} 0 0 1 ${f1(rr * Math.cos(a2))},${f1(rr * Math.sin(a2))}" fill="none" stroke="${METAL.hi}" stroke-width="${f1(5 - 2.5 * p)}" stroke-linecap="round" opacity="${f2(0.9 * (1 - p))}"/>`;
      }
    }
  }
  const pG = prog(t, at + 0.02, 0.7);
  if (pG > 0 && pG < 1) s += glint(r * 0.72, -r * 0.72, 64 * Math.sin(Math.PI * pG), 1 - pG);
  return s + '</g>';
}

/* --------------------------------------------------------------- intro */

/*
 * Intro (5 s), "noor": andhere se sabz badal roshan hote hain, oopar se kirnein utarti hain → sunehra sitara khud ko
 * kheenchta hai → I.reveal par roshni phoot-ti hai aur logo dhaat ki ring mein zahir hota hai (ring par roshni daurti
 * hai) → naam ubhri hui sunehri likhai mein beech se khulta hai, us par se chamak guzarti hai → lakeer + tagline.
 * Poora manzar dheere dheere qareeb aata hai (camera), aakhir mein andhera. Koi jhatka / chingari / boom nahi.
 */
const I = { cx: 960, cy: 392, r: 168, star: 312, reveal: 1.5, nameY: 866, tName: 2.0 };

/** Intro ke frame. A = { name, tag, logo (data URI | null), art / rays (artBackdrop; na hon to saada), dur } */
function introFrame(t, A) {
  const dur = A.dur || 5;
  const cx = I.cx;
  const cy = A.logo ? I.cy : I.cy + 30;
  const R = I.star;
  const nameY = A.logo ? I.nameY : I.nameY - 20;
  const size = fitSize(A.name, 1500, 126, 0.5);
  const inn = easeOut(prog(t, 0, 0.35));
  const out = prog(t, dur - 0.55, 0.55);
  const draw = easeInOut(prog(t, 0.15, 1.4));
  const draw2 = easeInOut(prog(t, 0.55, 1.3));
  const lit = 0.25 + 0.75 * easeInOut(prog(t, 0.15, 1.6)); // roshni aati hai
  const dt = t - I.reveal;
  const pIn = prog(t, I.reveal - 0.1, 0.75);
  const nameIn = easeOut(prog(t, I.tName, 0.8));
  const ruleIn = easeInOut(prog(t, I.tName + 0.4, 0.7));
  const tagIn = easeOut(prog(t, I.tName + 0.7, 0.7));
  const push = 1 + 0.045 * easeInOut(prog(t, 0, dur)); // camera dheere dheere qareeb
  const rot = -22.5 * (1 - easeOut(prog(t, 0.15, 1.5))); // sitara ghoomte hue apni jagah baithta hai
  // chamak: naam par roshni ki lakeer baayein se daayein
  const pS = prog(t, I.tName + 1.05, 0.85);
  const span = Math.min(820, A.name.length * size * 0.26 + 190); // naam ki aadhi chaurai + zara bahar
  const shineX = pS > 0 && pS < 1 ? cx - span + 2 * span * easeInOut(pS) : null;
  const clip = `<clipPath id="lc"><circle cx="${cx}" cy="${cy}" r="${I.r}"/></clipPath>`;
  const half = 60 + 900 * nameIn;
  const wipe = `<mask id="wipe" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect x="${f1(cx - half)}" y="0" width="${f1(half * 2)}" height="${H}" fill="url(#wg)"/></mask>`;
  let s = open(W, H) + fxDefs({ w: W, h: H, cx, cy, metalR: R, metalA: 25 + t * 40, ...goldSpan(nameY, size), shine: shineX, extra: clip + wipe });
  s += `<g transform="translate(${W / 2} ${H / 2}) scale(${push.toFixed(4)}) translate(${-W / 2} ${-H / 2})">`;
  s += fxBackdrop(t, { w: W, h: H, cx, cy, art: A.art, rays: A.rays }, { lit, zoom: 1.06 + 0.1 * prog(t, 0, dur), halo: 0.8 * easeOut(prog(t, I.reveal - 0.1, 0.9)), dust: easeOut(prog(t, 0.1, 0.8)), lat: 0.1 * easeInOut(prog(t, 0.1, 1.2)) });
  s += `<circle cx="${cx}" cy="${cy}" r="${f1(R * 1.9)}" fill="url(#halo)" opacity="${f2(0.35 * draw + 0.25 * easeOut(prog(t, I.reveal, 0.6)))}"/>`;
  s += starFx(cx, cy, R, { draw, draw2, rot, t, tips: easeOut(prog(t, I.reveal + 0.1, 0.9)) });
  if (A.logo) {
    // logo: zara chhota aur halka shuru ho kar apni jagah (koi jhatka nahi), phir us par se chamak
    const op = easeOut(prog(t, I.reveal - 0.1, 0.35));
    const sc = 0.86 + 0.14 * easeBack(pIn);
    s += logoFx(t, A.logo, cx, cy, I.r, { op, sc, glow: 0.5 + 0.5 * Math.pow(1 - prog(t, I.reveal, 1.0), 2) + 0.05 * Math.sin(t * 3), ring: easeInOut(prog(t, I.reveal + 0.05, 0.8)), bezel: easeOut(prog(t, I.reveal + 0.35, 0.7)), comet: dt > 0.75 ? -90 + 150 * (dt - 0.75) : null, cometOp: prog(t, I.reveal + 0.75, 0.3) * (1 - out), sheen: prog(t, I.reveal + 0.75, 0.8) });
  }
  // roshni ka phootna: naram chamak aur ek patli lakeer (lens), jaldi bujh jati hai
  if (dt >= -0.1) {
    const fl = 0.6 * Math.sin(Math.PI * prog(t, I.reveal - 0.1, 0.2) * 0.5) * Math.pow(1 - prog(t, I.reveal + 0.1, 0.7), 2);
    if (fl > 0.01) s += `<circle cx="${cx}" cy="${cy}" r="900" fill="url(#flash)" opacity="${f2(fl)}"/>`;
    const hot = Math.pow(1 - prog(t, I.reveal, 1.3), 2);
    const grow = easeOut(prog(t, I.reveal - 0.1, 0.35));
    if (hot > 0.01) s += `<ellipse cx="${cx}" cy="${cy}" rx="${f1(1000 * grow)}" ry="${f1(2 + 5 * hot)}" fill="url(#streak)" opacity="${f2(0.75 * hot)}"/>`;
  }
  if (A.name && nameIn > 0) {
    const y = nameY + 16 * (1 - nameIn);
    s += `<g mask="url(#wipe)" opacity="${f2(Math.min(1, nameIn * 1.6))}">${goldText(A.name, { x: cx, y, size, ls: 3 + 9 * (1 - nameIn), shine: shineX !== null })}</g>`;
    if (shineX !== null) s += glint(shineX + 30, y - size * 0.62, 44 * Math.sin(Math.PI * pS), 0.9 * Math.sin(Math.PI * pS));
  }
  if (A.name) s += flankRule(cx, nameY + 42, 270, ruleIn, ruleIn);
  if (A.tag && tagIn > 0) s += text(A.tag, { x: cx, y: nameY + 100 + 8 * (1 - tagIn), size: 30, family: SANS, weight: 500, fill: LOOK.cream, ls: 8 + 6 * (1 - tagIn), opacity: 0.94 * tagIn });
  s += '</g>';
  s += `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
  const black = Math.max(1 - inn, out);
  if (black > 0.001) s += `<rect width="${W}" height="${H}" fill="#000" opacity="${f2(black)}"/>`;
  return s + '</svg>';
}

/* --------------------------------------------------------------- bismillah */

/** Bismillah ke card ka frame (w x h; Short ke liye 1080x1920 bhi) */
/*
 * Bismillah ki likhai (2026-12-18 ki pehli selftest): SVG <text> (librsvg) mein ٱلرَّحْمَٰنِ ke shadda + fatha, sukun aur
 * khari zabar lafz se kaafi oopar alag guchha ban kar tairte the — ayat ke card (Pango, fontfile) par kam. Amiri Quran ke
 * harakat ke glyph khud bohat oonche bane hain (fatha yMin 843, khari zabar 881 — em 1000): GPOS ka mark-to-base unhein
 * harf par laata hai; SVG wale raste par woh poora nahi laga. Ab Bismillah bhi ayat ke card wale raste se: Pango (sharp
 * text, Amiri Quran ki file), ek dafa PNG (bismArt), har frame mein <image>. Pango na chale to purani SVG likhai.
 * BISM.box = likhai ka dabba (Pango usi mein khud size chunta hai).
 */
BISM.box = { wide: { w: 1400, h: 260 }, tall: { w: 960, h: 200 } };

/**
 * Wohi "noor" wala manzar jo intro mein hai (bg / rays = artBackdrop; na hon to saada gradient), magar pur-sukoon: likhai
 * ke peeche gehra naram hissa (harf saaf parhe jayein), sitare ki lakeerein bahut halki, lakeerein beech se khulti hain.
 * art = Pango ki likhai ({ uri, w, h }, bismArt); na ho to SVG ki likhai.
 */
function bismFrame(t, { w = W, h = H, dur = BISM.dur, art = null, bg = null, rays = null } = {}) {
  const tall = h > w;
  const cx = w / 2;
  const cy = h / 2;
  const size = tall ? 82 : 112;
  const inn = easeOut(prog(t, 0, 0.4));
  const out = prog(t, dur - 0.35, 0.35);
  const textIn = easeOut(prog(t, 0.1, 0.6));
  const ruleIn = easeInOut(prog(t, 0.15, 0.8));
  const R1 = tall ? 400 : 420;
  const calm = `<radialGradient id="calm"><stop offset="0" stop-color="#03130D" stop-opacity="0.78"/><stop offset="0.55" stop-color="#03130D" stop-opacity="0.46"/><stop offset="1" stop-color="#03130D" stop-opacity="0"/></radialGradient>`;
  let s = open(w, h) + fxDefs({ w, h, cx, cy, metalR: R1, metalA: 25 + t * 30, extra: calm });
  s += fxBackdrop(t, { w, h, cx, cy, art: bg, rays }, { lit: 1, zoom: 1.05 + (0.05 * t) / dur, halo: 0.5, dust: 1, lat: 0.09, spin: 3 });
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(tall ? 520 : 560)}" fill="url(#halo)" opacity="0.4"/>`;
  s += star8(cx, cy, R1, { width: 2, opacity: 0.3, rot: t * 4 });
  s += star8(cx, cy, R1 * 0.81, { width: 1.2, opacity: 0.2, rot: 22.5 - t * 4 }).replace('class="star8"', 'class="starline"');
  s += `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(tall ? 560 : 860)}" ry="${f1(size * 2.5)}" fill="url(#calm)"/>`;
  // Pango ki tasveer ka dabba oonchi harakat ke liye bara: lakeerein zara bahar
  s += flankRule(cx, cy - size * (art ? 1.5 : 1.2), tall ? 300 : 360, ruleIn, ruleIn);
  s += flankRule(cx, cy + size * (art ? 1.2 : 1.0), tall ? 300 : 360, ruleIn, ruleIn);
  s += `<g opacity="${f2(textIn)}">`;
  if (art) s += `<image class="bismillah" aria-label="${BISMILLAH}" x="${f1(cx - art.w / 2)}" y="${f1(cy - art.h / 2 - size * 0.1)}" width="${art.w}" height="${art.h}" xlink:href="${art.uri}"/>`;
  else s += `<text class="bismillah" x="${f1(cx)}" y="${f1(cy + size * 0.22)}" text-anchor="middle" direction="rtl" xml:lang="ar" font-family="${QURAN}" font-size="${size}" fill="url(#gold)">${BISMILLAH}</text>`;
  s += '</g>';
  s += `<rect width="${w}" height="${h}" fill="url(#vig)"/>`;
  const black = Math.max(1 - inn, out);
  if (black > 0.001) s += `<rect width="${w}" height="${h}" fill="#000" opacity="${f2(black)}"/>`;
  return s + '</svg>';
}

/* --------------------------------------------------------------- outro */

// Outro ka naqsha: logo upar beech mein, "JazakAllah Khair", end line, neeche Subscribe + bell. sub / ring = dabne ke lamhe
// star = sitara (2026-12-18 ki selftest: 245 px ka sitara 'JazakAllah Khair' ke peeche tak aata tha — ab sitare ka
// sab se neecha nuqta cy + star = 520, sarkhi ke huroof ~565 se shuru: tools/check-look.js faasla naapta hai)
const O = { cx: 960, cy: 300, r: 150, star: 220, star2: 184, thanksY: 630, thanksSize: 92, teaseY: 696, pill: { cx: 880, cy: 840, w: 400, h: 96 }, bell: { cx: 1162, cy: 840, r: 48 }, sub: 3.4, ring: 4.6, ring2: 7.4 };
// cursor ki nok kahan dabati hai (button / bell chhupe nahi)
const O_CLICK = { sub: { x: O.pill.cx + 52, y: O.pill.cy + 18 }, bell: { x: O.bell.cx + 18, y: O.bell.cy + 22 } };

/** Outro mein cursor: neeche daayein se aata hai, Subscribe dabata hai, phir bell, phir chala jata hai */
function outroCursor(t) {
  const K = [
    [O.sub - 1.0, 1500, 1040],
    [O.sub - 0.1, O_CLICK.sub.x, O_CLICK.sub.y],
    [O.sub + 0.4, O_CLICK.sub.x, O_CLICK.sub.y],
    [O.ring - 0.12, O_CLICK.bell.x, O_CLICK.bell.y],
    [O.ring + 0.35, O_CLICK.bell.x, O_CLICK.bell.y],
    [O.ring + 1.2, 1560, 1090],
  ];
  const p = glide(t, K);
  return p && { ...p, op: Math.min(prog(t, O.sub - 1.0, 0.3), 1 - prog(t, O.ring + 0.85, 0.35)) };
}

/**
 * Outro (10 s): wohi "noor" wala manzar; logo dhaat ki ring mein, "JazakAllah Khair" ubhri hui sunehri likhai, end
 * line; cursor aa kar Subscribe dabata hai ("SUBSCRIBED"), phir bell (sunehri ho kar jhoolti hai — awaaz sirf do naram
 * click, ghanti kabhi nahi). "Agli video" ka khana nahi. A = { logo (data URI | null), art / rays, teaseLines, dur }
 */
function outroFrame(t, A) {
  const dur = A.dur || 10;
  const inn = easeOut(prog(t, 0, 0.5));
  const out = prog(t, dur - 0.8, 0.8);
  const starIn = easeInOut(prog(t, 0.1, 1.1));
  const pC = prog(t, 0.3, 0.8);
  const thanksIn = easeOut(prog(t, 0.8, 0.8));
  const teaseIn = easeOut(prog(t, 1.3, 0.8));
  const eP = easeOut(prog(t, 1.9, 0.6));
  const eB = easeOut(prog(t, 2.05, 0.6));
  const idle = t > 2.6 && t < O.sub ? 1 + 0.03 * Math.pow(Math.max(0, Math.sin(((t - 2.6) * Math.PI * 2) / 1.0)), 4) : 1; // click se pehle halki dhadkan
  const pS = prog(t, 6.0, 1.0);
  const shineX = pS > 0 && pS < 1 ? O.cx - 620 + 1240 * easeInOut(pS) : null;
  const half = 40 + 700 * thanksIn;
  const extra = `<clipPath id="lc"><circle cx="${O.cx}" cy="${O.cy}" r="${O.r}"/></clipPath><mask id="wipe" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect x="${f1(O.cx - half)}" y="0" width="${f1(half * 2)}" height="${H}" fill="url(#wg)"/></mask>`;
  const ty = O.thanksY + 16 * (1 - thanksIn);
  let s = open(W, H) + fxDefs({ w: W, h: H, cx: O.cx, cy: O.cy, metalR: O.star, metalA: 25 + t * 30, ...goldSpan(O.thanksY, O.thanksSize), shine: shineX, extra });
  s += fxBackdrop(t, { w: W, h: H, cx: O.cx, cy: O.cy, art: A.art, rays: A.rays }, { lit: 1, zoom: 1.05 + (0.08 * t) / dur, halo: 0.7 * easeOut(prog(t, 0.3, 1.2)), dust: 1, lat: 0.09, spin: 1.8 });
  s += `<circle cx="${O.cx}" cy="${O.cy}" r="430" fill="url(#halo)" opacity="${f2(0.5 * starIn)}"/>`;
  s += starFx(O.cx, O.cy, O.star, { draw: starIn, draw2: easeInOut(prog(t, 0.4, 1.1)), width: 3.6, t, tips: easeOut(prog(t, 1.2, 0.9)), inner: O.star2 / O.star });
  s += logoFx(t, A.logo, O.cx, O.cy, O.r, { op: easeOut(pC), sc: 0.88 + 0.12 * easeBack(pC), glow: 0.55 + 0.05 * Math.sin(t * 2.4), ring: easeInOut(prog(t, 0.7, 0.9)), bezel: 0, comet: t > 1.6 ? -90 + 110 * (t - 1.6) : null, cometOp: prog(t, 1.6, 0.4) * (1 - out), sheen: prog(t, 1.5, 0.9) });
  if (thanksIn > 0) {
    s += `<g mask="url(#wipe)" opacity="${f2(Math.min(1, thanksIn * 1.6))}">${goldText(THANKS, { x: O.cx, y: ty, size: O.thanksSize, ls: 2 + 6 * (1 - thanksIn), shine: shineX !== null })}</g>`;
    if (shineX !== null) s += glint(shineX + 24, ty - O.thanksSize * 0.62, 38 * Math.sin(Math.PI * pS), 0.9 * Math.sin(Math.PI * pS));
  }
  if (teaseIn > 0) (A.teaseLines || []).slice(0, 2).forEach((line, i) => (s += text(line, { x: O.cx, y: O.teaseY + i * 46 + 8 * (1 - teaseIn), size: 34, family: SANS, weight: 500, fill: LOOK.cream, ls: 1, opacity: 0.94 * teaseIn })));
  s += subscribeBtn(t, O.pill, { at: O.sub, e: eP, idle });
  s += bellBtn(t, O.bell, { at: O.ring, e: eB, swings: [[O.ring + 0.02, 24], [O.ring2, 14]] });
  // click ki lehrein aur cursor (sab se upar)
  s += clickWaves(t, [[O.sub, O_CLICK.sub], [O.ring, O_CLICK.bell]]);
  s += cursorSvg(t, outroCursor(t), [O.sub, O.ring]);
  s += `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
  const black = Math.max(1 - inn, out);
  if (black > 0.001) s += `<rect width="${W}" height="${H}" fill="#000" opacity="${f2(black)}"/>`;
  return s + '</svg>';
}

/* --------------------------------------------------------------- Short ka end card */

const SW = 1080;
const SH = 1920;
// land: logo apni jagah; sub: Subscribe dabta hai; bell: bell hilti hai (awaaz sirf click). Jagah: YouTube Shorts ke
// nishaan neeche (~1500 px se) aur daen kinare par hote hain — sab cheezein beech mein, 1400 px se upar.
const SE = { dur: 3.4, cx: 540, cy: 720, r: 190, star: 310, land: 0.5, sub: 1.55, bell: 2.15, nameY: 1090, lineY: 1180, pill: { cx: 460, cy: 1330, w: 440, h: 104 }, bell2: { cx: 800, cy: 1330, r: 52 } };
const SE_CLICK = { sub: { x: SE.pill.cx + 56, y: SE.pill.cy + 20 }, bell: { x: SE.bell2.cx + 20, y: SE.bell2.cy + 24 } };
// card mein likhi line: lambi video se kati Short / akeli Short (steps/short.js END_LINE)
const SHORT_END_LINES = { video: 'Full video on the channel', solo: 'Subscribe for more animal facts' };

function shortEndCursor(t) {
  const K = [
    [SE.sub - 0.5, 900, 1560],
    [SE.sub - 0.08, SE_CLICK.sub.x, SE_CLICK.sub.y],
    [SE.sub + 0.2, SE_CLICK.sub.x, SE_CLICK.sub.y],
    [SE.bell - 0.08, SE_CLICK.bell.x, SE_CLICK.bell.y],
    [SE.bell + 0.25, SE_CLICK.bell.x, SE_CLICK.bell.y],
    [SE.bell + 0.75, 960, 1600],
  ];
  const p = glide(t, K);
  return p && { ...p, op: Math.min(prog(t, SE.sub - 0.5, 0.18), 1 - prog(t, SE.bell + 0.5, 0.25)) };
}

/** Short ke card ka frame (1080x1920, outro ki zubaan mein). A = shortEndLook(...) */
function shortEndFrame(t, A) {
  const dur = A.dur || SE.dur;
  const inn = easeOut(prog(t, 0, 0.18));
  const out = prog(t, dur - 0.25, 0.25);
  const starIn = easeInOut(prog(t, 0, 0.6));
  const pC = prog(t, 0.12, SE.land - 0.12 + 0.25);
  const nameIn = easeOut(prog(t, 0.6, 0.45));
  const lineIn = easeOut(prog(t, 0.8, 0.45));
  const eP = easeOut(prog(t, 0.9, 0.4));
  const eB = easeOut(prog(t, 0.98, 0.4));
  const size = fitSize(A.name, 900, 96, 0.5);
  const pS = prog(t, 2.35, 0.6);
  const shineX = pS > 0 && pS < 1 ? SE.cx - 520 + 1040 * easeInOut(pS) : null;
  const half = 40 + 560 * nameIn;
  const extra = `<clipPath id="lc"><circle cx="${SE.cx}" cy="${SE.cy}" r="${SE.r}"/></clipPath><mask id="wipe" maskUnits="userSpaceOnUse" x="0" y="0" width="${SW}" height="${SH}"><rect x="${f1(SE.cx - half)}" y="0" width="${f1(half * 2)}" height="${SH}" fill="url(#wg)"/></mask>`;
  let s = open(SW, SH) + fxDefs({ w: SW, h: SH, cx: SE.cx, cy: SE.cy, metalR: SE.star, metalA: 25 + t * 60, ...goldSpan(SE.nameY, size), shine: shineX, extra });
  s += fxBackdrop(t, { w: SW, h: SH, cx: SE.cx, cy: SE.cy, art: A.art, rays: A.rays }, { lit: 0.4 + 0.6 * easeOut(prog(t, 0, 0.5)), zoom: 1.05 + (0.08 * t) / dur, halo: 0.7 * easeOut(prog(t, SE.land - 0.1, 0.5)), dust: 1, lat: 0.09, spin: 4 });
  s += `<circle cx="${SE.cx}" cy="${SE.cy}" r="520" fill="url(#halo)" opacity="${f2(0.5 * starIn)}"/>`;
  s += starFx(SE.cx, SE.cy, SE.star, { draw: starIn, draw2: easeInOut(prog(t, 0.15, 0.6)), t, tips: easeOut(prog(t, SE.land + 0.1, 0.6)), inner: 258 / SE.star });
  s += logoFx(t, A.circle, SE.cx, SE.cy, SE.r, { op: easeOut(prog(t, 0.12, 0.25)), sc: 0.88 + 0.12 * easeBack(pC), glow: 0.55 + 0.45 * Math.pow(1 - prog(t, SE.land, 0.8), 2), ring: easeInOut(prog(t, SE.land - 0.1, 0.5)), bezel: easeOut(prog(t, SE.land + 0.15, 0.5)), comet: t > SE.land + 0.4 ? -90 + 200 * (t - SE.land - 0.4) : null, cometOp: prog(t, SE.land + 0.4, 0.25) * (1 - out), sheen: prog(t, SE.land + 0.3, 0.6) });
  // logo ke baithne par naram chamak
  const fl = 0.5 * Math.pow(1 - prog(t, SE.land, 0.5), 2) * prog(t, SE.land - 0.12, 0.12);
  if (fl > 0.01) s += `<circle cx="${SE.cx}" cy="${SE.cy}" r="760" fill="url(#flash)" opacity="${f2(fl)}"/>`;
  if (A.name && t >= 0.6) {
    const y = SE.nameY + 14 * (1 - nameIn);
    s += `<g mask="url(#wipe)" opacity="${f2(Math.min(1, nameIn * 1.6))}">${goldText(A.name, { x: SE.cx, y, size, ls: 2 + 6 * (1 - nameIn), shine: shineX !== null })}</g>`;
    if (shineX !== null) s += glint(shineX + 20, y - size * 0.62, 40 * Math.sin(Math.PI * pS), 0.9 * Math.sin(Math.PI * pS));
  }
  if (t >= 0.6) s += flankRule(SE.cx, SE.nameY + 38, 210, nameIn, nameIn);
  if (A.line && t >= 0.8) s += text(A.line, { x: SE.cx, y: SE.lineY + 8 * (1 - lineIn), size: fitSize(A.line, 900, 46, 0.55), family: SANS, weight: 600, fill: LOOK.cream, ls: 1, opacity: lineIn });
  if (t >= 0.9) {
    s += subscribeBtn(t, SE.pill, { at: SE.sub, e: eP });
    s += bellBtn(t, SE.bell2, { at: SE.bell, e: eB, swings: [[SE.bell + 0.02, 24]] });
    s += clickWaves(t, [[SE.sub, SE_CLICK.sub], [SE.bell, SE_CLICK.bell]], 100);
    s += cursorSvg(t, shortEndCursor(t), [SE.sub, SE.bell], 1.5);
  }
  s += `<rect width="${SW}" height="${SH}" fill="url(#vig)"/>`;
  const black = Math.max(1 - inn, out);
  if (black > 0.001) s += `<rect width="${SW}" height="${SH}" fill="#000" opacity="${f2(black)}"/>`;
  return s + '</svg>';
}

/* --------------------------------------------------------------- cards (ayat, hadees, naam) */

/** Captions aur Short ke hook title se bahar ki patti (captions.js freeBand jaisi) */
function band({ w, h }) {
  const fb = require('./captions').fxEvents.freeBand(h, h > w);
  return { top: fb.top, bottom: fb.bottom };
}

/** Ayat ka hawala: "Surah Yusuf 12:4" (kai ayat: "Surah Yusuf 12:4–5") — quran.ref / surah_no / ayah_from se */
function ayahRef(q = {}) {
  const [s0, a0 = ''] = String(q.ref || '').split(':');
  const s = q.surah_no || Number(s0) || '';
  const [x0, x1] = String(a0).split(/[-–]/);
  const from = q.ayah_from || Number(x0) || '';
  const to = q.ayah_to || Number(x1) || from;
  return `Surah ${q.surah_name ? `${clean(q.surah_name)} ` : ''}${s}:${from}${to && to !== from ? `–${to}` : ''}`;
}

// Arabic / Urdu ke dabbe ka andaza: em = harf ki ausat chaurai (font size ke hisse mein; harakat ki koi chaurai nahi),
// line = line ki unchai. Dabba isi andaze se: chhoti ayat bohat bari nahi hoti, lambi Pango ke andar chhoti (k)
const AYAH = { arabic: { em: 0.4, line: 1.9 }, urdu: { em: 0.38, line: 2.3 }, minK: 0.55 };
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/;
function textBoxH(str, boxW, px, m) {
  const len = [...String(str)].filter((c) => !MARKS.test(c)).length;
  const per = Math.max(4, Math.floor(boxW / (px * m.em)));
  return Math.ceil(len / per) * px * m.line;
}

/** Sunehri kinari wala gehra sabz panel (ayat): box + jaali + kinari */
function panelSvg(P, { fill = LOOK.deep, opacity = 0.9 } = {}) {
  return `<rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="10" fill="${fill}" opacity="${f2(opacity)}"/><rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" fill="url(#lat)" opacity="0.06"/>${frameSvg(P, { width: 3.5, gap: 12, star: 20 })}`;
}

/**
 * Ayat ka card (Contract 1: line.quran). Wapas { kind, w, h, title, ref, k, svg, texts, box, key }: svg = panel, kinari,
 * hawala (Latin, librsvg); texts = Arabic (Amiri Quran) aur Urdu tarjuma (Noto Nastaliq Urdu) ke dabbe — cardPng
 * unhein Pango (sharp text: HarfBuzz shaping, daayein se baayein, lafzon par toot) se likhta hai. k < 1: lambi ayat,
 * likhai itni chhoti.
 */
function ayahSpec(q = {}, size = { w: W, h: H }) {
  const { w, h } = size;
  const tall = h > w;
  const arabic = clean(q.arabic);
  const urdu = clean(q.urdu);
  const ref = ayahRef(q);
  const P = tall ? { x: 60, y: Math.round(h * 0.27), w: w - 120, h: Math.round(h * 0.64) } : { x: 150, y: 70, w: w - 300, h: h - 140 };
  const inner = { x: P.x + 70, w: P.w - 140 };
  const top = P.y + (tall ? 120 : 96);
  const refY = P.y + P.h - (tall ? 120 : 92);
  const room = refY - 64 - top;
  const aPx = tall ? 76 : 96;
  const uPx = tall ? 42 : 46;
  const gap = urdu ? 60 : 0;
  let aH = Math.max(aPx * AYAH.arabic.line, textBoxH(arabic, inner.w, aPx, AYAH.arabic));
  let uH = urdu ? Math.max(uPx * AYAH.urdu.line, textBoxH(urdu, inner.w, uPx, AYAH.urdu)) : 0;
  const k = Math.min(1, room / (aH + gap + uH));
  aH = Math.round(aH * k);
  uH = Math.round(uH * k);
  const y0 = top + Math.round((room - aH - gap - uH) / 2);
  const texts = [{ role: 'arabic', text: arabic, font: 'Amiri Quran', file: 'AmiriQuran-Regular.ttf', family: QURAN, px: aPx * k, color: LOOK.cream, box: { x: inner.x, y: y0, w: inner.w, h: aH } }];
  if (urdu) texts.push({ role: 'urdu', text: urdu, font: 'Noto Nastaliq Urdu', file: 'NotoNastaliqUrdu.ttf', family: "'Noto Nastaliq Urdu', serif", px: uPx * k, color: '#E9DFC9', box: { x: inner.x, y: y0 + aH + gap, w: inner.w, h: uH } });
  let svg = open(w, h) + defs() + backdrop(w, h, 0.08) + panelSvg(P);
  svg += `<path d="${starPoly(w / 2, P.y + (tall ? 62 : 50), 20, 22.5)}" fill="url(#gold)"/>`;
  svg += rule(w / 2, P.y + (tall ? 62 : 50), tall ? 240 : 380, 1, { opacity: 0.8 });
  if (urdu) svg += rule(w / 2, y0 + aH + gap / 2, tall ? 140 : 200, 1, { opacity: 0.55 });
  svg += text(ref, { x: w / 2, y: refY + 30, size: tall ? 44 : 46, family: SERIF, weight: 700, ls: 2, fill: LOOK.light });
  if (q.translator) svg += text(`Tarjuma: ${clean(q.translator)}`, { x: w / 2, y: refY + (tall ? 76 : 70), size: tall ? 24 : 22, family: SANS, weight: 500, fill: LOOK.cream, opacity: 0.7, ls: 1 });
  svg += '</svg>';
  return { kind: 'ayah', w, h, title: ref, ref, k: Math.round(k * 100) / 100, svg, texts, box: P, key: hashOf([ref, arabic, urdu, q.translator || '', w, h]) };
}

const BOOKS = { bukhari: 'Sahih Bukhari', muslim: 'Sahih Muslim', tirmidhi: "Jami' at-Tirmidhi", abudawud: 'Sunan Abu Dawud', nasai: "Sunan an-Nasa'i", ibnmajah: 'Sunan Ibn Majah', malik: 'Muwatta Imam Malik', ahmad: 'Musnad Ahmad', riyadussalihin: 'Riyad as-Salihin', nawawi: 'Arbaeen Nawawi' };
const bookName = (h = {}) => clean(h.book_name) || BOOKS[String(h.book || '').toLowerCase().replace(/[^a-z]/g, '')] || clean(h.book);

/*
 * Hadees ke panel ki kinari: bahar ki lakeer panel se HAD.frame px andar, andar wali HAD.gap px aur. Panel ki unchai
 * likhai se banti hai: sab se neeche ki likhai (darja dene wala) aur andar wali lakeer ke beech kam az kam HAD.clear px
 * (2026-12-18 ki pehli selftest: "(Imam Bukhari)" neeche ki lakeer par baitha tha).
 */
const HAD = { frame: 18, gap: 8, clear: 30 };

/**
 * Hadees ka card (Contract 1: line.hadith): kaghaz (parchment) jaisa panel — kitab ka naam, hadees ka number, darja
 * (grade) aur darja dene wala. Panel captions aur Short ke hook title se bahar (band). Sab likhai Latin (librsvg).
 * Wapas spec + panel (kaghaz ka dabba) aur inner (andar wali lakeer ka dabba).
 */
function hadithSpec(hd = {}, size = { w: W, h: H }) {
  const { w, h } = size;
  const tall = h > w;
  const book = bookName(hd);
  const num = String(hd.number ?? '').trim();
  const grade = clean(hd.grade);
  const grader = clean(hd.grader);
  const B = band(size);
  const pw = tall ? 900 : 1080;
  // naqsha panel ke oopar se (px): sitara, kitab, lakeer, number, darja ki patti, darja dene wala
  const starY = tall ? 92 : 80;
  const bookY = starY + (tall ? 110 : 96);
  const bookSize = fitSize(book, pw - 140, tall ? 78 : 80, 0.48);
  const ruleY = bookY + 34;
  const numY = num ? bookY + (tall ? 112 : 100) : null;
  let bottom = num ? numY + 12 : ruleY + 10;
  const pillY = grade ? (num ? numY : ruleY) + (tall ? 58 : 46) : null;
  if (grade) bottom = pillY + 56;
  const graderY = grade && grader ? pillY + 92 : null;
  if (graderY) bottom = graderY + 8;
  const ph = bottom + HAD.frame + HAD.gap + HAD.clear;
  const P = { x: Math.round((w - pw) / 2), y: Math.round(B.top + (B.bottom - B.top - ph) / 2), w: pw, h: ph };
  const outer = { x: P.x + HAD.frame, y: P.y + HAD.frame, w: P.w - 2 * HAD.frame, h: P.h - 2 * HAD.frame };
  const inner = { x: outer.x + HAD.gap, y: outer.y + HAD.gap, w: outer.w - 2 * HAD.gap, h: outer.h - 2 * HAD.gap };
  const cx = w / 2;
  let svg = open(w, h) + defs() + `<defs><linearGradient id="parch" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${LOOK.parch}"/><stop offset="0.6" stop-color="#E6D3A6"/><stop offset="1" stop-color="${LOOK.parch2}"/></linearGradient><radialGradient id="burn" cx="50%" cy="50%" r="70%"><stop offset="0.7" stop-color="#6B4A16" stop-opacity="0"/><stop offset="1" stop-color="#6B4A16" stop-opacity="0.35"/></radialGradient></defs>`;
  svg += backdrop(w, h, 0.09);
  svg += `<rect x="${P.x + 10}" y="${P.y + 14}" width="${P.w}" height="${P.h}" rx="8" fill="#000" opacity="0.35"/>`;
  svg += `<rect class="parchment" x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="8" fill="url(#parch)"/><rect x="${P.x}" y="${P.y}" width="${P.w}" height="${P.h}" rx="8" fill="url(#burn)"/>`;
  svg += frameSvg(outer, { color: LOOK.inkGold, width: 2.6, gap: HAD.gap, star: 14 }).replace(new RegExp(LOOK.deep, 'g'), LOOK.parch);
  svg += `<path d="${starPoly(cx, P.y + starY, 16, 22.5)}" fill="${LOOK.inkGold}"/>`;
  svg += text(book, { x: cx, y: P.y + bookY, size: bookSize, family: SERIF, weight: 700, fill: LOOK.ink, ls: 1 });
  svg += rule(cx, P.y + ruleY, tall ? 180 : 230, 1, { color: LOOK.inkGold });
  if (num) svg += text(`Hadees No. ${num}`, { x: cx, y: P.y + numY, size: tall ? 50 : 48, family: SERIF, weight: 600, fill: LOOK.ink });
  if (grade) {
    const label = `Darja: ${grade}`;
    const cw = Math.min(pw - 160, label.length * 19 + 70);
    svg += `<rect x="${f1(cx - cw / 2)}" y="${P.y + pillY}" width="${f1(cw)}" height="56" rx="28" fill="${LOOK.green}"/>`;
    svg += text(label, { x: cx, y: P.y + pillY + 38, size: 30, family: SANS, weight: 600, fill: LOOK.cream, ls: 1 });
    if (graderY) svg += text(`(${grader})`, { x: cx, y: P.y + graderY, size: 24, family: SANS, weight: 500, fill: LOOK.ink, opacity: 0.75 });
  }
  svg += '</svg>';
  return { kind: 'hadith', w, h, title: `${book}${num ? ` ${num}` : ''}${grade ? ` (${grade})` : ''}`, book, number: num, grade, svg, texts: [], box: { x: P.x, y: P.y, w: P.w, h: P.h + 14 }, panel: P, inner, key: hashOf([book, num, grade, grader, w, h]) };
}

/**
 * Naam ka card (shot "card:<Naam>"): kisi insaan ki tasveer kabhi nahi — channel ke rangon mein khushkhat jaisa naam
 * (Cormorant Garamond, sunehra), upar chhota sitara, neeche lakeer aur chhoti line (kaun / kab), poore frame ki kinari.
 */
function nameSpec({ name = '', sub = '' } = {}, size = { w: W, h: H }) {
  const { w, h } = size;
  const tall = h > w;
  const B = band(size);
  const nm = clean(name);
  const lines = nm.length > (tall ? 16 : 26) ? wrapText(nm, tall ? 16 : 26).slice(0, 2) : [nm];
  const base = tall ? 100 : 124;
  const fs2 = Math.min(...lines.map((l) => fitSize(l, w * 0.82, base, 0.5)));
  const subLines = sub ? wrapText(sub, tall ? 34 : 64).slice(0, 2) : [];
  const L = fs2 * 1.12;
  const blockH = 70 + lines.length * L + 40 + subLines.length * 46;
  const top = Math.round(B.top + (B.bottom - B.top - blockH) / 2);
  const cx = w / 2;
  let svg = open(w, h) + defs() + backdrop(w, h, 0.1);
  svg += `<circle cx="${cx}" cy="${f1(top + blockH / 2)}" r="${f1(tall ? 480 : 520)}" fill="url(#glow)" opacity="0.8"/>`;
  svg += star8(cx, top + blockH / 2, tall ? 420 : 460, { width: 1.6, opacity: 0.12, rot: 0 });
  svg += frameSvg({ x: 36, y: 36, w: w - 72, h: h - 72 }, { width: 3, gap: 10, star: 18, opacity: 0.85 });
  svg += `<path class="ornament" d="${starPoly(cx, top + 24, 22, 22.5)}" fill="url(#gold)"/>`;
  lines.forEach((l, i) => (svg += shadowText(l, { x: cx, y: top + 70 + (i + 0.82) * L, size: fs2, family: SERIF, weight: 600, ls: 2 })));
  const ry = top + 70 + lines.length * L + 22;
  svg += rule(cx, ry, tall ? 200 : 260, 1);
  subLines.forEach((l, i) => (svg += text(l, { x: cx, y: ry + 52 + i * 46, size: tall ? 32 : 34, family: SANS, weight: 500, fill: LOOK.cream, ls: 2, opacity: 0.92 })));
  svg += '</svg>';
  return { kind: 'card', w, h, title: nm, svg, texts: [], box: { x: 0, y: top - 8, w, h: blockH + 24 }, key: hashOf([nm, sub, w, h]) };
}

const hashOf = (parts) => crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 12);

/** Pango ke liye likhai: markup ke khaas harf escape, rang span mein */
const markup = (t) => `<span foreground="${t.color}">${escXml(t.text)}</span>`;

/** Pango na chale to SVG ki likhai (librsvg bhi Pango hi se shape karta hai): lafzon par lines, daayein se baayein */
function svgTextFallback(t) {
  const per = Math.max(6, Math.floor(t.box.w / (t.px * (t.role === 'urdu' ? AYAH.urdu.em : AYAH.arabic.em))));
  const lines = wrapText(t.text, per);
  const lh = t.box.h / Math.max(1, lines.length);
  const px = Math.min(t.px, lh / (t.role === 'urdu' ? AYAH.urdu.line : AYAH.arabic.line) * 1.05);
  return lines.map((l, i) => `<text x="${f1(t.box.x + t.box.w / 2)}" y="${f1(t.box.y + (i + 0.62) * lh)}" text-anchor="middle" direction="rtl" font-family="${t.family}" font-size="${f1(px)}" fill="${t.color}">${escXml(l)}</text>`).join('');
}

/**
 * Card ki PNG (spec = ayahSpec / hadithSpec / nameSpec) file mein. Arabic aur Urdu Pango se (sharp ka text input:
 * HarfBuzz shaping + FriBidi, box ke andar lafzon par toot aur khud fit). Pango na chale to SVG ki likhai.
 * Wapas { file, pango: [roles], fallback: [roles] }.
 */
/** Pango se likhai ki PNG (sharp text: HarfBuzz shaping, daayein se baayein, box mein khud size). t = { text, font, file, color, box } */
async function pangoText(t) {
  const sharp = require('sharp');
  const opts = { text: markup(t), font: t.font, width: Math.round(t.box.w), height: Math.round(t.box.h), align: 'centre', rgba: true, wrap: 'word' };
  if (fs.existsSync(fontFile(t.file))) opts.fontfile = fontFile(t.file);
  return sharp({ text: opts }).png().toBuffer({ resolveWithObject: true });
}

/** Bismillah ki likhai Pango se, ek dafa (bismFrame ka art): { uri, w, h } ya null (purani SVG likhai) */
async function bismArt({ w = W, h = H } = {}, font = { font: 'Amiri Quran', file: 'AmiriQuran-Regular.ttf' }) {
  try {
    const { data, info } = await pangoText({ text: BISMILLAH, ...font, color: LOOK.light, box: h > w ? BISM.box.tall : BISM.box.wide });
    return { uri: uri(data), w: info.width, h: info.height };
  } catch (e) {
    log(`brand: KHABARDAR — Bismillah Pango se nahi bani (${String(e.message).slice(0, 160)}) — SVG ki likhai`);
    return null;
  }
}

async function cardPng(spec, file) {
  const sharp = require('sharp');
  await brandFonts();
  const layers = [];
  const said = { pango: [], fallback: [] };
  let extra = '';
  for (const t of spec.texts || []) {
    if (!t.text) continue;
    try {
      const { data, info } = await pangoText(t);
      layers.push({ input: data, left: Math.max(0, Math.round(t.box.x + (t.box.w - info.width) / 2)), top: Math.max(0, Math.round(t.box.y + (t.box.h - info.height) / 2)) });
      said.pango.push(t.role);
    } catch (e) {
      log(`look card: ${t.role} Pango se nahi bana (${String(e.message).slice(0, 160)}) — SVG ki likhai`);
      extra += svgTextFallback(t);
      said.fallback.push(t.role);
    }
  }
  const svg = extra ? spec.svg.replace(/<\/svg>$/, `${extra}</svg>`) : spec.svg;
  await sharp(Buffer.from(svg)).composite(layers).png().toFile(file);
  return { file, ...said };
}

/* --------------------------------------------------------------- awaaz */

// Saare hisse poori lambai tak pad hote hain (amix beech mein volume na badle)
const fit = (dur) => `apad,atrim=0:${dur}`;
const ms = (sec) => Math.max(0, Math.round(sec * 1000));
const tone = (expr, d) => `aevalsrc=${expr}:s=44100:d=${f2(d)}`;
const noise = (color, d, a, seed = 7) => `anoisesrc=d=${f2(d)}:c=${color}:r=44100:a=${a}:seed=${seed}`;

/** Kai awaazein ek saath: add(source, us par filters) → done(aakhri filters). Video input 0 hai, awaazein 1 se. */
function mixer(dur) {
  const inputs = [];
  const chains = [];
  return {
    add(src, chain = '') {
      inputs.push('-f', 'lavfi', '-i', src);
      const n = chains.length + 1;
      chains.push(`[${n}:a]${chain ? `${chain},` : ''}${fit(dur)}[s${n}]`);
    },
    done(master) {
      return {
        inputs,
        graph: `${chains.join(';')};${chains.map((_, i) => `[s${i + 1}]`).join('')}amix=inputs=${chains.length}:duration=longest:dropout_transition=0:normalize=0,${master},aformat=sample_rates=44100:channel_layouts=stereo[a]`,
      };
    },
  };
}

/*
 * Ambience (malik: "bahut halki hawa, music bilkul nahi"). anoisesrc ka shor filters se: wind = bhoora shor, 500 Hz se
 * neeche, dheere dheere uthte jhonke; desert = gulabi shor 300–2500 Hz, lambi lehar; rain = gulabi shor 1.2–7 kHz
 * (barish ki sarsarahat). Satah: awaaz ki ausat se AMB.under dB neeche (render.js naapta hai); naap na ho to AMB.plain.
 * Mood se qisam (ambienceKind): epic → desert, serious → rain, baqi sab → wind.
 */
const AMB = { under: 28, plain: 0.03, min: 0.003, max: 0.12, fadeIn: 1.5, fadeOut: 1.5 };
const AMB_KINDS = {
  wind: (d, seed) => ({ src: noise('brown', d, 0.5, seed), chain: "lowpass=f=500,highpass=f=60,volume='0.55+0.45*sin(2*PI*0.11*t)*sin(2*PI*0.043*t+1.3)':eval=frame" }),
  desert: (d, seed) => ({ src: noise('pink', d, 0.5, seed), chain: "highpass=f=300,lowpass=f=2500,volume='0.6+0.4*sin(2*PI*0.07*t)':eval=frame" }),
  rain: (d, seed) => ({ src: noise('pink', d, 0.5, seed), chain: 'highpass=f=1200,lowpass=f=7000,volume=0.9' }),
};
const ambienceKind = (mood) => (mood === 'epic' ? 'desert' : mood === 'serious' ? 'rain' : 'wind');
const ambienceSource = (kind, dur, seed = 7) => (AMB_KINDS[kind] || AMB_KINDS.wind)(dur, seed);
/** Ambience ki gain: awaaz ki ausat (voiceDb) se AMB.under dB neeche. Wapas { gain, measured } */
function ambienceGain({ voiceDb, ambDb }) {
  const measured = [voiceDb, ambDb].every((x) => typeof x === 'number' && Number.isFinite(x)) && voiceDb > -60 && ambDb > -80;
  const gain = measured ? 10 ** ((voiceDb - AMB.under - ambDb) / 20) : AMB.plain;
  return { gain: Math.max(AMB.min, Math.min(AMB.max, gain)), measured };
}

const click = (M, at, g) => M.add(tone('0.5*sin(2*PI*1500*t)*exp(-120*t)+0.25*sin(2*PI*380*t)*exp(-70*t)', 0.12), `adelay=${ms(at)},volume=${f2(g)}`);
/*
 * Intro / outro ki awaaz sirf hawa se banti hai (anoisesrc ka shor, filters se): koi sur, koi saaz, koi ghanti nahi.
 * air = hawa ka ek jhonka: band = [neeche, oopar] Hz; rise = lambai ka kitna hissa uthne mein; flutter (Hz) = halki
 * thartharahat (chamak ke liye). Baqi sab (whoosh, swell, bloom, shimmer, tap) isi ke roop hain.
 */
const air = (M, at, len, g, { band = [250, 5200], rise = 0.6, color = 'pink', seed = 11, curve = 'exp', flutter = 0 } = {}) => {
  const up = Math.max(0.02, len * rise);
  M.add(noise(color, len, 0.6, seed), `highpass=f=${band[0]},lowpass=f=${band[1]},${flutter ? `tremolo=f=${flutter}:d=0.55,` : ''}afade=t=in:st=0:d=${f2(up)}:curve=${curve},afade=t=out:st=${f2(up)}:d=${f2(len - up)},adelay=${ms(at)},volume=${f2(g)}`);
};
const whoosh = (M, at, len, g) => air(M, at, len, g);
/** Uthti hui hawa jo `at` par poori hoti hai (sitara khinchte waqt): bhaari patti pehle, bareek baad mein — charhne ka ehsaas */
const swell = (M, at, len, g) => {
  air(M, at - len, len + 0.25, g, { band: [140, 1100], rise: len / (len + 0.25), seed: 21 });
  air(M, at - len * 0.72, len * 0.72 + 0.3, g * 0.6, { band: [1600, 7500], rise: (len * 0.72) / (len * 0.72 + 0.3), seed: 23 });
};
/** Roshni ka phootna: naram gehri saans (45–260 Hz; dhamaka nahi — dheere uth kar lambi utarti hai) + oopar bareek chamak */
const bloom = (M, at, g) => {
  air(M, at - 0.14, 1.9, g, { band: [45, 260], rise: 0.12, color: 'brown', seed: 31, curve: 'qsin' });
  air(M, at - 0.06, 1.5, g * 0.2, { band: [5000, 12000], rise: 0.1, color: 'white', seed: 33, curve: 'qsin', flutter: 11 });
};
/** Likhai par se guzarti chamak: bahut bareek, thartharati hawa */
const shimmer = (M, at, len, g) => air(M, at, len, g, { band: [6000, 13000], rise: 0.45, color: 'white', seed: 41, curve: 'qsin', flutter: 14 });
/** Button dabne ki naram "thap" (click ke saath): hawa ka chhota sa jhonka */
const tap = (M, at, g) => air(M, at, 0.26, g, { band: [1800, 8000], rise: 0.08, color: 'white', seed: 51, curve: 'qsin' });
const windBed = (M, dur, g) => {
  const s = ambienceSource('wind', dur, 5);
  M.add(s.src, `${s.chain},volume=${f2(g)}`);
};

/** Intro: halki hawa; sitara khinchte waqt hawa uthti hai, roshni ke phootne par naram saans, naam par whoosh, chamak par bareek hawa */
function introSound(dur) {
  const M = mixer(dur);
  windBed(M, dur, 0.3);
  swell(M, I.reveal, 1.35, 0.42);
  bloom(M, I.reveal, 0.8);
  whoosh(M, I.tName - 0.05, 0.95, 0.4);
  shimmer(M, I.tName + 1.05, 0.9, 0.13);
  return M.done(`afade=t=in:st=0:d=0.4,afade=t=out:st=${f2(dur - 0.6)}:d=0.6,alimiter=limit=0.9`);
}
/** Outro: hawa, logo par naram saans, Subscribe aur bell par do naram click (bell ki ghanti nahi), sarkhi ki chamak par bareek hawa */
function outroSound(dur) {
  const M = mixer(dur);
  windBed(M, dur, 0.28);
  whoosh(M, 0.2, 1.0, 0.3);
  bloom(M, 0.75, 0.45);
  click(M, O.sub, 0.6);
  tap(M, O.sub, 0.2);
  click(M, O.ring, 0.5);
  tap(M, O.ring, 0.16);
  shimmer(M, 6.0, 1.0, 0.11);
  return M.done(`afade=t=in:st=0:d=0.6,afade=t=out:st=${f2(dur - 1)}:d=1,alimiter=limit=0.9`);
}
/** Short ka card: hawa, logo ke aane ki whoosh aur naram saans, Subscribe aur bell ke click (ghanti nahi), aakhir mein fade */
function shortEndSound(dur = SE.dur) {
  const M = mixer(dur);
  windBed(M, dur, 0.26);
  whoosh(M, 0.02, SE.land + 0.1, 0.4);
  bloom(M, SE.land, 0.5);
  click(M, SE.sub, 0.7);
  tap(M, SE.sub, 0.22);
  click(M, SE.bell, 0.55);
  tap(M, SE.bell, 0.18);
  shimmer(M, 2.35, 0.6, 0.12);
  return M.done(`volume=1.2,afade=t=out:st=${f2(dur - 0.35)}:d=0.35,alimiter=limit=0.95`);
}
/** Bismillah: sirf ambience (render ki satah par) — ambience band ho to khamoshi */
function bismSound(dur, amb = null) {
  const M = mixer(dur);
  if (amb && amb.gain > 0) {
    const s = ambienceSource(amb.kind, dur, 3);
    M.add(s.src, `${s.chain},volume=${Number(amb.gain).toFixed(4)}`);
  } else M.add('anullsrc=r=44100:cl=mono', 'volume=0');
  return M.done(`afade=t=in:st=0:d=0.3,afade=t=out:st=${f2(dur - 0.3)}:d=0.3`);
}

/* --------------------------------------------------------------- jorna */

// Halki chamak (glow): sirf roshan hisse (sunehri lakeerein, likhai) dhundle ho kar apne upar "screen"
const GLOW = "format=gbrp,split[bm][bb];[bb]curves=all='0/0 0.55/0 1/1',gblur=sigma=16[bg];[bm][bg]blend=all_mode=screen:all_opacity=0.32,";

/**
 * Frames bana kar video. previews: in waqton (sec) ke frames `brand_preview_<kind>_<n>.jpg` naam se (brand action unhein
 * upload kar ke log mein link deta hai; selftest ke artifact mein aate hain); awaaz ki tasveer (spectrogram) aur level.
 */
async function build(dir, { kind, dur, frame, sound, out, previews }) {
  const sharp = require('sharp');
  const n = Math.round(dur * F.FPS);
  const name = (i) => `${kind}_f_${String(i).padStart(4, '0')}.jpg`;
  const t0 = Date.now();
  await pool(
    Array.from({ length: n }, (_, i) => i),
    3,
    async (i) => {
      await sharp(Buffer.from(frame(i / F.FPS))).jpeg({ quality: 93, chromaSubsampling: '4:4:4' }).toFile(path.join(dir, name(i)));
    },
  );
  const encode = (fx) =>
    F.run(['-framerate', String(F.FPS), '-i', `${kind}_f_%04d.jpg`, ...sound.inputs, '-filter_complex', `[0:v]${fx}format=yuv420p,gradfun=strength=1.2:radius=16[v];${sound.graph}`, '-map', '[v]', '-map', '[a]', '-t', String(dur), ...F.ENC_V(19), ...F.ENC_A, '-movflags', '+faststart', out], dir);
  let glow = true;
  await encode(GLOW).catch((e) => {
    glow = false;
    log(`brand: ${kind} chamak ke baghair (${String(e.message).slice(0, 200)})`);
    return encode('');
  });
  for (const [k, sec] of previews.entries()) {
    await F.run(['-ss', f2(Math.min(dur - 0.05, sec)), '-i', out, '-frames:v', '1', '-q:v', '3', '-update', '1', `brand_preview_${kind}_${k + 1}.jpg`], dir).catch((e) => log('brand preview', e.message));
  }
  await F.run(['-i', out, '-lavfi', 'showspectrumpic=s=1280x480:legend=0:scale=log', '-frames:v', '1', '-q:v', '4', '-update', '1', `brand_preview_${kind}_sound.jpg`], dir).catch((e) => log('brand awaaz ki tasveer', e.message));
  const vol = await F.run(['-loglevel', 'info', '-i', out, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], dir).catch(() => '');
  const level = ['mean_volume', 'max_volume'].map((k) => `${k.replace('_volume', '')} ${(new RegExp(`${k}: (-?[0-9.]+) dB`).exec(vol) || [])[1] || '?'} dB`).join(', ');
  await Promise.all(Array.from({ length: n }, (_, i) => fsp.unlink(path.join(dir, name(i))).catch(() => {})));
  log(`brand: ${kind} ${dur}s, ${n} frames, ${Math.round((Date.now() - t0) / 1000)}s mein${glow ? '' : ' (chamak nahi)'} | awaaz ${level}`);
  return out;
}

/** Logo gol kata hua (logo.js), data URI; na bane to null (sirf naam) */
async function logoUri(file, size) {
  if (!file) return null;
  try {
    return uri(await require('./logo').roundLogo(file, size));
  } catch (e) {
    log('brand logo', e.message);
    return null;
  }
}

// Hacky Tips (2026-12-21): intro, outro aur Short ka end card lib/hackyfx.js ka naya design (bulb, brush, paper plane).
// Purana 'noor' (sitara, sunehri dhaat) ke frame functions sirf purane tests ke liye pade hain. Yahan sirf jorna (build),
// fonts aur gol logo.
const HX = () => require('./hackyfx');
async function introArgs({ logo, name, tagline, dur = HX().I.dur }) {
  return { name: clean(name), tag: clean(tagline), logo: await logoUri(logo, 460), dur };
}
/** Intro (5 s). name = settings ka channel.name (kabhi yahan likha hua nahi) */
async function intro(dir, { logo, name, tagline, out, dur = HX().I.dur }) {
  require('sharp');
  await brandFonts();
  const A = await introArgs({ logo, name, tagline, dur });
  return build(dir, { kind: 'intro', dur, frame: (t) => HX().introFrame(t, A), sound: HX().introSound(dur), out, previews: [0.7, 1.0, 1.6, 2.2, 3.2] });
}

/** Bismillah ka card (2 s). amb = { kind, gain } (render ki ambience) ya null (khamoshi) */
async function bismillah(dir, { out, amb = null, dur = BISM.dur }) {
  require('sharp');
  await brandFonts();
  const art = await bismArt();
  const bg = (await artBackdrop(W, H, W / 2, H / 2)) || {};
  log(`brand: bismillah — ${art ? `Pango (Amiri Quran, ${art.w}x${art.h})` : 'SVG ki likhai (librsvg)'}${bg.art ? '' : ' — saada pas-e-manzar'}`);
  return build(dir, { kind: 'bismillah', dur, frame: (t) => bismFrame(t, { dur, art, bg: bg.art, rays: bg.rays }), sound: bismSound(dur, amb), out, previews: [0.9] });
}

/*
 * Muqabla (selftest / brand action): wahi Bismillah chaar tareeqon se, ek tasveer mein → brand_preview_look_bismcheck.jpg.
 * 1 SVG <text> Amiri Quran (purana raasta)  2 Pango Amiri Quran (naya)  3 Pango Amiri  4 SVG <text> Amiri.
 * Dekh kar batayein kis mein harakat harf ke qareeb hain (mushaf jaisi) — font badalna ek lafz ka kaam hai.
 */
async function bismCompare(dir) {
  const sharp = require('sharp');
  await brandFonts();
  const rowH = 260;
  const box = { w: 1400, h: 200 };
  const rows = [
    ['1  SVG <text> — Amiri Quran (purana)', 'svg', QURAN],
    ['2  Pango — Amiri Quran (naya)', 'pango', { font: 'Amiri Quran', file: 'AmiriQuran-Regular.ttf' }],
    ['3  Pango — Amiri', 'pango', { font: 'Amiri', file: 'Amiri-Regular.ttf' }],
    ['4  SVG <text> — Amiri', 'svg', ARABIC],
  ];
  let svg = open(W, H) + defs() + `<rect width="${W}" height="${H}" fill="${LOOK.green}"/>`;
  const layers = [];
  for (const [i, [label, way, font]] of rows.entries()) {
    const y0 = 20 + i * rowH;
    svg += text(label, { x: 40, y: y0 + 34, size: 26, family: SANS, weight: 600, fill: LOOK.cream, anchor: 'start' });
    svg += `<line x1="40" y1="${y0 + rowH - 6}" x2="${W - 40}" y2="${y0 + rowH - 6}" stroke="${LOOK.gold}" stroke-width="1" opacity="0.5"/>`;
    if (way === 'svg') svg += `<text x="${W / 2}" y="${y0 + 170}" text-anchor="middle" direction="rtl" xml:lang="ar" font-family="${font}" font-size="104" fill="${LOOK.light}">${BISMILLAH}</text>`;
    else {
      try {
        const { data, info } = await pangoText({ text: BISMILLAH, ...font, color: LOOK.light, box });
        layers.push({ input: data, left: Math.round((W - info.width) / 2), top: Math.round(y0 + 50 + (box.h - info.height) / 2) });
      } catch (e) {
        svg += text(`Pango nahi chala: ${String(e.message).slice(0, 80)}`, { x: W / 2, y: y0 + 150, size: 28, family: SANS, fill: LOOK.cream });
      }
    }
  }
  const out = path.join(dir, 'brand_preview_look_bismcheck.jpg');
  await sharp(Buffer.from(svg + '</svg>')).composite(layers).jpeg({ quality: 92 }).toFile(out);
  return out;
}

async function outroArgs({ logo, tease, dur = HX().O.dur }) {
  return { logo: await logoUri(logo, 340), teaseLines: wrapText(tease || 'Try one today and tell me in the comments!', 60).slice(0, 2), dur };
}
async function outro(dir, { logo, tease, out, dur = HX().O.dur }) {
  require('sharp');
  await brandFonts();
  const A = await outroArgs({ logo, tease, dur });
  return build(dir, { kind: 'outro', dur, frame: (t) => HX().outroFrame(t, A), sound: HX().outroSound(dur), out, previews: [1.6, 3.0, 3.8, 5.0, 8.0] });
}

/** Short ke card ke frames ke liye sab kuch, bane hue hisson se (tools/check-look.js isi se, bina sharp) */
function shortEndLook({ circle = null, art = null, rays = null, name, line, dur = SE.dur }) {
  return { circle, art, rays, name: clean(name), line: clean(line), dur, W: SW, H: SH };
}
async function shortEndArgs({ logo, name, line, dur = HX().SE.dur }) {
  return shortEndLook({ circle: await logoUri(logo, HX().SE.r * 2 + 20), name, line, dur });
}
/**
 * Short ka end card (1080x1920, SE.dur sec) — brand action dono qismon (SHORT_END_LINES) ke liye ek ek dafa banata hai;
 * render.js renderShort use Short ke aakhir mein jorta hai. kind: 'video' | 'solo' (frames aur preview ke naam).
 */
async function shortEnd(dir, { logo, name, kind = 'video', line = SHORT_END_LINES[kind], out, dur = HX().SE.dur }) {
  require('sharp');
  await brandFonts();
  const A = await shortEndArgs({ logo, name, line, dur });
  const previews = kind === 'video' ? [0.4, 0.9, 1.6, 2.4] : [0.9, 2.2];
  return build(dir, { kind: `shortend_${kind}`, dur, frame: (t) => HX().shortEndFrame(t, A), sound: HX().shortEndSound(dur), out, previews });
}

module.exports = { LOOK, assColor, BISMILLAH, THANKS, BISM, W, H, O, SE, SHORT_END_LINES, FONT_FILES, FONT_DIR, SERIF, DISPLAY, SANS, QURAN, ARABIC };
Object.assign(module.exports, { brandFonts, fontFile, star8, starPoly, latticePattern, defs, backdrop, frameSvg, rule, text, logoSvg, open, fitSize, wrapText });
Object.assign(module.exports, { intro, introArgs, introFrame, introSound, bismillah, bismFrame, bismSound, outro, outroArgs, outroFrame, outroSound });
Object.assign(module.exports, { shortEnd, shortEndArgs, shortEndLook, shortEndFrame, shortEndSound });
Object.assign(module.exports, { ayahRef, ayahSpec, hadithSpec, nameSpec, bookName, cardPng, AYAH, HAD, pangoText, bismArt, bismCompare });
Object.assign(module.exports, { AMB, AMB_KINDS, ambienceKind, ambienceSource, ambienceGain, mixer, build });
Object.assign(module.exports, { I, METAL, artBackdrop, fxDefs, fxBackdrop, starFx, logoFx, goldText, glint, subscribeBtn, bellBtn });
