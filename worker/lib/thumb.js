'use strict';
/**
 * thumb.js — thumbnail (1280x720 JPEG), sharp se. Naya roop (package C, 2026-12-18):
 *   har thumbnail par: ek bari AI ka manzar poori screen par (video ke apne manzar, naya AI nahi), code se likha chhota
 *   title, HAR thumbnail par ek hi sabz-sunehri frame (brandfx.frameSvg, geometric kone), channel ka logo, channel ka
 *   naam (settings.channel.name se). Chehra, asli insaan ki tasveer, laal daira / teer, list ki pattiyan nahi.
 *   Manzar na ho (ya MOCK) to sabz-sunehri geometric pas-e-manzar (brandfx.backdrop + 8 konon wala sitara).
 *   Urdu / Arabic likhai (agar kabhi aaye) bhi code se likhi jati hai, AI se kabhi nahi.
 * Teen shaklein (variant): lafz ki jagah — 0 neeche-baayein · 1 beech mein · 2 upar-baayein; teeno par alag manzar
 * (pickScenes). Neeche-daayan kona khaali (STAMP): wahan YouTube video ki lambai likhta hai.
 * Hisaab wale hisse (layout, thumbSvg, pickScenes) sharp ke baghair chalte hain — tools/check-thumbs.js unhein parakhta hai.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { log, MOCK, escXml } = require('./core');
const B = require('./brandfx');

const W = 1280;
const H = 720;
const STAMP = { w: 190, h: 84 }; // neeche-daayan kona: YouTube yahan video ki lambai likhta hai
const MAX_BYTES = 1.9 * 1024 * 1024; // YouTube ki had 2 MB

/* ----------------------------------------------------------------- font (Anton: video ke bare number / mohar bhi isi mein, render.js) */

// Anton (Google Fonts, OFL). ~/.local/share/fonts ko fontconfig khud dekhta hai (brandfx.js bhi yahin rakhta hai).
const FONT_DIR = path.join(os.homedir(), '.local', 'share', 'fonts');
const ANTON_URL = 'https://github.com/google/fonts/raw/main/ofl/anton/Anton-Regular.ttf';
let fontOnce = null;
let fileOnce = null;
/**
 * Anton ki file ka rasta: na ho to ek dafa utaar lo; na mile to ''. MOCK mein tab utarti hai jab ffmpeg ho (GitHub ka
 * selftest asli shakal dikhaye); laptop par (ffmpeg nahi) kuch nahi utarta.
 */
function displayFontFile() {
  fileOnce =
    fileOnce ||
    (async () => {
      const file = path.join(FONT_DIR, 'Anton.ttf');
      if (!fs.existsSync(file) && (!MOCK || require('./ffmpeg').available())) {
        await require('./files').downloadTo(ANTON_URL, file).catch((e) => log('display font', e.message));
        try {
          spawnSync('fc-cache', ['-f', FONT_DIR], { windowsHide: true, timeout: 60e3 });
        } catch {
          /* fc-cache na ho to fontconfig khud dhoond leta hai */
        }
      }
      return fs.existsSync(file) ? file : '';
    })();
  return fileOnce;
}
function displayFont(fallbackFamily = 'Noto Sans') {
  fontOnce = fontOnce || displayFontFile().then((file) => (file ? { family: `Anton, '${fallbackFamily}', sans-serif`, weight: 400 } : { family: `'${fallbackFamily}', 'DejaVu Sans', sans-serif`, weight: 900 }));
  return fontOnce;
}

/* ----------------------------------------------------------------- manzar chunna (hisaab) */

/**
 * Video ke AI manzar, line ki tarteeb mein: [{ url, line, n, hook }] (Contract 2: kind 'image', ai: true; file
 * videos/<id>/scenes/<line>-<n>.jpg). Ek hi url do dafa nahi. hook: yeh hook line ka manzar hai.
 */
function sceneCandidates(video) {
  const hookId = (video?.script?.lines || []).find((l) => l?.section === 'hook')?.id || video?.script?.lines?.[0]?.id || '';
  const seen = new Set();
  const out = [];
  const posters = [];
  for (const v of video?.visuals?.lines || []) {
    (Array.isArray(v?.shots) ? v.shots : []).forEach((sh, n) => {
      // AI clip (2026-12-19): us ki apni tasveer (from) — jaanchi hui, clip usi se bani
      const url = sh?.kind === 'image' && sh.ai === true ? sh.url : sh?.kind === 'video' && sh.ai === true ? sh.from : '';
      if (sh?.kind === 'video' && !sh.ai && sh.poster && !seen.has(sh.poster)) {
        seen.add(sh.poster);
        posters.push({ url: sh.poster, line: v.id, n, hook: Boolean(hookId) && v.id === hookId, stock: true });
      }
      if (!url || seen.has(url)) return;
      seen.add(url);
      out.push({ url, line: v.id, n, hook: Boolean(hookId) && v.id === hookId });
    });
  }
  // koi AI manzar hi nahi (saari lines asli clips): asli clips ki apni chhoti tasveerein (Pexels / Pixabay ka poster)
  return out.length ? out : posters;
}

/**
 * Teen thumbnails ke liye teen manzar — seedha qaida, har dafa wahi nateeja: pehla = hook line ka manzar (na ho to
 * sab se pehla); baqi do = bache hue manzaron mein barabar fasle par (sab se alag alag jagah ke). Manzar teen se kam hon
 * to bache hue bar bar (list ke gol chakkar mein); ek bhi na ho to [] (tab saada geometric pas-e-manzar).
 * wapas: teen entries (ya []).
 */
function pickScenes(cands, count = 3) {
  if (!cands.length) return [];
  const first = cands.find((c) => c.hook) || cands[0];
  const rest = cands.filter((c) => c !== first);
  const picked = [first];
  const need = Math.min(count - 1, rest.length);
  for (let j = 0; j < need; j++) {
    const at = Math.floor(((j + 1) * rest.length) / (need + 1));
    const c = rest[at];
    if (!picked.includes(c)) picked.push(c);
  }
  for (const c of rest) if (picked.length < Math.min(count, cands.length) && !picked.includes(c)) picked.push(c);
  const out = [];
  for (let i = 0; i < count; i++) out.push(picked[i % picked.length]);
  return out;
}

/* ----------------------------------------------------------------- naqsha (hisaab) */

const hasArabic = (s) => /[\u0600-\u06FF\u0750-\u077F]/.test(s);
const PLACES = [
  { id: 'bottom-left', align: 'start', x: 76, shade: 'bottom', name: 'top' },
  { id: 'center', align: 'middle', x: W / 2, shade: 'mid', name: 'top' },
  { id: 'top-left', align: 'start', x: 76, shade: 'top', name: 'bottom' },
];

/**
 * Lafz aur channel ke naam ki jagah. variant 0|1|2. wapas:
 * { place, lines: [{ str, size, x, y, anchor, gold, arabic }], panel: { x, y, w, h }, name: { str, x, y, anchor, size } | null }
 * Kul lafz STAMP wale kone (neeche-daayein) aur logo (upar-daayein) se door.
 */
function layout(variant, text, channelName = '') {
  const p = PLACES[((Number(variant) || 0) % 3 + 3) % 3];
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  const arabic = hasArabic(raw);
  const str = arabic ? raw : raw.toUpperCase();
  const maxW = p.id === 'center' ? 940 : 700;
  const maxH = p.id === 'center' ? 300 : 280;
  const parts = !str ? [] : arabic ? B.wrapText(str, 22) : B.wrapText(str, p.id === 'center' ? 18 : 15).slice(0, 3);
  const em = arabic ? 0.5 : 0.66; // Playfair ke bold bade harf kaafi chaure hain
  const base = parts.length > 1 ? 118 : 138;
  let size = Math.min(base, maxH / (parts.length * 1.12 || 1));
  for (const l of parts) size = Math.min(size, B.fitSize(l, maxW, base, em));
  const lh = size * 1.12;
  const total = lh * parts.length;
  const top = p.shade === 'top' ? 112 : p.shade === 'mid' ? (H - total) / 2 + 10 : H - 96 - total;
  const lines = parts.map((l, i) => ({ str: l, size, x: p.x, y: top + lh * i + size * 0.86, anchor: p.align, gold: i === parts.length - 1 || variant % 3 === 1, arabic }));
  const widest = Math.max(0, ...parts.map((l) => l.length)) * size * em;
  const padX = 34;
  const padY = 22;
  const px = p.align === 'middle' ? p.x - widest / 2 - padX : p.x - padX;
  const panel = parts.length ? { x: Math.max(30, px), y: top - padY, w: Math.min(W - 60, widest + padX * 2), h: total + padY * 2 } : null;
  const nm = String(channelName || '').trim().slice(0, 28);
  const name = nm ? { str: nm.toUpperCase(), size: 26, x: 76, y: p.name === 'top' ? 66 : H - 62, anchor: 'start' } : null;
  return { place: p.id, shade: p.shade, lines, panel, name };
}

const f1 = (n) => (Math.round(n * 10) / 10).toString();

/** Peeche ka saya: lafz ki jagah ke hisaab se (manzar ke upar parhne ke qabil) */
const SHADE = `<defs><linearGradient id="tgb" x1="0" y1="0" x2="0" y2="1"><stop offset="0.35" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.78"/></linearGradient><linearGradient id="tgt" x1="0" y1="1" x2="0" y2="0"><stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.7"/></linearGradient><radialGradient id="tgm" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0.12"/></radialGradient></defs>`;
const SHADES = { bottom: 'tgb', top: 'tgt', mid: 'tgm' };

/** Saada pas-e-manzar (manzar na ho to): sabz + jaali + bare sitare; variant se sitaron ki jagah badalti hai */
function plainBackground(variant) {
  const v = ((Number(variant) || 0) % 3 + 3) % 3;
  const cx = [W * 0.74, W * 0.5, W * 0.7][v];
  const cy = [H * 0.4, H * 0.5, H * 0.58][v];
  return `${B.backdrop(W, H, 0.16)}${B.star8(cx, cy, 250, { width: 5, opacity: 0.5 })}${B.star8(cx, cy, 170, { width: 3, opacity: 0.35, rot: 22.5 })}${B.star8(cx, cy, 90, { width: 2.5, opacity: 0.5 })}`;
}

/**
 * Poori thumbnail ka SVG (1280x720): [plain: saada pas-e-manzar] + saya + lafz + naam + sabz-sunehri frame + logo.
 * scene: true to pas-e-manzar nahi banta (sharp is ke neeche manzar ki tasveer rakhta hai).
 * logoUri: gol logo ka data URI ('' to logo nahi).
 */
