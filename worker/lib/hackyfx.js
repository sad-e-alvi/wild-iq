'use strict';
/**
 * hackyfx.js — Hacky Tips ka apna intro, outro aur Short ka end card (2026-12-21). Malik: "ISLAMIC AUR DUSRY
 * DASHBAORD WALY SY ACHA BNANA HY", "BOHUT ACHA BNANA". Purana "noor" (sitara, sunehri dhaat, hawa) yahan nahi.
 * Zubaan logo se: kaala pas-e-manzar, chamakdar peela (#FFC814), safed doodle lakeerein, peela brush, bulb, paper plane.
 *
 *   intro (4 s)   paper plane dashed lakeer chhorta aata hai → bulb ki doodle khud banti hai → bulb jalta hai (ding),
 *                 kirnein → logo uchhal kar aata hai → baayein khisakta hai, peela brush rang bharta hai, us par channel
 *                 ka naam marker likhai mein → tagline (doosra hissa peela, neeche doodle lakeer) → chamak → andhera.
 *   outro (10 s)  YouTube end screen: baayein logo (subscribe element ke liye), "Thanks for watching!", end line,
 *                 Subscribe + bell (cursor dabata hai, bell par ding); daayein do khane "Watch next" (Studio mein
 *                 wahan agli videos lagti hain), peeli tape se chipke.
 *   shortEnd      Short ka end card (1080x1920, SE.dur): logo, brush par naam, line, Subscribe + bell (ungli ka tap).
 *
 * Sab kuch SVG (librsvg / sharp se JPG) — sirf woh cheezein jo librsvg theek banata hai: gradients, clipPath, pattern,
 * stroke-dasharray, polyline. Koi CSS animation / filter nahi. Lakeer ka "khud banna" = polyline ke nuqte kaat kar.
 * brandfx.js frames jorta hai (build), fonts utarta hai (Permanent Marker, Montserrat), logo gol karta hai.
 */
const { escXml } = require('./core');

const W = 1920;
const H = 1080;
const SW = 1080;
const SH = 1920;
// Wild IQ (2026-12-22): naye logo ke rang — gehra jungle sabz pas-e-manzar, sona (gold), safed. Naam purane rahe
// (black = pas-e-manzar, yellow = sona) taake baqi code wohi rahe.
const C = { black: '#04140B', ink: '#082417', card: '#0E3522', mid: '#165036', yellow: '#E9B54A', light: '#F2C96E', pale: '#FBEBC4', white: '#FFFFFF', grey: '#B5C8BB' };
const MARKER = "Montserrat, Anton, 'Noto Sans', sans-serif"; // Wild IQ: naam logo jaisa Montserrat (pehle brush likhai)
const SANS = "Montserrat, 'Noto Sans', 'DejaVu Sans', sans-serif";

/* ------------------------------------------------------------------ helpers */

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const prog = (t, start, len) => clamp01((t - start) / len);
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeBack = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2)); // aage ja kar wapas
const lerp = (a, b, p) => a + (b - a) * p;
const f1 = (n) => (Math.round(n * 10) / 10).toString();
const f2 = (n) => (Math.round(n * 100) / 100).toString();
const rad = (d) => (d * Math.PI) / 180;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const fitSize = (str, maxW, base, em = 0.55) => Math.min(base, maxW / Math.max(1, String(str).length * em));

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

const open = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;

function txt(str, { x, y, size, family = SANS, weight = 800, fill = C.white, anchor = 'middle', ls = 0, opacity = 1, extra = '' }) {
  if (!str || opacity <= 0.005) return '';
  return `<text x="${f1(x)}" y="${f1(y)}" font-family="${family}" font-size="${f1(size)}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${f1(ls)}" opacity="${f2(Math.min(1, opacity))}"${extra}>${escXml(str)}</text>`;
}

/** Polyline ki lambai aur us ka pehla hissa (p 0..1) — lakeer "khud banti" hai */
function polyLen(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
function polyPart(pts, p) {
  if (p >= 1) return pts;
  if (p <= 0) return [];
  const goal = polyLen(pts) * p;
  const out = [pts[0]];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (run + d >= goal) {
      const k = d ? (goal - run) / d : 0;
      out.push([lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k)]);
      return out;
    }
    run += d;
    out.push(pts[i]);
  }
  return out;
}
const ptsAttr = (pts) => pts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ');
function line(pts, p, { color = C.white, width = 6, opacity = 1, dash = '' } = {}) {
  const part = polyPart(pts, p);
  if (part.length < 2 || opacity <= 0.005) return '';
  return `<polyline points="${ptsAttr(part)}" fill="none" stroke="${color}" stroke-width="${f1(width)}" stroke-linecap="round" stroke-linejoin="round" opacity="${f2(opacity)}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}
const arcPts = (cx, cy, r, a0, a1, n = 48) => Array.from({ length: n + 1 }, (_, i) => {
  const a = rad(lerp(a0, a1, i / n));
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});
const bezPts = (P0, P1, P2, P3, n = 60) => Array.from({ length: n + 1 }, (_, i) => {
  const u = i / n;
  const v = 1 - u;
  return [0, 1].map((k) => v * v * v * P0[k] + 3 * v * v * u * P1[k] + 3 * v * u * u * P2[k] + u * u * u * P3[k]);
});
const bezAt = (P0, P1, P2, P3, u) => {
  const v = 1 - u;
  const p = [0, 1].map((k) => v * v * v * P0[k] + 3 * v * v * u * P1[k] + 3 * v * u * u * P2[k] + u * u * u * P3[k]);
  const d = [0, 1].map((k) => 3 * v * v * (P1[k] - P0[k]) + 6 * v * u * (P2[k] - P1[k]) + 3 * u * u * (P3[k] - P2[k]));
  return { x: p[0], y: p[1], ang: (Math.atan2(d[1], d[0]) * 180) / Math.PI };
};

/** Chaar nok wali chamak (doodle sparkle) */
function sparkle(x, y, size, op, { color = C.white, rot = 0 } = {}) {
  if (op < 0.02 || size < 2) return '';
  const s = size;
  const w = s * 0.18;
  return `<path transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(rot)})" d="M0,${f1(-s)} Q${f1(w)},${f1(-w)} ${f1(s)},0 Q${f1(w)},${f1(w)} 0,${f1(s)} Q${f1(-w)},${f1(w)} ${f1(-s)},0 Q${f1(-w)},${f1(-w)} 0,${f1(-s)} Z" fill="${color}" opacity="${f2(Math.min(1, op))}"/>`;
}

/* ------------------------------------------------------------------ mushtarka defs + pas-e-manzar */