function thumbSvg({ variant = 0, text = '', name = '', logoUri = '', scene = false } = {}) {
  const L = layout(variant, text, name);
  let s = `${B.open(W, H)}${B.defs({ lattice: 90 })}${SHADE}`;
  if (!scene) s += plainBackground(variant);
  s += `<rect width="${W}" height="${H}" fill="url(#${SHADES[L.shade]})"/>`;
  if (L.panel) s += `<rect class="tpanel" x="${f1(L.panel.x)}" y="${f1(L.panel.y)}" width="${f1(L.panel.w)}" height="${f1(L.panel.h)}" rx="14" fill="${B.LOOK.deep}" opacity="0.55"/><rect x="${f1(L.panel.x + 6)}" y="${f1(L.panel.y + 6)}" width="${f1(L.panel.w - 12)}" height="${f1(L.panel.h - 12)}" rx="10" fill="none" stroke="${B.LOOK.gold}" stroke-width="1.6" opacity="0.7"/>`;
  for (const l of L.lines) {
    const o = { x: l.x, y: l.y, size: l.size, family: l.arabic ? B.ARABIC : B.DISPLAY, weight: 800, anchor: l.anchor, fill: l.gold ? 'url(#gold)' : B.LOOK.cream, extra: l.arabic ? ' direction="rtl"' : '' };
    s += B.text(l.str, { ...o, fill: '#000', opacity: 0.55, x: l.x + 4, y: l.y + 5 }) + B.text(l.str, o);
  }
  if (L.name) s += B.text(L.name.str, { x: L.name.x, y: L.name.y, size: L.name.size, family: B.SANS, weight: 700, fill: 'url(#gold)', anchor: 'start', ls: 5 });
  s += B.frameSvg({ x: 12, y: 12, w: W - 24, h: H - 24 }, { width: 6, gap: 12, star: 24 });
  if (logoUri) s += B.logoSvg(logoUri, W - 110, 110, 54);
  return `${s}</svg>`;
}

/* --------------------------------------------------------------- ASLI roop (malik 2026-12-23) */
// "in k thumbnail attractive ni bn rhy, aisy bnao jisko dekh kr log click krny pr majboor ho jye, aur thumbnail cartoon
// look na dy real dy". Pehle: chhoti (640 px) poster tasveer, sabz-sunehri frame, kone ke sitare, Permanent Marker
// font aur sunehri dabba — sab mil kar cartoon jaisa. Ab:
//   - tasveer = video ki ASLI clip ka poori resolution wala frame (ffmpeg seedha clip ke link se, kai jagah se), jo
//     sab se saaf (sharp ki "sharpness") aur theek roshni wala ho — teeno thumbnails par alag clip;
//   - rang: thora zyada contrast aur rang, halka sharpen, kinaron par andhera (vignette) — asli photo, cartoon nahi;
//   - lafz: Anton (YouTube thumbnails ka mota, patla-lamba font), safed + mota kaala outline + saya, aakhri line peeli;
//   - koi frame, sitara, dabba, channel ka naam nahi (YouTube khud channel ki tasveer saath dikhata hai);
//   - neeche-daayan kona khaali (YouTube wahan video ki lambai likhta hai).
const REAL = { yellow: '#FFD60A', white: '#FFFFFF', stroke: 14 };
const REAL_PLACES = [
  { id: 'left', anchor: 'start', x: 64, maxW: 640, shade: 'left' },
  { id: 'bottom', anchor: 'middle', x: W / 2, maxW: W - 2 * STAMP.w - 40, shade: 'bottom' }, // video ki lambai wale kone se door
  { id: 'top', anchor: 'start', x: 64, maxW: 900, shade: 'top' },
];

/** Asli roop ke lafz ki jagah: { place, lines: [{ str, size, x, y, anchor, yellow }] } (STAMP kone se door) */
function realLayout(variant, text) {
  const p = REAL_PLACES[((Number(variant) || 0) % 3 + 3) % 3];
  const str = String(text || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!str) return { place: p.id, shade: p.shade, lines: [] };
  const per = p.id === 'left' ? 11 : p.id === 'bottom' ? 18 : 16;
  const parts = B.wrapText(str, per).slice(0, 4); // koi lafz kabhi nahi chhootta (AI 2–4 lafz deta hai)
  const em = 0.47; // Anton ke bare harf patle hain
  const maxH = p.id === 'bottom' ? 260 : p.id === 'top' ? 380 : 560;
  let size = Math.min(parts.length > 2 ? 150 : 190, maxH / parts.length);
  for (const l of parts) size = Math.min(size, B.fitSize(l, p.maxW, 190, em));
  size = Math.max(56, size);
  const lh = size * 1.0;
  const total = lh * parts.length;
  const top = p.id === 'left' ? (H - total) / 2 - 10 : p.id === 'bottom' ? H - 70 - total : 56;
  const lines = parts.map((l, i) => ({ str: l, size, x: p.x, y: top + lh * i + size * 0.88, anchor: p.anchor, yellow: parts.length > 1 ? i === parts.length - 1 : false }));
  return { place: p.id, shade: p.shade, lines };
}

/** Asli roop ka SVG (tasveer ke UPAR): saya + vignette + lafz. Frame / sitara / dabba / logo / naam nahi. */
function realSvg({ variant = 0, text = '' } = {}) {
  const L = realLayout(variant, text);
  const fam = "Anton, 'Bebas Neue', Impact, 'Noto Sans', sans-serif";
  let s = `${B.open(W, H)}<defs>
    <radialGradient id="rv" cx="50%" cy="48%" r="72%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.62"/></radialGradient>
    <linearGradient id="rl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.72"/><stop offset="0.55" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="rb" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.8"/></linearGradient>
    <linearGradient id="rt" x1="0" y1="1" x2="0" y2="0"><stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.75"/></linearGradient>
    <filter id="rs" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#000" flood-opacity="0.85"/></filter>
  </defs>`;
  s += `<rect width="${W}" height="${H}" fill="url(#rv)"/>`;
  if (L.lines.length) s += `<rect width="${W}" height="${H}" fill="url(#${{ left: 'rl', bottom: 'rb', top: 'rt' }[L.shade]})"/>`;
  for (const l of L.lines) {
    const t = escXml(l.str);
    s += `<text class="rtext" x="${f1(l.x)}" y="${f1(l.y)}" text-anchor="${l.anchor}" font-family="${fam}" font-weight="400" font-size="${f1(l.size)}" letter-spacing="1" fill="${l.yellow ? REAL.yellow : REAL.white}" stroke="#000" stroke-width="${REAL.stroke}" stroke-linejoin="round" paint-order="stroke" filter="url(#rs)">${t}</text>`;
  }
  return `${s}</svg>`;
}

/**
 * Asli clip ka saaf frame: har clip se 3 jagah (25 / 45 / 65 %) ek frame, sab se acha (sharpness, roshni) — teeno
 * thumbnails ke liye 3 ALAG clips. wapas [{ file, line, clip, hook, score }] (ffmpeg / network na ho to []).
 * Lambi video par khari (vertical) clips aakhir mein (16:9 mein kat jati hain).
 */
async function realFrames(video, dir, count = 3) {
  const F = require('./ffmpeg');
  if (MOCK || !F.available()) return [];
  const sharp = require('sharp');
  const hookId = (video?.script?.lines || []).find((l) => l?.section === 'hook')?.id || '';
  const wide = video?.kind !== 'short';
  const seen = new Set();
  const clips = [];
  for (const v of video?.visuals?.lines || []) {
    for (const sh of v?.shots || []) {
      if (sh?.kind !== 'video' || sh.near || !sh.url || /#t=/.test(sh.url)) continue;
      const key = sh.clip_id || sh.url;
      if (seen.has(key)) continue;
      seen.add(key);
      clips.push({ url: sh.url, dur: Number(sh.dur) || 0, line: v.id, clip: key, hook: v.id === hookId, tall: (sh.h || 0) > (sh.w || 0) });
    }
  }
  if (!clips.length) return [];
  // hook pehle, phir poori video mein barabar fasle se (har hissa / har jaanwar), khari clips aakhir mein
  const ordered = [...clips.filter((c) => c.hook), ...clips.filter((c) => !c.hook)].sort((a, b) => (wide ? Number(a.tall) - Number(b.tall) : 0));
  const step = Math.max(1, Math.floor(ordered.length / 8));
  const tryList = [];
  for (let i = 0; i < ordered.length && tryList.length < 8; i += step) tryList.push(ordered[i]);
  const out = [];
  let k = 0;
  for (const c of tryList) {
    let best = null;
    for (const at of [0.25, 0.45, 0.65]) {
      const file = path.join(dir, `real_${k++}.png`); // PNG: JPEG encoder kuch clips par nakaam hota tha (run 51366393397)
      const t = c.dur > 1 ? Math.max(0.3, c.dur * at) : 1 + at * 4;
      try {
        const head = /^https:\/\/upload\.wikimedia\.org\//.test(c.url) ? ['-user_agent', require('./stock').wikimediaUA()] : [];
        await F.run([...head, '-ss', t.toFixed(2), '-i', c.url, '-frames:v', '1', '-pix_fmt', 'rgb24', file], dir);
        // tez seek ne frame na diya (ffmpeg phir bhi 0): shuru se parh kar wahi second
        if (!fs.existsSync(file)) await F.run([...head, '-i', c.url, '-ss', t.toFixed(2), '-frames:v', '1', '-pix_fmt', 'rgb24', file], dir);
        if (!fs.existsSync(file)) continue;
        const st = await sharp(file).stats();
        const meta = await sharp(file).metadata();
        const mean = st.channels.slice(0, 3).reduce((a, ch) => a + ch.mean, 0) / 3;
        const light = mean < 45 || mean > 215 ? 0.4 : mean < 70 ? 0.8 : 1;
        const big = Math.min(1, (meta.width || 0) / 1280) * 0.5 + 0.5; // chhoti clip (640 px) dhundli lagti hai
        const score = (st.sharpness || 0) * light * big * (c.hook ? 1.15 : 1) * (wide && c.tall ? 0.5 : 1);
        if (!best || score > best.score) best = { file, line: c.line, clip: c.clip, hook: c.hook, score, mean: Math.round(mean), w: meta.width || 0 };
      } catch (e) {
        log('thumb frame', c.line, String(e.message).slice(0, 120));
      }
    }
    if (best) out.push(best);
  }
  // sab se acha pehla (hook ho to wohi), phir baqi sab se ache
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, count);
}