function defs({ w, h, gx, gy, gr = 700, extra = '' }) {
  return `<defs>
<pattern id="dots" width="44" height="44" patternUnits="userSpaceOnUse"><circle cx="22" cy="22" r="2" fill="#FFFFFF" opacity="0.09"/></pattern>
<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${f1(gx)}" cy="${f1(gy)}" r="${f1(gr)}"><stop offset="0" stop-color="${C.yellow}" stop-opacity="0.34"/><stop offset="0.35" stop-color="${C.yellow}" stop-opacity="0.12"/><stop offset="1" stop-color="${C.yellow}" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" gradientUnits="userSpaceOnUse" cx="${f1(w / 2)}" cy="${f1(h / 2)}" r="${f1(Math.hypot(w, h) * 0.58)}"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.85"/></radialGradient>
<radialGradient id="soft"><stop offset="0" stop-color="${C.light}" stop-opacity="0.9"/><stop offset="0.4" stop-color="${C.yellow}" stop-opacity="0.35"/><stop offset="1" stop-color="${C.yellow}" stop-opacity="0"/></radialGradient>
<radialGradient id="flash"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.95"/><stop offset="0.3" stop-color="${C.pale}" stop-opacity="0.5"/><stop offset="1" stop-color="${C.yellow}" stop-opacity="0"/></radialGradient>
<linearGradient id="brush" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6D485"/><stop offset="0.55" stop-color="${C.yellow}"/><stop offset="1" stop-color="#C98E22"/></linearGradient>
<linearGradient id="btn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F2C96E"/><stop offset="1" stop-color="#D49A2A"/></linearGradient>
<linearGradient id="sheen" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
${extra}</defs>`;
}
/** Kaala pas-e-manzar: nuqton ki jaali (dots) aur peeli roshni (glow: logo / bulb ke peeche) */
function backdrop(w, h, { dots = 1, glow = 1 } = {}) {
  let s = `<rect width="${w}" height="${h}" fill="${C.black}"/>`;
  if (glow > 0.005) s += `<rect width="${w}" height="${h}" fill="url(#glow)" opacity="${f2(glow)}"/>`;
  if (dots > 0.005) s += `<rect width="${w}" height="${h}" fill="url(#dots)" opacity="${f2(dots)}"/>`;
  return s;
}
const vignette = (w, h) => `<rect width="${w}" height="${h}" fill="url(#vig)"/>`;
const fade = (w, h, k) => (k > 0.001 ? `<rect width="${w}" height="${h}" fill="#000" opacity="${f2(Math.min(1, k))}"/>` : '');

/* ------------------------------------------------------------------ doodles */

/**
 * Wild IQ (2026-12-22): bulb ki jagah PAW (jaanwar ka panja) — naam "bulb" hi raha taake intro ka waqt aur sab bulane
 * wale wohi rahen. Apne markaz (0,0) par, size ~ 1: gaddi (pad) neeche, chaar ungliyan upar. draw = gaddi ki lakeer,
 * draw2 = ungliyan ek ek kar ke, lit = sone se bharna, rays = upar chamak ki kirnein.
 */
const BULB = (() => {
  const pad = [...bezPts([0, -8], [44, -8], [74, 34], [66, 62], 18), ...bezPts([66, 62], [58, 84], [26, 80], [0, 72], 14), ...bezPts([0, 72], [-26, 80], [-58, 84], [-66, 62], 14), ...bezPts([-66, 62], [-74, 34], [-44, -8], [0, -8], 18)];
  const toe = (cx, cy, rx, ry, rot) => Array.from({ length: 37 }, (_, i) => {
    const t = rad(i * 10);
    const r = rad(rot);
    const x = rx * Math.cos(t);
    const y = ry * Math.sin(t);
    return [cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)];
  });
  const toes = [toe(-62, -26, 17, 23, -28), toe(-24, -58, 18, 25, -10), toe(24, -58, 18, 25, 10), toe(62, -26, 17, 23, 28)];
  const rays = [-150, -120, -90, -60, -30].map((a) => ({ a, r0: 110, r1: 150 }));
  return { pad, toes, rays, cy: -10 };
})();
/** Paw: draw 0..1 (gaddi), draw2 0..1 (ungliyan), lit 0..1 (sona bharta hai), rays 0..1 */
function bulb(x, y, k, { draw = 1, draw2 = 1, lit = 0, rays = 0, op = 1, width = 7 } = {}) {
  if (op <= 0.005) return '';
  const tr = (pts) => pts.map(([a, b]) => [x + a * k, y + b * k]);
  let s = `<g opacity="${f2(op)}">`;
  if (lit > 0.005) {
    s += `<circle cx="${f1(x)}" cy="${f1(y + BULB.cy * k)}" r="${f1(260 * k)}" fill="url(#soft)" opacity="${f2(0.8 * lit)}"/>`;
    s += `<path d="M${ptsAttr(tr(BULB.pad))} Z" fill="url(#brush)" opacity="${f2(lit)}"/>`;
    BULB.toes.forEach((t, i) => (s += `<path d="M${ptsAttr(tr(t))} Z" fill="url(#brush)" opacity="${f2(clamp01(lit * 1.5 - i * 0.12))}"/>`));
  }
  const col = lit > 0.5 ? C.ink : C.white;
  s += line(tr(BULB.pad), draw, { width, color: col });
  BULB.toes.forEach((t, i) => (s += line(tr(t), clamp01(draw2 * 4 - i), { width: width * 0.85, color: col })));
  if (rays > 0.005) {
    for (const [i, r] of BULB.rays.entries()) {
      const p = easeOut(clamp01(rays * 1.6 - i * 0.12));
      if (p <= 0) continue;
      const a = rad(r.a);
      const cy = y + BULB.cy * k;
      const r0 = r.r0 * k;
      const r1 = lerp(r.r0 + 6, r.r1, p) * k;
      s += `<line x1="${f1(x + r0 * Math.cos(a))}" y1="${f1(cy + r0 * Math.sin(a))}" x2="${f1(x + r1 * Math.cos(a))}" y2="${f1(cy + r1 * Math.sin(a))}" stroke="${C.yellow}" stroke-width="${f1(width * 1.15)}" stroke-linecap="round" opacity="${f2(Math.min(1, p * 1.4))}"/>`;
    }
  }
  return s + '</g>';
}

/** Paper plane (logo ke kone wala): nok aage (rot = darje) */
function plane(x, y, size, rot, op = 1) {
  if (op <= 0.005) return '';
  const s = size;
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(rot)})" opacity="${f2(op)}"><path d="M${f1(s)},0 L${f1(-s)},${f1(-s * 0.62)} L${f1(-s * 0.45)},0 L${f1(-s)},${f1(s * 0.62)} Z" fill="${C.ink}" stroke="${C.white}" stroke-width="${f1(s * 0.09)}" stroke-linejoin="round"/><path d="M${f1(s)},0 L${f1(-s * 0.45)},0" stroke="${C.white}" stroke-width="${f1(s * 0.07)}" stroke-linecap="round"/></g>`;
}

const BRUSHES = new Map();
/**
 * Peela brush (logo ke "Tips" ke neeche jaisa): kinare halke lehrate, dono siron par bal (bristles). Ek dafa banta hai
 * (seed se, har frame mein wahi). Wapas { body (path d), streaks [{x, y, w, h}] } — local: x 0..w, y -h/2..h/2.
 */
function brushShape(w, h, seed = 7) {
  const key = `${w}x${h}@${seed}`;
  if (BRUSHES.has(key)) return BRUSHES.get(key);
  const R = rng(seed);
  const top = [];
  const bot = [];
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const x = (w * i) / n;
    const wob = Math.sin(i * 0.9 + 1) * h * 0.025;
    top.push([x, -h / 2 + wob + (R() - 0.5) * h * 0.05]);
    bot.push([x, h / 2 + wob * 0.6 + (R() - 0.5) * h * 0.05]);
  }
  // siron par daante (bal): daayan sira aage, baayan peeche
  const teeth = (x0, dir) => {
    const pts = [];
    const m = 7;
    for (let j = 0; j <= m; j++) {
      const y = -h / 2 + (h * j) / m;
      pts.push([x0 + dir * (j % 2 ? h * (0.1 + R() * 0.12) : h * (0.02 + R() * 0.05)), y]);
    }
    return pts;
  };
  const right = teeth(w, 1);
  const left = teeth(0, -1).reverse();
  const body = `M${ptsAttr([...top, ...right, ...bot.reverse(), ...left])} Z`;
  const streaks = [];
  for (let k = 0; k < 6; k++) {
    const sw = h * (0.25 + R() * 0.5);
    streaks.push({ x: w + h * 0.12 + R() * h * 0.2, y: -h / 2 + R() * h * 0.92, w: sw, h: 3 + R() * 7 });
    streaks.push({ x: -h * 0.12 - R() * h * 0.2 - sw * 0.6, y: -h / 2 + R() * h * 0.92, w: sw * 0.6, h: 3 + R() * 6 });
  }
  const shape = { body, streaks };
  BRUSHES.set(key, shape);
  return shape;
}
/**
 * Brush ka rang bharna: p 0..1 (baayein se daayein). B = { x, y (beech), w, h, tilt }. id = clipPath ka naam (frame mein
 * aik dafa). Wapas { defs, svg }: defs → <defs> mein, svg → frame mein.
 */