/** Tasveer ko asli-photo jaisa nikhaar: 1280x720 cover, halka zoom, contrast + rang, sharpen; andheri ho to roshan */
async function realGrade(file) {
  const sharp = require('sharp');
  const st = await sharp(file).stats().catch(() => null);
  const mean = st ? st.channels.slice(0, 3).reduce((a, c) => a + c.mean, 0) / 3 : 110;
  const lift = mean < 85 ? Math.min(1.6, 95 / Math.max(30, mean)) : 1;
  const zw = Math.round(W * 1.08);
  const zh = Math.round(H * 1.08);
  let img = sharp(file).rotate().resize(zw, zh, { fit: 'cover', position: 'attention' }).extract({ left: Math.round((zw - W) / 2), top: Math.round((zh - H) / 2), width: W, height: H }).removeAlpha();
  if (lift > 1.02) img = img.gamma(1, lift);
  return img.modulate({ saturation: 1.22, brightness: 1.03 }).linear(1.14, -14).sharpen({ sigma: 1.1, m1: 0.6, m2: 2.2 }).png().toBuffer();
}

/* --------------------------------------------------------------- HERO roop (malik 2026-12-23, teesri dafa rad) */
// "abhi bhi thumbnail aisy ni hy jisko dekh kr log majboor ho jye click krny pr". Asli roop mein tasveer = jo bhi saaf
// frame (janwar chhota, kahin bhi) aur lafz aam the ("AMAZON RAINFOREST ANIMALS"). Ab har thumbnail EK janwar ki kahani:
//   - lafz: us janwar ka sab se hairan kun SACH, do tukron mein — A (bara, peela) + B (laal tirchhi patti par safed);
//   - frame Gemini ki aankh chunti hai (chehra / aankhen saaf, bara, tez) aur sar ka dabba deti hai (steps/seo.js);
//   - crop: sar screen ki oonchai ka ~60%, ek taraf (2/3 par), lafz doosri taraf. Frame chhota pare to kinara aaine
//     ki tarah barhta hai (us hisse par andhera aur lafz aate hain);
//   - janwar tez, roshan, rangeen; baqi sab dhundla aur andhera (focus) — nazar seedhi janwar par;
//   - lafz -4 degree tirchhe, mota kaala outline + sakht saya; peela teer lafz se janwar ki taraf.
// Hisaab (heroCrop, heroLines, heroLayout, heroSvg) sharp ke baghair: tools/check-thumbs.js / laptop ka namoona.
const HERO = { yellow: '#FFE600', red: '#E8001C', white: '#FFFFFF', stroke: 16, tilt: -4, share: 0.6, cx: 0.7, cy: 0.47, maxPad: 0.3, textW: 520, margin: 46 };
const okBox = (b) => (Array.isArray(b) && b.length === 4 && b.every((n) => Number.isFinite(Number(n))) && b[2] - b[0] > 4 && b[3] - b[1] > 4 ? b.map(Number) : null);

/**
 * Frame (fw x fh) mein se 16:9 ka tukra. head / body: [x0, y0, x1, y1] pixel (Gemini ke dabbe), faces: 'left' | 'right'
 * | 'camera'. Wapas: { left, top, width, height (frame ke pixel; left manfi = baayein aaina), padL, padR, side (janwar
 * kis taraf: 'right' | 'left' | 'center'), scale, head: { cx, cy, rx, ry } thumbnail ke pixel mein (dabba na ho to null) }.
 */
function heroCrop(fw, fh, { head = null, body = null, faces = '' } = {}) {
  const A = W / H;
  const h = okBox(head) || okBox(body);
  const share = okBox(head) ? HERO.share : 0.86;
  let ch = h ? (h[3] - h[1]) / share : fh;
  ch = Math.max(ch, Math.min(fh, Math.max(fh * 0.52, 560))); // had se zyada zoom nahi: 1080p par ~1.3 guna se zyada barhana dhundla aur sakht lagta hai (dry run 51377368494 ka mendak)
  ch = Math.min(ch, fh, (fw / (h ? 1 - HERO.maxPad : 1)) / A); // frame se bara nahi; aaina zyada se zyada maxPad
  let cw = ch * A;
  if (!h) return { left: (fw - cw) / 2, top: (fh - ch) / 2, width: cw, height: ch, padL: 0, padR: 0, side: 'center', scale: W / cw, head: null };
  const hcx = (h[0] + h[2]) / 2;
  const hcy = (h[1] + h[3]) / 2;
  // janwar lafz ki taraf dekhe: baayein dekhta ho to daayein rakho; camera ki taraf ho to jahan woh pehle se hai
  let side = faces === 'left' ? 'right' : faces === 'right' ? 'left' : hcx < fw * 0.42 ? 'left' : 'right';
  // aaine mein doosra sar na bane: kisi taraf ka aaina sar ke dabbe aur us kinare ke fasle se zyada nahi (dry run
  // 51432580082: khari clip ke jaguar ka sar daayein kinare par tha, aaine mein doosra jaguar ban gaya)
  const limL = Math.min(cw * HERO.maxPad, Math.max(0, h[0]));
  const limR = Math.min(cw * HERO.maxPad, Math.max(0, fw - h[2]));
  if (cw > fw + limL + limR) {
    cw = fw + limL + limR;
    ch = cw / A;
  }
  const place = (sd) => Math.max(-limL, Math.min(fw - cw + limR, hcx - (sd === 'right' ? HERO.cx : 1 - HERO.cx) * cw));
  const at = (l) => (hcx - l) / cw; // sar crop ki chaurai mein kahan hai (0–1)
  let left = place(side);
  // frame ke kinare ki wajah se sar us taraf reh gaya jahan lafz hain: lafz doosri taraf (janwar chahe udhar na dekhe)
  if (side === 'right' ? at(left) < 0.5 : at(left) > 0.5) {
    const other = side === 'right' ? 'left' : 'right';
    const l2 = place(other);
    if (other === 'right' ? at(l2) >= 0.5 : at(l2) <= 0.5) [side, left] = [other, l2];
  }
  const top = Math.max(0, Math.min(fh - ch, hcy - HERO.cy * ch));
  const s = W / cw;
  const b = okBox(head) && okBox(body);
  return {
    left, top, width: cw, height: ch, padL: Math.max(0, -left), padR: Math.max(0, left + cw - fw), side, scale: s,
    head: { cx: (hcx - left) * s, cy: (hcy - top) * s, rx: ((h[2] - h[0]) / 2) * s, ry: ((h[3] - h[1]) / 2) * s },
    body: b ? { x0: (b[0] - left) * s, y0: (b[1] - top) * s, x1: (b[2] - left) * s, y1: (b[3] - top) * s } : null,
  };
}

/**
 * Focus ka beizvi hissa (thumbnail ke pixel): is ke andar janwar tez aur roshan, bahar dhundla aur andhera. Sar ke gird,
 * jism ka dabba ho to us ki taraf thora khisakta aur phailta hai. Kinara bohat narm (heroImage ka gradient 0.5 se).
 */
function heroFocus(c) {
  const h = c?.head;
  if (!h) return null;
  let { cx, cy } = h;
  let rx = h.rx * 1.5 + 120;
  let ry = h.ry * 1.5 + 120;
  if (c.body) {
    const x0 = Math.max(0, c.body.x0);
    const x1 = Math.min(W, c.body.x1);
    const y0 = Math.max(0, c.body.y0);
    const y1 = Math.min(H, c.body.y1);
    if (x1 > x0 && y1 > y0) {
      cx = cx * 0.65 + ((x0 + x1) / 2) * 0.35;
      cy = cy * 0.65 + ((y0 + y1) / 2) * 0.35;
      rx = Math.max(rx, Math.min(620, (x1 - x0) * 0.62));
      ry = Math.max(ry, Math.min(430, (y1 - y0) * 0.62));
    }
  }
  return { cx, cy, rx, ry };
}

/** Lafz ke do tukre: lines di hon to wohi; warna lafzon ko do barabar tukron mein (pehla chhota / zor wala) */
function heroLines(text, lines = null) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().toUpperCase();
  const given = (Array.isArray(lines) ? lines : []).map(clean).filter(Boolean);
  if (given.length) return given.slice(0, 2);
  const words = clean(text).split(' ').filter(Boolean);
  if (words.length < 2) return words;
  let best = 1;
  let gap = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ').length;
    const b = words.slice(i).join(' ').length;
    const d = Math.abs(a - b) + (a > b ? 2 : 0); // pehli line chhoti = bari likhi jati hai
    if (d < gap) [gap, best] = [d, i];
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

/**
 * Lafz ki jagah. side = janwar ki taraf ('right' → lafz baayein). Wapas: { a: { str, size, x, y, anchor }, b: { str,
 * size, x, y, anchor, tag: { x, y, w, h } } | null, box: { x0, y0, x1, y1 }, pivot: [x, y] }.
 */
function heroLayout(lines, side = 'right') {
  const [aStr, bStr] = lines;
  if (!aStr) return { a: null, b: null, box: null, pivot: [W / 2, H / 2] };
  const em = 0.5; // Anton ke bare harf (thori si gunjaish ke saath)
  const onLeft = side !== 'left'; // lafz baayein (janwar daayein / beech mein)
  const tw = side === 'center' ? 600 : HERO.textW;
  const aSize = Math.max(96, Math.min(bStr ? 236 : 210, B.fitSize(aStr, tw, 236, em)));
  const aW = aStr.length * aSize * em;
  const bSize = bStr ? Math.max(58, Math.min(aSize * 0.6, 124, B.fitSize(bStr, tw - 44, 124, em))) : 0;
  const bW = bStr ? bStr.length * bSize * em : 0;
  const cap = 0.74; // Anton: bare harf ki oonchai / font-size
  const tagH = bStr ? bSize * cap + 40 : 0;
  const gap = bStr ? 26 : 0;
  const total = aSize * cap + gap + tagH;
  // daayein taraf ho to neeche-daayein kone (video ki lambai) se upar
  const top = Math.max(40, Math.min(onLeft ? H - 44 - total : H - STAMP.h - 30 - total, (H - total) / 2 - 14));
  const x = onLeft ? HERO.margin : W - HERO.margin - 24; // daayein: outline + saya + jhukao kinare ko na chhuein
  const anchor = onLeft ? 'start' : 'end';
  const a = { str: aStr, size: aSize, x, y: top + aSize * cap, anchor };
  let b = null;
  if (bStr) {
    const w = bW + 44;
    const tx = onLeft ? x - 6 : x + 6 - w;
    const ty = top + aSize * cap + gap;
    b = { str: bStr, size: bSize, x: tx + 22, y: ty + 20 + bSize * cap, anchor: 'start', tag: { x: tx, y: ty, w, h: tagH } };
  }
  const wide = Math.max(aW, bStr ? bW + 44 : 0);
  const box = { x0: onLeft ? x : x - wide, y0: top, x1: onLeft ? x + wide : x, y1: top + total };
  return { a, b, box, pivot: [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], onLeft };
}