function brush(B, p, id = 'bclip') {
  if (p <= 0.001) return { defs: '', svg: '' };
  const S = brushShape(B.w, B.h, B.seed || 7);
  const reach = -B.h * 0.6 + (B.w + B.h * 1.4) * easeOut(p);
  const defsStr = `<clipPath id="${id}"><rect x="${f1(-B.h)}" y="${f1(-B.h)}" width="${f1(Math.max(0, reach + B.h))}" height="${f1(B.h * 2)}"/></clipPath>`;
  let svg = `<g transform="translate(${f1(B.x)} ${f1(B.y)}) rotate(${f1(B.tilt || 0)})"><g clip-path="url(#${id})">`;
  svg += `<path d="${S.body}" fill="#000" opacity="0.45" transform="translate(6 10)"/>`;
  svg += `<path d="${S.body}" fill="url(#brush)"/>`;
  for (const st of S.streaks) svg += `<rect x="${f1(st.x)}" y="${f1(st.y)}" width="${f1(st.w)}" height="${f1(st.h)}" rx="${f1(st.h / 2)}" fill="${C.yellow}" opacity="0.85"/>`;
  svg += '</g></g>';
  return { defs: defsStr, svg };
}

/** Gol logo + peeli ring + chamak. o: { op, sc, ring 0..1, comet (darje | null), clipId } */
function logoRing(uri, cx, cy, r, { op = 1, sc = 1, ring = 1, comet = null, glow = 1, sheen = null, clipId = 'lc' } = {}) {
  if (op <= 0.005) return { defs: '', svg: '' };
  const rr = r + 12;
  const circ = 2 * Math.PI * rr;
  const defsStr = `<clipPath id="${clipId}"><circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}"/></clipPath>`;
  let s = `<g transform="translate(${f1(cx)} ${f1(cy)}) scale(${sc.toFixed(4)}) translate(${f1(-cx)} ${f1(-cy)})" opacity="${f2(op)}">`;
  if (glow > 0.005) s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r * 1.9)}" fill="url(#soft)" opacity="${f2(0.55 * glow)}"/>`;
  s += `<circle cx="${f1(cx)}" cy="${f1(cy + 10)}" r="${f1(rr + 6)}" fill="#000" opacity="0.55"/>`;
  s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r + 2)}" fill="${C.ink}"/>`;
  if (uri) s += `<g clip-path="url(#${clipId})"><image x="${f1(cx - r)}" y="${f1(cy - r)}" width="${f1(2 * r)}" height="${f1(2 * r)}" xlink:href="${uri}"/></g>`;
  else s += bulb(cx, cy + r * 0.25, r / 150, { lit: 1, rays: 1 });
  if (sheen !== null && sheen > 0 && sheen < 1) {
    const bx = cx - r - 200 + (2 * r + 400) * easeInOut(sheen);
    s += `<g clip-path="url(#${clipId})"><rect x="${f1(bx - 70)}" y="${f1(cy - r - 20)}" width="140" height="${f1(2 * r + 40)}" fill="url(#sheen)" transform="skewX(-18)"/></g>`;
  }
  if (ring > 0.005) {
    const dash = ring < 0.999 ? ` stroke-dasharray="${f1(circ * ring)} ${f1(circ)}" transform="rotate(-90 ${f1(cx)} ${f1(cy)})"` : '';
    s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr)}" fill="none" stroke="${C.yellow}" stroke-width="8" stroke-linecap="round"${dash}/>`;
  }
  if (comet !== null) {
    for (const [len, wd, o2] of [[0.18, 4, 0.25], [0.09, 6, 0.55], [0.03, 8, 1]]) {
      s += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(rr)}" fill="none" stroke="#FFFFFF" stroke-opacity="${o2}" stroke-width="${wd}" stroke-linecap="round" stroke-dasharray="${f1(circ * len)} ${f1(circ * (1 - len))}" transform="rotate(${f2(comet - 360 * len)} ${f1(cx)} ${f1(cy)})"/>`;
    }
    s += sparkle(cx + rr * Math.cos(rad(comet)), cy + rr * Math.sin(rad(comet)), 26, 0.95);
  }
  return { defs: defsStr, svg: s + '</g>' };
}

/* ------------------------------------------------------------------ buttons, cursor, tap */

function press(t, at) {
  const d = t - at;
  if (d < 0 || d > 0.42) return 1;
  return d < 0.09 ? 1 - 0.08 * (d / 0.09) : 0.92 + 0.08 * easeBack((d - 0.09) / 0.33);
}
const swing = (d, amp) => (d < 0 ? 0 : amp * Math.sin(2 * Math.PI * 3.4 * d) * Math.exp(-2.4 * d));

/** Subscribe: peela → click (at) par gehra + "SUBSCRIBED" aur peela tick. p = { cx, cy, w, h }; e = aane ki pragati */
function subscribeBtn(t, p, { at, e, idle = 1 }) {
  const { cx, cy, w, h } = p;
  if (e <= 0.001) return '';
  const sub = prog(t, at + 0.02, 0.12);
  const box = `x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}"`;
  let s = `<g opacity="${f2(Math.min(1, e * 1.5))}" transform="translate(${f1(cx)} ${f1(cy + 40 * (1 - e))}) scale(${(press(t, at) * idle * (0.7 + 0.3 * easeBack(e))).toFixed(4)})">`;
  s += `<rect x="${f1(-w / 2)}" y="${f1(-h / 2 + 10)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(h / 2)}" fill="#000" opacity="0.5"/>`;
  if (sub < 1) {
    s += `<g opacity="${f2(1 - sub)}"><rect ${box} fill="url(#btn)"/>`;
    s += `<path d="M${f1(-w / 2 + h * 0.36)},${f1(-h * 0.17)} l${f1(h * 0.3)},${f1(h * 0.17)} l${f1(-h * 0.3)},${f1(h * 0.17)} Z" fill="${C.black}"/>`;
    s += `${txt('SUBSCRIBE', { x: h * 0.22, y: h * 0.13, size: h * 0.36, weight: 800, fill: C.black, ls: 2 })}</g>`;
  }
  if (sub > 0) {
    s += `<g opacity="${f2(sub)}"><rect ${box} fill="${C.mid}" stroke="${C.yellow}" stroke-width="4"/>`;
    s += `<path d="M${f1(-w / 2 + h * 0.34)},${f1(h * 0.02)} l${f1(h * 0.12)},${f1(h * 0.13)} l${f1(h * 0.24)},${f1(-h * 0.27)}" fill="none" stroke="${C.yellow}" stroke-width="${f1(h * 0.08)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `${txt('SUBSCRIBED', { x: h * 0.24, y: h * 0.12, size: h * 0.32, weight: 800, fill: C.white, ls: 2 })}</g>`;
  }
  return s + '</g>';
}

/** Bell: gehra gol, peela bell → click par peela gol, kaala bell, jhoolta hai (ding ki awaaz soundOf mein) */
function bellBtn(t, b, { at, e, swings = [] }) {
  const { cx, cy, r } = b;
  if (e <= 0.001) return '';
  const on = prog(t, at + 0.02, 0.12);
  const ang = swings.reduce((a, [s0, amp]) => a + swing(t - s0, amp), 0);
  let s = `<g opacity="${f2(Math.min(1, e * 1.5))}" transform="translate(${f1(cx)} ${f1(cy + 40 * (1 - e))}) scale(${(press(t, at) * (0.7 + 0.3 * easeBack(e))).toFixed(4)})">`;
  s += `<circle cy="10" r="${f1(r)}" fill="#000" opacity="0.5"/>`;
  s += `<circle r="${f1(r)}" fill="${C.mid}" stroke="${C.yellow}" stroke-width="4"/>`;
  if (on > 0) s += `<circle r="${f1(r)}" fill="url(#btn)" opacity="${f2(on)}"/>`;
  s += `<g transform="translate(0 -2) rotate(${f2(ang)} 0 -24) scale(${f2((r / 48) * 0.8)})" fill="${on > 0.5 ? C.black : C.yellow}">`;
  s += '<path d="M0,-30 c-3.5,0 -6,2.5 -6,6 v1.5 c-10,3.5 -16,12.5 -16,24 v13 l-7,9 v3 h58 v-3 l-7,-9 v-13 c0,-11.5 -6,-20.5 -16,-24 v-1.5 c0,-3.5 -2.5,-6 -6,-6 z"/><path d="M-8,30 a8,8 0 0 0 16,0 z"/></g>';
  for (const [s0] of swings) {
    for (let j = 0; j < 2; j++) {
      const p = (t - s0 - 0.04 - 0.14 * j) / 0.8;
      if (p <= 0 || p >= 1) continue;
      const rr = r + 12 + 46 * p;
      for (const mid of [-30, 210]) {
        const a1 = rad(mid - 24);
        const a2 = rad(mid + 24);
        s += `<path d="M${f1(rr * Math.cos(a1))},${f1(rr * Math.sin(a1))} A${f1(rr)},${f1(rr)} 0 0 1 ${f1(rr * Math.cos(a2))},${f1(rr * Math.sin(a2))}" fill="none" stroke="${C.yellow}" stroke-width="${f1(6 - 3 * p)}" stroke-linecap="round" opacity="${f2(1 - p)}"/>`;
      }
    }
  }
  return s + '</g>';
}

/** Cursor ka raasta: K = [[waqt, x, y], …] */
function glide(t, K) {
  if (t <= K[0][0] || t >= K[K.length - 1][0]) return null;
  let i = 0;
  while (t > K[i + 1][0]) i++;
  const e = easeInOut((t - K[i][0]) / (K[i + 1][0] - K[i][0]));
  return { x: lerp(K[i][1], K[i + 1][1], e), y: lerp(K[i][2], K[i + 1][2], e) };
}
function cursorSvg(t, cur, clicks, k = 1.3) {
  if (!cur || cur.op <= 0.01) return '';
  const down = clicks.some((at) => t >= at - 0.05 && t < at + 0.12) ? 0.86 : 1;
  const arrow = 'M0,0 L0,46 L12,35 L20,54 L28,50 L20,32 L36,32 Z';
  return `<g opacity="${f2(cur.op)}" transform="translate(${f1(cur.x)} ${f1(cur.y)}) scale(${(k * down).toFixed(3)})"><path d="${arrow}" fill="#000" opacity="0.5" transform="translate(4 6)"/><path d="${arrow}" fill="#FFFFFF" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/></g>`;
}
function clickWaves(t, list, size = 90) {
  let s = '';
  for (const [at, { x, y }] of list) {
    const p = (t - at) / 0.5;
    if (p > 0 && p < 1) s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(10 + size * easeOut(p))}" fill="none" stroke="${C.yellow}" stroke-width="${f1(5 * (1 - p) + 0.5)}" opacity="${f2(0.9 * (1 - p))}"/>`;
  }
  return s;
}
/** Phone par ungli ka tap: halka safed daira aata hai, dabta hai, lehar */
function fingerTap(t, at, x, y, r = 44) {
  const pre = prog(t, at - 0.22, 0.2);
  const post = prog(t, at + 0.12, 0.25);
  const op = pre * (1 - post);
  let s = '';
  if (op > 0.01) s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * (t >= at - 0.03 && t < at + 0.12 ? 0.8 : 1))}" fill="#FFFFFF" opacity="${f2(0.38 * op)}" stroke="#FFFFFF" stroke-opacity="${f2(0.7 * op)}" stroke-width="3"/>`;
  return s + clickWaves(t, [[at, { x, y }]], 110);
}

/* ------------------------------------------------------------------ intro */

// Waqt (sec) aur jagah. Logo pehle beech mein (logo0), phir baayein (logo1); brush daayein, us par naam; neeche tagline.
const I = {
  dur: 4,
  plane: [0.05, 0.6],
  bulb: { x: 960, y: 520, k: 1.6 },
  draw: [0.42, 0.42],
  draw2: [0.62, 0.28],
  lit: 0.92,
  pop: 1.05,
  logo0: { cx: 960, cy: 500, r: 230 },
  logo1: { cx: 480, cy: 500, r: 200 },
  slide: [1.35, 0.55],
  swipe: { x: 750, y: 452, w: 880, h: 196, tilt: -4, seed: 11 },
  swipeT: [1.5, 0.42],
  nameT: [1.72, 0.42],
  tag: { x: 770, y1: 640, y2: 712, size: 54 },
  tagT: [2.15, 0.45],
  out: [3.6, 0.4],
};
const PLANE = { P0: [-80, 880], P1: [420, 1010], P2: [520, 200], P3: [870, 380] };
/** Tagline do hisson mein (logo jaisa: "Small Tricks," safed / "Big Difference!" peela) */
function tagParts(tag) {
  const s = clean(tag);
  const i = s.indexOf(',');
  if (i > 0 && i < s.length - 2) return [s.slice(0, i + 1), s.slice(i + 1).trim()];
  return [s, ''];
}