/** Teer: lafz ke neeche se janwar ke sar ki taraf (mura hua). Wapas path + nok ka tikon, ya '' (jagah na ho) */
function heroArrow(L, head) {
  if (!L.box || !head) return null;
  const dir = L.onLeft ? 1 : -1;
  const sx = L.onLeft ? Math.min(L.box.x1 - 30, L.box.x0 + 300) : Math.max(L.box.x0 + 30, L.box.x1 - 300);
  const sy = Math.min(H - 70, L.box.y1 + 52);
  // sar ke kinare se thora pehle rukta hai (chehre par nahi charhta)
  const ex = head.cx - dir * Math.min(head.rx * 0.98, 330);
  const ey = Math.max(120, Math.min(H - 90, head.cy + head.ry * 0.42));
  if (dir * (ex - sx) < 170) return null; // lafz aur sar qareeb: teer ki jagah nahi (90 par teer mur kar lafz ki taraf uth gaya, dry run 51432580082 ka mendak)
  const mx = (sx + ex) / 2;
  const my = Math.max(sy, ey) + 58;
  const ang = Math.atan2(ey - my, ex - mx);
  const n = 46; // nok ki lambai
  const bx = ex - Math.cos(ang) * n;
  const by = ey - Math.sin(ang) * n;
  const px = Math.cos(ang + Math.PI / 2) * 30;
  const py = Math.sin(ang + Math.PI / 2) * 30;
  return { d: `M${f1(sx)} ${f1(sy)} Q${f1(mx)} ${f1(my)} ${f1(bx)} ${f1(by)}`, tip: `${f1(ex)},${f1(ey)} ${f1(bx + px)},${f1(by + py)} ${f1(bx - px)},${f1(by - py)}` };
}

/** HERO roop ka SVG (tasveer ke UPAR): lafz ki taraf andhera + vignette + lafz + laal patti + teer */
function heroSvg({ text = '', lines = null, side = 'right', head = null, arrow = true } = {}) {
  const L = heroLayout(heroLines(text, lines), side);
  const fam = "Anton, 'Bebas Neue', Impact, 'Noto Sans', sans-serif";
  const dark = L.onLeft === false ? ['1', '0'] : ['0', '1'];
  let s = `${B.open(W, H)}<defs>
    <radialGradient id="hv" cx="50%" cy="46%" r="75%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.6"/></radialGradient>
    <linearGradient id="hs" x1="${dark[0]}" y1="0" x2="${dark[1]}" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.86"/><stop offset="0.34" stop-color="#000" stop-opacity="0.6"/><stop offset="0.62" stop-color="#000" stop-opacity="0"/></linearGradient>
    <linearGradient id="hb" x1="0" y1="0" x2="0" y2="1"><stop offset="0.62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></linearGradient>
  </defs>`;
  s += `<rect width="${W}" height="${H}" fill="url(#hv)"/><rect width="${W}" height="${H}" fill="url(#hb)"/>`;
  if (!L.a) return `${s}</svg>`;
  s += `<rect width="${W}" height="${H}" fill="url(#hs)"/>`;
  const ar = arrow ? heroArrow(L, head) : null;
  if (ar) {
    s += `<g class="harrow" stroke-linecap="round" stroke-linejoin="round"><path d="${ar.d}" fill="none" stroke="#000" stroke-width="34"/><polygon points="${ar.tip}" fill="#000" stroke="#000" stroke-width="18"/><path d="${ar.d}" fill="none" stroke="${HERO.yellow}" stroke-width="18"/><polygon points="${ar.tip}" fill="${HERO.yellow}" stroke="${HERO.yellow}" stroke-width="2"/></g>`;
  }
  s += `<g class="hwords" transform="rotate(${HERO.tilt} ${f1(L.pivot[0])} ${f1(L.pivot[1])})">`;
  const word = (o, fill, stroke) => {
    const at = `x="${f1(o.x)}" text-anchor="${o.anchor}" font-family="${fam}" font-weight="400" font-size="${f1(o.size)}" letter-spacing="1"`;
    // sakht saya (neeche-daayein), phir outline wala lafz
    return `<text ${at} y="${f1(o.y + 9)}" dx="9" fill="#000" stroke="#000" stroke-width="${stroke}" stroke-linejoin="round" opacity="0.9">${escXml(o.str)}</text><text class="htext" ${at} y="${f1(o.y)}" fill="${fill}" stroke="#000" stroke-width="${stroke}" stroke-linejoin="round" paint-order="stroke">${escXml(o.str)}</text>`;
  };
  s += word(L.a, HERO.yellow, HERO.stroke);
  if (L.b) {
    const t = L.b.tag;
    const sk = 14; // patti ke tirchhe kinare
    const poly = (dx, dy) => `${f1(t.x + sk + dx)},${f1(t.y + dy)} ${f1(t.x + t.w + sk + dx)},${f1(t.y + dy)} ${f1(t.x + t.w - sk + dx)},${f1(t.y + t.h + dy)} ${f1(t.x - sk + dx)},${f1(t.y + t.h + dy)}`;
    s += `<polygon points="${poly(10, 10)}" fill="#000" opacity="0.9"/><polygon class="htag" points="${poly(0, 0)}" fill="${HERO.red}" stroke="#000" stroke-width="6" stroke-linejoin="round"/>`;
    s += `<text class="htext" x="${f1(L.b.x)}" y="${f1(L.b.y)}" text-anchor="start" font-family="${fam}" font-weight="400" font-size="${f1(L.b.size)}" letter-spacing="1" fill="${HERO.white}">${escXml(L.b.str)}</text>`;
  }
  return `${s}</g></svg>`;
}

/* --------------------------------------------------------------- HERO: lafz (AI), frame (ffmpeg), aankh (Gemini) */

const HERO_SYSTEM = 'You design YouTube thumbnails for a wildlife facts channel watched mostly in the United States. Your words are short, concrete and always true to the narration.';
const HERO_MAX = { a: 11, b: 15 }; // AI se maangi hui had (harf); HERO_HARD se lamba jawab chhoot jata hai
const HERO_HARD = { a: 14, b: 20 };

/**
 * Thumbnail ke lafz ka pehla sawal: har janwar ki do hairat wali haqeeqatein (10 entries tak; 3 lagti hain, baqi ihtiyat:
 * kisi ka acha frame na mile ya jumla na bane), har ek ke do tukre a + b. Qad / wazan wali haqeeqat nahi: lite model quiz ka
 * jawab ("The answer is 158 kg …") chun leta tha (dry run 51419662218).
 */
function heroWordsPrompt(lines, title = '') {
  const P = require('./prompts');
  const body = lines.map((l) => `${l.id}: ${l.text}`).join('\n').slice(0, 24000);
  return `A YouTube video${title ? ` called "${title}"` : ''}. Its narration, line by line:
${body}

Write the words for this video's thumbnails. Each thumbnail shows ONE animal of the video in close-up, with two short lines of words about the most surprising TRUE thing the narration says about that animal.

Rules:
- Give up to 10 entries, best first. Every animal that has a real surprise in the narration gets TWO entries: its two most surprising facts, each from a different narration sentence (an animal with only one such fact gets one entry). Prefer animals with a clear face (cats, monkeys, birds, snakes, frogs, bears).
- Each entry is ONE fact that makes a person think "wait, what?": a superpower, a record, a strange body part, a danger. A sentence about size, weight or length (kg, cm, meters) is never the pick, even when it is a quiz answer: take another sentence of that animal. Words that only say what the animal normally does (SWIMS, HUNTS, EATS, LIVES IN TREES) are too weak: name the extreme the narration gives — how much, how far, how strong, how strange. An animal with no such fact in the narration is left out.
- "a" is the punch, written huge: 1 or 2 words, at most ${HERO_MAX.a} characters counting the space. A number an American feels at once is best (volts, hearts, hours, mph, years, "10X"), exactly as the narration says it. Do not lead with kg, cm, km or meters, and never convert units yourself. No good number: the strongest plain words of the fact.
- "b" finishes the same thought on a red tag: 1 to 3 words, at most ${HERO_MAX.b} characters. Read "a" then "b" aloud: it must be ONE natural English phrase about ONE fact that a 10-year-old understands in one second. Two facts glued together are wrong.
- True: every number and claim is said in the narration lines of that animal. Never invent, never round up, never promise more than the narration tells.
- Use the narration's own words: a word the narration does not say is refused. Normal English words with a space between them, spelled correctly.
- "fact": copy the narration sentence your words come from.
- Do not write the animal's name (the picture shows it). No question mark, no emoji, no hashtag, no channel name.
- Never use these words: ${P.BANNED_WORDS.join(', ')}.
- "lines": the ids of ALL narration lines that are about that animal (its picture comes from the clips of these lines).
Reply as JSON only, in this shape (these three show the shape and the punch only: write your own words from this narration):
{"thumbs":[{"animal":"cheetah","lines":["L14","L15","L16"],"fact":"A cheetah goes from 0 to 60 miles per hour in 3 seconds.","a":"0 TO 60","b":"IN 3 SECONDS"},{"animal":"octopus","lines":["L22","L23"],"fact":"An octopus has 3 hearts and blue blood.","a":"3 HEARTS","b":"AND BLUE BLOOD"},{"animal":"koala","lines":["L31","L32"],"fact":"Koalas sleep up to 22 hours a day.","a":"SLEEPS","b":"22 HOURS A DAY"}]}`;
}

const heroClean = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9 %.,'+$/-]/g, ' ').replace(/\s+/g, ' ').trim();
// kg / cm / meter ki ginti: Amreeki nazreen ke liye be-ma'ni (dry run 51409115704 ka "158 KG | SWIMS RIVERS")
const HERO_METRIC = /\d\s*(KG|KGS|KILOS?|KILOGRAMS?|GRAMS?|CM|MM|KM|METERS?|METRES?|CENTIMETERS?|CENTIMETRES?|KILOMETERS?|KILOMETRES?|KPH)\b/;

/**
 * Lafz ke usool (code): wapas (a, b) => '' ya rad ki wajah. Mana lafz, had se lamba, ginti jo narration mein nahi,
 * chipke hue / narration se bahar ke lafz, akela aam fe'l, kg / cm ki ginti, aur barha kar kehne wale lafz.
 */