/** Intro ka frame. A = { name, tag, logo (data URI | null), dur } */
function introFrame(t, A) {
  const dur = A.dur || I.dur;
  const out = prog(t, dur - (I.out[1]), I.out[1]);
  const pLogo = prog(t, I.pop - 0.05, 0.38);
  const pSlide = easeInOut(prog(t, I.slide[0], I.slide[1]));
  const L = {
    cx: lerp(I.logo0.cx, I.logo1.cx, pSlide),
    cy: lerp(I.logo0.cy, I.logo1.cy, pSlide),
    r: lerp(I.logo0.r, I.logo1.r, pSlide),
  };
  const lit = prog(t, I.lit - 0.04, 0.1);
  const glowX = t < I.pop ? I.bulb.x : L.cx;
  const sw = brush(I.swipe, prog(t, I.swipeT[0], I.swipeT[1]), 'bclip');
  const nameIn = prog(t, I.nameT[0], I.nameT[1]);
  const name = clean(A.name);
  const nameSize = fitSize(name, I.swipe.w - 90, 150, 0.56);
  const comet = t > 2.4 && t < 3.5 ? -90 + 330 * easeInOut(prog(t, 2.4, 1.1)) : null;
  const lr = A.logo !== undefined ? logoRing(A.logo, L.cx, L.cy, L.r, { op: Math.min(1, pLogo * 3), sc: 0.35 + 0.65 * easeBack(pLogo), ring: easeInOut(prog(t, I.pop + 0.1, 0.5)), comet, glow: 0.6 + 0.4 * Math.pow(1 - prog(t, I.pop, 0.8), 2), sheen: t > 2.9 && t < 3.6 ? prog(t, 2.9, 0.6) : null }) : { defs: '', svg: '' };
  const nameClip = `<clipPath id="nclip"><rect x="${f1(I.swipe.x - 40)}" y="${f1(I.swipe.y - 200)}" width="${f1(Math.max(0, (I.swipe.w + 80) * easeOut(nameIn)))}" height="400"/></clipPath>`;
  let s = open(W, H) + defs({ w: W, h: H, gx: glowX, gy: t < I.pop ? I.bulb.y - 50 : L.cy, gr: 760, extra: sw.defs + lr.defs + nameClip });
  const push = 1 + 0.03 * easeInOut(prog(t, 1.4, 2.2)) + 0.07 * easeInOut(out);
  s += backdrop(W, H, { dots: easeOut(prog(t, 0, 0.5)), glow: Math.max(0.25 * prog(t, 0.2, 0.5), lit) });
  s += `<g transform="translate(${W / 2} ${H / 2}) scale(${push.toFixed(4)}) translate(${-W / 2} ${-H / 2})">`;
  // 1. paper plane aur us ki dashed lakeer
  const pP = prog(t, I.plane[0], I.plane[1]);
  if (pP > 0 && t < 1.2) {
    const trail = bezPts(PLANE.P0, PLANE.P1, PLANE.P2, PLANE.P3, 80);
    const tOp = 1 - prog(t, 0.8, 0.35);
    s += line(trail, easeInOut(pP), { width: 5, color: C.white, opacity: 0.75 * tOp, dash: '16 14' });
    const at = bezAt(PLANE.P0, PLANE.P1, PLANE.P2, PLANE.P3, easeInOut(pP));
    s += plane(at.x, at.y, 34, at.ang, 1 - prog(t, I.plane[0] + I.plane[1] - 0.06, 0.08));
    const pf = prog(t, I.plane[0] + I.plane[1] - 0.06, 0.3);
    if (pf > 0 && pf < 1) s += sparkle(PLANE.P3[0], PLANE.P3[1], 40 * Math.sin(Math.PI * pf), 1, { color: C.yellow, rot: 20 });
  }
  // 2. bulb: banta hai, jalta hai, kirnein — logo ke aate hi bara ho kar roshni mein ghul jata hai
  if (t < I.pop + 0.35) {
    const gone = prog(t, I.pop - 0.05, 0.3);
    s += bulb(I.bulb.x, I.bulb.y, I.bulb.k * (1 + 0.5 * gone), { draw: easeInOut(prog(t, I.draw[0], I.draw[1])), draw2: easeInOut(prog(t, I.draw2[0], I.draw2[1])), lit, rays: prog(t, I.lit, 0.3), op: 1 - gone });
  }
  // roshni ka phootna (logo ke aane par)
  const fl = Math.sin(Math.PI * prog(t, I.pop - 0.08, 0.5));
  if (fl > 0.01) s += `<circle cx="${I.bulb.x}" cy="${I.bulb.y - 50}" r="${f1(700 * (0.5 + 0.5 * prog(t, I.pop - 0.08, 0.5)))}" fill="url(#flash)" opacity="${f2(0.85 * fl)}"/>`;
  // 3. brush + naam
  s += sw.svg;
  if (name && nameIn > 0) {
    const ny = I.swipe.y + nameSize * 0.34;
    s += `<g transform="rotate(${I.swipe.tilt} ${I.swipe.x + I.swipe.w / 2} ${I.swipe.y})" clip-path="url(#nclip)">`;
    s += txt(name, { x: I.swipe.x + I.swipe.w / 2, y: ny, size: nameSize, family: MARKER, weight: 900, fill: C.black, ls: 0 });
    s += '</g>';
  }
  // 4. logo
  s += lr.svg;
  // 5. tagline: do lines neeche se uthti hain; doosri peeli, us ke neeche doodle lakeer
  const [t1, t2] = tagParts(A.tag);
  const a1 = easeOut(prog(t, I.tagT[0], I.tagT[1]));
  const a2 = easeOut(prog(t, I.tagT[0] + 0.15, I.tagT[1]));
  const ts = fitSize(t1.length > t2.length ? t1 : t2, 860, I.tag.size, 0.62);
  if (t1) s += txt(t1, { x: I.tag.x, y: I.tag.y1 + 24 * (1 - a1), size: ts, anchor: 'start', fill: C.white, opacity: a1 });
  if (t2) {
    s += txt(t2, { x: I.tag.x, y: I.tag.y2 + 24 * (1 - a2), size: ts, anchor: 'start', fill: C.yellow, opacity: a2 });
    const uw = t2.length * ts * 0.6;
    const ul = bezPts([I.tag.x, I.tag.y2 + 22], [I.tag.x + uw * 0.3, I.tag.y2 + 32], [I.tag.x + uw * 0.7, I.tag.y2 + 14], [I.tag.x + uw, I.tag.y2 + 24], 30);
    s += line(ul, easeInOut(prog(t, I.tagT[0] + 0.45, 0.35)), { width: 7, color: C.white });
  }
  // 6. chamak (sparkles) brush ke kinaron par
  if (t > 2.0) {
    const tw = (k) => 0.6 + 0.4 * Math.sin(t * 5 + k * 2.1);
    const pS = easeOut(prog(t, 2.0, 0.35));
    s += sparkle(I.swipe.x + I.swipe.w + 30, I.swipe.y - 120, 30 * pS * tw(0), pS, { color: C.yellow });
    s += sparkle(I.swipe.x + I.swipe.w + 80, I.swipe.y - 60, 16 * pS * tw(1), pS);
    s += sparkle(I.swipe.x + 40, I.swipe.y - 140, 18 * pS * tw(2), pS);
    s += sparkle(I.logo1.cx + I.logo1.r * 0.95, I.logo1.cy + I.logo1.r * 0.95, 22 * pS * tw(3), pS, { color: C.yellow });
  }
  s += '</g>';
  s += vignette(W, H);
  s += fade(W, H, Math.max(1 - prog(t, 0, 0.15), out));
  return s + '</svg>';
}

/* ------------------------------------------------------------------ outro (end screen) */

// Beech mein: logo, shukriya, end line, Subscribe + bell. "Watch next" ke khane nahi (malik 2026-12-21: "ya na aye").
const O = {
  dur: 10,
  cx: 960,
  cy: 330,
  r: 165,
  thanksY: 610,
  thanksSize: 64,
  teaseY: 672,
  pill: { cx: 895, cy: 850, w: 400, h: 100 },
  bell: { cx: 1175, cy: 850, r: 50 },
  boxes: [],
  sub: 3.4,
  ring: 4.6,
  ring2: 7.4,
};
const O_CLICK = { sub: { x: O.pill.cx + 40, y: O.pill.cy + 18 }, bell: { x: O.bell.cx + 16, y: O.bell.cy + 20 } };
function outroCursor(t) {
  const K = [[O.sub - 1.0, 1500, 1060], [O.sub - 0.1, O_CLICK.sub.x, O_CLICK.sub.y], [O.sub + 0.4, O_CLICK.sub.x, O_CLICK.sub.y], [O.ring - 0.12, O_CLICK.bell.x, O_CLICK.bell.y], [O.ring + 0.35, O_CLICK.bell.x, O_CLICK.bell.y], [O.ring + 1.2, 1500, 1100]];
  const p = glide(t, K);
  return p && { ...p, op: Math.min(prog(t, O.sub - 1.0, 0.3), 1 - prog(t, O.ring + 0.85, 0.35)) };
}
/** Peeli tape ka tukra (kone par chipka): x, y = markaz, ang = darje, e = chipakne ki pragati */
function tape(x, y, ang, e, w = 150, h = 44) {
  if (e <= 0.001) return '';
  const sc = 1.25 - 0.25 * easeOut(e);
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(ang)}) scale(${f2(sc)})" opacity="${f2(Math.min(1, e * 2))}"><rect x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${w}" height="${h}" fill="${C.yellow}" opacity="0.92"/><path d="M${f1(-w / 2)},${f1(-h / 2)} l-6,8 l6,8 l-6,8 l6,8 l-6,${f1(h - 32)} l6,0 Z M${f1(w / 2)},${f1(-h / 2)} l6,8 l-6,8 l6,8 l-6,8 l6,${f1(h - 32)} l-6,0 Z" fill="${C.yellow}" opacity="0.92"/></g>`;
}
/** "Watch next" ka khana: dashed kinara, beech mein play ka nishan; YouTube us par agli video lagata hai */
function nextBox(t, b, i) {
  const e = easeOut(prog(t, b.at, 0.5));
  if (e <= 0.001) return '';
  const dx = 260 * (1 - e);
  let s = `<g transform="translate(${f1(dx)} 0)" opacity="${f2(e)}">`;
  s += `<rect x="${b.x + 10}" y="${b.y + 14}" width="${b.w}" height="${b.h}" rx="22" fill="#000" opacity="0.6"/>`;
  s += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="22" fill="${C.card}" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="3" stroke-dasharray="18 12"/>`;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  s += `<circle cx="${cx}" cy="${cy}" r="58" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="5"/><path d="M${cx - 18},${cy - 28} L${cx + 30},${cy} L${cx - 18},${cy + 28} Z" fill="#FFFFFF" opacity="0.22"/>`;
  s += '</g>';
  s += tape(b.x + dx + 30, b.y + 18, -32, prog(t, b.at + 0.4, 0.18));
  s += tape(b.x + b.w + dx - 30, b.y + b.h - 18, -32, prog(t, b.at + 0.48, 0.18));
  if (i === 0) {
    const lp = easeOut(prog(t, b.at + 0.55, 0.35));
    s += `<g opacity="${f2(lp)}" transform="translate(${b.x + 210} ${b.y - 8}) rotate(-3) scale(${f2(0.8 + 0.2 * easeBack(lp))})"><rect x="-150" y="-40" width="300" height="80" rx="8" fill="${C.yellow}"/>${txt('Watch next', { x: 0, y: 17, size: 46, family: MARKER, weight: 400, fill: C.black })}</g>`;
  }
  return s;
}
/** Outro ka frame. A = { logo (data URI | null), teaseLines, dur } */
function outroFrame(t, A) {
  const dur = A.dur || O.dur;
  const out = prog(t, dur - 0.7, 0.7);
  const pL = prog(t, 0.15, 0.4);
  const comet = t > 5.6 && t < 7.0 ? -90 + 360 * easeInOut(prog(t, 5.6, 1.4)) : null;
  const lr = logoRing(A.logo, O.cx, O.cy, O.r, { op: Math.min(1, pL * 3), sc: 0.4 + 0.6 * easeBack(pL), ring: easeInOut(prog(t, 0.35, 0.6)), comet, glow: 0.7 });
  let s = open(W, H) + defs({ w: W, h: H, gx: O.cx, gy: O.cy, gr: 700, extra: lr.defs });
  s += backdrop(W, H, { dots: easeOut(prog(t, 0, 0.5)), glow: easeOut(prog(t, 0.15, 0.6)) });
  O.boxes.forEach((b, i) => (s += nextBox(t, b, i)));
  s += lr.svg;
  const th = easeOut(prog(t, 0.75, 0.45));
  s += txt('Thanks for watching!', { x: O.cx, y: O.thanksY + 20 * (1 - th), size: O.thanksSize * 1.25, family: MARKER, weight: 900, fill: C.white, opacity: th });
  const te = easeOut(prog(t, 1.15, 0.45));
  (A.teaseLines || []).slice(0, 2).forEach((ln, i) => (s += txt(ln, { x: O.cx, y: O.teaseY + i * 44 + 14 * (1 - te), size: 36, weight: 600, fill: C.grey, opacity: te })));
  const eP = easeOut(prog(t, 1.6, 0.45));
  const eB = easeOut(prog(t, 1.75, 0.45));
  const idle = t > 2.3 && t < O.sub ? 1 + 0.035 * Math.pow(Math.max(0, Math.sin((t - 2.3) * Math.PI * 2)), 4) : 1;
  s += subscribeBtn(t, O.pill, { at: O.sub, e: eP, idle });
  s += bellBtn(t, O.bell, { at: O.ring, e: eB, swings: [[O.ring + 0.02, 26], [O.ring2, 14]] });
  // chamak
  if (t > 1.2) {
    const tw = (k) => 0.6 + 0.4 * Math.sin(t * 4 + k * 2.3);
    s += sparkle(O.cx + O.r + 40, O.cy - O.r + 10, 26 * tw(0), 1, { color: C.yellow });
    s += sparkle(O.cx - O.r - 30, O.cy + O.r - 30, 16 * tw(1), 0.9);
    s += sparkle(O.cx + 560, O.thanksY - 90, 20 * tw(2), 0.9, { color: C.yellow });
    s += sparkle(O.cx - 560, O.thanksY - 30, 14 * tw(3), 0.8);
  }
  s += clickWaves(t, [[O.sub, O_CLICK.sub], [O.ring, O_CLICK.bell]]);
  s += cursorSvg(t, outroCursor(t), [O.sub, O.ring]);
  s += vignette(W, H);
  s += fade(W, H, Math.max(1 - prog(t, 0, 0.3), out));
  return s + '</svg>';
}

/* ------------------------------------------------------------------ Short ka end card */

// YouTube Shorts ke apne nishan neeche (~1500 px se) aur daen kinare par: sab kuch beech mein, 1400 px se upar.
const SE = {
  dur: 3.0,
  cx: 540,
  cy: 620,
  r: 210,
  land: 0.35,
  swipe: { x: 110, y: 1000, w: 860, h: 180, tilt: -4, seed: 23 },
  lineY: 1185,
  pill: { cx: 430, cy: 1320, w: 440, h: 104 },
  bell2: { cx: 790, cy: 1320, r: 54 },
  sub: 1.5,
  bell: 2.05,
};
const SE_CLICK = { sub: { x: SE.pill.cx + 40, y: SE.pill.cy }, bell: { x: SE.bell2.cx, y: SE.bell2.cy } };
const SHORT_END_LINES = { video: 'Full video on the channel', solo: 'Subscribe for more animal facts' };