function heroWordRules(lines = []) {
  const P = require('./prompts');
  const banned = (s) => P.BANNED_WORDS.some((w) => ` ${s} `.includes(` ${w} `));
  // ginti sach ho: lafz ka har number narration mein likha ho (script mein number lafzon mein hon to yeh jaanch nahi hoti)
  const all = lines.map((l) => String(l.text || '')).join(' ');
  const said = (s) => !/\d/.test(all) || (s.match(/\d+(?:[.,]\d+)*/g) || []).every((n) => new RegExp(`(^|[^0-9])${n.replace(/[.,]/g, '[.,]?')}([^0-9]|$)`).test(all));
  // lafz narration se jure hon (dry run 51406595298 ka "INBUGS"; har lafz ka narration mein hona zaroori kiya to 51407663550
  // mein sirf 2 janwar bache — is liye): (1) chipka hua lafz nahi — chhota lafz + narration ka lafz ("IN" + "BUGS");
  // (2) 4+ harf ke lafzon mein se kam az kam ek narration ka ho (shuru ke 5 harf tak)
  const vocab = [...new Set(all.toLowerCase().split(/[^a-z]+/).filter(Boolean))];
  const inVocab = (w) => vocab.some((v) => v.startsWith(w.slice(0, 5)));
  const GLUE = ['in', 'on', 'of', 'to', 'at', 'by', 'its', 'the', 'and', 'for', 'a'];
  const known = (s) => {
    const ws = s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4);
    if (ws.some((w) => !inVocab(w) && GLUE.some((g) => w.startsWith(g) && w.length - g.length >= 3 && vocab.includes(w.slice(g.length))))) return false;
    return !ws.length || ws.some(inVocab);
  };
  // akela aam fe'l ("SWIMS | IN RIVERS") hook nahi — ginti saath ho to theek ("SLEEPS | 22 HOURS A DAY")
  const WEAK = new Set(['SWIMS', 'HUNTS', 'EATS', 'LIVES', 'RUNS', 'WALKS', 'JUMPS', 'CLIMBS', 'FLIES', 'SLEEPS']);
  // barha kar kehne wale lafz sirf tab jab narration khud kahe (dry run 51419662218: "BIGGEST CAT", narration: "largest cat
  // species in the Americas"; 51417203794: "TOTALLY INVISIBLE")
  const BIG = /^(BIGGEST|LARGEST|SMALLEST|FASTEST|SLOWEST|STRONGEST|DEADLIEST|LOUDEST|LONGEST|TALLEST|HEAVIEST|OLDEST|SMARTEST|RAREST|TINIEST|WORST|BEST|MOST|ONLY|NEVER|ALWAYS|TOTALLY|COMPLETELY|EVERY|WORLD|EVER|DEADLY|LETHAL|KILLS?|KILLER|INVISIBLE|IMMORTAL)$/;
  const big = (s) => s.split(/[^A-Z']+/).map((w) => w.replace(/'S$/, '')).some((w) => BIG.test(w) && !vocab.includes(w.toLowerCase()));
  return (a, b) => {
    if (!a) return 'khaali';
    if (a.length > HERO_HARD.a || b.length > HERO_HARD.b) return 'lamba';
    if (banned(`${a} ${b}`)) return 'mana lafz';
    if (!said(`${a} ${b}`)) return 'ginti narration mein nahi';
    if (!known(`${a} ${b}`)) return 'lafz narration ke nahi / chipke hue';
    if (HERO_METRIC.test(`${a} ${b}`)) return 'kg / cm';
    if (big(`${a} ${b}`)) return 'barha kar kaha';
    if (WEAK.has(a) && !/\d/.test(b)) return 'aam fe\'l';
    return '';
  };
}

/**
 * AI ka jawab → [{ animal, lines: [ids], a, b, fact }] (zyada se zyada 8). Usool se bahar ya khaali jawab chhoot jate hain.
 * spare (list di jaye to): jin ke lafz rad hue un ke janwar + haqeeqat, lafz ke baghair (a, b khaali) — doosra qadam un ki
 * haqeeqat par naye jumle likhta hai (jaguar har dry run mein "158 KG | …" likhwa kar pehle hi qadam par nikal jata tha).
 */
function readHeroWords(data, lines = [], spare = null) {
  const ids = new Set(lines.map((l) => l.id));
  const rule = heroWordRules(lines);
  const dropped = [];
  const out = [];
  for (const t of Array.isArray(data?.thumbs) ? data.thumbs : []) {
    const animal = String(t?.animal || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40);
    const a = heroClean(t?.a);
    const b = heroClean(t?.b);
    let own = [...new Set((Array.isArray(t?.lines) ? t.lines : []).map((x) => String(x).trim()).filter((x) => ids.has(x)))];
    if (animal && !own.length) {
      // AI ne ids na diye: woh lines jin mein janwar ka naam (aakhri lafz) hai
      const key = animal.split(' ').pop().replace(/[^a-z]/g, '');
      own = key.length > 2 ? lines.filter((l) => String(l.text || '').toLowerCase().includes(key)).map((l) => l.id) : [];
    }
    const fact = String(t?.fact || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    // qad / wazan wali haqeeqat (quiz ka jawab "The answer is 158 kg …") hook nahi: us par jumle bhi kg / cm ke hi bante hain
    const sized = HERO_METRIC.test(fact.toUpperCase());
    const why = !animal ? 'khaali' : rule(a, b) || (sized ? 'haqeeqat qad / wazan ki' : '');
    if (why) {
      dropped.push(`"${a} | ${b}" (${why})`);
      if (spare && animal && own.length && !sized) spare.push({ animal, lines: own, a: '', b: '', fact });
      continue;
    }
    if (!own.length || out.some((o) => o.a === a && o.b === b)) continue;
    out.push({ animal, lines: own, a, b, fact });
  }
  if (dropped.length) log(`thumb hero: lafz rad — ${dropped.join(' · ').slice(0, 400)}`);
  return out.slice(0, 10);
}

/** Kis haqeeqat par jumla likhna hai: AI ka diya hua narration ka jumla, warna us janwar ki lines ka matn */
const heroFact = (c, lines = []) => c.fact || lines.filter((l) => c.lines.includes(l.id)).map((l) => l.text).join(' ').slice(0, 300);

/**
 * AI ki list kisi bhi shakal mein (lite model shakal badal deta hai — dry run 51413657877: jawab aaya, ek jumla bhi parha
 * na gaya): seedhi list, { koi naam: [...] } ya { "1": {...}, "2": {...} }. Wapas (i, total, animal) => row ya null: row
 * number se milti hai (n / id / number), warna jagah se (ginti barabar ho), warna janwar ke naam se.
 */
function heroRows(data, key) {
  const obj = data && typeof data === 'object' ? data : {};
  const keyed = !Array.isArray(data) && Object.keys(obj).length > 0 && Object.keys(obj).every((k) => /^\d+$/.test(k));
  const rows = Array.isArray(data)
    ? data
    : keyed
      ? Object.entries(obj).map(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v, n: Number(k) } : { n: Number(k), options: v }))
      : Array.isArray(obj[key]) ? obj[key] : Object.values(obj).find(Array.isArray) || [];
  const num = (r) => Number(r?.n ?? r?.id ?? r?.number);
  const numbered = rows.some((r) => Number.isInteger(num(r)));
  return (i, total, animal) => (numbered ? rows.find((r) => num(r) === i + 1) : rows.length === total ? rows[i] : rows.find((r) => String(r?.animal || r?.name || '').trim().toLowerCase() === animal)) || null;
}

/** Doosra qadam: sirf chuni hui haqeeqaton par har ek ke 4 jumle (chhota sawal: lite model ka jumla tab durust aata hai) */
function heroPhrasePrompt(cands, lines = []) {
  const P = require('./prompts');
  return `Below is ONE true fact per animal, from the narration of a wildlife video. Each animal gets a YouTube thumbnail: its face in close-up and two short pieces of text.
"a" = the punch in huge yellow letters: 1 or 2 words, at most ${HERO_MAX.a} characters counting the space.
"b" = the rest of the phrase on a red tag: 1 to 3 words, at most ${HERO_MAX.b} characters.

For EVERY fact write 4 different options. Rules for each option:
- Say "a" and then "b" aloud: together they are ONE short, correct English phrase of 2 to 5 words, like a newspaper headline. Right: "3 HEARTS" + "AND BLUE BLOOD", "SLEEPS" + "22 HOURS A DAY", "0 TO 60" + "IN 3 SECONDS", "NO BRAIN" + "BUT IT HUNTS". Wrong: "3 HEARTS" + "OCEAN ROCKS" (not a phrase), "40 KG" + "CLIMBS TREES" (two things glued together).
- The break between "a" and "b" is where a person pauses, and "a" makes sense alone. Right: "GROWS BACK" + "ITS OWN TAIL". Wrong: "GROWS ITS" + "OWN TAIL BACK".
- The words alone tell the surprise: a person who reads only them thinks "wait, what?". What the animal normally does (eats, swims, lives somewhere) is no surprise without its extreme.
- Only what the fact says, with the fact's own words where you can, and never bigger than the fact: no TOTALLY, ALWAYS, NEVER, DEADLIEST or the like unless the fact says it. A number exactly as the fact gives it; never convert units. When the fact has a number an American feels at once (volts, hearts, hours, mph, years, teeth, times), at least 2 options put that number in "a". Never write kg, cm, km or meters.
- Not the animal's name (the picture shows it). No question mark, no emoji.
- Never use these words: ${P.BANNED_WORDS.join(', ')}.
- The 4 options are really different from each other: another angle or another word order.

Facts:
${cands.map((c, i) => `${i + 1}. ${c.animal} — ${heroFact(c, lines)}`).join('\n')}

Reply as JSON only, one entry per fact, "n" = the fact's number:
{"animals":[{"n":1,"options":[{"a":"…","b":"…"},{"a":"…","b":"…"},{"a":"…","b":"…"},{"a":"…","b":"…"}]}]}`;
}

/**
 * Jumlon ka jawab → har janwar ke options [{ a, b }] (usoolon se guzre, dohraye nahi, janwar ka naam nahi); pehle qadam ke
 * apne lafz aakhir mein. Jumla { a, b } ho, [a, b] ho ya "A | B".
 */
function readHeroPhrases(data, cands, rule) {
  const rowOf = heroRows(data, 'animals');
  const arr = (v) => (Array.isArray(v) ? v : Array.isArray(v?.options) ? v.options : Object.values(v && typeof v === 'object' ? v : {}).find(Array.isArray) || []);
  const pair = (o) => (Array.isArray(o) ? o : typeof o === 'string' ? o.split('|') : [o?.a, o?.b]);
  const dropped = [];
  let seen = 0;
  const out = cands.map((c, i) => {
    const name = c.animal.split(' ').pop().toUpperCase().replace(/[^A-Z]/g, '');
    const opts = [];
    for (const o of arr(rowOf(i, cands.length, c.animal))) {
      seen++;
      const a = heroClean(pair(o)[0]);
      const b = heroClean(pair(o)[1]);
      const why = rule(a, b) || (name.length > 2 && new RegExp(`(^| )${name}S?( |$)`).test(`${a} ${b}`) ? 'janwar ka naam' : '');
      if (why) dropped.push(`"${a} | ${b}" (${why})`);
      else if (!opts.some((x) => x.a === a && x.b === b)) opts.push({ a, b });
    }
    if (c.a && !opts.some((x) => x.a === c.a && x.b === c.b)) opts.push({ a: c.a, b: c.b });
    return opts.slice(0, 6);
  });
  if (dropped.length) log(`thumb hero: jumle rad — ${dropped.join(' · ').slice(0, 500)}`);
  if (!seen) log('thumb hero: jumlon ka jawab samajh nahi aaya —', JSON.stringify(data ?? null).slice(0, 300));
  return out;
}