/** Short ke card ka frame (1080x1920). A = { circle (logo data URI | null), name, line, dur } */
function shortEndFrame(t, A) {
  const dur = A.dur || SE.dur;
  const out = prog(t, dur - 0.25, 0.25);
  const pL = prog(t, 0.02, SE.land);
  const lr = logoRing(A.circle, SE.cx, SE.cy, SE.r, { op: Math.min(1, pL * 3), sc: 0.35 + 0.65 * easeBack(pL), ring: easeInOut(prog(t, 0.2, 0.4)), glow: 0.75, comet: t > 2.1 ? -90 + 300 * prog(t, 2.1, 0.8) : null });
  const sw = brush(SE.swipe, prog(t, 0.35, 0.35), 'sclip');
  const name = clean(A.name);
  const nameIn = prog(t, 0.5, 0.35);
  const size = fitSize(name, SE.swipe.w - 90, 140, 0.56);
  const nameClip = `<clipPath id="nclip"><rect x="${f1(SE.swipe.x - 40)}" y="${f1(SE.swipe.y - 200)}" width="${f1(Math.max(0, (SE.swipe.w + 80) * easeOut(nameIn)))}" height="400"/></clipPath>`;
  let s = open(SW, SH) + defs({ w: SW, h: SH, gx: SE.cx, gy: SE.cy, gr: 900, extra: sw.defs + lr.defs + nameClip });
  s += backdrop(SW, SH, { dots: 1, glow: easeOut(prog(t, 0, 0.3)) });
  const fl = Math.sin(Math.PI * prog(t, SE.land - 0.12, 0.4));
  if (fl > 0.01) s += `<circle cx="${SE.cx}" cy="${SE.cy}" r="700" fill="url(#flash)" opacity="${f2(0.55 * fl)}"/>`;
  s += lr.svg;
  s += sw.svg;
  if (name && nameIn > 0) {
    s += `<g transform="rotate(${SE.swipe.tilt} ${SE.swipe.x + SE.swipe.w / 2} ${SE.swipe.y})" clip-path="url(#nclip)">${txt(name, { x: SE.swipe.x + SE.swipe.w / 2, y: SE.swipe.y + size * 0.34, size, family: MARKER, weight: 900, fill: C.black, ls: 0 })}</g>`;
  }
  const li = easeOut(prog(t, 0.75, 0.35));
  if (A.line) s += txt(clean(A.line), { x: SE.cx, y: SE.lineY + 16 * (1 - li), size: fitSize(A.line, 900, 52, 0.6), weight: 800, fill: C.white, opacity: li });
  s += subscribeBtn(t, SE.pill, { at: SE.sub, e: easeOut(prog(t, 0.9, 0.35)) });
  s += bellBtn(t, SE.bell2, { at: SE.bell, e: easeOut(prog(t, 1.0, 0.35)), swings: [[SE.bell + 0.02, 26]] });
  s += fingerTap(t, SE.sub, SE_CLICK.sub.x, SE_CLICK.sub.y);
  s += fingerTap(t, SE.bell, SE_CLICK.bell.x, SE_CLICK.bell.y);
  if (t > 0.9) {
    const tw = (k) => 0.6 + 0.4 * Math.sin(t * 6 + k * 2.3);
    s += sparkle(SE.cx + SE.r + 30, SE.cy - SE.r + 20, 30 * tw(0), 1, { color: C.yellow });
    s += sparkle(SE.cx - SE.r - 20, SE.cy + SE.r - 50, 18 * tw(1), 0.9);
    s += sparkle(SE.swipe.x + SE.swipe.w + 10, SE.swipe.y - 110, 20 * tw(2), 0.9, { color: C.yellow });
  }
  s += vignette(SW, SH);
  s += fade(SW, SH, Math.max(1 - prog(t, 0, 0.08), out));
  return s + '</svg>';
}

/* ------------------------------------------------------------------ awaaz (sirf code se: koi music file nahi) */

const ms = (sec) => Math.max(0, Math.round(sec * 1000));
const tone = (expr, d) => `aevalsrc=${expr}:s=44100:d=${f2(d)}`;
const noise = (color, d, a, seed = 7) => `anoisesrc=d=${f2(d)}:c=${color}:r=44100:a=${a}:seed=${seed}`;
/** Hawa ka jhonka (whoosh / swish): band Hz, rise = uthne ka hissa */
const air = (M, at, len, g, { band = [300, 6000], rise = 0.5, color = 'pink', seed = 11 } = {}) => {
  const up = Math.max(0.02, len * rise);
  M.add(noise(color, len, 0.6, seed), `highpass=f=${band[0]},lowpass=f=${band[1]},afade=t=in:st=0:d=${f2(up)}:curve=exp,afade=t=out:st=${f2(up)}:d=${f2(len - up)},adelay=${ms(at)},volume=${f2(g)}`);
};
/** Button ka click */
const click = (M, at, g) => M.add(tone('0.5*sin(2*PI*1500*t)*exp(-120*t)+0.25*sin(2*PI*380*t)*exp(-70*t)', 0.12), `adelay=${ms(at)},volume=${f2(g)}`);
/** "Pop" (logo ka aana): neeche girta sur, foran khatam */
const pop = (M, at, g) => M.add(tone('0.7*sin(2*PI*(520*t-1300*t*t))*exp(-26*t)', 0.2), `adelay=${ms(at)},volume=${f2(g)}`);
/** Halka "thump" (zor ka ehsaas, dhamaka nahi) */
const thump = (M, at, g) => M.add(tone('0.8*sin(2*PI*(110*t-120*t*t))*exp(-11*t)', 0.45), `adelay=${ms(at)},volume=${f2(g)}`);
/** Bulb / bell ki "ding": do saaf sur, lambi utarti */
const ding = (M, at, g, f = 1318.5) => M.add(tone(`0.38*sin(2*PI*${f}*t)*exp(-5*t)+0.16*sin(2*PI*${f * 2}*t)*exp(-8*t)+0.08*sin(2*PI*${f * 3.01}*t)*exp(-12*t)`, 1.4), `adelay=${ms(at)},volume=${f2(g)}`);
/** Tape ka chipakna: chhota, khurdura shor */
const slap = (M, at, g, seed = 61) => M.add(noise('white', 0.09, 0.7, seed), `highpass=f=900,lowpass=f=7000,afade=t=out:st=0.01:d=0.08,adelay=${ms(at)},volume=${f2(g)}`);

/*
 * Apni dhun (malik 2026-12-21: "tone bhi achi lagao dono mai", "music free wala", "monetize ka msla na aye"): har sur
 * yahin code se banta hai (aevalsrc: sine + harmonics, exp decay) — kisi aur ka gaana / sample / music file nahi, is liye
 * YouTube Content ID ka koi claim nahi ho sakta. 120 BPM (beat 0.5 s), C major, khushgawar: C – Am – F – G.
 */
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI number → Hz (C4 = 60)
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (name) => {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  return 12 * (Number(m[3]) + 1) + NOTE[m[1]] + (m[2] ? 1 : 0);
};
/** Pluck (ukulele / marimba jaisa): naram shuru, jaldi utarta; d = utarne ki raftaar */
const pluck = (M, at, name, g, { d = 7, len = 0.9 } = {}) => {
  const f = hz(midi(name)).toFixed(2);
  M.add(tone(`(1-exp(-300*t))*(0.5*sin(2*PI*${f}*t)*exp(-${d}*t)+0.22*sin(2*PI*${f}*2*t)*exp(-${(d * 1.7).toFixed(1)}*t)+0.07*sin(2*PI*${f}*3*t)*exp(-${(d * 2.6).toFixed(1)}*t))`, len), `adelay=${ms(at)},volume=${f2(g)}`);
};
/** Bass: gol neecha sur */
const bass = (M, at, name, g, len = 0.45) => {
  const f = hz(midi(name)).toFixed(2);
  M.add(tone(`(1-exp(-150*t))*(0.8*sin(2*PI*${f}*t)+0.15*sin(2*PI*${f}*2*t))*exp(-3.2*t)`, len), `adelay=${ms(at)},volume=${f2(g)}`);
};
/** Kick (beat): chhota neecha thap */
const kick = (M, at, g) => M.add(tone('0.9*sin(2*PI*(150*t-260*t*t))*exp(-16*t)', 0.25), `adelay=${ms(at)},volume=${f2(g)}`);
/** Hi-hat: bareek chhota shor */
const hat = (M, at, g, seed = 81) => M.add(noise('white', 0.05, 0.6, seed), `highpass=f=7500,afade=t=out:st=0.005:d=0.045,adelay=${ms(at)},volume=${f2(g)}`);
/** Clap (beat 2 / 4): khula shor, beech ki patti */
const clap = (M, at, g, seed = 91) => M.add(noise('white', 0.12, 0.7, seed), `highpass=f=1100,lowpass=f=6000,afade=t=out:st=0.01:d=0.11,adelay=${ms(at)},volume=${f2(g)}`);
/** Chord (teen sur ek saath, naram) */
const CHORDS = { C: ['C4', 'E4', 'G4'], Am: ['A3', 'C4', 'E4'], F: ['F3', 'A3', 'C4'], G: ['G3', 'B3', 'D4'] };
const ROOT = { C: 'C2', Am: 'A1', F: 'F2', G: 'G2' };
const chord = (M, at, c, g, d = 3) => CHORDS[c].forEach((n) => pluck(M, at, n, g, { d, len: 1.4 }));

function introSound(dur = I.dur) {
  const M = require('./brandfx').mixer(dur);
  // dhun 1: plane aur bulb ke saath charhta arpeggio (bulb ki ding usi sur mein: E6)
  ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => pluck(M, 0.12 + i * 0.2, n, 0.16 + i * 0.03, { d: 9, len: 0.6 }));
  // dhun 2: logo ke "pop" par C chord + bass + kick; phir chhota groove (C – F – G – C) aur hook
  chord(M, I.pop, 'C', 0.2);
  bass(M, I.pop, 'C2', 0.5);
  const beats = [I.pop, 1.55, 2.05, 2.55, 3.05];
  beats.forEach((b, i) => kick(M, b, i ? 0.5 : 0.3));
  [1.8, 2.3, 2.8, 3.3].forEach((b, i) => hat(M, b, 0.18, 81 + i));
  [2.05, 3.05].forEach((b, i) => clap(M, b, 0.22, 91 + i));
  [['F', 2.05], ['G', 2.55], ['C', 3.05]].forEach(([c, b]) => {
    chord(M, b, c, 0.14);
    bass(M, b, ROOT[c], 0.42);
  });
  [['G5', 1.55], ['A5', 1.8], ['G5', 2.05], ['E5', 2.3], ['D5', 2.55], ['G5', 2.8], ['C6', 3.05]].forEach(([n, b]) => pluck(M, b, n, 0.22, { d: 6, len: 0.8 }));
  air(M, I.plane[0], I.plane[1] + 0.1, 0.32, { band: [500, 7000], rise: 0.6, seed: 13 });
  ding(M, I.lit, 0.55);
  pop(M, I.pop, 0.45);
  thump(M, I.pop, 0.3);
  air(M, I.swipeT[0] - 0.05, 0.45, 0.42, { band: [900, 8000], rise: 0.35, color: 'white', seed: 17 });
  air(M, I.slide[0], 0.5, 0.18, { band: [200, 2500], rise: 0.5, seed: 19 });
  ding(M, 2.95, 0.12, 2637);
  return M.done(`afade=t=out:st=${f2(dur - 0.45)}:d=0.45,alimiter=limit=0.9`);
}
function outroSound(dur = O.dur) {
  const M = require('./brandfx').mixer(dur);
  // halka khushgawar groove poore outro mein: C – Am – F – G (har chord 2 s), arpeggio, bass, kick / hat; aakhir mein C
  const prog4 = ['C', 'Am', 'F', 'G'];
  const ARP = { C: ['C5', 'E5', 'G5', 'E5'], Am: ['A4', 'C5', 'E5', 'C5'], F: ['F4', 'A4', 'C5', 'A4'], G: ['G4', 'B4', 'D5', 'B4'] };
  for (let bar = 0; bar * 2 < dur - 1.0; bar++) {
    const c = bar * 2 >= dur - 2.2 ? 'C' : prog4[bar % 4];
    const t0 = 0.3 + bar * 2;
    chord(M, t0, c, 0.09, 2.2);
    bass(M, t0, ROOT[c], 0.36, 0.9);
    bass(M, t0 + 1, ROOT[c], 0.28, 0.6);
    for (let k = 0; k < 8; k++) {
      const at = t0 + k * 0.25;
      if (at > dur - 0.9) break;
      pluck(M, at, ARP[c][k % 4], 0.1, { d: 9, len: 0.5 });
    }
    [0, 1].forEach((b) => kick(M, t0 + b, 0.38));
    [0.5, 1.5].forEach((b, i) => hat(M, t0 + b, 0.12, 101 + bar * 2 + i));
  }
  pop(M, 0.2, 0.55);
  O.boxes.forEach((b, i) => {
    air(M, b.at, 0.45, 0.22, { band: [400, 6000], rise: 0.4, seed: 23 + i });
    slap(M, b.at + 0.4, 0.35, 61 + i);
    slap(M, b.at + 0.48, 0.3, 71 + i);
  });
  click(M, O.sub, 0.6);
  click(M, O.ring, 0.5);
  ding(M, O.ring + 0.03, 0.4, 1760);
  return M.done(`afade=t=in:st=0:d=0.2,afade=t=out:st=${f2(dur - 0.8)}:d=0.8,alimiter=limit=0.9`);
}
function shortEndSound(dur = SE.dur) {
  const M = require('./brandfx').mixer(dur);
  // chhoti dhun (intro wala hook, chhota): C chord par pop, phir G – C
  chord(M, 0.05, 'C', 0.16);
  bass(M, 0.05, 'C2', 0.45);
  [['G5', 0.55], ['A5', 0.8], ['G5', 1.05], ['C6', 1.3]].forEach(([n, b]) => pluck(M, b, n, 0.18, { d: 6, len: 0.8 }));
  [0.05, 1.05, 2.05].forEach((b) => kick(M, b, 0.4));
  chord(M, 1.05, 'G', 0.1);
  chord(M, 2.05, 'C', 0.1);
  pop(M, 0.05, 0.5);
  thump(M, 0.05, 0.25);
  air(M, 0.33, 0.4, 0.4, { band: [900, 8000], rise: 0.35, color: 'white', seed: 29 });
  click(M, SE.sub, 0.7);
  click(M, SE.bell, 0.55);
  ding(M, SE.bell + 0.03, 0.35, 1760);
  return M.done(`volume=1.15,afade=t=out:st=${f2(dur - 0.3)}:d=0.3,alimiter=limit=0.95`);
}

module.exports = {
  C, MARKER, SANS, W, H, SW, SH, I, O, SE, SHORT_END_LINES, O_CLICK, SE_CLICK,
  introFrame, outroFrame, shortEndFrame, introSound, outroSound, shortEndSound,
  brush, brushShape, bulb, plane, logoRing, sparkle, subscribeBtn, bellBtn, tagParts, polyPart, polyLen,
};