const HERO_JUDGE = 'You are a strict editor of YouTube thumbnail words for a wildlife facts channel watched mostly in the United States. You know good English and you judge honestly.';
const HERO_LETTERS = 'ABCDEFGH';

/**
 * Teesra qadam: editor har janwar ke jumlon mein se EK chunta hai. Har jumle ko alag number dilwaya to lite model ne sab
 * ko 7–8 de diye aur "860 VOLTS | LIGHTS LAMPS" (ghalat grammar) jeet gaya, jaguar ke paanchon rad (dry run 51415358498):
 * muqabla kar ke chunna us ke liye aasan hai.
 */
function heroJudgePrompt(cands, opts, lines = []) {
  return `For each animal below there is a TRUE fact from a wildlife video and some candidate phrases for its YouTube thumbnail. The thumbnail shows the animal's face; the phrase stands beside it in two parts, written here as "part one | part two" (part one is huge, part two is smaller under it).

For each animal choose the ONE phrase that makes an American viewer stop scrolling. A good phrase is:
1. correct, natural English when the two parts are read together (subject and verb agree, no word missing), with the break at a natural pause;
2. true to the fact: nothing added, nothing changed, nothing made bigger than the fact says, the numbers equal;
3. a surprise by itself: a huge number, a superpower, a strange body, a danger. A plain habit (eats, swims, lives somewhere) is weak.

Give for each animal:
- "best": the letter of the winner;
- "next": the letter of the second best, or "" when no other candidate is good English and true;
- "hook": 1 to 10 for the winner, how strongly a stranger thinks "wait, what?" from these words alone (be strict: 9 is rare);
- "broken": true only when even the winner breaks rule 1 or rule 2.

${cands.map((c, i) => `${i + 1}. ${c.animal} — fact: "${heroFact(c, lines)}"\n${(opts[i] || []).map((o, j) => `   ${HERO_LETTERS[j]}: ${o.a} | ${o.b}`).join('\n')}`).join('\n')}

Reply as JSON only, one entry per animal, "n" = its number:
{"animals":[{"n":1,"best":"B","next":"A","hook":7,"broken":false}]}`;
}

/** Editor ka jawab → har janwar ke liye { best, next (-1 = koi nahi), hook, broken } ya null (us ka jawab nahi aaya / harf ghalat) */
function readHeroJudge(data, cands, opts) {
  const rowOf = heroRows(data, 'animals');
  const yes = (v) => v === true || /^(true|yes)$/i.test(String(v));
  const letter = (v, n) => {
    const k = HERO_LETTERS.indexOf(String(v ?? '').trim().toUpperCase().slice(0, 1) || '?');
    return k >= 0 && k < n ? k : -1;
  };
  return cands.map((c, i) => {
    const r = rowOf(i, cands.length, c.animal);
    const n = (opts[i] || []).length;
    const best = letter(r?.best, n);
    if (best < 0) return null;
    const next = letter(r?.next, n);
    const hook = Number(r?.hook);
    return { best, next: next === best ? -1 : next, hook: Number.isFinite(hook) ? Math.max(1, Math.min(10, Math.round(hook))) : 5, broken: yes(r?.broken) };
  });
}

/**
 * Thumbnail ke lafz, teen qadam. Lite model ek hi sawal mein haqeeqat bhi chune aur jumla bhi banaye to jumla toota hua
 * aata hai (dry run 51409115704: "860 VOLTS | HOUSEHOLD LAMPS", "158 KG | SWIMS RIVERS"), is liye:
 * 1. poori narration se janwar + har ek ki sab se hairat wali haqeeqat (aur pehle lafz);
 * 2. sirf un haqeeqaton par har ek ke 4 jumle;
 * 3. sakht editor har janwar ka EK jumla chunta hai (durust English, haqeeqat ke mutabiq, hook 1–10). Jis janwar ka
 *    behtareen jumla bhi toota ho woh nahi lagta; janwar hook ki tarteeb se aate hain.
 * Qadam 2 ya 3 na chale (Gemini masroof) to pichhle qadam ke lafz rehte hain.
 * wapas: [{ animal, lines, fact, a, b, hook, alts: [{ a, b }] }]
 */
async function heroWords(lines, title, ask) {
  const first = () => ask({ kind: 'thumbwords', system: HERO_SYSTEM, prompt: heroWordsPrompt(lines, title), temperature: 0.5, quality: true });
  const { data } = await first();
  // jis janwar ke lafz rad hue woh bhi rehta hai (lafz ke baghair, aakhir mein): us ki haqeeqat par doosra qadam jumle likhta hai
  const read = (d) => {
    const spare = [];
    const good = readHeroWords(d, lines, spare);
    return [...good, ...spare.filter((s, i) => !good.some((g) => g.animal === s.animal) && spare.findIndex((o) => o.animal === s.animal) === i)].slice(0, 10);
  };
  let cands = read(data);
  // 4 se kam janwar: ek dafa aur poochho (dono jawab mila kar)
  if (new Set(cands.map((c) => c.animal)).size < 4) {
    const more = await first().catch(() => null);
    cands = read({ thumbs: [...(Array.isArray(data?.thumbs) ? data.thumbs : []), ...(Array.isArray(more?.data?.thumbs) ? more.data.thumbs : [])] });
  }
  if (!cands.length) return [];
  // qadam 2 aur 3 chhote model se (jaldi jawab): bare models free key par aksar masroof hote hain aur har sawal 1–3 minute
  // latakta hai (dry run 51434823798: lafz ke teen sawal 6.5 minute). Haqeeqat chunne wala pehla sawal bare model se hi.
  let opts = cands.map((c) => (c.a ? [{ a: c.a, b: c.b }] : []));
  try {
    const r = await ask({ kind: 'thumbphrase', system: HERO_SYSTEM, prompt: heroPhrasePrompt(cands, lines), temperature: 0.8 });
    opts = readHeroPhrases(r?.data, cands, heroWordRules(lines));
  } catch (e) {
    log('thumb hero: jumlon ka sawal nahi chala —', String(e.message).slice(0, 120));
  }
  // jis ka ek bhi jumla nahi (lafz rad hue the aur naye bhi na bane) woh janwar nikal jata hai
  const keep = cands.map((c, i) => i).filter((i) => opts[i].length);
  cands = keep.map((i) => cands[i]);
  opts = keep.map((i) => opts[i]);
  if (!cands.length) return [];
  log(`thumb hero: haqeeqat — ${cands.map((c) => `${c.animal}: ${heroFact(c, lines).slice(0, 170)}`).join(' · ').slice(0, 1500)}`);
  let picks = null;
  try {
    const r = await ask({ kind: 'thumbjudge', system: HERO_JUDGE, prompt: heroJudgePrompt(cands, opts, lines), temperature: 0 });
    picks = readHeroJudge(r?.data, cands, opts);
    if (!picks.some(Boolean)) {
      log('thumb hero: editor ka jawab samajh nahi aaya —', JSON.stringify(r?.data ?? null).slice(0, 300));
      picks = null;
    }
  } catch (e) {
    log('thumb hero: editor ka sawal nahi chala —', String(e.message).slice(0, 120));
  }
  // editor ka jawab na aaye: har janwar ka pehla jumla (AI ki tarteeb), hook 5. Sirf ek janwar ka jawab na aaye: 4
  const out = [];
  const seen = [];
  cands.forEach((c, i) => {
    const p = picks ? picks[i] : null;
    const order = [...new Set([...(p ? [p.best, ...(p.next >= 0 ? [p.next] : [])] : []), ...opts[i].keys()])];
    seen.push(`${c.animal}: ${opts[i].map((o, j) => `${HERO_LETTERS[j]} "${o.a} | ${o.b}"`).join(', ')} → ${p ? `${HERO_LETTERS[p.best]}${p.next >= 0 ? HERO_LETTERS[p.next] : ''} ${p.hook}/10${p.broken ? ' TOOTA' : ''}` : 'editor ka jawab nahi'}`);
    if (p?.broken) return;
    const top = opts[i][order[0]];
    out.push({ ...c, a: top.a, b: top.b, hook: p ? p.hook : picks ? 4 : 5, alts: order.slice(1).map((k) => opts[i][k]) });
  });
  log(`thumb hero: jumle — ${seen.join(' · ').slice(0, 2200)}`);
  return out.sort((x, y) => y.hook - x.hook);
}

/** Aankh ka sawal: n frames mein se ek, us par sar aur jism ke dabbe */
function heroEyePrompt(animal, n) {
  return `These are ${n} frames from video clips of a ${animal}, numbered from 0. I need ONE frame for a YouTube thumbnail.
Choose the frame where the ${animal}'s face is the clearest and most striking: eyes visible, in focus, well lit, the whole head inside the frame and large, not hidden behind leaves, no text or watermark, no people. Between two usable frames take the one with the head the right way up and the bigger face. A frame where the animal is small or far away (its head under about a sixth of the frame's height) is not usable.
Each label gives the frame's original size, and the frames are listed sharpest first: between two frames whose faces are equally clear, take the earlier, larger one. A grainy or dull frame is a poor thumbnail even when the face is visible.
For the chosen frame give two boxes as [ymin, xmin, ymax, xmax], each number from 0 to 1000 relative to that frame's height and width:
- "head": tight around the animal's whole head (for a snake, frog, fish or insect: the head with the eyes);
- "body": around the whole visible animal.
"faces": which way the animal looks: "left", "right" or "camera".
"quality": 1 to 10 for how good a thumbnail this frame makes (sharp, face clear and big = high).
"upright": false when the animal's head in that frame is upside down, or the animal lies on its back or is seen from behind; otherwise true.
Answer {"best":-1} only when no frame shows the head of a real ${animal} at all.
Reply as JSON only: {"best":2,"head":[120,480,560,860],"body":[90,300,900,980],"faces":"left","upright":true,"quality":8}`;
}

/** Ek hi frame par sar aur jism ke dabbe (aankh ke chunao ke baad, bare size mein) */
function heroBoxPrompt(animal) {
  return `This is one picture of a ${animal}. Give two boxes as [ymin, xmin, ymax, xmax], each number from 0 to 1000 relative to the picture's height and width:
- "head": tight around the animal's HEAD only: the eyes, the nose and the mouth. Not the neck, not the body. For a snake, eel, fish or frog: only the part that carries the eyes and the mouth.
- "body": around the whole visible animal.
"faces": which way the animal looks: "left", "right" or "camera".
Reply as JSON only: {"head":[120,480,560,860],"body":[90,300,900,980],"faces":"left"}`;
}

/** Aankh ka jawab → { best, head: { x0, y0, x1, y1 } (0–1), body | null, faces, quality } ya null (koi frame theek nahi) */
function readHeroEye(data, n) {
  const best = Number(data?.best);
  if (!Number.isInteger(best) || best < 0 || best >= n) return null;
  const box = (b) => {
    if (!Array.isArray(b) || b.length !== 4 || b.some((v) => !Number.isFinite(Number(v)))) return null;
    const [y0, x0, y1, x1] = b.map((v) => Math.max(0, Math.min(1000, Number(v))) / 1000);
    return x1 - x0 > 0.03 && y1 - y0 > 0.03 ? { x0, y0, x1, y1 } : null;
  };
  const head = box(data.head);
  if (!head) return null;
  const faces = String(data.faces || '').toLowerCase();
  // ulta / leta hua / peechhe se: 3 number kam (dry run 51377368494: ulta leta jaguar 8/10 le gaya tha)
  const upright = data.upright !== false;
  // sar bohat chhota (door ka janwar): had tak barhane par bhi chhota aur dhundla rehta hai (dry run 51398998029 ki eel)
  const small = head.y1 - head.y0 < 0.15 && head.x1 - head.x0 < 0.15;
  return { best, head, small, body: box(data.body), faces: ['left', 'right', 'camera'].includes(faces) ? faces : '', upright, quality: Math.max(1, Math.min(10, (Number(data.quality) || 5) - (upright ? 0 : 3))) };
}

/**
 * Ek janwar ki lines (ids) ki clips se frame: har clip se 3 jagah (PNG — JPEG encoder kuch clips par nakaam hota tha,
 * run 51366393397), ruki hui asli tasveer (kind image, AI nahi) seedhi. skip: clips jo pehle kisi thumbnail par lag
 * chukin. Wapas sab se ache 10: [{ file, line, clip, w, h, mean, score }].
 */
async function heroFrames(video, ids, dir, tag, skip = new Set()) {
  const F = require('./ffmpeg');
  const sharp = require('sharp');
  const stock = require('./stock');
  const want = new Set(ids);
  const wide = video?.kind !== 'short';
  const seen = new Set();
  const clips = [];
  for (const v of video?.visuals?.lines || []) {
    if (!want.has(v.id)) continue;
    for (const sh of v?.shots || []) {
      if (!sh?.url || sh.near || !/^https?:/i.test(sh.url) || !(sh.kind === 'video' || (sh.kind === 'image' && !sh.ai))) continue;
      const url = sh.url.replace(/#t=.*$/, '');
      const key = sh.clip_id || url;
      if (seen.has(key) || skip.has(key)) continue;
      seen.add(key);
      clips.push({ url, still: sh.kind === 'image', dur: Number(sh.dur) || 0, line: v.id, clip: key, tall: (sh.h || 0) > (sh.w || 0) });
    }
  }
  if (wide) clips.sort((a, b) => Number(a.tall) - Number(b.tall));
  const out = [];
  let k = 0;
  // Janwar ki sab clips mein se barabar fasle par 8 tak (pehli 4 hi lene se eel ki achi tasveer kabhi aati, kabhi nahi:
  // dry runs 51380427560, 51382131388). Ruki hui asli tasveerein 5 tak (sirf utarni hoti hain), baqi jagah videos ki.
  const spread = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.floor((i * list.length) / max)]));
  // (5 tasveeron mein bhi eel ki behtareen tasveer chhoot gayi, dry run 51398998029: ab 12 tak)
  // (12 ke namoone mein eel ki behtareen tasveer kabhi aati thi kabhi nahi — lines ki ginti badalte hi namoona badal jata
  // hai, dry run 51434823798: ab 24 tak, yani aam taur par sab)
  const stills = spread(clips.filter((c) => c.still), 24);
  const chosen = [...stills, ...spread(clips.filter((c) => !c.still), stills.length >= 6 ? 3 : 8 - stills.length)];
  const pts = chosen.length > 4 ? [0.25, 0.6] : [0.15, 0.4, 0.65];
  for (const c of chosen) {
    for (const at of c.still ? [0] : pts) {
      const file = path.join(dir, `${tag}_${k++}.png`);
      try {
        if (c.still) await stock.fetchTo(c.url, file);
        else {
          const span = Math.min(c.dur > 1 ? c.dur : 6, 12); // aankh ne clip ke shuru ke second dekhe the
          const t = Math.max(0.3, span * at).toFixed(2);
          const head = /^https:\/\/upload\.wikimedia\.org\//.test(c.url) ? ['-user_agent', stock.wikimediaUA()] : [];
          const tail = ['-frames:v', '1', '-vf', "scale='min(1920,iw)':-2", '-pix_fmt', 'rgb24', file];
          await F.run([...head, '-ss', t, '-i', c.url, ...tail], dir);
          // kuch clips par tez seek (-ss pehle) koi frame nahi deta aur ffmpeg phir bhi 0 par khatam hota hai (dry run
          // 51375208092): tab shuru se parh kar wahi second
          if (!fs.existsSync(file)) await F.run([...head, '-i', c.url, '-ss', t, ...tail], dir);
          if (!fs.existsSync(file)) continue;
        }
        // tezi chhoti tasveer par naapo: poore size par daane (noise) bhi "tezi" ginte hain aur dhundli, daanedar tasveer
        // upar aa jati hai (dry run 51434823798 ki eel). sharp ka stats() asal file ka hota hai, is liye pehle buffer.
        const st = await sharp(await sharp(file).resize(480, 480, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()).stats();
        const meta = await sharp(file).metadata();
        const mean = st.channels.slice(0, 3).reduce((a, ch) => a + ch.mean, 0) / 3;
        // andhere pas-e-manzar par roshan janwar acha hota hai (eel ki behtareen tasveer ki ausat roshni 19 thi): ausat
        // nahi, farq (stdev) aur sab se roshan nuqta dekho
        const dev = st.channels.slice(0, 3).reduce((a, ch) => a + ch.stdev, 0) / 3;
        const top = Math.max(...st.channels.slice(0, 3).map((ch) => ch.max));
        const light = mean > 225 || top < 90 ? 0.4 : dev < 18 ? 0.6 : 1;
        const big = Math.min(1, (meta.width || 0) / 1920) * 0.5 + 0.5;
        out.push({ file, line: c.line, clip: c.clip, w: meta.width || 0, h: meta.height || 0, mean: Math.round(mean), score: (st.sharpness || 0) * light * big * (wide && c.tall ? 0.5 : 1) });
      } catch (e) {
        log('thumb frame', c.line, String(e.message).slice(0, 120));
      }
    }
  }
  // khari clip ka frame 16:9 mein 30% aaina maangta hai (dry run 51432580082 ka jaguar): 3+ lete hue frame hon to khare nahi
  const flat = out.filter((f) => f.w >= f.h);
  return (flat.length >= 3 ? flat : out).sort((a, b) => b.score - a.score).slice(0, 10);
}

/** Gemini ki aankh: frames (chhote kar ke) → readHeroEye ka jawab */
async function heroEye(frames, animal, ask) {
  const sharp = require('sharp');
  const parts = [];
  for (let i = 0; i < frames.length; i++) {
    const data = (await sharp(frames[i].file).rotate().resize(640, 640, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer()).toString('base64');
    parts.push({ text: `Frame ${i} (${frames[i].w}x${frames[i].h}):` }, { image: { mime: 'image/jpeg', data } });
  }
  // Aankh "koi nahi" kahe to wohi faisla hai, doosri nazar nahi. Dry run 51420758098: doosri nazar ko kaha tha ke nasal na
  // parkhe, to glass frog ki jagah aam sabz maindak "SEE-THROUGH | BODY" ke saath lag gaya — aankh ka inkaar durust tha.
  // (Lafz aankh ko bataye the to us ne chehre ki jagah lafz se milta frame chuna — pani mein peechhe se jaguar, dry run
  // 51432580082 — is liye nahi batate: saaf chehra pehle.)
  const { data } = await ask({ kind: 'vision', system: 'You choose frames for wildlife thumbnails. Be strict, and precise with the boxes.', prompt: heroEyePrompt(animal, frames.length), parts, temperature: 0 });
  const eye = readHeroEye(data, frames.length);
  if (!eye) {
    log(`thumb hero: ${animal} — aankh ka jawab: ${JSON.stringify(data ?? null).slice(0, 160)}`);
    return null;
  }
  // Dabbe dobara, sirf chune hue frame par aur bare size mein: 10 chhote frames wale sawal ka "sar" kabhi poore jism ko gher
  // leta hai (dry runs 51415358498, 51432580082: eel ka sar frame ki 63% chaurai → crop dheela, lafz sar par).
  try {
    const big = (await sharp(frames[eye.best].file).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString('base64');
    const r = await ask({ kind: 'vision', system: 'You draw precise boxes on wildlife pictures.', prompt: heroBoxPrompt(animal), parts: [{ image: { mime: 'image/jpeg', data: big } }], temperature: 0 });
    const fine = readHeroEye({ ...(r?.data && typeof r.data === 'object' ? r.data : {}), best: 0 }, 1);
    if (fine) {
      const pc = (b) => [b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 100)).join(',');
      if (pc(fine.head) !== pc(eye.head)) log(`thumb hero: ${animal} — sar ka dabba dobara: ${pc(eye.head)} → ${pc(fine.head)}`);
      Object.assign(eye, { head: fine.head, small: fine.small, body: fine.body || eye.body, faces: fine.faces || eye.faces });
    }
  } catch (e) {
    log(`thumb hero: ${animal} — dabba dobara nahi mila:`, String(e.message).slice(0, 120));
  }
  return eye;
}

/**
 * Teen HERO thumbnails ka mansooba: lafz (ek AI sawal) → har janwar ke frame → aankh. Wapas [{ file, w, h, lines: [a, b],
 * text, animal, line, clip, head, body, faces, quality }] (0–3; jitne kam hon utni thumbnails purane asli roop mein).
 * MOCK / ffmpeg ke baghair []. io.llm: tests.
 */
async function heroPicks(video, dir, io = {}) {
  const F = require('./ffmpeg');
  if (MOCK || !F.available()) return [];
  const ask = io.llm || require('./llm').llmJson;
  const lines = (video?.script?.lines || []).map((l) => ({ id: l.id, text: String(l.text_roman || l.text_ur || '').replace(/\s+/g, ' ').trim() })).filter((l) => l.id && l.text);
  if (!lines.length) return [];
  const title = [video?.seo?.titles?.[video?.seo?.chosen_title || 0], video?.title].find((t) => typeof t === 'string' && t.trim()) || '';
  const cands = await heroWords(lines, title, ask);
  // janwar ki lines = us ke poore hisse (item) ki lines: AI kabhi 5 ids deta hai kabhi 25, aur frame unhi ki clips se aate hain
  const { sectionKey, NO_ITEM } = require('./list');
  const secOf = new Map((video?.script?.lines || []).map((l) => [l.id, sectionKey(l.section)]));
  for (const c of cands) {
    const count = {};
    for (const id of c.lines) {
      const k = secOf.get(id);
      if (k && !NO_ITEM.has(k)) count[k] = (count[k] || 0) + 1;
    }
    const main = Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0];
    if (main) c.lines = [...new Set([...c.lines, ...[...secOf].filter(([, k]) => k === main).map(([id]) => id)])];
  }
  log(`thumb hero: lafz — ${cands.map((c) => `${c.animal}: "${c.a} | ${c.b}" ${c.hook}/10 (${c.lines.length} lines)`).join(' · ') || 'koi nahi'}`);
  const out = [];
  const used = new Set(); // clips jo kisi thumbnail par lag chukin
  const spare = []; // seedha chehra lekin 5–6/10: sirf tab jab ache teen poore na hon
  const GOOD = 7;
  let n = 0;
  // Ek janwar: us ki clips ke frame → aankh. Wapas pick ya null. Ulta / leta hua / peechhe se chehra kabhi nahi lagta
  // (dry runs 51377368494, 51382131388: jaguar ka wahi ulta frame har dafa).
  const tryOne = async (c) => {
    try {
      const frames = await heroFrames(video, c.lines, dir, `hero${n++}`, used);
      if (!frames.length) {
        log(`thumb hero: ${c.animal} — koi frame nahi (clip nahi / pehle lag chuki)`);
        return null;
      }
      const eye = await heroEye(frames, c.animal, ask);
      if (!eye || eye.quality < 5 || !eye.upright || eye.small) {
        log(`thumb hero: ${c.animal} — aankh ko koi frame pasand nahi (${frames.length} dekhe${eye ? `, behtareen ${eye.quality}/10${eye.upright ? '' : ', ulta'}${eye.small ? ', sar bohat chhota' : ''}` : ''})`);
        return null;
      }
      const f = frames[eye.best];
      log(`thumb hero: ${c.animal} — frame ${f.line} (${f.w}x${f.h}, roshni ${f.mean}), sar ${[eye.head.x0, eye.head.y0, eye.head.x1, eye.head.y1].map((v) => Math.round(v * 100)).join(',')}%, rukh ${eye.faces || '?'}, ${eye.quality}/10${eye.quality < GOOD ? ' — ihtiyat mein' : ''}`);
      return { file: f.file, w: f.w, h: f.h, mean: f.mean, lines: [c.a, c.b].filter(Boolean), text: `${c.a} ${c.b}`.trim(), animal: c.animal, line: f.line, clip: f.clip, head: eye.head, body: eye.body, faces: eye.faces, quality: eye.quality };
    } catch (e) {
      log(`thumb hero: ${c.animal} —`, String(e.message).slice(0, 160));
      return null;
    }
  };
  // 1. alag alag janwar, AI ki tarteeb se (behtareen pehle)
  for (const c of cands.filter((x, i) => cands.findIndex((o) => o.animal === x.animal) === i)) {
    if (out.length >= 3) break;
    const p = await tryOne(c);
    if (!p) continue;
    if (p.quality < GOOD) {
      spare.push(p);
      continue;
    }
    used.add(p.clip);
    out.push(p);
  }
  // 2. ache teen na hue: 5–6/10 wale (behtar pehle), ek clip do thumbnails par nahi
  for (const p of spare.sort((a, b) => b.quality - a.quality)) {
    if (out.length >= 3) break;
    if (used.has(p.clip)) continue;
    used.add(p.clip);
    out.push(p);
  }
  // 3. phir bhi kam: jo janwar lag chuke un ki DOOSRI clip — AI ne usi janwar ke doosre lafz diye hon to woh, warna wahi
  for (const done of [...out]) {
    if (out.length >= 3) break;
    const self = cands.find((c) => c.animal === done.animal);
    const alt = cands.find((c) => c.animal === done.animal && `${c.a} ${c.b}`.trim() !== done.text) || (self?.alts?.[0] ? { ...self, a: self.alts[0].a, b: self.alts[0].b } : self);
    const p = alt ? await tryOne(alt) : null;
    if (!p) continue;
    used.add(p.clip);
    out.push(p);
  }
  return out;
}

/**
 * HERO tasveer: frame → 1280x720 PNG. Sar ek taraf bara (heroCrop; kinara kam pare to aaina), janwar tez / roshan /
 * rangeen, baqi dhundla aur andhera. box: { head, body, faces } (0–1). Wapas { base, crop }.
 */
async function heroImage(file, box) {
  const sharp = require('sharp');
  const src = await sharp(file).rotate().removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  let fw = src.info.width;
  const fh = src.info.height;
  const ch = src.info.channels;
  const px = (b) => (b ? [b.x0 * fw, b.y0 * fh, b.x1 * fw, b.y1 * fh] : null);
  const c = heroCrop(fw, fh, { head: px(box.head), body: px(box.body), faces: box.faces });
  if (!c.head) return { base: null, crop: c };
  let data = src.data;
  const padL = Math.ceil(c.padL);
  const padR = Math.ceil(c.padR);
  if (padL || padR) {
    const ext = await sharp(data, { raw: { width: fw, height: fh, channels: ch } }).extend({ left: padL, right: padR, extendWith: 'mirror' }).raw().toBuffer({ resolveWithObject: true });
    data = ext.data;
    fw = ext.info.width;
  }
  const left = Math.max(0, Math.min(fw - 2, Math.round(c.left + padL)));
  const top = Math.max(0, Math.min(fh - 2, Math.round(c.top)));
  const area = { left, top, width: Math.max(2, Math.min(fw - left, Math.round(c.width))), height: Math.max(2, Math.min(fh - top, Math.round(c.height))) };
  const R = { raw: { width: W, height: H, channels: ch } };
  const cut = await sharp(data, { raw: { width: fw, height: fh, channels: ch } }).extract(area).resize(W, H, { fit: 'fill' }).raw().toBuffer();
  // roshni: andhera frame (jungle, kaala janwar) utha lo — sirf janwar wali tah par
  const st = await sharp(cut, R).stats();
  const mean = st.channels.slice(0, 3).reduce((a, x) => a + x.mean, 0) / Math.min(3, st.channels.length);
  const lift = mean < 95 ? Math.min(1.5, 105 / Math.max(40, mean)) : 1;
  const bg = await sharp(cut, R).blur(11).modulate({ brightness: 0.5, saturation: 0.8 }).raw().toBuffer();
  // nikhaar halka (asli photo lage): barha kar banayi ya andhere se uthayi tasveer par sharpen nahi (daane ubharte hain)
  let graded = sharp(cut, R).modulate({ saturation: 1.24, brightness: 1.03 * lift }).linear(1.1, -9);
  if (W / area.width <= 1.15 && lift <= 1.2) graded = graded.sharpen({ sigma: 1, m1: 0.5, m2: 1.6 });
  const sharpCut = await graded.raw().toBuffer();
  // janwar wali tah ka alpha = narm beizvi daira (SVG ka alpha channel)
  const f = heroFocus(c);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g"><stop offset="0.5" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="${f1(f.cx)}" cy="${f1(f.cy)}" rx="${f1(f.rx)}" ry="${f1(f.ry)}" fill="url(#g)"/></svg>`);
  const alpha = await sharp(mask).resize(W, H, { fit: 'fill' }).ensureAlpha().extractChannel(3).raw().toBuffer();
  const fg = await sharp(sharpCut, R).joinChannel(alpha, { raw: { width: W, height: H, channels: 1 } }).png({ compressionLevel: 2 }).toBuffer();
  const base = await sharp(bg, R).composite([{ input: fg, left: 0, top: 0 }]).png({ compressionLevel: 2 }).toBuffer();
  return { base, crop: c };
}

/* --------------------------------------------------------------- tasveer (sharp) */

const AI_MEAN = 60; // AI ke manzar ki kam se kam ausat roshni (0–255)
const AI_LIFT_MAX = 1.7;
/** Andheri AI tasveer ko roshan karne ka gamma (1 = jaisi hai) */
const aiLift = (mean) => Math.min(AI_LIFT_MAX, Math.max(1, AI_MEAN / Math.max(1, Number(mean) || AI_MEAN)));

/**
 * Ek thumbnail (asli roop). scene: tasveer ki file ('' to gehra saada pas-e-manzar); text: 2–4 lafz; variant 0|1|2;
 * out: JPEG (1280x720, 2 MB se kam). name / logoFile ab istemal nahi hote (purane bulane wale chalte rahein).
 */
async function makeThumb({ scene = '', text, variant = 0, out, hero = null }) {
  const sharp = require('sharp');
  await B.brandFonts();
  await displayFont(); // Anton
  let svg = null;
  let base = null;
  // HERO roop: aankh ka dabba ho to. Koi bhi ghalti → purana asli roop (thumbnail phir bhi banti hai)
  if (hero && scene) {
    try {
      const h = await heroImage(scene, hero);
      if (h.base) {
        base = h.base;
        svg = Buffer.from(heroSvg({ text, lines: hero.lines, side: h.crop.side, head: h.crop.head }));
        hero.used = true;
      }
    } catch (e) {
      log('thumb hero tasveer', String(e.message).slice(0, 160));
    }
  }
  if (!base) {
    svg = Buffer.from(realSvg({ variant, text }));
    base = scene ? await realGrade(scene) : { create: { width: W, height: H, channels: 3, background: '#10241a' } };
  }
  const make = (q) => sharp(base).composite([{ input: svg, left: 0, top: 0 }]).jpeg({ quality: q, mozjpeg: true }).toFile(out);
  await make(90);
  if (fs.statSync(out).size > MAX_BYTES) await make(78);
  return out;
}

module.exports = { makeThumb, thumbSvg, realSvg, realLayout, realFrames, heroCrop, heroFocus, heroLines, heroLayout, heroSvg, heroWordsPrompt, readHeroWords, heroWordRules, heroPhrasePrompt, readHeroPhrases, heroJudgePrompt, readHeroJudge, heroRows, heroWords, heroEyePrompt, heroBoxPrompt, readHeroEye, heroPicks, HERO, HERO_MAX, layout, pickScenes, sceneCandidates, displayFont, displayFontFile, aiLift, W, H, STAMP };
