'use strict';
/**
 * render.js — video jorna (ffmpeg):
 *   har line = 1–2 shots (lambi line ke do: har 3–4 sec baad manzar badalta hai). Clip par halka pan, tasveer par zoom.
 *   Shots ke beech seedha cut; sirf naye hisse (section) ke shuru mein halka fade → shots jor kar body
 *   awaaz ki track (har line ki awaaz siron ki khamoshi kaat kar, line ki lambai tak pad) + music (bolte waqt ek hi
 *   dheemi satah, sirf mohar ke waqfon mein oopar) → mix
 *   captions (ASS) + logo burn → main_full ; [cold_full +] intro + main_full + outro → final.mp4
 *   Shorts: wahi shots 9:16 mein, upar hook title, aakhir mein brand action ka end card (~3.4 sec, outro ki zubaan
 *   mein: renderShort / brandfx.shortEnd); woh na ho to purana 3 sec ka saada "Poori video channel par" card.
 *   Khaas cheezein (lib/fx.js, 2026-12-09): "cold" lines logo wale intro se PEHLE chalti hain (cold + intro + main + outro);
 *   bare number aur "SACH ya AFSANA" ki mohar captions wali ASS file mein hi banti hain (captions.js fxEvents); mohar ka
 *   waqfa ek "line" hai jis ki awaaz mohar ki dhamak hai (stampSound) aur tasveer pichhli line wali.
 * Naya look (package C, 2026-12-18; brandfx.js): tarteeb [cold +] intro + Bismillah (2 s) + main + outro. Ayat, hadees aur
 *   naam ke card brandfx ki PNG (lookArgs: halka push-in); ayat wali line par caption nahi. Tasveer / clip par halka garm
 *   rang (WARM, shotSrc ka warm). Music default band; ambience (bahut halki hawa) mixAudio ke amb se, awaaz se AMB.under dB neeche.
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { ROOT, log, clamp, escXml, pool, sleep, UserError } = require('./core');
const { downloadTo } = require('./files');
const { fetchTo, isWm, clipFile, clipStart } = require('./stock');
const F = require('./ffmpeg');
const { buildAss, STAMP_HIT } = require('./captions');
const { libraryTrack } = require('./music');

const GAP = 0.35; // line ke baad ki khamoshi jab waqfa tay na ho; logo aur mohar se pehle ab bhi yehi (sec)
// 2026-12-14 (setPauses): hisse ke andar chhota waqfa, naya hissa shuru ho to lamba. item: number card wali line (fehrist
// ka elaan) poori kam se kam itne sec ki ho — card parha ja sake; us ke liye waqfa itemMax se zyada nahi barhta
const PAUSE = { line: 0.2, part: 0.5, item: 2.6, itemMax: 1.5 };
const LOGO_SEEN = 5; // logoStays: kone ka ausat farq is se zyada ho to logo laga hua hai (bina logo ke 1–2 hota hai)
const SIZES = { wide: { w: 1920, h: 1080 }, tall: { w: 1080, h: 1920 } };
// naya look: khaali shot ka gehra sabz gradient, tasveer / clip ka halka garm rang, sunehri likhai (brandfx LOOK.light)
const GRADIENT = 'c0=0x000000:c1=0x0B0B0C:c2=0x1C1C1F';
const WARM = 'colorbalance=rs=0.02:bs=-0.02:rm=0.04:bm=-0.04:rh=0.02:bh=-0.03';
const GOLD_TEXT = '0xFFD84A';
const frames = (sec) => Math.max(1, Math.round(sec * F.FPS));
const snap = (sec) => frames(sec) / F.FPS;
const fx = (n) => n.toFixed(3);
/** Line ke baad ka waqfa (sec): setPauses ne rakha ho to wohi, warna purana GAP; mohar ke waqfe ka apna koi nahi */
const gapOf = (a) => (a.stamp ? 0 : typeof a.gap === 'number' ? a.gap : GAP);
/** Line ki lambai: awaaz + us ke baad ka waqfa; mohar ke waqfe ki apni (hold) */
const lineDur = (a) => snap(a.stamp ? a.hold || 3 : Math.max(1.2, (a.audio_dur || 2) + gapOf(a)));
/** Line ke aakhir ki asli khamoshi (sec) jab us ki lambai D ho: 1.2s tak barhai gayi chhoti line mein waqfe se zyada. Timeline ka gap yehi (captions.js) */
const quietOf = (a, D) => (a.stamp ? 0 : Math.max(gapOf(a), D - (a.audio_dur || 2)));

/* ------------------------------------------------------------ helpers */

async function write(dir, name, text) {
  await fsp.writeFile(path.join(dir, name), text, 'utf8');
  return name;
}

/** Latin text ko lines mein todo (maxChars har line) */
function wrap(text, maxChars) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 3);
}

/** drawtext filter (textfile se, taake escaping ka masla na ho) */
function drawText(dir, name, text, { font, size, y, color = 'white', box = false, alphaIn = 0, x = '(w-text_w)/2', boxColor = 'black@0.55' }) {
  const clean = String(text || '').replace(/%/g, ' percent ').replace(/[{}\\]/g, '').trim();
  fs.writeFileSync(path.join(dir, name), clean, 'utf8');
  const parts = [`textfile=${name}`, `fontsize=${Math.round(size)}`, `fontcolor=${color}`, `x=${x}`, `y=${y}`, 'borderw=4', 'bordercolor=black@0.8', 'line_spacing=10'];
  if (font) parts.push(`fontfile=${font}`);
  if (box) parts.push('box=1', `boxcolor=${boxColor}`, 'boxborderw=22');
  if (alphaIn) parts.push(`alpha='if(lt(t,${alphaIn}),t/${alphaIn},1)'`);
  return `drawtext=${parts.join(':')}`;
}

/* -------------------------------------------------------------- shots */

/*
 * Tasveer par camera ki harkat (2026-12-14). Owner: "videos mein clips kam hain, zyada images hi zoom out ho rahi" —
 * har tasveer beech se wahi dheema zoom karti thi. Ab tasveer aise chalti hai jaise documentary mein purani tasveer
 * filmayi jati hai:
 *   in / out      ek nuqte ki taraf barhna / wahan se peeche hatna (nuqta beech se hat kar)
 *   right / left  baen se daen / daen se baen
 *   up / down     neeche se upar / upar se neeche
 *   drift         tirchha sarakna, saath halka sa barhna
 * Qaide (photoMove): harkat ki chaar qismein hain (zoom / pan / tilt / drift) aur naya shot pichhle do tasveer wale
 * shots wali qisam nahi leta — lagataar teen tasveerein teen alag qismon se chalti hain, beech mein clip aaye tab bhi;
 * safar frame ka 12–16% (pehle 10% tha), chhote shot mein kam, taake raftaar har shot mein ek jaisi dheemi rahe;
 * harkat shot ke number se tay hoti hai (Math.random nahi) — dobara render par wahi aati hai.
 * Ek hi tasveer wali lambi line (splitShots): pehle khula manzar, phir cut kar ke usi tasveer ka qareebi hissa.
 * Wahi tasveer agle shot mein bina cut ke (mohar ka waqfa, ya jis line ki apni tasveer nahi utri): camera wahin se
 * aage chalta hai jahan pichhla shot ruka tha, tasveer uchhalti nahi.
 * Framing = { z: zoom (1 = poori tasveer), cx, cy: khirki ka markaz, tasveer ke hisse mein (0.5 = beech) }.
 */
const PHOTO_SCALE = 2.5; // zoompan se pehle tasveer itne guna bari (ek dafa): harkat ka qadam aadhe pixel se chhota
const SOLO_SPLIT = 5; // ek hi tasveer wali line is se lambi (sec) ho to us ke do framing
const MOVE_GROUPS = ['zoom', 'pan', 'tilt', 'drift'];
const MOVE_AIMS = [[-1, -0.6], [1, -0.6], [0, -1], [-0.8, 0.7], [0.8, 0.7]]; // zoom / qareebi framing kis taraf (beech se hat kar)
let lastPhoto = null; // pichhla tasveer wala shot: { file, w, h, move } — sirf planShot (shotMove) chhoota hai, video ki tarteeb mein

/** Shot ke number se beej (FNV-1a): wahi number → wahi harkat */
function seedOf(index) {
  let s = 2166136261;
  for (const ch of String(index)) s = Math.imul(s ^ ch.charCodeAt(0), 16777619);
  return s >>> 0;
}

/** Beej se 0–1 ke number (mulberry32) */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tasveer ke ek shot ki harkat (sirf hisaab, koi side effect nahi).
 * seed: shot ka beej; dur: sec; tall: Short (9:16); prev: pichhle tasveer wale shot ki harkat (ya null);
 * same: yeh wahi tasveer hai jo bilkul pichhle shot mein thi; cut: usi tasveer ka naya framing manga gaya hai (splitShots).
 * wapas: { name, group, level: 'wide'|'close', z0, z1, cx0, cx1, cy0, cy1, recent } — shuru ka framing 0, aakhir ka 1;
 * recent = is shot samet pichhli do qismein (agla shot in mein se nahi leta).
 */
function photoMove({ seed = 0, dur = 4, tall = false, prev = null, same = false, cut = false } = {}) {
  const rand = seeded(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const a = clamp(dur / 3.6, 0.45, 1); // chhota shot kam safar karta hai
  const reach = (z) => (1 - 1 / z) / 2; // is zoom par markaz beech se zyada se zyada itna hat sakta hai
  // markaz ko us zoom ki had ke andar rakho, had se zara pehle (1e-4 = chauthai pixel: khirki poore pixel ki hoti hai, ain
  // had par us ka chhota rukh pixel ka kasr bahar ja sakta tha); 5 hindson par, hamesha beech ki taraf gol
  const fit = (c, z) => 0.5 + Math.sign(c - 0.5) * (Math.floor(Math.min(Math.abs(c - 0.5), Math.max(0, reach(z) - 1e-4)) * 1e5 + 1e-6) / 1e5);
  const lately = prev ? prev.recent || [prev.group] : []; // pichhle do tasveer wale shots ki qismein (hold ginti mein nahi)
  const mk = (name, group, level, z0, z1, c0, c1) => ({ name, group, level, z0, z1, cx0: fit(c0[0], z0), cx1: fit(c1[0], z1), cy0: fit(c0[1], z0), cy1: fit(c1[1], z1), recent: group === 'hold' ? lately : [group, ...lately].slice(0, 2) });

  // wahi tasveer, cut nahi manga (ya pichhla shot pehle hi qareeb tha): jahan ruka tha wahin se halka sa aage
  if (same && prev && (!cut || prev.z1 > 1.19)) {
    const end = [prev.cx1, prev.cy1];
    return mk('hold', 'hold', prev.level, prev.z1, r4(Math.min(prev.z1 + 0.04 * a, 1.6)), end, end);
  }
  // usi tasveer ka doosra framing: jahan pichhla shot ruka us se kam az kam 1.2 guna qareeb, warna cut jhatka lagta hai
  // (Short mein tasveer pehle hi kat kar bari hoti hai, is liye wahan thora kam)
  const close = Boolean(cut);
  const level = close ? 'close' : 'wide';
  const base = close ? r4(clamp((same && prev ? prev.z1 : 1) * 1.22, tall ? 1.22 : 1.28, 1.45)) : 1;
  const group = pick(MOVE_GROUPS.filter((g) => !lately.includes(g))); // pichhle do shots wali qismein nahi: A-B-A bhi nahi banta
  const [sx, sy] = pick(MOVE_AIMS);
  const flip = rand() < 0.5;

  if (group === 'zoom') {
    const near = r4(base + (close ? 0.1 : 0.15) * a);
    const aimZ = close ? base : near;
    const aim = [0.5 + sx * (close ? 0.7 : 0.8) * reach(aimZ), 0.5 + sy * (close ? 0.7 : 0.8) * reach(aimZ)];
    return flip ? mk('out', group, level, near, base, aim, aim) : mk('in', group, level, base, near, aim, aim);
  }
  // qareebi framing ka thikana (khule framing mein beech)
  const home = close ? [0.5 + sx * 0.7 * reach(base), 0.5 + sy * 0.7 * reach(base)] : [0.5, 0.5];
  if (group === 'pan' || group === 'tilt') {
    const travel = (close ? 0.13 : group === 'pan' ? 0.15 : 0.16) * a; // frame ka hissa
    const z = r4(close ? base + 0.03 : 1 + travel);
    const half = Math.min(travel / (2 * z), reach(z));
    const i = group === 'pan' ? 0 : 1;
    const lo = clamp(home[i] - half, 0.5 - reach(z), 0.5 + reach(z) - 2 * half);
    const from = [...home];
    const to = [...home];
    from[i] = lo;
    to[i] = lo + 2 * half;
    // pan: right = khirki baen se daen. tilt: up = khirki neeche se upar (y ghat'ta hai)
    if (group === 'pan') return flip ? mk('left', group, level, z, z, to, from) : mk('right', group, level, z, z, from, to);
    return flip ? mk('down', group, level, z, z, from, to) : mk('up', group, level, z, z, to, from);
  }
  const z0 = r4(base + (close ? 0 : 0.11 * a));
  const z1 = r4(z0 + 0.05 * a);
  const half = ((close ? 0.1 : 0.12) * a) / (z0 + z1);
  const dx = flip ? -1 : 1;
  const dy = rand() < 0.5 ? -1 : 1;
  return mk('drift', group, level, z0, z1, [home[0] - dx * half, home[1] - dy * half], [home[0] + dx * half, home[1] + dy * half]);
}

/**
 * Harkat → ffmpeg ke filter (tasveer ek hi frame ki input hai; n = shot ke frames).
 * zoompan khirki ko poore pixel par rakhta hai, is liye: (1) tasveer pehle PHOTO_SCALE guna bari, (2) yuv444p (420 mein
 * khirki 2-2 pixel par atakti hai), (3) zoom aisa ke khirki ka lamba rukh hamesha juft pixel ka rahe — warna zoom ke
 * dauran markaz aadha pixel idhar udhar hilta hai (purane zoom ki kapkapahat). Ibaarat mein sirf + ya - (ffmpeg "+-"
 * nahi maanta).
 */
function moveFilter(move, n, { w, h }) {
  const P = `min(on/${n},1)`;
  const lin = (a, b, digits) => {
    const d = b - a;
    if (Math.abs(d) < 0.5 * 10 ** -digits) return a.toFixed(digits);
    return `(${a.toFixed(digits)}${d > 0 ? '+' : '-'}${Math.abs(d).toFixed(digits)}*${P})`;
  };
  const side = w >= h ? 'iw' : 'ih'; // lamba rukh: zoom ke qadam sab se bareek isi par
  const z = `${side}/(2*floor(${side}/(2*${lin(move.z0, move.z1, 4)}))+0.25)`;
  const x = `${lin(move.cx0, move.cx1, 5)}*iw-floor(iw/zoom)/2`;
  const y = `${lin(move.cy0, move.cy1, 5)}*ih-floor(ih/zoom)/2`;
  const big = `${Math.round(w * PHOTO_SCALE)}:${Math.round(h * PHOTO_SCALE)}`;
  return [`scale=${big}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${big}`, 'format=yuv444p', `zoompan=z='${z}':x='${x}':y='${y}':d=${n + 2}:s=${w}x${h}:fps=${F.FPS}`, 'format=yuv420p'];
}

/**
 * Is shot ki harkat, pichhle shots ki yaad (lastPhoto) ke saath — planShot har shot par ek dafa bulata hai, usi tarteeb
 * mein jis mein shots video mein aate hain (ffmpeg baad mein, do ek saath: runShots). Harkat wali tasveer na ho (clip,
 * khaali screen, purana zoom) to null: tab tasveer bhula di jati hai (agla shot "wahi tasveer" nahi ginta) magar pichhli
 * harkaton ki qismein yaad rehti hain.
 * Render ka pehla shot (number 0, Short mein s<n>_0) sab bhula deta hai: har video / Short apne aap se shuru hoti hai.
 */
function shotMove(src, { w, h }, D, index) {
  if (/(^|_)0$/.test(String(index))) lastPhoto = null;
  if (src.kind !== 'image' || src.plain || src.old) {
    if (lastPhoto) lastPhoto = { ...lastPhoto, file: null };
    return null;
  }
  const same = Boolean(lastPhoto && lastPhoto.file === src.file && lastPhoto.w === w && lastPhoto.h === h);
  const move = photoMove({ seed: seedOf(index), dur: D, tall: h > w, prev: lastPhoto ? lastPhoto.move : null, same, cut: Boolean(src.cut) });
  lastPhoto = { file: src.file, w, h, move };
  return move;
}

/*
 * Shots do ek saath (2026-12-18, raftaar). Har shot ek ffmpeg hai; tasveer wale shot ka zyada waqt ek hi core par chalne
 * wale filters (zoompan, vignette) mein jata hai, is liye do shots ek saath bante hain to render jaldi hota hai. Magar
 * tasveer ki harkat pichhle shots par tikti hai (lastPhoto, lastPillar), is liye shot ke do qadam hain:
 *   planShot  video ki tarteeb mein, ek ke baad ek: saari yaad sirf yahan parhi / likhi jati hai (harkat, khari tasveer
 *             ka push-in), pehli koshish ka poora ffmpeg command yahin banta hai aur us ki log line yahin chhapti hai.
 *   runShot   sirf ffmpeg chalata hai, module ki koi yaad nahi chhoota. Na bane to wohi silsila jo pehle tha (naam ke
 *             baghair → purana zoom → saada → gradient), usi harkat / naqshe se jo planShot ne diya.
 * Command har shot ka harf ba harf wohi jo pehle ek ke baad ek bante waqt jata tha (tools/check-speed.js, main a7215f4 ka
 * record). Ek jaan boojh kar farq, sirf nakami par: pehle chalti tasveer na banti (purana zoom) to us tasveer ki yaad mit
 * jati thi, aur khari tasveer na banti (saada / gradient) to us se pehle wali khari tasveer ki yaad wapas aa jati thi — agla
 * shot wahi tasveer ho to woh pehle "wahi tasveer" nahi ginta tha. Ab agla shot pehle hi tay ho chuka hota hai: woh wahin
 * se aage chalta hai jaise nakaam shot bana hi ho, aur nakami kisi aur shot ko nahi badalti. DX_SHOT_JOBS=1: ek ke baad ek.
 */

/** Nakaam koshish ke baad agli: wohi job, kuch cheezein badli; command dobara banta hai (ready nahi) */
const retry = (job, change) => ({ ...job, ...change, ready: null });
/** Dobara bani koshish ki log line (pehli koshish ki planShot chhaap chuka) */
const said = (b) => {
  if (b.say) log(b.say);
  return b;
};

/**
 * Ek shot ka naqsha (bina awaaz, bina ffmpeg). src: { kind:'video'|'image'|'none'|'card'|'ayah'|'hadith', file, … } ; dur sec.
 * Wapas job = options + { D, way: 'shot' | 'look' (ayat / hadees / naam ka card: png, title) | 'framed' (khari tasveer) |
 * 'clip' (film beech mein), move, plan, pw, ph, ready } — ready = pehli koshish ka { args, say, … }. Card ki PNG yahin
 * banti hai (lookCard). Shots isi tarteeb mein bulayen jis mein video mein hain.
 */
async function planShot({ dir, src, dur, out, size, zoomIn = true, index = 0, fadeIn = false, font = '' }) {
  const { w, h } = size;
  const D = snap(dur);
  const job = { dir, src, dur, D, out, size, zoomIn, index, fadeIn, font, way: 'shot', move: null };
  if (src.kind === 'panels') {
    // quiz ke chalte khane: tasveeron ki harkat ki yaad se alag (yeh shot "wahi tasveer" nahi)
    shotMove({ kind: 'none' }, size, D, index);
    job.way = 'panels';
    job.ready = panelArgs(job);
    return job;
  }
  if (LOOK_KINDS.has(src.kind)) {
    // ayat / hadees / naam ka card (naya look): brandfx ki PNG, neeche lookShot. Pichhli tasveeron ki yaad: yeh "wahi tasveer" nahi
    if (/(^|_)0$/.test(String(index))) lastPillar = null;
    shotMove({ kind: 'none' }, size, D, index);
    const card = await lookCard(dir, src, size);
    if (card) Object.assign(job, { way: 'look', png: card.png, title: card.title });
    else job.src = { kind: 'none' }; // card na bana: khaali sabz shot (KHABARDAR lookCard ne likha)
  } else if (src.kind === 'image' && src.fit === 'pillar' && !src.plain && !src.old) {
    // khari / chhoti tasveer (2026-12-15): apna alag rasta, neeche framedShot
    job.way = 'framed';
    if (/(^|_)0$/.test(String(index))) lastPillar = null;
    shotMove({ kind: 'none' }, size, D, index); // chauri tasveeron ki harkat ki yaad: yeh shot "wahi tasveer" nahi
    const dims = await F.probe(src.file, dir);
    job.pw = dims.w || src.w || 600;
    job.ph = dims.h || src.h || 800;
    const same = Boolean(lastPillar && lastPillar.file === src.file && lastPillar.w === w);
    job.plan = pillarPlan({ pw: job.pw, ph: job.ph, w, h, dur: D, prevZ: same ? lastPillar.z1 : 0 });
    lastPillar = { file: src.file, w, z1: job.plan.z1 };
  } else if (src.kind === 'video' && src.fit === 'pillar' && !src.plain) {
    // purani (4:3) ya chhoti film (2026-12-15: Internet Archive, Commons, NASA): apni shakal mein beech mein, neeche framedClip
    job.way = 'clip';
    shotMove({ kind: 'none' }, size, D, index); // chauri tasveeron ki harkat ki yaad: yeh shot "wahi tasveer" nahi
    const dims = await F.probe(src.file, dir);
    job.pw = dims.w || src.w || 640;
    job.ph = dims.h || src.h || 480;
  } else job.move = shotMove(src, size, D, index); // tasveer ho to camera ki harkat, warna null
  job.ready = (job.way === 'look' ? lookArgs : job.way === 'framed' ? framedArgs : job.way === 'clip' ? clipArgs : shotArgs)(job);
  if (job.ready.say) log(job.ready.say);
  return job;
}

/* ---- Quiz ke chalte khane (2026-12-22, malik: "quiz ho chalta hua clips") ----
 * Short ke quiz ke options likhai ke dabbe nahi, 2-3 chalti clips hain: upar PANEL.head px ki gehri patti (sawal — likhai
 * captions.js quizPanels banata hai), neeche barabar khane, har khane mein ek option ki clip (chauri, beech se kati hui).
 * src = { kind: 'panels', clips: [{ file, dur }], t0, intro, reveal }:
 *   t0     — clips kahan se chalein (sawal → ginti → jawab ek hi clip ka silsila hai, dobara shuru nahi hoti)
 *   intro  — pehla shot: khane baari baari side se andar aate hain (A baen, B daen, C baen)
 *   reveal — sahi option ka number: baqi khane be-rang aur madham
 * ffmpeg na chale: pehli (ya sahi) clip poori screen par, aur job.failed — renderShort tab purana quiz look rakhta hai.
 */
const PANEL = { head: 300, headWide: 190, in: [0.12, 0.26, 0.4], slide: 0.42, reveal: 1.1, bg: '0x06140D' };
function panelArgs({ src, D, out, size }) {
  const { w, h } = size;
  const n = src.clips.length;
  // khari video (Short): khane upar neeche, poori chaurai; chauri video: khane saath saath, patti ke neeche poori unchai
  const tall = h > w;
  const head = tall ? PANEL.head : PANEL.headWide;
  const pw = tall ? w : Math.floor(w / n / 2) * 2;
  const ph = tall ? Math.floor((h - head) / n / 2) * 2 : Math.floor((h - head) / 2) * 2;
  const args = [];
  for (const c of src.clips) {
    const len = Math.max(2, (Number(c.dur) || 10) - 0.5); // clip chhoti ho to wahin se jahan dobara shuru hoti
    args.push('-stream_loop', '-1', '-ss', fx((src.t0 || 0) % len), '-i', c.file);
  }
  const chain = [`color=c=${PANEL.bg}:s=${w}x${h}:r=${F.FPS}:d=${fx(D)}[bg]`];
  src.clips.forEach((c, i) => {
    const grey = src.reveal != null && i !== src.reveal ? ',hue=s=0,eq=brightness=-0.26' : '';
    chain.push(`[${i}:v]scale=${pw}:${ph}:force_original_aspect_ratio=increase,crop=${pw}:${ph},setsar=1,fps=${F.FPS}${grey}[p${i}]`);
  });
  let last = 'bg';
  src.clips.forEach((c, i) => {
    // intro: khana andar aata hai (tezi se aa kar dheema, (1 - p)^3) — khari video mein side se, chauri mein neeche se
    const p = `pow(1-min(1,max(0,(t-${PANEL.in[i]})/${PANEL.slide})),3)`;
    const x = tall ? (src.intro ? `'${i % 2 ? '' : '-'}W*${p}'` : '0') : String(i * pw);
    const y = tall ? String(head + i * ph) : src.intro ? `'${head}+H*${p}'` : String(head);
    chain.push(`[${last}][p${i}]overlay=x=${x}:y=${y}:eof_action=repeat[o${i}]`);
    last = `o${i}`;
  });
  chain.push(`[${last}]format=yuv420p[v]`);
  const graph = chain.join(';');
  args.push('-filter_complex', graph, '-map', '[v]', '-t', fx(D), '-an', ...F.ENC_V(23), out);
  return { args, graph, vf: graph, say: '' };
}
async function panelShot(job) {
  const b = job.ready || panelArgs(job);
  try {
    await F.run(b.args, job.dir);
    return job.D;
  } catch (e) {
    log(`shot ${job.index} (quiz ke khane, ${fx(job.D)}s) nahi bana: ${e.message.slice(0, 300)} | filter: ${b.graph.slice(0, 600)}`);
    job.failed = true;
    const c = job.src.clips[job.src.reveal ?? 0];
    return runShot(retry(job, { way: 'shot', src: { kind: 'video', file: c.file, start: 0, plain: true, warm: true }, move: null, font: '' }));
  }
}

/** Ek shot foran (naqsha + ffmpeg). Render khud pehle saare naqshe banata hai, phir runShots (bodyShots, renderShort) */
async function makeShot(o) {
  return runShot(await planShot(o));
}

/**
 * Shot banao (ffmpeg): sirf job ki cheezein — module ki koi yaad nahi, is liye do shots ek saath ban sakte hain.
 * Na bane to agli koshish usi harkat / naqshe se (pehle: lastPhoto = before / lastPillar = prevPillar, phir dobara hisaab).
 */
async function runShot(job) {
  if (job.way === 'panels') return panelShot(job);
  if (job.way === 'look') return lookShot(job);
  if (job.way === 'framed') return framedShot(job);
  if (job.way === 'clip') return framedClip(job);
  const { dir, src, D, size, index, move } = job;
  const b = job.ready || said(shotArgs(job));
  try {
    await F.run(b.args, dir);
  } catch (e) {
    // pan / zoom wala filter na chale to saada shot (bina harkat), phir bhi na bane to khaali gradient — video na ruke
    log(`shot ${index} (${src.kind}, ${size.w}x${size.h}, ${fx(D)}s) nahi bana: ${e.message.slice(0, 300)} | filter: ${b.vf.slice(0, 400)}`);
    if (src.label) return runShot(retry(job, { src: { ...src, label: '', label2: '' }, font: '' })); // naam ke baghair, wahi harkat
    if (src.plain || src.kind === 'none') {
      if (src.kind === 'none') throw e;
      return runShot(retry(job, { src: { kind: 'none' }, move: null, font: '' }));
    }
    // tasveer ki nayi harkat na chale to pehle purana seedha zoom, us ke baad hi bina harkat ki tasveer.
    // (Pehle yahan tasveer ki yaad mit jati thi — agla shot wahi tasveer "wahi" nahi ginta tha; ab agla shot pehle se tay hai.)
    if (move) return runShot(retry(job, { src: { ...src, old: true }, move: null, font: '' }));
    return runShot(retry(job, { src: { ...src, plain: true, start: 0 }, move: null, font: '' }));
  }
  return D;
}

const CLIP_SLOW = 1.6; // clip zyada se zyada itni dheemi (is se zyada dheemi ajeeb lagti hai: phir dobara shuru hoti hai)
/** Clip kitni dheemi chale: shot (D) clip se lamba ho to D / clip, CLIP_SLOW tak; warna 1 */
function clipSlow(src, D) {
  const d = Number(src?.dur) - Number(src?.start || 0);
  if (src?.kind !== 'video' || !(d > 0) || D <= d * 1.02) return 1;
  return Math.min(CLIP_SLOW, D / d);
}

const CARD_ZOOM = 1.25; // naye janwar ke card par clip itni bari, baayein hissa dikhta hai: janwar daayein ko (likhai baayein hai)
/** Aam shot ka ffmpeg command (clip, chauri tasveer, purana zoom, saada, gradient). Wapas { args, vf, say } */
function shotArgs({ dir, src, D, out, size, zoomIn, index, fadeIn, font, move }) {
  const { w, h } = size;
  const vf = [];
  const args = [];
  let say = '';
  if (src.kind === 'video' && src.start > 0) args.push('-ss', fx(src.start)); // lambi clip ka agla hissa
  if (src.plain && src.kind !== 'none') {
    // saada shot (jab pan/zoom wala filter na chale)
    if (src.kind === 'video') args.push('-stream_loop', '-1', '-i', src.file);
    else args.push('-loop', '1', '-framerate', String(F.FPS), '-i', src.file);
    vf.push(`scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}`, 'setsar=1', `fps=${F.FPS}`);
  } else if (src.kind === 'video') {
    // 8% bara kar ke shot ki lambai mein beech se halka pan, chaurai ka zyada se zyada 8% (Shorts mein bhi dheema)
    // ("+-" ffmpeg ke hisaab mein nahi chalta: shot khaali aata hai — is liye seedha + ya -)
    const pan = `(iw-ow)/2${zoomIn ? '+' : '-'}min(iw-ow,ow*0.08)*(min(t/${fx(D)},1)-0.5)`;
    args.push('-stream_loop', '-1', '-i', src.file);
    // chhoti clip (AI clip 5–6 s, ya chhoti asli clip) lambi line par: pehle dheemi (CLIP_SLOW guna tak), phir hi dobara shuru
    const slow = clipSlow(src, D);
    if (slow > 1) vf.push(`setpts=${slow.toFixed(3)}*(PTS-STARTPTS)`);
    vf.push(`scale=${Math.round(w * 1.08)}:${Math.round(h * 1.08)}:force_original_aspect_ratio=increase`, `crop=${w}:${h}:x='${pan}':y='(ih-oh)/2'`, 'setsar=1', `fps=${F.FPS}`, 'eq=brightness=-0.03:saturation=1.08');
  } else if (src.kind === 'image' && src.old) {
    // purana seedha zoom (beech se andar / bahar): sirf tab jab naya harkat wala filter na chale
    const n = frames(D);
    const big = `${w * 2}:${h * 2}`;
    const z = zoomIn ? `1+0.10*on/${n}` : `1.10-0.10*on/${n}`;
    args.push('-loop', '1', '-framerate', String(F.FPS), '-i', src.file);
    vf.push(`scale=${big}:force_original_aspect_ratio=increase`, `crop=${big}`, `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${w}x${h}:fps=${F.FPS}`, 'setsar=1', 'eq=brightness=-0.03');
  } else if (src.kind === 'image') {
    // camera ki harkat (shotMove / photoMove). Tasveer ek hi frame ki input hai: bari tasveer ek dafa banti hai aur zoompan
    // usi se shot ke saare frame nikalta hai (pehle har frame par tasveer dobara khulti aur bari hoti thi)
    say = `shot ${index}: tasveer par harkat ${move.name}${move.level === 'close' ? ' (qareeb)' : ''} zoom ${move.z0}→${move.z1}`;
    args.push('-i', src.file);
    vf.push(...moveFilter(move, frames(D), size), 'setsar=1', 'eq=brightness=-0.03');
  } else {
    // koi clip nahi mili: gehra sabz chalti hui gradient (naya look)
    args.push('-f', 'lavfi', '-i', `gradients=s=${w}x${h}:${GRADIENT}:nb_colors=3:speed=0.015:duration=${fx(D)}:rate=${F.FPS}`);
    vf.push('setsar=1');
  }
  if (src.warm && src.kind !== 'none') vf.push(WARM); // asli tasveer / clip / AI tasveer: halka garm rang (shotSrc)
  // naye janwar ka card (captions.js nextCard): "Guess the Animal" mein clip dhundli; tasveer zara bari aur
  // daayein ko (baayein likhai hai), rang zara tez. Saada shot (plain) mein yeh nahi.
  if (src.mystery && !src.plain) vf.push('gblur=sigma=34', 'eq=brightness=-0.06');
  if (src.side && !src.plain) vf.push(`scale=${Math.round((w * CARD_ZOOM) / 2) * 2}:${Math.round((h * CARD_ZOOM) / 2) * 2}`, `crop=${w}:${h}:0:(ih-oh)/2`, 'eq=contrast=1.06:saturation=1.12');
  vf.push('vignette=angle=PI/4.5');
  if (src.label && src.kind === 'image') vf.push(...nameCaption(dir, src, size, font, index)); // shakhs pehli dafa: kone mein naam
  if (fadeIn) vf.push('fade=t=in:st=0:d=0.3');
  vf.push('format=yuv420p');
  args.push('-vf', vf.join(','), '-t', fx(D), '-an', ...F.ENC_V(23), out);
  return { args, vf: vf.join(','), say };
}

/* ---- Ayat, hadees aur naam ke card (naya look, 2026-12-18) ----
 * Shot ka kind 'ayah' (url "ayah:12:4", data line.quran), 'hadith' (url "hadith:bukhari:1", data line.hadith) ya 'card'
 * (url "card:<Naam>"): brandfx.js poore frame ki PNG banata hai (ayahSpec / hadithSpec / nameSpec → cardPng: Arabic aur
 * Urdu Pango se). Naam ke card par kabhi kisi insaan ki tasveer nahi (purana card article ki chhoti tasveer dikhata tha).
 * Shot: PNG par bahut halka push-in (1 → LOOK_PUSH), vignette nahi (card ki apni kinari). Card na bane to khaali sabz shot;
 * ffmpeg na chale to saada (bina harkat), phir khaali sabz shot. Video kabhi nahi rukti.
 */
const LOOK_KINDS = new Set(['card', 'ayah', 'hadith']);
const LOOK_SAY = { card: 'naam ka card', ayah: 'ayat ka card', hadith: 'hadees ka card' };
const LOOK_PUSH = 1.03;

/** Card ka naqsha (brandfx ka spec: svg, Pango ki likhai, dabba, title, key) */
function lookSpec(src, size) {
  const B = require('./brandfx');
  if (src.kind === 'ayah') return B.ayahSpec(src.quran || {}, size);
  if (src.kind === 'hadith') return B.hadithSpec(src.hadith || {}, size);
  return B.nameSpec({ name: src.name, sub: src.sub }, size);
}

/** Card ki PNG render ke folder mein (ek card ek dafa: Short bhi wohi file). Wapas { png, title } ya null (KHABARDAR) */
async function lookCard(dir, src, size) {
  try {
    const spec = lookSpec(src, size);
    if (!spec.title) throw new Error('card khaali (naam / hawala nahi)');
    const png = `look_card_${spec.key}.png`;
    if (!fs.existsSync(path.join(dir, png))) {
      const made = await require('./brandfx').cardPng(spec, path.join(dir, png));
      if (src.kind === 'ayah') log(`render: ayat ka card ${spec.title} — Arabic${spec.texts[1] ? ' + Urdu' : ''} ${made?.fallback?.length ? `SVG se (${made.fallback.join(', ')}: Pango nahi chala)` : 'Pango se'}${spec.k < require('./brandfx').AYAH.minK ? ` — KHABARDAR: lambi ayat, likhai ${Math.round(spec.k * 100)}% (line chhoti karein)` : ''}`);
    }
    return { png, title: spec.title };
  } catch (e) {
    log(`render: KHABARDAR — ${LOOK_SAY[src.kind]} nahi bana (${String(e.message).slice(0, 200)}) — khaali sabz shot`);
    return null;
  }
}

/** Card ke shot ka ffmpeg command: PNG par halka push-in (moveFilter, kapkapahat nahi). Wapas { args, vf, say } */
function lookArgs({ src, D, out, size, index, fadeIn, png, title }) {
  const move = { name: 'push', group: 'push', level: 'wide', z0: 1, z1: LOOK_PUSH, cx0: 0.5, cx1: 0.5, cy0: 0.5, cy1: 0.5 };
  const vf = [...moveFilter(move, frames(D), size), 'setsar=1', ...(fadeIn ? ['fade=t=in:st=0:d=0.3'] : []), 'format=yuv420p'];
  const args = ['-i', png, '-vf', vf.join(','), '-t', fx(D), '-an', ...F.ENC_V(23), out];
  return { args, vf: vf.join(','), say: `shot ${index}: ${LOOK_SAY[src.kind]} "${title}" (${png})` };
}

/** Card ka shot (runShot yahan bhejta hai). Na bane: saada (bina harkat), phir khaali sabz shot (job.lost: card nahi dikha) */
async function lookShot(job) {
  const { dir, src, D, out, size, index, png } = job;
  const b = job.ready || said(lookArgs(job));
  try {
    await F.run(b.args, dir);
    return D;
  } catch (e) {
    log(`shot ${index} (${LOOK_SAY[src.kind]}, ${size.w}x${size.h}, ${fx(D)}s) nahi bana: ${e.message.slice(0, 300)} | filter: ${b.vf.slice(0, 300)}`);
    try {
      const vf = [`scale=${size.w}:${size.h}`, 'setsar=1', `fps=${F.FPS}`, 'format=yuv420p'];
      await F.run(['-loop', '1', '-framerate', String(F.FPS), '-i', png, '-vf', vf.join(','), '-t', fx(D), '-an', ...F.ENC_V(23), out], dir);
      return D;
    } catch (e2) {
      log(`shot ${index} (${LOOK_SAY[src.kind]}, saada) bhi nahi bana: ${e2.message.slice(0, 200)}`);
    }
    job.lost = true;
    return runShot(retry(job, { way: 'shot', src: { kind: 'none' }, move: null, zoomIn: true, font: '' }));
  }
}

/* ---- Khari / chhoti tasveer (2026-12-15) ----
 * Shakhs / jagah ki asli tasveer aksar khari, purani, chhoti hoti hai — use 16:9 mein kaatna ya 3 guna bara karna bura
 * lagta hai. Documentary ka tareeqa: tasveer (shot ka fit: 'pillar', visuals.js lagata hai) apni shakal mein beech mein —
 * na kati, na PILLAR.maxUp (1.6x) se zyada bari (push-in samait) — peeche usi ki dhundli, gehri kaapi poora frame bharti
 * hai, aur poora frame dheere dheere qareeb (push-in, moveFilter wala hisaab: kapkapahat nahi). Wahi tasveer agle shot
 * mein bhi ho to push-in wahin se aage. Do framing nahi (splitShots): ek lamba push-in.
 * Naam (src.label): pehli dafa screen par aaye to neeche baen kone mein chhota sa naam + saal (visuals.js tay karta hai)
 * — AI ki khayali tasveer par kabhi nahi. Kuch na bane to: naam ke baghair → saada, bina harkat, kaale kinare → khaali
 * gradient. Video kabhi nahi rukti.
 */
const PILLAR = { box: 0.86, maxUp: 1.6, zMax: 1.1, push: 0.015, pushMin: 0.03, pushMax: 0.07, sigma: 10, dim: -0.22, sat: 0.6 };
let lastPillar = null; // pichhla khari tasveer wala shot: { file, w, z1 } — wahi tasveer dobara aaye to push-in wahin se (sirf planShot)
const even = (x) => Math.max(2, 2 * Math.round(x / 2));

/**
 * Khari tasveer ka naqsha (sirf hisaab). pw/ph: file; w/h: frame; dur: sec; prevZ: pichhle shot ka aakhri zoom (wahi
 * tasveer) ya 0. Wapas { s, fw, fh, z0, z1 }: s = zoom 1 par tasveer kitne guna (s * z1 <= maxUp), fw/fh = frame mein us
 * ka size zoom 1 par (juft), z0 → z1 = push-in.
 */
function pillarPlan({ pw, ph, w, h, dur = 4, prevZ = 0 }) {
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const s = Math.min((PILLAR.box * w) / pw, (PILLAR.box * h) / ph, PILLAR.maxUp / PILLAR.zMax);
  const push = clamp(PILLAR.push * dur, PILLAR.pushMin, PILLAR.pushMax);
  const z0 = prevZ > 1 ? Math.min(prevZ, PILLAR.zMax) : 1;
  const z1 = Math.min(PILLAR.zMax, z0 + (prevZ > 1 ? push / 2 : push));
  return { s, fw: even(pw * s), fh: even(ph * s), z0: r4(z0), z1: r4(z1) };
}

/**
 * Khari tasveer ka ffmpeg graph (-filter_complex, input 0 = tasveer ki ek frame). Pas-e-manzar chhote size par dhundla
 * (sasta) phir bara; asli tasveer PHOTO_SCALE guna size par beech mein; phir wohi moveFilter (push-in) jo chauri tasveer
 * par chalta hai — us ka scale / crop is size par kuch nahi karte. tail: vignette, naam, fade, format.
 */
function pillarGraph(plan, { w, h }, n, tail) {
  const big = [Math.round(w * PHOTO_SCALE), Math.round(h * PHOTO_SCALE)];
  const small = w >= h ? [480, 270] : [270, 480];
  const move = { name: 'push', group: 'push', level: 'wide', z0: plan.z0, z1: plan.z1, cx0: 0.5, cx1: 0.5, cy0: 0.5, cy1: 0.5 };
  return [
    '[0:v]split=2[pa][pb]',
    `[pa]scale=${small[0]}:${small[1]}:force_original_aspect_ratio=increase,crop=${small[0]}:${small[1]},gblur=sigma=${PILLAR.sigma},eq=brightness=${PILLAR.dim}:saturation=${PILLAR.sat},scale=${big[0]}:${big[1]}[bg]`,
    `[pb]scale=${even(plan.fw * PHOTO_SCALE)}:${even(plan.fh * PHOTO_SCALE)}:flags=lanczos[fg]`,
    `[bg][fg]overlay=(W-w)/2:(H-h)/2,${[...moveFilter(move, n, { w, h }), 'setsar=1', 'eq=brightness=-0.03', ...tail].join(',')}[v]`,
  ].join(';');
}

/**
 * Record ke shot se render ka src. AI ki khayali tasveer (shot.ai) par kabhi naam / likhai nahi (2026-12-18, malik: "ya abhi
 * bhi lekha arha khayali ai" — pehle yahan ai ka nishan aage nahi jata tha, is liye nameCaption ki rok kabhi lagti hi nahi thi).
 */
function shotSrc(s, file) {
  // warm (naya look): har asli tasveer, clip aur AI tasveer par halka garm rang (shotArgs / framedArgs / clipArgs: WARM)
  // dur (2026-12-19): clip ki apni lambai (visuals.js) — shot is se lamba ho to clip dheemi chalti hai (shotArgs CLIP_SLOW)
  return { kind: s.kind, file, start: s.kind === 'video' ? clipStart(s.url) : 0, ...(s.kind === 'video' && Number(s.dur) > 0 ? { dur: Number(s.dur) } : {}), ...(s.fit ? { fit: s.fit, w: s.w, h: s.h } : {}), ...(s.ai ? { ai: true } : s.label ? { label: s.label, label2: s.label2 || '' } : {}), ...(s.kind === 'image' || s.kind === 'video' ? { warm: true } : {}) };
}

/** Shakhs ka naam neeche baen kone mein (drawText filters, alag alag). src.label = naam, src.label2 = saal */
function nameCaption(dir, src, { w, h }, font, tag) {
  // AI ki khayali tasveer par kuch nahi likha jata (2026-12-18, malik: "tasveer bna kr laga leni lakin lekhna nai") —
  // purane record ki tasveer par label ho tab bhi
  if (!src.label || src.ai) return [];
  const tall = h > w;
  const size = tall ? 46 : 42;
  const x = String(Math.round(w * (tall ? 0.07 : 0.05)));
  // Short: captions (2026-12-18) 0.64H se shuru hoti hain (captions.js capArea) — naam aur saal un se 16 px oopar khatam
  const y = tall ? require('./captions').capArea(h, true).top - 16 - Math.round(size * 1.3 + size * 0.74 * 1.25) : Math.round(h * 0.7);
  const out = [drawText(dir, `cap_${tag}_n.txt`, src.label, { font, size, y, x, alphaIn: 0.5 })];
  if (src.label2) out.push(drawText(dir, `cap_${tag}_y.txt`, src.label2, { font, size: Math.round(size * 0.74), y: y + Math.round(size * 1.3), x, color: GOLD_TEXT, alphaIn: 0.7 }));
  return out;
}

/**
 * Line par card (ayat / hadees / naam) ka dabba frame mein, { top, bottom } px (8 px gunjaish samait), ya null (line par
 * card nahi). Wohi naqsha jo card ki PNG banata hai (brandfx spec.box); captions.js isi se bara number card se bahar rakhta
 * hai (popSpot).
 */
function cardBox(srcs, size) {
  let box = null;
  for (const s of srcs || []) {
    if (!LOOK_KINDS.has(s?.kind)) continue;
    const b = lookSpec(s, size).box;
    const top = Math.round(b.y) - 8;
    const bottom = Math.round(b.y + b.h) + 8;
    box = box ? { top: Math.min(box.top, top), bottom: Math.max(box.bottom, bottom) } : { top, bottom };
  }
  return box;
}

/** Khari tasveer ka ffmpeg command (naqsha planShot ka: plan, pw, ph). Wapas { args, graph, tail, say } */
function framedArgs({ dir, src, D, out, size, index, fadeIn, font, plan, pw, ph }) {
  const n = frames(D);
  const tail = [...(src.warm ? [WARM] : []), 'vignette=angle=PI/4.5', ...nameCaption(dir, src, size, font, index), ...(fadeIn ? ['fade=t=in:st=0:d=0.3'] : []), 'format=yuv420p'];
  const graph = pillarGraph(plan, size, n, tail);
  const args = ['-i', src.file, '-filter_complex', graph, '-map', '[v]', '-t', fx(D), '-an', ...F.ENC_V(23), out];
  const say = `shot ${index}: khari tasveer beech mein ${pw}x${ph} → ${plan.fw}x${plan.fh}, push-in ${plan.z0}→${plan.z1} (zyada se zyada ${(plan.s * plan.z1).toFixed(2)}x)${src.label ? `, naam "${src.label}"` : ''}`;
  return { args, graph, tail, say };
}

/**
 * Khari tasveer banao (runShot yahan bhejta hai). Naqsha (push-in) planShot ka: na bane to agli koshish usi naqshe se,
 * lastPillar nahi chhooti (pehle: lastPillar = prevPillar — saada / gradient par pichhli yaad wapas aati thi).
 */
async function framedShot(job) {
  const { dir, src, D, out, size, index, plan } = job;
  const { w, h } = size;
  const b = job.ready || said(framedArgs(job));
  try {
    await F.run(b.args, dir);
    return D;
  } catch (e) {
    log(`shot ${index} (khari tasveer, ${w}x${h}, ${fx(D)}s) nahi bana: ${e.message.slice(0, 300)} | filter: ${b.graph.slice(0, 600)}`);
    if (src.label) return framedShot(retry(job, { src: { ...src, label: '', label2: '' } }));
    if (plan) {
      // saada: tasveer beech mein, kaale kinare, bina harkat (normalizeClip wala pad)
      try {
        const vf = [`scale=${plan.fw}:${plan.fh}`, `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black`, 'setsar=1', `fps=${F.FPS}`, ...b.tail];
        await F.run(['-loop', '1', '-framerate', String(F.FPS), '-i', src.file, '-vf', vf.join(','), '-t', fx(D), '-an', ...F.ENC_V(23), out], dir);
        return D;
      } catch (e2) {
        log(`shot ${index} (khari tasveer, saada) bhi nahi bana: ${e2.message.slice(0, 200)}`);
      }
    }
    return runShot(retry(job, { way: 'shot', src: { kind: 'none' }, move: null, zoomIn: true, font: '' }));
  }
}

/* ---- Purani / chhoti film beech mein (2026-12-15) ----
 * Internet Archive ki film 640x480 (4:3) hoti hai, Commons / NASA ki kuch filmein bhi 4:3 ya 720p se chhoti (un ka
 * `fit: 'pillar'`). Aam clip ki tarah 108% bara kar ke 16:9 mein kaatne se upar neeche ka hissa (sar, jahaz ka mastool)
 * kat jata aur 3 guna bari film dhundli lagti. Ab khari tasveer wala tareeqa, film par: film apni shakal mein beech mein
 * (CLIP.box tak, CLIP.maxUp guna se zyada bari nahi), peeche usi film ki dhundli, gehri kaapi poora frame bharti hai.
 * Push-in nahi: film khud chalti hai. Na bane to aam clip (kaat kar), phir khaali gradient — video kabhi nahi rukti.
 */
const CLIP = { box: 0.86, maxUp: 2 };

/** Film ka naqsha (sirf hisaab). pw/ph: file; w/h: frame. Wapas { s, fw, fh }: film kitne guna, aur frame mein us ka size (juft). */
function clipPlan({ pw, ph, w, h }) {
  const s = Math.min((CLIP.box * w) / pw, (CLIP.box * h) / ph, CLIP.maxUp);
  return { s: Math.round(s * 1e4) / 1e4, fw: even(pw * s), fh: even(ph * s) };
}

/** Film beech mein ka ffmpeg graph (-filter_complex, input 0 = film). tail: vignette, fade, format. */
function clipGraph(plan, { w, h }, tail) {
  const small = w >= h ? [480, 270] : [270, 480];
  return [
    '[0:v]split=2[pa][pb]',
    `[pa]scale=${small[0]}:${small[1]}:force_original_aspect_ratio=increase,crop=${small[0]}:${small[1]},gblur=sigma=${PILLAR.sigma},eq=brightness=${PILLAR.dim}:saturation=${PILLAR.sat},scale=${w}:${h},setsar=1[bg]`,
    `[pb]scale=${plan.fw}:${plan.fh}:flags=lanczos,setsar=1[fg]`,
    `[bg][fg]overlay=(W-w)/2:(H-h)/2,fps=${F.FPS},eq=brightness=-0.03,${tail.join(',')}[v]`,
  ].join(';');
}

/** Purani / chhoti film ka ffmpeg command. src: { kind: 'video', file, start, fit: 'pillar', w, h }; pw/ph planShot ke */
function clipArgs({ src, D, out, size, index, fadeIn, pw, ph }) {
  const { w, h } = size;
  const plan = clipPlan({ pw, ph, w, h });
  const graph = clipGraph(plan, size, [...(src.warm ? [WARM] : []), 'vignette=angle=PI/4.5', ...(fadeIn ? ['fade=t=in:st=0:d=0.3'] : []), 'format=yuv420p']);
  const args = [];
  if (src.start > 0) args.push('-ss', fx(src.start)); // film ka woh lamha jis ki tasveer AI ne dekhi
  args.push('-stream_loop', '-1', '-i', src.file, '-filter_complex', graph, '-map', '[v]', '-t', fx(D), '-an', ...F.ENC_V(23), out);
  return { args, graph, say: `shot ${index}: film beech mein ${pw}x${ph} → ${plan.fw}x${plan.fh} (${plan.s.toFixed(2)}x)${src.start > 0 ? `, ${fx(src.start)}s se` : ''}` };
}

/** Purani / chhoti film ka shot (runShot yahan bhejta hai) */
async function framedClip(job) {
  const { dir, src, D, size, index } = job;
  const b = job.ready || said(clipArgs(job));
  try {
    await F.run(b.args, dir);
    return D;
  } catch (e) {
    log(`shot ${index} (film beech mein, ${size.w}x${size.h}, ${fx(D)}s) nahi bana: ${e.message.slice(0, 300)} | filter: ${b.graph.slice(0, 600)}`);
    return runShot(retry(job, { way: 'shot', src: { ...src, plain: true }, move: null, zoomIn: true, font: '' }));
  }
}

/** Kitne shots ek saath: DX_SHOT_JOBS (0 ya 1 = purana tareeqa, ek ke baad ek; 4 tak), warna 2 — runner ke core kam hon to utne */
function shotJobs() {
  const raw = String(process.env.DX_SHOT_JOBS ?? '').trim();
  const n = raw === '' ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? Math.max(1, Math.min(n, 4)) : Math.max(1, Math.min(2, os.cpus().length));
}

/**
 * Naqsha bane shots ka ffmpeg, shotJobs() ek saath (core.js pool). Koi shot bilkul na bane (gradient bhi nahi) to naya
 * shot shuru nahi hota, chalta hua khatam hota hai, phir wohi ghalti aage — render pehle bhi yahin rukta tha.
 * done(job): har bane shot ke baad. Log: "render: <tag> — 112 shots, 2 ek saath (cpu 2), 512s".
 */
async function runShots(jobs, tag, done = async () => {}) {
  const n = shotJobs();
  const t0 = Date.now();
  let stop = null;
  await pool(jobs, n, async (job) => {
    if (stop) return;
    try {
      await runShot(job);
      await done(job);
    } catch (e) {
      stop = stop || e;
    }
  });
  if (stop) throw stop;
  log(`render: ${tag} — ${jobs.length} shots, ${n} ek saath (cpu ${os.cpus().length}), ${Math.round((Date.now() - t0) / 1000)}s`);
}

/**
 * Body ke shots (renderVideo): har line ke 1–2 shots (splitShots). Pehle sab ka naqsha video ki tarteeb mein (planShot),
 * phir ffmpeg (runShots). onProgress har 5 poori bani lines par ("10/60 lines", pehle jaisa). Wapas { rows, jobs, t }:
 * rows = [{ a, files, tl }] (timeline body ke shuru se, cold lines samait), t = body ki lambai.
 */
async function bodyShots(dir, assets, size, font, onProgress = async () => {}) {
  const rows = [];
  const jobs = [];
  let t = 0;
  let k = 0;
  // Quiz ke chalte khane (akeli Short jaisa, renderShort): sawal ki line, ginti ka waqfa aur jawab ki line ke pehle
  // PANEL.reveal sec ek hi silsila. Teeno par khanon ki clips hon tabhi; warna purana look.
  const panelIds = new Set();
  assets.forEach((a, i) => {
    const q = assets[i + 1];
    const r = assets[i + 2];
    if (a.quizAsk && a.panels && !a.cold && q?.stamp?.quiz && r?.reveal) [a.id, q.id, r.id].forEach((id) => panelIds.add(id));
  });
  let panelSrc = null;
  let panelT = 0;
  const tf = (q) => q && q.options?.length === 2 && q.options[0] === 'TRUE' && q.options[1] === 'FALSE';
  for (const [i, a] of assets.entries()) {
    const D = lineDur(a);
    const prev = assets[i - 1];
    // naya hissa (halka fade): section badla, ya logo wala intro abhi guzra (cold open ke baad ki pehli line)
    const newPart = i === 0 || a.section !== prev.section || Boolean(prev.cold) !== Boolean(a.cold);
    const files = [];
    const on = panelIds.has(a.id);
    if (on && a.quizAsk) {
      panelSrc = a.panels;
      panelT = 0;
    }
    let parts;
    let mark = {};
    if (on && a.reveal) {
      const revealDur = D >= PANEL.reveal + 1.2 ? PANEL.reveal : D;
      parts = [{ src: { kind: 'panels', clips: panelSrc, t0: panelT, reveal: a.reveal.answer }, dur: revealDur }];
      if (D > revealDur) parts.push({ src: a.srcs[0], dur: snap(D - revealDur) });
      mark = { panels: { n: panelSrc.length }, revealDur, capFrom: t + revealDur };
    } else if (on) {
      parts = [{ src: { kind: 'panels', clips: panelSrc, t0: panelT, intro: Boolean(a.quizAsk) }, dur: D }];
      panelT += D;
      mark = { panels: { n: panelSrc.length }, ...(a.quizAsk ? { nocap: true } : {}) };
    } else {
      parts = splitShots(a.srcs, D);
      if (tf(a.quizAsk)) mark = { nocap: true }; // True or False? ka dawa screen par bara likha hai (captions.js quizGauge)
    }
    for (const [j, part] of parts.entries()) {
      const out = `shot_${String(k).padStart(4, '0')}.mp4`;
      const job = await planShot({ dir, src: part.src, dur: part.dur, out, size, zoomIn: k % 2 === 0, index: k, fadeIn: newPart && j === 0 && part.src.kind !== 'panels', font });
      jobs.push(Object.assign(job, { line: i }));
      files.push(out);
      k++;
    }
    rows.push({ a, files, tl: { id: a.id, start: t, end: t + D, text_roman: a.text_roman, text_ur: a.text_ur, ...ayahText(a), mood: a.mood, cold: Boolean(a.cold), big: a.big, pop: a.pop, stamp: a.stamp, item: a.item, tag: a.tag, reveal: a.reveal, ...mark, quizAsk: a.quizAsk } });
    t += D;
  }
  const left = rows.map((r) => r.files.length); // har line ke baqi shots
  let lines = 0;
  await runShots(jobs, 'shots', async (job) => {
    if (--left[job.line] === 0 && ++lines % 5 === 0) await onProgress('shots', `${lines}/${assets.length} lines`);
  });
  rows.forEach((r, i) => ayahShown(jobs.filter((j) => j.line === i)) && (r.tl.ayah = true));
  // khanon ka koi shot na bana (ffmpeg): us ki jagah saada clip lag chuki — likhai bhi purane quiz look par
  if (jobs.some((j) => j.way === 'panels' && j.failed)) {
    log('render: KHABARDAR — quiz ke khane nahi bane, quiz rangeen dabbon wale look mein');
    for (const r of rows) for (const key of ['panels', 'revealDur', 'capFrom']) delete r.tl[key];
  } else if (panelIds.size) log(`render: quiz ke chalte khane — ${panelIds.size / 3} quiz`);
  return { rows, jobs, t };
}

/** Ayat ki line: timeline par us ka Arabic (API ka matn) — SRT files mein har jagah wohi (captions.js buildSrt) */
const ayahText = (a) => (a.quran && String(a.quran.arabic || '').trim() ? { arabic: String(a.quran.arabic).trim() } : {});

/** Line par ayat ka card sach mein dikha (lookShot khaali shot par nahi gaya): us line par caption nahi (captions.js l.ayah) */
const ayahShown = (list) => list.some((j) => j.way === 'look' && j.src.kind === 'ayah' && !j.lost);

/**
 * Sirf selftest (renderVideo opts.proof): do ek saath bane shot bilkul wohi hain jo akele bante? Body ke zyada se zyada
 * `max` shots — har qisam ka pehla (harkat, hold, qareebi framing, khari tasveer, film, clip, kone ka naam), baqi chalti
 * tasveerein — ek ek kar ke alag file mein dobara (wohi command, sirf file ka naam alag), phir dono ka sha1. Naam ka card
 * aur khaali shot nahi: ffmpeg ka "gradients" har dafa apni random lakeerein banata hai (seed nahi diya; purane code mein
 * bhi), un ka sha1 kabhi nahi milta — jhoota KHABARDAR (2026-12-18 ki review). Log: "render: shots ka saboot — 10/10 bilkul wahi (…)" ya "render: KHABARDAR — shots ka saboot: …".
 */
async function shotProof(dir, jobs, max = 10) {
  const kinds = [
    ['harkat', (j) => j.move && j.move.name !== 'hold' && j.move.level === 'wide'],
    ['hold', (j) => j.move && j.move.name === 'hold'],
    ['qareeb', (j) => j.move && j.move.level === 'close'],
    ['khari', (j) => j.way === 'framed' && j.src.kind === 'image'],
    ['film', (j) => j.way === 'clip'],
    ['clip', (j) => j.way === 'shot' && j.src.kind === 'video'],
    ['naam', (j) => Boolean(j.src.label)],
  ];
  const random = (j) => (j.ready?.args || []).some((a) => String(a).includes('gradients='));
  const picked = [];
  for (const [name, is] of kinds) {
    const job = jobs.find((x) => is(x) && !random(x) && !picked.some((p) => p.job === x));
    if (job) picked.push({ job, name });
  }
  for (const job of jobs) if (picked.length < max && job.move && !random(job) && !picked.some((p) => p.job === job)) picked.push({ job, name: 'harkat' });
  const list = picked.slice(0, max).sort((a, b) => jobs.indexOf(a.job) - jobs.indexOf(b.job));
  const sha = async (f) => crypto.createHash('sha1').update(await fsp.readFile(path.join(dir, f))).digest('hex');
  const bad = [];
  for (const { job, name } of list) {
    const out = `proof_${job.out}`;
    try {
      // wohi command, sirf aakhri lafz (file ka naam) alag; log line dobara nahi
      await runShot({ ...job, out, ready: { ...job.ready, args: [...job.ready.args.slice(0, -1), out] } });
      if ((await sha(out)) !== (await sha(job.out))) bad.push(`${job.index} ${name}`);
    } catch (e) {
      bad.push(`${job.index} ${name} (${String(e.message).slice(0, 80)})`);
    }
    await fsp.rm(path.join(dir, out), { force: true });
  }
  const told = list.map((p) => `${p.job.index} ${p.name}`).join(', ');
  log(bad.length ? `render: KHABARDAR — shots ka saboot: ${bad.length}/${list.length} shot akele bane to alag — ${bad.join(', ')} (dekhe gaye: ${told})` : `render: shots ka saboot — ${list.length}/${list.length} bilkul wahi (ek ek kar ke dobara bane: ${told})`);
  return { checked: list.length, bad };
}

/** Sab shots ek file mein (concat, copy). files relative to dir. */
async function concatCopy(dir, files, out) {
  const list = `${out}.txt`;
  await write(dir, list, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  try {
    await F.run(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], dir);
  } catch (e) {
    log('concat copy failed, re-encoding', e.message);
    await F.run(['-f', 'concat', '-safe', '0', '-i', list, ...F.ENC_V(23), ...F.ENC_A, '-movflags', '+faststart', out], dir);
  }
}

/* -------------------------------------------------------------- audio */

/* ---- awaaz ke jor (2026-12-14). Malik: "AI voice ek line bol kar doosri line mein jhatka lagta hai" ----
 * Teen wajah thin: (1) har line ki file ke siron par khamoshi aur us par render ka apna 0.35s — har line ke baad ek
 * "ruk"; (2) music har waqfe mein oopar aati aur agli line par dab jati thi (pumping); (3) jor par koi fade nahi.
 * Ab: tidyVoice siron ki khamoshi kaat'ta hai, setPauses waqfa line ke hisaab se rakhta hai, aur mixAudio music ko
 * bolne ke dauran ek hi satah par rakhta hai (bedPlan). In mein se kuch bhi video ko rok nahi sakta. */

/**
 * Har line ke baad ka waqfa (a.gap, sec): usi hisse (section) ki agli line se pehle PAUSE.line, naya hissa shuru hone
 * se pehle aur aakhri line ke baad PAUSE.part. Jahan line ke baad awaaz nahi aati — logo wala intro (cold open ki
 * aakhri line) ya mohar ka waqfa — wahan purana GAP: un ka apna waqt jaisa tha waisa. lineDur isi ko parhta hai.
 * Number card wali line (a.item: fehrist ka elaan, "Number aik: …") chhoti hoti hai aur 0.2s ke waqfe par us ka card
 * 1.3s hi dikhta tha: us ka waqfa itna barhta hai ke poori line PAUSE.item sec ki ho — PAUSE.itemMax se zyada nahi,
 * aur us waqfe se kam kabhi nahi jo use waise milta.
 */
function setPauses(list) {
  list.forEach((a, i) => {
    if (a.stamp) return;
    const next = list[i + 1];
    if (!next) a.gap = PAUSE.part;
    else if (next.stamp || Boolean(next.cold) !== Boolean(a.cold)) a.gap = GAP;
    else a.gap = next.section === a.section ? PAUSE.line : PAUSE.part;
    if (a.item) a.gap = Math.max(a.gap, Math.min(PAUSE.itemMax, Math.round((PAUSE.item - (a.audio_dur || 2)) * 1000) / 1000));
    if (a.seamNext && next && next.id === a.seamNext) a.gap = 0; // take lafz ke beech kati thi: awaaz seedhi aage (tidyVoice, SEAM)
  });
  return list;
}

/** Log ki line: kitni jagah kaun sa waqfa. Number card wali lines alag ginti mein, har ek apne waqfe ke saath */
function pauseNote(list) {
  const said = list.filter((a) => !a.stamp);
  const n = (sec) => said.filter((a) => !a.item && a.gap === sec).length;
  const cards = said.filter((a) => a.item);
  const card = cards.length ? `, ${cards.length} number card wali lines (poori line ${PAUSE.item}s tak): ${cards.map((a) => `${a.id} ${a.gap}s`).join(', ')}` : '';
  return `render: lines ke beech waqfa — ${n(PAUSE.line)} jagah ${PAUSE.line}s (usi hisse mein), ${n(PAUSE.part)} jagah ${PAUSE.part}s (naya hissa), ${n(GAP)} jagah ${GAP}s (logo / mohar se pehle)${card}`;
}

/**
 * Short ki chuni hui lines: aakhri boli hui line ke foran baad end card aata hai, is liye us ke baad hisse ke aakhir
 * wala waqfa (PAUSE.part) — beech wale 0.2s par Short aakhri lafz ke 0.28s baad kat jata tha. Line ki NAKAL par, taake
 * poori video wali line (jo kisi doosre Short mein beech ki line ho sakti hai) na badle. room: Short ki had mein bachi
 * hui jagah (sec) — waqfa us se zyada nahi barhta. Aakhir mein mohar ka waqfa ho to kuch nahi badalta.
 */
function shortTail(picked, room = PAUSE.part) {
  const last = picked[picked.length - 1];
  if (!last || last.stamp) return picked;
  const gap = Math.max(gapOf(last), Math.min(PAUSE.part, gapOf(last) + Math.max(0, room)));
  return [...picked.slice(0, -1), { ...last, gap }];
}

// lead / tail: safai ke baad siron par kul khamoshi; keep: us mein se itni asli file ki hoti hai (pehli / aakhri oonchi
// awaaz se pehle ka hissa), baqi nayi; db: is se dheema = khamoshi; min / share: nateeja is se chhota (sec) ya asli ke is
// hisse se kam ho to asli file (0.3: 0.7s ki line + 1s ka thehrao bhi saaf ho); few: is se kam kati ho to log ki ginti mein
const TIDY = { lead: 0.05, tail: 0.08, keep: 0.03, db: -45, fadeIn: 0.008, fadeOut: 0.03, min: 0.4, share: 0.3, few: 0.05 };
/** Safai ke baad ki file theek hai? Bohat chhoti (ghalat kat) ho to asli file rehti hai */
const tidyOk = (before, after) => after >= TIDY.min && (!(before > 0) || after >= before * TIDY.share);

/**
 * Ek line ki safai ka filter: shuru ki khamoshi kato → ulta karo → (ab shuru mein aaya hua) aakhir kato aur us par
 * fade → seedha karo → shuru par chhota fade → dono siron par thori si, har line mein ek jaisi khamoshi wapas.
 * silenceremove yahan sirf siron par chalta hai (start_periods=1): line ke beech ka thehrao aur saans jaisi hain waisi.
 * start_silence: pehli (aur ulti awaaz mein aakhri) oonchi awaaz se pehle ke TIDY.keep sec asli awaaz ke rehte hain aur
 * dono fade usi hisse par parte hain. Is ke baghair kat theek pehli oonchi awaaz par lagti thi: "k / p / t" ka jhatka
 * sifar se uthta, -45 dB se halka "h / f" kat jata aur aakhri harf ki awaaz fade mein gum ho jati. Wapas dali gayi
 * khamoshi utni hi kam, taake siron par kul wohi lead / tail rahe.
 */
function tidyFilter({ start = true, end = true } = {}) {
  const cut = `silenceremove=start_periods=1:start_threshold=${(10 ** (TIDY.db / 20)).toFixed(5)}:start_silence=${TIDY.keep},asetpts=PTS-STARTPTS`;
  const ms = (sec) => Math.max(0, Math.round(sec * 1000));
  const lead = ms(TIDY.lead - TIDY.keep);
  const fmt = 'aformat=sample_rates=44100:channel_layouts=stereo';
  if (start && end) return [fmt, cut, 'areverse', cut, `afade=t=in:st=0:d=${TIDY.fadeOut}`, 'areverse', `afade=t=in:st=0:d=${TIDY.fadeIn}`, `adelay=${lead}|${lead}`, `apad=pad_dur=${ms(TIDY.tail - TIDY.keep) / 1000}`].join(',');
  // jor wali line (SEAM): jis sire par take lafz ke beech kati thi woh sira jaisa tha waisa — na kat, na fade, na khamoshi
  if (start) return [fmt, cut, `afade=t=in:st=0:d=${TIDY.fadeIn}`, `adelay=${lead}|${lead}`].join(',');
  if (end) return [fmt, 'areverse', cut, `afade=t=in:st=0:d=${TIDY.fadeOut}`, 'areverse', `apad=pad_dur=${ms(TIDY.tail - TIDY.keep) / 1000}`].join(',');
  return fmt;
}

/**
 * Lafz ke beech kati take (2026-12-17, malik: "2.55 min py video main phr wohi awaz katti hai", video 20261217-b356).
 * Voice wala qadam take ko model ke diye waqt par kaat'ta hai (steps/voice.js splitTake, lineCuts sirf 50 ms tak der se lagi
 * kaat theek karti hai); waqt ghalat ho to kaat lafz ke andar lagti hai: pichhli line ki file ke aakhir mein agle lafz ka
 * tukra (ya agli line ke shuru mein pichhle lafz ka aakhir). Us video mein 51 mein se 15 lines ke siron par khamoshi thi hi
 * nahi ("15 lines se 0.05s se kam"). Phir render dono sire kaat'ta, fade lagata aur beech mein 0.2 s ka waqfa dalta — lafz
 * toot jata. Ab: har line ki file ke dono siron ki khamoshi napi jati hai (silencedetect, -45 dB); jahan pichhli line ke
 * aakhir aur agli (script mein foran agli, usi hisse ki) line ke shuru, DONO par SEAM.edge se kam khamoshi ho, wahan kaat
 * awaaz ke andar thi: woh do sire nahi kat'te, beech mein waqfa nahi (setPauses), aur awaaz ki track mein dono files bina
 * kisi pad ke judti hain (voiceTrack: join) — take wapas wahi ban jati hai jo ElevenLabs ne di thi. Naap na ho sake to
 * koi jor nahi (pehle jaisa).
 */
const SEAM = { db: -45, min: 0.02, edge: 0.03 };
const lineNo = (id) => (/^L(\d+)$/.exec(String(id || '')) || [])[1];

/** File ke shuru aur aakhir ki khamoshi (sec). null = naap nahi hua */
async function edgeQuiet(dir, file) {
  const out = await F.run(['-loglevel', 'info', '-i', file, '-vn', '-af', `silencedetect=noise=${SEAM.db}dB:d=${SEAM.min}`, '-f', 'null', '-'], dir).catch(() => null);
  if (typeof out !== 'string' || !/Input #0/.test(out)) return null; // ffmpeg ki apni likhai hi nahi: naap nahi
  const dur = (await F.probe(file, dir).catch(() => ({}))).dur;
  if (!(dur > 0)) return null;
  const sil = [];
  let open = null;
  for (const m of out.matchAll(/silence_(start|end): (-?[\d.]+(?:[eE][-+]?\d+)?)/g)) {
    const t = Math.max(0, Number(m[2]));
    if (!Number.isFinite(t)) continue;
    if (m[1] === 'start') open = t;
    else if (open !== null) {
      sil.push({ start: open, end: t });
      open = null;
    }
  }
  if (open !== null) sil.push({ start: open, end: dur });
  const head = sil.find((x) => x.start <= 0.005);
  const tail = sil.find((x) => x.end >= dur - 0.005);
  return { lead: head ? head.end : 0, tail: tail ? dur - tail.start : 0 };
}

/**
 * Kahan take lafz ke beech kati thi. edges: Map(file → { lead, tail } | null). Wapas [[a, b]] — a ke foran baad b, dono
 * boli hui lines, script mein agli line (L21 → L22), dono ek hi hisse (cold / main) mein, aur a ke aakhir aur b ke shuru par
 * SEAM.edge se kam khamoshi.
 */
function findSeams(list, edges) {
  const out = [];
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i];
    const b = list[i + 1];
    if (a.stamp || b.stamp || !a.afile || !b.afile || a.afile === b.afile) continue;
    if (!lineNo(a.id) || Number(lineNo(a.id)) + 1 !== Number(lineNo(b.id)) || Boolean(a.cold) !== Boolean(b.cold)) continue;
    const ea = edges.get(a.afile);
    const eb = edges.get(b.afile);
    if (ea && eb && ea.tail < SEAM.edge && eb.lead < SEAM.edge) out.push([a, b]);
  }
  return out;
}

/**
 * Har boli hui line ki awaaz saaf karo (mohar ke waqfe nahi: un ki apni awaaz hai). Voice wala qadam ek take ko wahan
 * kaat'ta hai jahan agli line shuru hoti hai, is liye line ki file ke aakhir mein agli line se pehle ki khamoshi hoti
 * hai. Nateeja <file>_t.wav; a.afile aur a.audio_dur naye, a.tidy = kitne second kate. Jis line ki safai na ho sake
 * (ffmpeg ki ghalti, ya nateeja bohat chhota) us ki asli file rehti hai.
 */
async function tidyVoice(dir, assets) {
  const lines = assets.filter((a) => a.afile && !a.stamp);
  if (!lines.length) return assets;
  // jor (SEAM): pehle har file ke siron ki khamoshi, phir woh jagahen jahan take lafz ke beech kati thi
  const edges = new Map();
  await pool([...new Set(lines.map((a) => a.afile))], 4, async (file) => edges.set(file, await edgeQuiet(dir, file).catch(() => null)));
  const seams = findSeams(assets, edges);
  const keepEnd = new Set(seams.map(([a]) => a.afile));
  const keepStart = new Set(seams.map(([, b]) => b.afile));
  for (const [a, b] of seams) a.seamNext = b.id;
  const measured = [...edges.values()].filter(Boolean).length;
  log(`render: awaaz ke jor — ${measured ? (seams.length ? `${seams.length} jagah take lafz ke beech kati thi, wahan awaaz bina waqfe seedhi judi: ${seams.map(([a, b]) => `${a.id}→${b.id}`).join(', ')}` : 'koi line lafz ke beech nahi kati') : 'siron ka naap nahi hua (pehle jaisa)'}`);
  const res = new Map(); // ek file ek dafa
  let why = '';
  await pool([...new Set(lines.map((a) => a.afile))], 4, async (file) => {
    try {
      const af = tidyFilter({ start: !keepStart.has(file), end: !keepEnd.has(file) });
      const out = `${path.basename(file, path.extname(file))}_t.wav`;
      const before = (await F.probe(file, dir)).dur;
      await F.run(['-i', file, '-af', af, '-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2', out], dir);
      const after = (await F.probe(out, dir)).dur;
      if (tidyOk(before, after)) res.set(file, { out, before, after });
      else why = why || `${file}: ${before.toFixed(2)}s → ${after.toFixed(2)}s`;
    } catch (e) {
      why = why || String(e.message).slice(0, 200);
    }
  });
  let cut = 0;
  let top = { sec: 0, id: '' };
  let done = 0;
  // few: jin lines se TIDY.few se kam kati — un ki file ke siron par khamoshi thi hi nahi. Voice wala qadam take ko agli
  // line ki pehli awaaz ke andar kaat de to ulti taraf wali kat kuch nahi kaat sakti: yeh ginti wohi dikhati hai
  let few = 0;
  for (const a of lines) {
    const r = res.get(a.afile);
    if (!r) continue;
    const sec = Math.max(0, (r.before || a.audio_dur || r.after) - r.after);
    cut += sec;
    done++;
    if (sec < TIDY.few) few++;
    if (sec > top.sec) top = { sec, id: a.id };
    a.afile = r.out;
    a.audio_dur = r.after;
    a.tidy = Math.round(sec * 100) / 100;
  }
  const left = lines.length - done;
  log(`render: awaaz ki safai — ${done} lines se ${cut.toFixed(1)}s khamoshi kati${done ? ` (sab se zyada ${top.sec.toFixed(2)}s, ${top.id || '-'}; ${few} lines se ${TIDY.few}s se kam)` : ''}${left ? `; ${left} line jaisi thi waisi (${why || 'wajah maloom nahi'})` : ''}`);
  return assets;
}

/* ---- music ka bistar (bed): bolte waqt ek hi dheemi satah, sirf asli waqfon mein oopar ----
 * Pehle sidechaincompress (release 700ms) har chhote waqfe mein music ko 8 dB tak oopar le aata tha. Awaaz sun kar
 * chalne wala koi bhi compressor 0.3s ke waqfe aur 3s ke waqfe mein farq nahi kar sakta; timeline ko pehle se pata
 * hai. Is liye: music ki satah naap kar awaaz se BED.under dB neeche rakhi jati hai (har video, har track mein ek
 * jaisa tanasub), aur sirf mohar ke waqfon mein BED.lift dB oopar jati hai — BED.up mein charhti, BED.down mein utarti. */
const BED = { under: 20, lift: 6, up: 0.5, down: 0.6, min: 0.015, max: 0.35, plain: 0.42 };
const trackMeans = new Map(); // music file → ausat dB (ek track ek dafa napi jati hai: video aur us ke Shorts)
let bedChecked = false;

/** File ki ausat awaaz (dB; volumedetect, brandfx wala tareeqa). pre = naapne se pehle ka filter. Na mile to null. */
async function meanDb(dir, file, pre = '') {
  const out = await F.run(['-loglevel', 'info', '-i', file, '-vn', '-af', `${pre ? `${pre},` : ''}volumedetect`, '-f', 'null', '-'], dir).catch(() => '');
  const m = /mean_volume: (-?[0-9.]+) dB/.exec(out);
  return m ? Number(m[1]) : null;
}

/**
 * Music ki awaaz ka naqsha. voiceDb / musicDb: napi hui ausat (na mile to tay shuda satah: purane mix ki bolte waqt
 * wali). lifts: [[start, end]] asli waqfe (mohar). Wapas { bed, top, measured, wins, filter } — filter = ffmpeg ka
 * volume filter (waqfe na hon to seedha number, warna waqt ke saath badalti ibarat).
 */
function bedPlan({ voiceDb, musicDb: trackDb, vol = 0.14, lifts = [], dur = 0 }) {
  const trim = clamp(Number(vol) || 0.14, 0.03, 0.5) / 0.14; // Shorts zara dheeme (0.12)
  const measured = [voiceDb, trackDb].every((x) => typeof x === 'number' && Number.isFinite(x)) && voiceDb > -60 && trackDb > -70;
  const bed = clamp((measured ? 10 ** ((voiceDb - BED.under - trackDb) / 20) : 0.14 * BED.plain) * trim, BED.min, BED.max);
  const k = 10 ** (BED.lift / 20) - 1;
  const wins = lifts.map(([s, e]) => [Math.max(0, s), dur > 0 ? Math.min(e, dur) : e]).filter(([s, e]) => e - s >= BED.up + BED.down + 0.5);
  // har waqfa: 0 → 1 (BED.up mein) … 1 → 0 (BED.down mein, waqfe ke aakhir tak). "+-" ffmpeg mein nahi chalta: s kabhi manfi nahi
  const terms = wins.map(([s, e]) => `min(max((t-${fx(s)})/${BED.up},0),1)*min(max((${fx(e)}-t)/${BED.down},0),1)`);
  const gain = bed.toFixed(4);
  const filter = terms.length ? `volume=volume='${gain}*(1+${k.toFixed(3)}*(${terms.join('+')}))':eval=frame` : `volume=${gain}`;
  return { bed, top: bed * (1 + k), measured, wins, filter };
}

/**
 * Sirf selftest (MOCK) mein: music ki patti ko awaaz ke baghair naap kar dekho ke bolte waqt aur waqfe mein us ki
 * satah wahi hai jo naqshe mein — robot sun nahi sakta, is liye hindse. Asli video par nahi chalta.
 */
async function bedCheck(dir, music, D, plan) {
  const [s, e] = plan.wins[0];
  const base = `aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${D},asetpts=PTS-STARTPTS`;
  const got = [];
  for (const [name, a, b, want] of [['bolte waqt', s - 2.5, s - 0.5, plan.bed], ['waqfe mein', s + BED.up + 0.1, e - BED.down - 0.1, plan.top]]) {
    if (a < 0 || b - a < 0.5) continue;
    const cut = `atrim=start=${fx(a)}:end=${fx(b)}`;
    const raw = await meanDb(dir, music, `${base},${cut}`);
    const now = await meanDb(dir, music, `${base},${plan.filter},${cut}`);
    if (raw !== null && now !== null) got.push(`${name} ${(now - raw).toFixed(1)} dB (chahiye ${(20 * Math.log10(want)).toFixed(1)})`);
  }
  log(`render: music ki jaanch (asli track, awaaz ke baghair) — ${got.join(', ') || 'naap nahi mili'}`);
}

/**
 * Awaaz ki track: har line ki mp3 ko uski shot-lambai (D) tak pad karo, phir sab jor do. 40-40 ke tukron mein.
 * items: [{ file, D }]
 */
async function voiceTrack(dir, items, out) {
  // join (SEAM): woh line aur us ke baad wali ek hi tukra — dono files bina pad ke judti hain, phir tukra un ki kul lambai tak
  const units = [];
  for (const it of items) {
    const last = units[units.length - 1];
    if (last && last.open) {
      last.files.push(it.file);
      last.D += it.D;
      last.open = Boolean(it.join);
    } else units.push({ files: [it.file], D: it.D, open: Boolean(it.join) });
  }
  const groups = [];
  for (let i = 0; i < units.length; ) {
    const g = [];
    let n = 0;
    while (i < units.length && (!g.length || n + units[i].files.length <= 40)) {
      n += units[i].files.length;
      g.push(units[i++]);
    }
    groups.push(g);
  }
  const parts = [];
  for (const [gi, g] of groups.entries()) {
    const args = [];
    const f = [];
    let k = 0;
    g.forEach((u, i) => {
      const fmt = 'aformat=sample_rates=44100:channel_layouts=stereo';
      const pad = `apad=whole_dur=${fx(u.D)},atrim=0:${fx(u.D)},asetpts=PTS-STARTPTS`;
      if (u.files.length === 1) {
        args.push('-i', u.files[0]);
        f.push(`[${k++}:a]${fmt},${pad}[a${i}]`);
        return;
      }
      const ins = u.files.map((file, j) => {
        args.push('-i', file);
        f.push(`[${k++}:a]${fmt},asetpts=PTS-STARTPTS[j${i}_${j}]`);
        return `[j${i}_${j}]`;
      });
      f.push(`${ins.join('')}concat=n=${ins.length}:v=0:a=1,${pad}[a${i}]`);
    });
    f.push(`${g.map((_, i) => `[a${i}]`).join('')}concat=n=${g.length}:v=0:a=1[a]`);
    const part = groups.length === 1 ? out : `voice_part${gi}.m4a`;
    await F.run([...args, '-filter_complex', f.join(';'), '-map', '[a]', ...F.ENC_A, part], dir);
    parts.push(part);
  }
  if (parts.length > 1) {
    const f = parts.map((_, i) => `[${i}:a]`).join('') + `concat=n=${parts.length}:v=0:a=1[a]`;
    await F.run([...parts.flatMap((p) => ['-i', p]), '-filter_complex', f, '-map', '[a]', ...F.ENC_A, out], dir);
  }
  return out;
}

/**
 * Awaaz + music. Music bolne ke dauran ek hi dheemi satah par (bedPlan), sirf lifts ke waqfon mein oopar; shuru mein
 * fadeIn, aakhir mein fadeOut jaisa pehle. lifts: [[start, end]] is hisse ke waqt mein (mohar ke waqfe).
 * Naya mix na bane to purana tareeqa (awaaz par dabne wali music) dheemi wapsi ke saath; woh bhi na bane (music ki
 * file hi nahi khulti) to us hisse mein sirf awaaz — video is wajah se nahi rukti. music null ho to sirf awaaz.
 */
async function mixAudio(dir, { voice, music, dur, out, musicVol = 0.14, fadeIn = 2, fadeOut = 4, lifts = [], amb = null }) {
  const D = fx(dur);
  if (!music && amb) {
    // ambience (naya look): bahut halki hawa / registan / barish, awaaz ki ausat se AMB.under dB neeche; na bane to sirf awaaz
    try {
      await ambienceMix(dir, { voice, dur, out, amb });
      return out;
    } catch (e) {
      log(`render: KHABARDAR — ambience nahi lagi (${out}: ${String(e.message).slice(0, 240)}) — sirf awaaz`);
    }
  }
  if (!music) {
    await F.run(['-i', voice, '-af', `apad=whole_dur=${D},atrim=0:${D}`, ...F.ENC_A, out], dir);
    return out;
  }
  const vol = clamp(Number(musicVol) || 0.14, 0.03, 0.5);
  const fmt = 'aformat=sample_rates=44100:channel_layouts=stereo';
  const bedOf = (level) => `[1:a]${fmt},atrim=0:${D},asetpts=PTS-STARTPTS,${level},afade=t=in:st=0:d=${fx(fadeIn)},afade=t=out:st=${fx(Math.max(0, dur - fadeOut))}:d=${fx(fadeOut)}[m]`;
  const go = (graph) => F.run(['-i', voice, '-stream_loop', '-1', '-i', music, '-filter_complex', graph.join(';'), '-map', '[a]', '-t', D, ...F.ENC_A, out], dir);
  try {
    if (!trackMeans.has(music)) trackMeans.set(music, await meanDb(dir, music));
    const voiceDb = await meanDb(dir, voice);
    const plan = bedPlan({ voiceDb, musicDb: trackMeans.get(music), vol, lifts, dur });
    await go([bedOf(plan.filter), `[0:a]${fmt},apad=whole_dur=${D},atrim=0:${D}[v]`, '[v][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]']);
    const how = plan.measured ? `awaaz ausat ${voiceDb} dB, music ${trackMeans.get(music)} dB → ${plan.bed.toFixed(4)} (awaaz se ${BED.under} dB neeche)` : `naap nahi mili → tay shuda satah ${plan.bed.toFixed(4)}`;
    log(`render: music ek satah par (${out}) — ${how}${plan.wins.length ? `, ${plan.wins.length} waqfon mein +${BED.lift} dB` : ''}`);
    if (require('./core').MOCK && plan.wins.length && !bedChecked) {
      bedChecked = true;
      await bedCheck(dir, music, D, plan).catch((e) => log('render: music ki jaanch nahi ho saki', String(e.message).slice(0, 160)));
    }
  } catch (e) {
    log(`render: KHABARDAR — music ek satah par nahi bani (${String(e.message).slice(0, 240)}) — purana tareeqa (awaaz par dabti hai), dheemi wapsi ke saath`);
    try {
      await go([bedOf(`volume=${vol}`), `[0:a]${fmt},apad=whole_dur=${D},atrim=0:${D},asplit=2[v1][v2]`, '[m][v1]sidechaincompress=threshold=0.035:ratio=4:attack=150:release=4000[d]', '[v2][d]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]']);
    } catch (e2) {
      // dono tareeqe nakaam: music ki file hi nahi khulti (maslan mp3 ke naam se aaya hua HTML safha) → oopar wala "sirf awaaz"
      log(`render: KHABARDAR — music nahi lag saki (${out}: ${String(e2.message).slice(0, 240)}) — is hisse mein sirf awaaz`);
      await mixAudio(dir, { voice, music: null, dur, out });
    }
  }
  return out;
}

/*
 * Ambience (naya look, malik: "bahut halki hawa, music bilkul nahi"): settings.video.ambience on ho to awaaz ke neeche
 * brandfx ki shor wali hawa (anoisesrc, koi file nahi — kabhi qari, nasheed ya music nahi). Qisam mood se (ambienceKind).
 * Satah: awaaz ki ausat (meanDb) aur hawa ki ausat (ek qisam ek dafa napi) se AMB.under dB neeche; naap na ho to AMB.plain.
 * ambLast: aakhri mix ki { kind, gain } — Bismillah ka card isi satah par (renderVideo).
 */
const ambMeans = new Map();
let ambLast = null;
const AMB_SEED = 7;
async function ambienceMix(dir, { voice, dur, out, amb }) {
  const B = require('./brandfx');
  const D = fx(dur);
  const kind = amb.kind || B.ambienceKind(amb.mood);
  const src = B.ambienceSource(kind, Number(D), AMB_SEED);
  if (!ambMeans.has(kind)) {
    const probe = B.ambienceSource(kind, 20, AMB_SEED);
    const o = await F.run(['-loglevel', 'info', '-f', 'lavfi', '-i', probe.src, '-af', `${probe.chain},volumedetect`, '-f', 'null', '-'], dir).catch(() => '');
    const m = /mean_volume: (-?[0-9.]+) dB/.exec(o);
    ambMeans.set(kind, m ? Number(m[1]) : null);
  }
  const voiceDb = await meanDb(dir, voice);
  const { gain, measured } = B.ambienceGain({ voiceDb, ambDb: ambMeans.get(kind) });
  const fmt = 'aformat=sample_rates=44100:channel_layouts=stereo';
  const fade = `afade=t=in:st=0:d=${B.AMB.fadeIn},afade=t=out:st=${fx(Math.max(0, dur - B.AMB.fadeOut))}:d=${B.AMB.fadeOut}`;
  const graph = [`[0:a]${fmt},apad=whole_dur=${D},atrim=0:${D}[v]`, `[1:a]${src.chain},volume=${gain.toFixed(4)},${fmt},atrim=0:${D},asetpts=PTS-STARTPTS,${fade}[b]`, '[v][b]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]'];
  await F.run(['-i', voice, '-f', 'lavfi', '-i', src.src, '-filter_complex', graph.join(';'), '-map', '[a]', '-t', D, ...F.ENC_A, out], dir);
  ambLast = { kind, gain };
  const how = measured ? `awaaz ausat ${voiceDb} dB, hawa ${ambMeans.get(kind)} dB → ${gain.toFixed(4)} (awaaz se ${B.AMB.under} dB neeche)` : `naap nahi mili → tay shuda satah ${gain.toFixed(4)}`;
  log(`render: ambience ${kind} (${out}) — ${how}; music nahi`);
  return out;
}

/**
 * Mohar ki awaaz ("SACH ya AFSANA" ka waqfa): STAMP_HIT par gehri dhamak + thappa + tez sa click, baqi khamoshi.
 * Awaaz ki track mein us waqfe ki "line" ban kar jati hai (music us waqfe mein dabti nahi: mixAudio ke lifts se zara oopar aati hai). brandfx.js wale
 * tareeqe se ffmpeg ke andar hi banti hai — koi file nahi chahiye.
 */
async function stampSound(dir, dur, out = 'stamp.m4a') {
  const at = Math.max(0, Math.round((STAMP_HIT - 0.02) * 1000));
  const fit = `apad,atrim=0:${fx(dur)}`;
  const graph = [
    // awaaz ki oonchai: pehle test mein dhamak −11 dB thi aur asli narration −17 se −27 dB — bohat tez. Ab ~−16 dB.
    `[0:a]lowpass=f=420,adelay=${at},volume=0.5,${fit}[s0]`,
    `[1:a]lowpass=f=1500,afade=t=out:st=0.02:d=0.3:curve=exp,adelay=${at},volume=0.45,${fit}[s1]`,
    `[2:a]highpass=f=2200,afade=t=out:st=0:d=0.09,adelay=${at},volume=0.22,${fit}[s2]`,
    '[s0][s1][s2]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.9,aformat=sample_rates=44100:channel_layouts=stereo[a]',
  ].join(';');
  const srcs = ['aevalsrc=0.9*sin(2*PI*(42+50*exp(-12*t))*t)*exp(-4*t):s=44100:d=1.4', 'anoisesrc=d=0.4:c=brown:r=44100:a=0.9', 'anoisesrc=d=0.1:c=white:r=44100:a=0.5'];
  await F.run([...srcs.flatMap((x) => ['-f', 'lavfi', '-i', x]), '-filter_complex', graph, '-map', '[a]', '-t', fx(dur), ...F.ENC_A, out], dir);
  return out;
}

/** Naye janwar ke poori screen wale card ki awaaz: hawa (parda aata hai) + narm dhamak + ghanti; wohi filter jo oopar hain */
async function nextSound(dir, dur, out = 'next.m4a') {
  const fit = `apad,atrim=0:${fx(dur)}`;
  const graph = [
    `[0:a]lowpass=f=420,adelay=400,volume=0.4,${fit}[s0]`,
    `[1:a]highpass=f=300,lowpass=f=2400,afade=t=in:st=0:d=0.25,afade=t=out:st=0.25:d=0.2,volume=0.4,${fit}[s1]`,
    `[2:a]adelay=420,volume=0.16,${fit}[s2]`,
    '[s0][s1][s2]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.9,aformat=sample_rates=44100:channel_layouts=stereo[a]',
  ].join(';');
  const srcs = ['aevalsrc=0.9*sin(2*PI*(46+50*exp(-12*t))*t)*exp(-5*t):s=44100:d=1.2', 'anoisesrc=d=0.45:c=white:r=44100:a=0.5', 'aevalsrc=(sin(2*PI*1318*t)+0.6*sin(2*PI*1976*t))*exp(-5*t):s=44100:d=1.2'];
  await F.run([...srcs.flatMap((x) => ['-f', 'lavfi', '-i', x]), '-filter_complex', graph, '-map', '[a]', '-t', fx(dur), ...F.ENC_A, out], dir);
  return out;
}

/** Quiz ki ulti ginti (3-2-1) ki awaaz: har second ke shuru mein ek chhoti, oonchi tik — ffmpeg ke andar, koi file nahi */
async function quizSound(dir, dur, out = 'quiz.m4a') {
  // tik har second; aakhir mein "ding" (do suron ki ghanti) — jawab isi ke baad khulta hai (2026-12-22)
  const a = Math.max(0, dur - 0.5);
  // har second: tik + dil ki dhadkan (do dhamak: 0 aur 0.18 s par, 62 / 55 Hz) — malik 2026-12-22 ka namoona
  const beat = `0.55*sin(2*PI*62*t)*exp(-16*(t-floor(t)))+0.4*sin(2*PI*55*t)*exp(-16*mod(t+0.82\\,1))*gte(mod(t\\,1)\\,0.18)`;
  const src = `aevalsrc=(0.28*sin(2*PI*1400*t)*exp(-45*(t-floor(t)))+${beat})*lt(t\\,${fx(a)})+0.32*(sin(2*PI*1318*(t-${fx(a)}))+0.6*sin(2*PI*1976*(t-${fx(a)})))*exp(-5*(t-${fx(a)}))*gte(t\\,${fx(a)}):s=44100:d=${fx(dur)}`;
  await F.run(['-f', 'lavfi', '-i', src, '-af', 'aformat=sample_rates=44100:channel_layouts=stereo', '-t', fx(dur), ...F.ENC_A, out], dir);
  return out;
}

/**
 * Fehrist ke number card (a.item) ki halki awaaz: us line ki apni awaaz ke neeche mila di jati hai (lambai wohi
 * rehti hai), is liye Shorts mein bhi saath jati hai. Sara kaam lib/fx.js addItemSounds mein (naqsha, har line ka
 * milap, aur log mein wohi jo sach mein hua); woh kabhi ghalti nahi phenkta — na bane to sirf awaaz.
 */
async function itemSounds(dir, assets) {
  await require('./fx').addItemSounds(assets, (args) => F.run(args, dir), F.ENC_A);
}

/**
 * Music: brand/music mein apni file ho to mood ke hisaab se wohi; warna free library (music.js, credit description mein).
 * Wapas { file, title, credit } ya null (bina music).
 */
async function pickMusic(mood, workDir) {
  const dir = path.join(ROOT, 'brand', 'music');
  const files = (await fsp.readdir(dir).catch(() => [])).filter((f) => /\.(mp3|m4a|wav|ogg)$/i.test(f));
  if (files.length) {
    const want = { horror: /horror|scary|dark|creepy/i, dark: /dark|crime|tension/i, suspense: /suspense|mystery|tension/i, serious: /serious|news|documentary|ambient/i, curious: /curious|light|ambient|wonder/i, tech: /tech|electronic|future/i, epic: /epic|cinematic|drama/i, calm: /calm|ambient|soft|space/i }[mood];
    const hit = files.filter((f) => want && want.test(f));
    const list = hit.length ? hit : files;
    const f = list[Math.floor(Math.random() * list.length)];
    return { file: path.join(dir, f), title: path.basename(f, path.extname(f)), credit: '' };
  }
  return workDir ? libraryTrack(workDir, mood) : null;
}

/**
 * Bahar se aayi clip (Canva wala intro/outro) ko video ki shakal mein lao: 1920x1080, 30 fps, AAC 44.1k stereo.
 * Bina iske "concat copy" alag fps / awaaz wali files ko jor kar kharab video bana deta hai. speed 1.8 = 1.8 guna tez.
 */
async function normalizeClip(dir, input, out, size = SIZES.wide, speed = 1) {
  const { w, h } = size;
  const fast = speed > 1 ? speed.toFixed(3) : '';
  const info = await F.probe(input, dir);
  const args = ['-i', input];
  if (!info.audio) args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  args.push(
    '-vf', `${fast ? `setpts=PTS/${fast},` : ''}scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${F.FPS},format=yuv420p`,
    ...(fast && info.audio ? ['-af', `atempo=${fast}`] : []),
    '-map', '0:v:0', '-map', info.audio ? '0:a:0' : '1:a:0', '-shortest', ...F.ENC_V(20), ...F.ENC_A, '-movflags', '+faststart', out,
  );
  await F.run(args, dir);
  return out;
}

/**
 * Lambi video ka logo ~2 second (malik 2026-12-29: log pehle minute mein chale jate hain): brand ka 4 second wala intro
 * wahi, bas tez. Tez na bane to poori raftaar par.
 */
const INTRO_SEC = 2.2;
async function quickIntro(dir, input, out) {
  const dur = Number((await F.probe(input, dir)).dur) || 0;
  const speed = Math.min(2, dur / INTRO_SEC);
  if (speed > 1.1) {
    try {
      await normalizeClip(dir, input, out, SIZES.wide, speed);
      log(`render: logo ${dur.toFixed(1)}s → ${(dur / speed).toFixed(1)}s`);
      return out;
    } catch (e) {
      log(`render: logo tez nahi hua (${String(e.message).slice(0, 160)}) — poora ${dur.toFixed(1)}s`);
    }
  }
  return normalizeClip(dir, input, out);
}

/* ------------------------------------------------------------- burn */

/**
 * Kone ke logo ki filter kari: "[lg]" naam ki layer deti hai. Logo filter ke andar "movie" source se aata hai, alag
 * "-i" input se nahi. Wajah (2026-12-08, ffmpeg 8): body tasveer wale aur stock clip wale shots ka jor hai, in ke rang
 * ki maloomat (range) alag hoti hai; jahan yeh badalti hai ffmpeg poora filter dobara banata hai, aur ek-frame wala
 * "-i logo.png" tab tak khatam ho chuka hota hai — logo pehli stock clip par ghayab ho kar wapas nahi aata tha.
 * "movie" source filter ke saath dobara banta hai aur file dobara kholta hai, is liye logo har hisse mein rehta hai.
 */
async function logoLayer(dir, logo, width, alpha) {
  const name = `logo_layer${path.extname(logo) || '.png'}`; // filter mein saada naam (raaste ke ":" aur "\" filter tod dete hain)
  await fsp.copyFile(logo, path.join(dir, name));
  return `movie=${name},scale=${width}:-1,format=rgba,colorchannelmixer=aa=${alpha}[lg]`;
}

async function burn(dir, { video, audio, ass, logo, out, fontsDir }) {
  const args = ['-i', video, '-i', audio];
  const chain = [];
  let v = '0:v';
  if (ass) {
    chain.push(`[${v}]subtitles=${ass}${fontsDir ? `:fontsdir=${fontsDir}` : ''}[v1]`);
    v = 'v1';
  }
  if (logo) {
    chain.push(await logoLayer(dir, logo, 150, 0.88), `[${v}][lg]overlay=W-w-36:36:format=auto[v2]`);
    v = 'v2';
  }
  if (chain.length) args.push('-filter_complex', chain.join(';'), '-map', `[${v}]`);
  else args.push('-map', '0:v');
  args.push('-map', '1:a', '-shortest', ...(chain.length ? F.ENC_V(23) : ['-c:v', 'copy']), ...F.ENC_A, '-movflags', '+faststart', out);
  await F.run(args, dir);
  return out;
}

/**
 * Jaanch: logo video ke aakhir mein bhi laga hai? Logo se pehle aur baad wali video ka wahi kona (aakhri second ke
 * qareeb) mila kar: farq ho to logo mojood. Wapas: ausat farq (0–255), jaanch na ho sake to null.
 */
async function logoStays(dir, { before, after, dur, crop, tag = '' }) {
  try {
    const t = fx(Math.max(0, dur - 1.5));
    const files = [];
    for (const [i, file] of [before, after].entries()) {
      const out = `logo_chk${tag}_${i}.png`;
      await F.run(['-ss', t, '-i', file, '-frames:v', '1', '-update', '1', '-vf', `crop=${crop}`, out], dir);
      files.push(path.join(dir, out));
    }
    const sharp = require('sharp');
    const [a, b] = await Promise.all(files.map((f) => sharp(f).greyscale().raw().toBuffer()));
    if (!a.length || a.length !== b.length) return null;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  } catch (e) {
    log('logo ki jaanch nahi hui', e.message.slice(0, 200));
    return null;
  }
}

/* ------------------------------------------------------------ brand */

/** Logo (png/svg/jpg) ko PNG banao (sharp se), size px */
async function logoPng(dir, logoFile, size = 512) {
  if (!logoFile) return null;
  try {
    const sharp = require('sharp');
    const out = path.join(dir, `logo_${size}.png`);
    await sharp(logoFile, { density: 300 }).resize(size, size, { fit: 'inside' }).png().toFile(out);
    return out;
  } catch (e) {
    log('logo png', e.message);
    return /\.png$/i.test(logoFile) ? logoFile : null;
  }
}

/**
 * Video ke kone, Shorts aur saade intro/outro wala logo: chokor bhara hua logo gol kata hua (logo.js) — warna gol
 * artwork ke gird file ka apna andhera chokor nazar aata hai. Na bane to saada logoPng.
 */
async function logoMark(dir, logoFile, size = 512) {
  if (!logoFile) return null;
  try {
    const out = path.join(dir, `logo_mark_${size}.png`);
    await fsp.writeFile(out, await require('./logo').roundLogo(logoFile, size));
    return out;
  } catch (e) {
    log('logo mark', e.message);
    return logoPng(dir, logoFile, size);
  }
}

/**
 * Channel intro / end screen: naya look (brandfx.js: sabz-sunehra, 8 konon wala sitara). Woh fail ho (font, sharp, ffmpeg) to purana saada
 * version — video kabhi intro ki wajah se nahi rukti.
 */
async function makeIntro(dir, opts) {
  if (!opts.size || opts.size === SIZES.wide) {
    try {
      return await require('./brandfx').intro(dir, { logo: opts.logo, name: opts.name, tagline: opts.tagline, out: opts.out });
    } catch (e) {
      log(`intro: naya design nahi bana (${String(e.message).slice(0, 300)}) — saada intro`);
    }
  }
  return simpleIntro(dir, { ...opts, logo: opts.mark || opts.logo });
}

async function makeOutro(dir, opts) {
  if (!opts.size || opts.size === SIZES.wide) {
    try {
      return await require('./brandfx').outro(dir, { logo: opts.logo, tease: opts.tease, out: opts.out });
    } catch (e) {
      log(`outro: naya design nahi bana (${String(e.message).slice(0, 300)}) — saada outro`);
    }
  }
  return simpleOutro(dir, { ...opts, logo: opts.mark || opts.logo });
}

/*
 * Bismillah ka card (naya look, 2 sec): intro ke baad, video se pehle. brandfx.bismillah (BISMILLAH, Amiri Quran, sabz par
 * sunehra). Awaaz: sirf ambience (main hisse ki satah, ambLast) ya khamoshi — kabhi qirat / nasheed / music nahi.
 * Woh na bane to saada (libass: Amiri Quran, sabz rang); woh bhi na bane to video Bismillah ke baghair (KHABARDAR).
 */
const BISM_DUR = 2;
async function makeBismillah(dir, { out = 'bismillah.mp4', amb = null } = {}) {
  try {
    return await require('./brandfx').bismillah(dir, { out, amb, dur: BISM_DUR });
  } catch (e) {
    log(`bismillah: naya design nahi bana (${String(e.message).slice(0, 300)}) — saada card`);
  }
  try {
    return await simpleBismillah(dir, { out });
  } catch (e) {
    log(`render: KHABARDAR — Bismillah ka card nahi bana (${String(e.message).slice(0, 300)}) — video us ke baghair`);
    return null;
  }
}

/** Saada Bismillah (sirf jab brandfx na chale): sabz rang + ASS (Amiri Quran, libass ki shaping), khamosh */
async function simpleBismillah(dir, { out, size = SIZES.wide, dur = BISM_DUR }) {
  const B = require('./brandfx');
  const { w, h } = size;
  const ass = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${w}`, `PlayResY: ${h}`, '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, Alignment, MarginL, MarginR, MarginV, BorderStyle, Outline, Shadow', `Style: B,Amiri Quran,104,${B.assColor(B.LOOK.light)},&H00082219&,&H00000000&,0,0,5,60,60,0,1,0,0`, '', '[Events]', 'Format: Layer, Start, End, Style, Text', `Dialogue: 0,0:00:00.00,0:00:${String(dur.toFixed(2)).padStart(5, '0')},B,{\\fad(250,250)}${B.BISMILLAH}`].join('\n');
  await write(dir, 'bismillah.ass', ass);
  const args = ['-f', 'lavfi', '-i', `color=c=0x0B0B0C:s=${w}x${h}:d=${dur}:r=${F.FPS}`, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'];
  args.push('-vf', `subtitles=bismillah.ass,format=yuv420p`, '-map', '0:v', '-map', '1:a', '-t', String(dur), ...F.ENC_V(22), ...F.ENC_A, '-movflags', '+faststart', out);
  await F.run(args, dir);
  return out;
}

/** Saada intro (4 sec, sirf jab brandfx na chale): sabz gradient + logo + naam + tagline, khamosh (music nahi) */
async function simpleIntro(dir, { logo, name, tagline, out, font, size = SIZES.wide, dur = 4 }) {
  const { w, h } = size;
  const args = ['-f', 'lavfi', '-i', `gradients=s=${w}x${h}:c0=0x000000:c1=0x0B0B0C:c2=0x1C1C1F:nb_colors=3:speed=0.03:duration=${dur}:rate=${F.FPS}`];
  args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  const chain = [];
  let v = '0:v';
  if (logo) {
    args.push('-i', logo);
    chain.push(`[2:v]scale=${Math.round(h * 0.34)}:-1,format=rgba,fade=t=in:st=0.2:d=0.6:alpha=1[lg]`, `[${v}][lg]overlay=(W-w)/2:(H-h)/2-${Math.round(h * 0.1)}[v1]`);
    v = 'v1';
  }
  const t1 = drawText(dir, 'intro_name.txt', name, { font, size: (w / 1920) * 76, y: `h*${logo ? 0.66 : 0.42}`, alphaIn: 1.2 });
  const t2 = drawText(dir, 'intro_tag.txt', tagline || '', { font, size: (w / 1920) * 36, y: `h*${logo ? 0.76 : 0.54}`, color: GOLD_TEXT, alphaIn: 1.6 });
  chain.push(`[${v}]${t1},${tagline ? t2 + ',' : ''}fade=t=out:st=${dur - 0.5}:d=0.5,format=yuv420p[v]`);
  args.push('-filter_complex', chain.join(';'), '-map', '[v]', '-map', '1:a', '-t', String(dur), '-af', `apad,atrim=0:${dur},afade=t=out:st=${dur - 0.6}:d=0.6`, ...F.ENC_V(22), ...F.ENC_A, '-movflags', '+faststart', out);
  await F.run(args, dir);
  return out;
}

/** Saada outro (10 sec, sirf jab brandfx na chale): JazakAllah Khair + beech mein Subscribe ka khana + end line, khamosh. "Agli video" ka khana nahi (malik ki hidayat, 2026-12-08). */
async function simpleOutro(dir, { logo, name, tease, out, font, size = SIZES.wide, dur = 10 }) {
  const { w, h } = size;
  const s = w / 1920;
  const args = ['-f', 'lavfi', '-i', `gradients=s=${w}x${h}:c0=0x000000:c1=0x0B0B0C:nb_colors=2:speed=0.02:duration=${dur}:rate=${F.FPS}`];
  args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  const chain = [];
  let v = '0:v';
  if (logo) {
    args.push('-i', logo);
    chain.push(`[2:v]scale=${Math.round(170 * s)}:-1,format=rgba[lg]`, `[${v}][lg]overlay=W-w-${Math.round(60 * s)}:H-h-${Math.round(50 * s)}[v1]`);
    v = 'v1';
  }
  const vf = [
    drawText(dir, 'outro_h.txt', require('./brandfx').THANKS, { font, size: 64 * s, y: `h*0.10`, color: GOLD_TEXT, alphaIn: 0.8 }),
    `drawbox=x=iw*0.435:y=ih*0.34:w=iw*0.13:h=iw*0.13:color=0xFFC814@0.9:t=4`,
    drawText(dir, 'outro_s.txt', 'Subscribe', { font, size: 36 * s, y: `h*0.34+${Math.round(w * 0.13 / 2)}-text_h/2`, x: `w*0.435+w*0.065-text_w/2`, color: GOLD_TEXT }),
    drawText(dir, 'outro_t.txt', tease || 'Subscribe for more amazing animal facts', { font, size: 40 * s, y: `h*0.80` }),
    `fade=t=in:st=0:d=0.5,fade=t=out:st=${dur - 1}:d=1,format=yuv420p`,
  ];
  chain.push(`[${v}]${vf.join(',')}[v]`);
  args.push('-filter_complex', chain.join(';'), '-map', '[v]', '-map', '1:a', '-t', String(dur), '-af', `volume=0.5,apad,atrim=0:${dur},afade=t=out:st=${dur - 3}:d=3`, ...F.ENC_V(22), ...F.ENC_A, '-movflags', '+faststart', out);
  await F.run(args, dir);
  return out;
}

/* ------------------------------------------------------------ assets */

/**
 * Shot card ka hai? (Contract 2: kind 'ayah' / url "ayah:12:4" + line.quran; kind 'hadith' / url "hadith:bukhari:1" +
 * line.hadith; kind 'card' / url "card:<Naam>"). Wapas src, null (card ka shot magar data nahi — KHABARDAR, line saath
 * wali tasveer leti hai) ya undefined (card nahi, aam shot).
 */
function lookSrc(l, s) {
  const url = String(s?.url || '');
  const kind = LOOK_KINDS.has(s?.kind) ? s.kind : (/^(ayah|hadith|card):/.exec(url) || [])[1];
  if (!kind) return undefined;
  if (kind === 'ayah') {
    if (l.quran && String(l.quran.arabic || '').trim()) return { kind, quran: l.quran };
    log(`asset: ${l.id} — KHABARDAR: ayat ka card nahi (${url || 'ayah'}: line.quran.arabic khaali)`);
    return null;
  }
  if (kind === 'hadith') {
    if (l.hadith && (l.hadith.book_name || l.hadith.book)) return { kind, hadith: l.hadith };
    log(`asset: ${l.id} — KHABARDAR: hadees ka card nahi (${url || 'hadith'}: line.hadith khaali)`);
    return null;
  }
  let fromUrl = '';
  try {
    fromUrl = decodeURIComponent(url.replace(/^card:/, ''));
  } catch {
    fromUrl = url.replace(/^card:/, '');
  }
  const name = String(s.name || s.query || fromUrl || l.visual?.name || '').trim();
  if (name) return { kind: 'card', name, sub: s.sub || '' };
  log(`asset: ${l.id} — KHABARDAR: naam ka card khaali`);
  return null;
}

/**
 * Naye janwar ke card (a.item.full) ki tasveer. Apna waqfa (N-): usi hisse ki sab se zyada chalne wali clip, zara aage se
 * (agli line wahi clip shuru se chalaye to dohrao na lage); bola hua elaan: apni hi clip. Dono par side / mystery.
 */
function cardClips(assets) {
  assets.forEach((a, i) => {
    if (!a.item?.full) return;
    const mark = (s) => ({ ...s, fit: '', label: '', label2: '', side: true, ...(a.item.hide ? { mystery: true } : {}) });
    if (!a.stamp?.next) {
      a.srcs = a.srcs.map((s) => (s.kind === 'video' ? mark(s) : s));
      return;
    }
    const all = [];
    for (let k = i + 1; k < assets.length && assets[k].section === a.section; k++) if (!assets[k].stamp) all.push(...assets[k].srcs.filter((s) => s.kind === 'video' && s.file));
    const uses = (f) => all.filter((s) => s.file === f).length;
    const best = all.reduce((x, s) => (!x || uses(s.file) > uses(x.file) ? s : x), null);
    if (!best) return void (a.srcs = a.srcs.map((s) => (s.kind === 'video' ? mark(s) : s)));
    const from = Number(best.start) || 0;
    a.srcs = [mark({ ...best, start: Number(best.dur) > from + 6 ? from + 2.5 : from })];
  });
}

/** Line ke visual aur awaaz ki files tmp mein utaaro (ek URL ek dafa) */
async function fetchAssets(dir, lines, onProgress) {
  const cache = new Map();
  // Wikimedia ki tasveerein ek ek kar ke (ek saath mangne par 429) aur tayyar size se (stock.fetchTo); baqi seedha
  let wmLine = Promise.resolve();
  const download = (url, file) => {
    const go = () => fetchTo(url, file);
    if (!isWm(url)) return go();
    const p = wmLine.then(go);
    wmLine = p.then(() => sleep(250), () => sleep(250));
    return p;
  };
  const get = async (url, ext) => {
    if (!url) return null;
    if (cache.has(url)) return cache.get(url);
    const name = `a${cache.size}${ext}`;
    const p = download(url, path.join(dir, name)).then(() => name).catch((e) => {
      log('asset download failed', e.message);
      return null;
    });
    cache.set(url, p);
    return p;
  };
  const extOf = (url, kind) => {
    if (kind === 'video') return '.mp4';
    const m = /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.exec(String(url));
    return m ? `.${m[1].toLowerCase()}` : '.jpg';
  };
  let done = 0;
  const assets = await pool(lines, 4, async (l) => {
    const srcs = [];
    for (const s of l.shots || []) {
      const look = lookSrc(l, s);
      if (look !== undefined) {
        // ayat / hadees / naam ka card (naya look): koi file nahi — card brandfx banata hai (planShot → lookCard).
        // Naam ke card par kabhi tasveer nahi (purana card article ki chhoti tasveer dikhata tha)
        if (look) srcs.push(look);
        continue;
      }
      // lambi clip ka hissa ("…mp4#t=16"): file ek hi dafa utarti hai, shot 16 second se shuru hota hai
      const file = s?.url ? await get(clipFile(s.url), extOf(s.url, s.kind)) : null;
      // fit / label (2026-12-15): khari tasveer beech mein, shakhs ka naam pehli dafa (framedShot, nameCaption)
      if (file) srcs.push(shotSrc(s, file));
    }
    const afile = await get(l.audio_url, '.mp3');
    // quiz ke options ki clips (lib/quizclips.js): sab utrein tabhi khane bante hain, warna purana quiz look
    let panels = null;
    if (Array.isArray(l.quizClips) && l.quizClips.length >= 2) {
      const files = [];
      for (const c of l.quizClips) files.push(c?.url ? await get(clipFile(c.url), '.mp4') : null);
      if (files.every(Boolean)) panels = l.quizClips.map((c, k) => ({ file: files[k], dur: Number(c.dur) || 0, name: c.name || '' }));
      else log(`asset: ${l.id} — quiz ki ${files.filter((f) => !f).length} clip nahi utri: quiz rangeen dabbon mein`);
    }
    done++;
    if (onProgress && done % 10 === 0) await onProgress(done, lines.length);
    return { ...l, srcs: srcs.length ? srcs : [{ kind: 'none' }], afile, ...(panels ? { panels } : {}) };
  });
  await refetchVoice(dir, assets); // awaaz ki jo file na utri use thori der baad dobara maango (neeche)
  // Jis line ki koi tasveer na utri (ya mili hi nahi): khaali rangeen screen ki jagah saath wali line ka manzar
  // Mohar ke waqfe (a.stamp) ki apni tasveer hoti hi nahi: us par hamesha pichhli line ka aakhri manzar
  // Naam ka card aur shakhs ke naam ki likhai sirf apni line par (us ka naam / bara number usi line ke hain)
  const lastOf = (x) => x && [...x.srcs].reverse().find((s) => s.kind !== 'none' && !LOOK_KINDS.has(s.kind));
  assets.forEach((a, i) => {
    if (a.srcs[0].kind !== 'none') return;
    const near = (a.stamp?.next ? [assets[i + 1], assets[i - 1]] : a.stamp ? [assets[i - 1]] : [assets[i - 1], assets[i + 1]]).find((x) => lastOf(x));
    if (!near) return;
    a.srcs = [{ ...lastOf(near), label: '', label2: '' }];
    if (!a.stamp) log(`asset: ${a.id} ki tasveer nahi — saath wali line (${near.id}) ka manzar`);
  });
  cardClips(assets);
  // 2026-12-22: pehli asli Wild IQ Short poori gehri screen nikli aur log mein koi wajah nahi thi — ab har line ki haalat
  const sizeOf = (f) => {
    try {
      return `${(fs.statSync(path.join(dir, f)).size / 1e6).toFixed(1)} MB`;
    } catch {
      return 'file nahi';
    }
  };
  const said = assets.filter((a) => !a.stamp).map((a) => `${a.id} ${a.srcs.map((s) => (s.file ? `${s.kind} ${sizeOf(s.file)}${s.start ? ` @${fx(s.start)}s` : ''}` : s.kind)).join('+')} (shots ${(a.shots || []).length})`);
  log(`asset: ${said.join(' | ')}`);
  const blank = assets.filter((a) => !a.stamp && a.srcs[0].kind === 'none');
  if (blank.length) log(`asset: KHABARDAR — ${blank.length} line(s) par koi clip nahi (gehri screen): ${blank.map((a) => a.id).join(', ')}`);
  // Kisi bhi line par koi clip nahi (3+ boli hui lines): yeh video poori kaali banti (2026-12-22 ki pehli asli Short).
  // Aisi video kabhi nahi banti — awaaz mehfooz hai, "Retry" clips dobara chunta hai, paise nahi lagte.
  const spoken = assets.filter((a) => !a.stamp);
  if (spoken.length >= 3 && blank.length === spoken.length) throw new UserError('Is video ki clips record par nahi milin, is liye video nahi banayi gayi (poori kaali banti). Awaaz mehfooz hai: "Retry" dabayein — clips dobara chuni jayengi, dobara paise nahi lagenge.');
  return assets;
}

/* ---- awaaz ki file na utre (2026-12-14 ki jaanch, render/R2) ----
 * fetchAssets har nakam download sirf log karta hai (afile: null). Awaaz ki file na utre (GitHub ka 5xx, file parhte
 * hue kata connection — us par fetchRetry dobara koshish nahi karta) to woh line music par khamosh chalti aur video
 * phir bhi "ready" hoti. Ab: refetchVoice thori der baad dobara maangta hai (VOICE_RETRY), aur renderVideo mein
 * voiceHoles faisla karta hai: do se zyada lines khamosh hon to render ruk jata hai (awaaz mehfooz, "Retry" muft), ek
 * do hon to KHABARDAR, video banti hai aur un ke ids render.silent mein (dashboard par nishan). Akeli Short (steps/short.js)
 * ek bhi khamosh line par rukti hai. tools/check.js (renderPreflight) wait chhota karta hai. */
const VOICE_RETRY = { tries: 3, wait: 3000 }; // 3, 6, 9 sec ruk kar

/** Boli jane wali jin lines ki awaaz ki file nahi utri, un ki file dobara maango. get: tools/check.js nakli deta hai */
async function refetchVoice(dir, assets, get = fetchTo) {
  const asked = assets.filter((a) => a.audio_url && !a.afile && !a.stamp);
  if (!asked.length) return assets;
  const why = new Map();
  for (let i = 1; i <= VOICE_RETRY.tries; i++) {
    const miss = asked.filter((a) => !a.afile);
    if (!miss.length) break;
    await sleep(VOICE_RETRY.wait * i);
    await pool(miss, 4, async (a) => {
      const name = `v_${a.id}.mp3`;
      a.afile = await Promise.resolve()
        .then(() => get(a.audio_url, path.join(dir, name)))
        .then(() => name, (e) => (why.set(a.id, String(e?.message || e).slice(0, 160)), null));
    });
  }
  const lost = asked.filter((a) => !a.afile);
  const first = lost.length ? ` — pehli wajah: ${why.get(lost[0].id) || '?'}` : '';
  log(`render: awaaz ki ${asked.length} file pehli dafa nahi utri thi — dobara maangne par ${asked.length - lost.length} utar gayi${lost.length ? `, ${lost.length} nahi (${lost.map((a) => a.id).join(', ')})${first}` : ''}`);
  return assets;
}

/**
 * Lambi video mein zyada se zyada itni boli jane wali lines khamosh reh kar bhi video banti hai (har ek ki KHABARDAR log
 * line, aur render record par `silent`, jo dashboard video par dikhata hai). Is se zyada → render rukta hai.
 * 2026-12-15 (doosri jaanch): pehle hadd paanchwa hissa thi — 60 lines ki video mein 12 khamosh lines (~85 s sirf music)
 * "ready" ho jati thi aur sirf Actions ke log mein likha hota. Rukna ab muft hai: awaaz record par rehti hai, "Retry"
 * render se chalta hai, aur aaj ki video ko roz ki doosri run khud wahin se aage chalati hai (run.js dailyPlan).
 */
const SILENT_MAX = 2;

/**
 * Dobara maangne ke baad bhi boli jane wali kitni lines ki awaaz nahi? Boli jane wali line = awaaz ke link wali line
 * (mohar ka waqfa nahi). `allow` se zyada (lambi video: SILENT_MAX; akeli Short: 0, us mein khamosh jumle ki jagah
 * nahi), ya paanchwe hisse se zyada (chhoti video) → ghalti, kuch nahi banta. Awaaz ka qadam ho chuka hai, is liye
 * "Retry" render se muft dobara chalata hai. Kam hon → har line ki KHABARDAR log line, video banti hai.
 * noun: jumle mein "video" ya "Short". Wapas: khamosh lines (renderVideo un ke ids `silent` mein deta hai).
 */
function voiceHoles(assets, { allow = SILENT_MAX, noun = 'video' } = {}) {
  const voiced = assets.filter((a) => !a.stamp && a.audio_url);
  const missing = voiced.filter((a) => !a.afile);
  if (!missing.length) return missing;
  const n = missing.length;
  const ids = missing.slice(0, 8).map((a) => a.id).join(', ') + (n > 8 ? ` aur ${n - 8}` : '');
  if (n > allow || n * 5 > voiced.length) {
    throw new UserError(`Awaaz ki ${n} ${n === 1 ? 'file' : 'files'} (${voiced.length} lines mein se: ${ids}) storage se teen dafa dobara maangne par bhi nahi ${n === 1 ? 'utri' : 'utrin'}. ${noun === 'Short' ? 'Short' : 'Video'} mein ${n === 1 ? 'yeh jumla khamosh hota' : 'yeh jumle khamosh hote'}, is liye nahi banayi gayi. Awaaz mehfooz hai, dobara paise nahi lagenge: thori der baad "Retry" dabayein.`);
  }
  for (const a of missing) log(`render: KHABARDAR — ${a.id} ki awaaz nahi utri (teen dafa dobara maangi), yeh line khamosh rahegi; video ban rahi hai aur dashboard par likha hoga — "Re-render" se theek ho sakti hai`);
  return missing;
}

/* ------------------------------------------------------------ main */

/**
 * Line ki lambai D ko uske shots mein baanto (har shot kam se kam 1.6 sec; frames par poora).
 * Do manzar hon to do shots. Ek hi TASVEER ho aur line SOLO_SPLIT sec ya zyada ki ho to usi tasveer ke do framing:
 * pehle khula, phir `cut` ke nishan ke saath qareebi (planShot / photoMove) — manzar har 3–4 sec baad badalta rahe.
 * Clip aur mohar ka waqfa (3 sec) waise hi ek shot. srcs ki cheezein badli nahi jatin (mohar pichhli line ki src leta hai).
 */
function splitShots(srcs, D) {
  const two = srcs.length > 1 && D >= 3.2;
  const solo = !two && srcs.length === 1 && srcs[0].kind === 'image' && !srcs[0].fit && D >= SOLO_SPLIT; // khari tasveer: ek lamba push-in
  if (!two && !solo) return [{ src: srcs[0], dur: D }];
  const d1 = snap(D / 2);
  return [{ src: srcs[0], dur: d1 }, { src: two ? srcs[1] : { ...srcs[0], cut: true }, dur: snap(D - d1) }];
}
// tools/check.js (photoMotion) harkat ke qaide yahin se leta hai
splitShots.photoMove = photoMove;
splitShots.moveFilter = moveFilter;
splitShots.seedOf = seedOf;
splitShots.shotMove = shotMove;

/**
 * Poori video. lines: [{ id, text_roman, text_ur, mood, visual:{card}, visual_pick:{kind,url}, audio_url, audio_dur }]
 * brand: { logoFile, name, tagline, tease, introFile?, outroFile?, captions:'roman'|'urdu'|'none', music:boolean, mood }
 * wapas: { final:'final.mp4', body:'body_full.mp4', timeline:[{id,start,end,text_roman,text_ur}], introDur, assets, fontsInfo }
 */
/**
 * Bare number, mohar aur shuru ke sawal ka font: Anton (thumbnails wala). File brand/fonts mein bhi rakhi jati hai
 * kyunke libass us folder (fontsdir) ke fonts seedhe uthata hai. Na mile to aam bold font (naap alag: fxAnton false).
 */
async function fxFont(fonts) {
  const caps = { ...(await capFonts(fonts)), ...(await honorFont(fonts)) }; // captions ka Montserrat aur ﷺ ka Amiri bhi yahin (short.js bhi fxFont hi bulata hai)
  try {
    const file = await require('./thumb').displayFontFile();
    if (file) {
      await fsp.mkdir(fonts.dir, { recursive: true });
      await fsp.copyFile(file, path.join(fonts.dir, 'Anton.ttf'));
      return { fxFamily: 'Anton', fxAnton: true, ...caps };
    }
  } catch (e) {
    log('fx font', e.message);
  }
  return { fxFamily: fonts.boldFamily, fxAnton: false, ...caps };
}

/**
 * Captions ka font (2026-12-18, captions.js "captions ki shakal"): Montserrat Bold (lambi video) aur ExtraBold (Shorts),
 * Google Fonts wale OFL font ki static files (brandfx.js ki variable file nahi: static file ka naam + wazan ASS mein
 * likhne se libass seedhe yahi file leta hai). File fontsdir (brand/fonts) mein, naam mein "bold" nahi (ffmpeg.fonts() wahan ka "bold" naam cards ke liye
 * uthata hai); har font do jagah se aazmaya jata hai, aur font ka naam aur wazan file se parha jata hai (F.fontInfo) —
 * ASS mein wohi naam aur wazan, taake libass yahi file le. Na mile to captions purane bold font mein, wohi naqsha
 * (captions.js capSize) — video is wajah se kabhi nahi rukti. Wapas { capLong?, capShort? }: { family, weight }.
 */
const CAP_FONTS = [
  { key: 'capLong', weight: 700, file: 'captions-w700.ttf', urls: ['https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-Bold.ttf', 'https://cdn.jsdelivr.net/fontsource/fonts/montserrat@latest/latin-700-normal.ttf'] },
  { key: 'capShort', weight: 800, file: 'captions-w800.ttf', urls: ['https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-ExtraBold.ttf', 'https://cdn.jsdelivr.net/fontsource/fonts/montserrat@latest/latin-800-normal.ttf'] },
];
async function capFonts(fonts, { get = downloadTo } = {}) {
  // laptop ka MOCK (ffmpeg nahi, tools/check.js): kuch nahi utarta — render wahan nakli hai
  if (require('./core').MOCK && get === downloadTo && !F.available()) return {};
  const out = {};
  const said = [];
  for (const f of CAP_FONTS) {
    const file = path.join(fonts.dir, f.file);
    const good = () => {
      const info = fs.existsSync(file) ? F.fontInfo(file) : null;
      return info && info.weight === f.weight ? info : null;
    };
    try {
      await fsp.mkdir(fonts.dir, { recursive: true });
      let info = good(); // pichhli render ne utar li thi
      for (const url of f.urls) {
        if (info) break;
        await get(url, file).catch((e) => log(`captions font ${f.weight}: ${url.split('/')[2]} — ${String(e.message).slice(0, 120)}`));
        info = good();
      }
      if (info) {
        out[f.key] = { family: info.family, weight: f.weight };
        said.push(`${info.full} (${f.weight})`);
      } else await fsp.rm(file, { force: true }); // aadhi / ghalat file fontsdir mein na rahe
    } catch (e) {
      log(`captions font ${f.weight}: ${String(e.message).slice(0, 160)}`);
    }
  }
  log(said.length === CAP_FONTS.length ? `render: captions ka font — ${said.join(', ')}` : `render: KHABARDAR — captions ka font${said.length ? ` sirf ${said.join(', ')}` : ' nahi utra'} — baqi purane bold font (${fonts.boldFamily}) mein`);
  return out;
}

/**
 * ﷺ ka font (naya look): Montserrat mein ﷺ nahi hota — captions.js us nishan par ASS ka \fn<Amiri> lagata hai. Amiri
 * (OFL) fontsdir mein (naam mein "bold" nahi: ffmpeg.fonts() wahan ka "bold" uthata hai), do jagah se; naam file se
 * (F.fontInfo). Na mile to {} — captions.js tab bhi \fnAmiri likhta hai (brandfx ka font system mein ho to wohi). Wapas { honor: family }.
 */
const HONOR_FONT = { file: 'honorific-amiri.ttf', urls: ['https://github.com/google/fonts/raw/main/ofl/amiri/Amiri-Regular.ttf', 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/amiri/Amiri-Regular.ttf'] };
async function honorFont(fonts, { get = downloadTo } = {}) {
  if (require('./core').MOCK && get === downloadTo && !F.available()) return {};
  const file = path.join(fonts.dir, HONOR_FONT.file);
  const good = () => (fs.existsSync(file) ? F.fontInfo(file) : null);
  try {
    await fsp.mkdir(fonts.dir, { recursive: true });
    let info = good();
    for (const url of HONOR_FONT.urls) {
      if (info) break;
      await get(url, file).catch((e) => log(`ﷺ ka font: ${url.split('/')[2]} — ${String(e.message).slice(0, 120)}`));
      info = good();
    }
    if (info) {
      log(`render: ﷺ ka font — ${info.full}`);
      return { honor: info.family };
    }
    await fsp.rm(file, { force: true });
  } catch (e) {
    log(`ﷺ ka font: ${String(e.message).slice(0, 160)}`);
  }
  log('render: KHABARDAR — ﷺ ka font (Amiri) nahi utra — captions mein \\fnAmiri phir bhi (system ka font)');
  return {};
}

/** Ambience chahiye? (brand.ambience = settings.video.ambience, steps/render.js) — mood se qisam brandfx tay karta hai */
const ambOf = (brand) => (brand && brand.ambience ? { mood: brand.mood } : null);

/**
 * Body ka ek hissa tayyar (cold open ya baqi video): us ki lines ke shots → awaaz + music → captions, khaas cheezein
 * aur logo. rows: [{ files, tl, audio }]; video: shots pehle se jure hue hon to woh file. Wapas { file, raw, dur }.
 * Khaas cheezon wali ASS se burn na ho to un ke baghair (sirf captions) — video is wajah se kabhi nahi rukti.
 */
async function finishPart(dir, { tag, rows, video, music, brand, fonts, mark, short = false }) {
  const t0 = rows[0].tl.start;
  const tl = rows.map((r) => ({ ...r.tl, start: r.tl.start - t0, end: r.tl.end - t0 }));
  const dur = tl[tl.length - 1].end;
  const raw = video || `${tag}.mp4`;
  if (!video) await concatCopy(dir, rows.flatMap((r) => r.files), raw);
  await voiceTrack(dir, rows.map((r, i) => ({ file: r.audio, D: tl[i].end - tl[i].start, join: Boolean(r.a.seamNext) && rows[i + 1]?.a.id === r.a.seamNext })), `${tag}_voice.m4a`);
  const lifts = tl.filter((l) => l.stamp).map((l) => [l.start, l.end]); // mohar ke waqfe: sirf yahan music oopar aati hai
  await mixAudio(dir, { voice: `${tag}_voice.m4a`, music, dur, out: `${tag}_mix.m4a`, lifts, amb: ambOf(brand), ...(short ? { fadeIn: 0.3, fadeOut: 0.6 } : {}) });
  const caps = brand.captions && brand.captions !== 'none' ? brand.captions : 'none';
  const hasFx = tl.some((l) => l.big || l.pop || l.stamp || l.item || l.tag);
  const ass = async (withFx) => {
    if (caps === 'none' && !withFx) return null;
    const notes = []; // naam ke card wali line par bara number kahan gaya (captions.js popSpot)
    const text = buildAss(tl, { lang: caps, fontBold: fonts.boldFamily, fontUrdu: fonts.urduFamily, fx: withFx, fxFont: fonts.fxFamily, fxAnton: fonts.fxAnton, capLong: fonts.capLong, honor: fonts.honor, notes });
    for (const x of notes) log(`render (${tag}): ${x}`);
    return write(dir, `${tag}_caps.ass`, text);
  };
  const out = `${tag}_full.mp4`;
  const go = async (withFx) => burn(dir, { video: raw, audio: `${tag}_mix.m4a`, ass: await ass(withFx), logo: mark, out, fontsDir: fonts.dir });
  try {
    await go(hasFx);
  } catch (e) {
    if (!hasFx) throw e;
    log(`render: KHABARDAR — ${tag}: bare number / mohar ke saath nahi bana (${String(e.message).slice(0, 240)}) — un ke baghair`);
    await go(false);
  }
  return { file: out, raw, dur };
}

async function renderVideo(dir, lines, brand, onProgress = async () => {}, opts = {}) {
  F.need();
  const size = SIZES.wide;
  const fonts = await F.fonts();
  Object.assign(fonts, await fxFont(fonts));
  const assets = await fetchAssets(dir, lines, (n, t) => onProgress('download', `${n}/${t} lines`));
  // dobara maangne ke baad bhi SILENT_MAX se zyada awaaz nahi utri: yahin ruko (khamosh video "ready" na ho); kam hon to
  // un ke ids render record mein jate hain (steps/render.js: render.silent), dashboard video par dikhata hai
  const silent = voiceHoles(assets).map((a) => a.id);
  // awaaz ke jor: siron ki khamoshi kati hui awaaz (a.afile, a.audio_dur naye) aur har line ke baad ka waqfa (a.gap)
  await tidyVoice(dir, assets).catch((e) => log('render: awaaz ki safai nahi hui —', String(e.message).slice(0, 200)));
  log(pauseNote(setPauses(assets)));
  const logo = await logoPng(dir, brand.logoFile, 512); // intro/outro ke liye poora (brandfx khud gol kaat kar ring lagata hai)
  const mark = await logoMark(dir, brand.logoFile, 512); // kone ka nishan: gol kata hua
  // music sirf jab settings mein khud on ho (naya look: default band, steps/render.js brand.music = video.music === true)
  const music = brand.music === true ? await pickMusic(brand.mood, dir).catch((e) => (log('music', e.message), null)) : null;
  ambLast = null;
  log(`render: awaaz — ${music ? `music ${path.basename(String(music.file || ''))}` : brand.ambience ? 'music nahi, bahut halki ambience' : 'music nahi, ambience nahi (sirf awaaz)'}`);

  // 1) shots (bodyShots: pehle naqsha video ki tarteeb mein, phir ffmpeg do ek saath). rows: har line ke shots + us ka
  //    waqt (timeline body ke shuru se, cold lines samait)
  const { rows, jobs, t } = await bodyShots(dir, assets, size, fonts.bold, onProgress);
  if (opts.proof) await shotProof(dir, jobs); // sirf selftest: do ek saath bane shots akele bane shots jaise hain?
  for (const r of rows) r.tl.gap = quietOf(r.a, r.tl.end - r.tl.start); // line ke aakhir ki asli khamoshi: captions aur bare number awaaz ke saath chalein (captions.js: l.gap)
  for (const r of rows) r.tl.card = cardBox(r.a.srcs, size); // naam ke card ka dabba: bara number us se bahar (captions.js popSpot)
  const shots = rows.flatMap((r) => r.files);
  const timeline = rows.map((r) => r.tl);
  const bodyDur = t;
  await concatCopy(dir, shots, 'body.mp4'); // sab shots ek file mein: thumbnail ke frames isi se (likhai aur logo se pehle)

  // 2) har line ki awaaz: us ki mp3; mohar ke waqfe par mohar ki dhamak; kuch na ho to khamoshi
  await onProgress('audio', 'awaaz aur music');
  const nexts = assets.filter((a) => a.stamp?.next); // naye janwar ka poori screen wala card
  if (nexts.length) {
    const sound = await nextSound(dir, Math.max(...nexts.map(lineDur))).catch((e) => (log('naye janwar ke card ki awaaz nahi bani', e.message.slice(0, 200)), ''));
    for (const a of nexts) a.afile = sound || null;
    log(`render: naye janwar ka poori screen wala card — ${nexts.length} (${nexts.map((a) => `${a.item.n}. ${a.item.name}`).join(' | ')})${sound ? '' : ', bina awaaz'}`);
  }
  const stamped = assets.filter((a) => a.stamp && !a.stamp.quiz && !a.stamp.next);
  if (stamped.length) {
    const sound = await stampSound(dir, Math.max(...stamped.map(lineDur))).catch((e) => (log('mohar ki awaaz nahi bani', e.message.slice(0, 200)), ''));
    for (const a of stamped) a.afile = sound || null;
  }
  const quizzes = assets.filter((a) => a.stamp?.quiz); // quiz ki ulti ginti: har second ek halki tik
  if (quizzes.length) {
    const tick = await quizSound(dir, Math.max(...quizzes.map(lineDur))).catch((e) => (log('quiz ki tik nahi bani', e.message.slice(0, 200)), ''));
    for (const a of quizzes) a.afile = tick || null;
  }
  await itemSounds(dir, assets); // fehrist ke number card ki halki awaaz (elaan wali line ke neeche)
  for (const r of rows) r.audio = r.a.afile || 'silence.mp3';
  if (rows.some((r) => r.audio === 'silence.mp3')) await F.run(['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-t', '2', ...F.ENC_MP3, 'silence.mp3'], dir);

  // 3) awaaz + music + captions + khaas cheezein + logo. Cold open ho to do hisse: "cold" (logo se pehle) aur "main".
  await onProgress('burn', 'captions aur logo');
  const finish = (tag, list, extra = {}) => finishPart(dir, { tag, rows: list, music: music?.file || null, brand, fonts, mark, ...extra });
  const coldRows = rows.filter((r) => r.tl.cold);
  const mainRows = rows.filter((r) => !r.tl.cold);
  let cold = null;
  let main = null;
  if (coldRows.length && mainRows.length) {
    try {
      cold = await finish('cold', coldRows, { short: true });
      main = await finish('main', mainRows);
    } catch (e) {
      log(`render: KHABARDAR — shuru ka sawal (cold open) nahi bana (${String(e.message).slice(0, 240)}) — purani tarteeb: pehle logo`);
      cold = null;
      main = null;
    }
  }
  if (!main) {
    for (const r of rows) r.tl.cold = false;
    main = await finish('main', rows, { video: 'body.mp4' });
  }
  if (mark) {
    const diff = await logoStays(dir, { before: main.raw, after: main.file, dur: main.dur, crop: '186:186:iw-186:0' });
    if (diff !== null) log(diff >= LOGO_SEEN ? `render: kone ka logo video ke aakhir tak laga hai (farq ${diff.toFixed(1)})` : `render: KHABARDAR — kone ka logo video ke aakhir mein nahi mila (farq ${diff.toFixed(1)})`);
  }

  // 4) intro + outro
  await onProgress('brand', 'intro aur outro');
  let intro = null;
  let outro = null;
  if (!brand.introFile) await makeIntro(dir, { logo, mark, name: brand.name, tagline: brand.tagline, out: 'intro.mp4', font: fonts.bold });
  intro = await quickIntro(dir, brand.introFile || 'intro.mp4', 'intro_n.mp4');
  if (brand.outroFile) outro = await normalizeClip(dir, brand.outroFile, 'outro_n.mp4');
  else {
    outro = 'outro.mp4';
    await makeOutro(dir, { logo, mark, name: brand.name, tease: brand.tease, out: outro, font: fonts.bold });
  }
  const logoDur = (await F.probe(intro, dir)).dur || 4;
  // Hacky Tips: Bismillah ka card nahi (Islami hissa hata, 2026-12-20). bismDur 0 — record ki shakal wohi rehti hai
  const bism = null;
  const bismDur = 0;
  // introDur = cold ke baad main tak ka waqt (intro + Bismillah): finalTimes / chapters isi se
  const introDur = logoDur + bismDur;
  // shuru ka sawal → logo → baqi video → outro
  const order = [...(cold ? [cold.file] : []), intro, ...(bism ? [bism] : []), main.file, outro];
  await concatCopy(dir, order, 'final.mp4');
  log(`render: tarteeb — ${order.join(' + ')}`);
  const info = await F.probe('final.mp4', dir);
  const fxLog = `${cold ? `shuru ka sawal ${cold.dur.toFixed(1)}s logo se pehle` : 'shuru ka sawal nahi'}, ${timeline.filter((l) => l.pop).length} bare number, ${timeline.filter((l) => l.stamp && !l.stamp.next).length} mohar, ${timeline.filter((l) => l.ayah).length} ayat ke card (caption nahi), font ${fonts.fxFamily}`;
  log(`render: khaas cheezein — ${fxLog}`);
  return { final: 'final.mp4', body: main.file, timeline, introDur, logoDur, bismDur, coldDur: cold ? cold.dur : 0, bodyDur, duration: info.dur, assets, fonts, logo: mark, music, shots: shots.length, silent };
}

/**
 * Poori video mein line ka waqt (timeline body ke shuru se hai): cold lines logo se pehle hain, baqi us ke baad.
 * Wapas real lines ki list { id, start, end, ... } — mohar ke waqfe (jo script ki line nahi) is mein nahi.
 */
function finalTimes(timeline, introDur) {
  return timeline.filter((l) => !l.stamp).map((l) => ({ ...l, start: l.start + (l.cold ? 0 : introDur), end: l.end + (l.cold ? 0 : introDur) }));
}

/*
 * Short ka end card (2026-12-15). Malik, pehli asli Short ke baad: "short video ka outro yeh wohi old bura wala hai".
 * Ab brand action outro ki zubaan mein khara card ek dafa banata hai (brandfx.shortEnd, naya look: sitara, ring ke saath
 * logo, sunehra naam, line, Subscribe aur bell ka nishan — bell ki awaaz nahi) aur storage mein rakhta hai: channel.short_end_url (lambi video se
 * kati Short, "Poori video channel par") aur channel.short_end_solo_url (akeli Short, "Subscribe zaroor karein").
 * Render use utaar kar (fetchShortEnd), jaanch kar (shortCard), normalizeClip se video ki shakal mein la kar jorta hai.
 * Card na ho, na utre, kharab ho ya jorna na chale: wohi purana saada card — Short is wajah se kabhi nahi rukti.
 * Lambai: Short (lines + card) SHORT_MAX sec se zyada nahi; lines ki hadd = SHORT_MAX − card (saade card ke saath 56).
 */
const SHORT_MAX = 59;
const END_SIMPLE = 3; // purana saada card (sec)

/** Brand action ka card storage se render ke folder mein. Link na ho ya na utre to '' (saada card). name: folder mein naam */
async function fetchShortEnd(dir, url, name = 'brand_short_end.mp4') {
  if (!url) return '';
  try {
    await downloadTo(url, path.join(dir, name));
    return name;
  } catch (e) {
    log(`short end card: storage se nahi utra (${String(e.message).slice(0, 160)}) — Short purane saade card ke saath`);
    return '';
  }
}

/** Utra hua card theek hai? Khara (portrait), video wala, 1.5–5 sec. Wapas { file, dur } ya null (saada card) */
async function shortCard(dir, file) {
  if (!file) return null;
  const info = await F.probe(file, dir);
  if (info.video && info.h > info.w && info.dur >= 1.5 && info.dur <= 5) return { file, dur: info.dur };
  log(`short end card: file theek nahi (${info.w}x${info.h}, ${Number(info.dur || 0).toFixed(2)}s, video ${info.video ? 'hai' : 'nahi'}) — purana saada card`);
  return null;
}

/**
 * Ek Short (9:16, <= 59s). seg: { from, to, hook, title }. assets/timeline renderVideo se.
 * brand.shortEndFile: brand action ka end card (render ke folder mein; fetchShortEnd) — na ho to purana saada card.
 * endLine: saade card ki line (brand wale card mein yahi line pehle se likhi hai: brandfx.SHORT_END_LINES).
 * wapas: { file: 'short_N.mp4', duration, lines, end: 'brand' | 'saada' }
 */
/** Video ki ausat roshni (0–255, har second ek frame) — jaanch ke liye; na nape to null (2026-12-22) */
async function meanY(dir, file) {
  const txt = `yavg_${path.basename(file).replace(/\W/g, '_')}.txt`;
  try {
    await F.run(['-i', file, '-vf', `fps=1,scale=64:-2,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${txt}`, '-f', 'null', '-'], dir);
    const ys = [...fs.readFileSync(path.join(dir, txt), 'utf8').matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
    return ys.length ? Math.round(ys.reduce((a, b) => a + b, 0) / ys.length) : null;
  } catch {
    return null;
  }
}

async function renderShort(dir, { assets, timeline, seg, brand, logo, fonts, index, music, endLine = 'Full video on the channel' }) {
  const size = SIZES.tall;
  const a0 = assets.findIndex((a) => a.id === seg.from);
  const a1 = assets.findIndex((a) => a.id === seg.to);
  if (a0 < 0 || a1 < 0 || a1 < a0) throw new Error(`Short ${index}: lines ${seg.from}-${seg.to} nahi mili`);
  // poori screen ka card sirf lambi video mein: us ka waqfa nahi, aur bole hue elaan ki clip seedhi (na dhundli, na sarki hui)
  let picked = assets.slice(a0, a1 + 1).filter((a) => !a.stamp?.next).map((a) => (a.item?.full ? { ...a, srcs: a.srcs.map(({ side, mystery, ...s }) => s) } : a));
  // lines + end card SHORT_MAX sec se zyada na hon (saade card ke saath lines 56 sec tak, brand wale ~3.4 ke saath ~55.6).
  // Pehli line jo na samaye wahin Short khatam: us ke baad ki chhoti line (ya us line ki mohar ka 3 sec ka waqfa) beech ki
  // line chhor kar na aaye — warna awaaz aur captions ek jumla phalang jate (2026-12-14, render/R1)
  const card = await shortCard(dir, brand.shortEndFile).catch(() => null);
  const room = SHORT_MAX - (card ? card.dur : END_SIMPLE);
  let total = 0;
  let full = false;
  picked = picked.filter((a) => {
    if (full) return false;
    const D = lineDur(a);
    if (total + D > room) {
      full = true;
      return false;
    }
    total += D;
    return true;
  });
  if (!picked.length) throw new Error(`Short ${index}: khaali`);
  picked = shortTail(picked, room - total); // aakhri boli hui line ke baad lamba waqfa (phir end card), Short ki had ke andar
  // shots: pehle naqsha (planShot, Short ki tarteeb mein), phir ffmpeg do ek saath (runShots) — Shorts khud ek ke baad ek
  const jobs = [];
  const shots = [];
  const tl = [];
  let t = 0;
  let k = 0;
  // Quiz ke chalte khane: sawal ki line, ginti ka waqfa aur jawab ki line ke pehle PANEL.reveal sec ek hi silsila hain
  // (clips wahin se chalti hain jahan pichhle shot ne chhori). Teeno par khanon ki clips hon tabhi; warna purana look.
  const panelIds = new Set();
  picked.forEach((a, i) => {
    const q = picked[i + 1];
    const r = picked[i + 2];
    if (a.quizAsk && a.panels && q?.stamp?.quiz && r?.reveal) [a.id, q.id, r.id].forEach((id) => panelIds.add(id));
  });
  let panelSrc = null; // sawal wali line ki clips (ginti aur jawab bhi inhi par)
  let panelT = 0;
  let hookFrom = 0; // upar ka hook title khanon aur jawab ki likhai ke baad (wahi jagah)
  for (const a of picked) {
    const D = lineDur(a);
    const on = panelIds.has(a.id);
    if (on && a.quizAsk) {
      panelSrc = a.panels;
      panelT = 0;
    }
    let parts;
    let revealDur = 0;
    if (on && a.reveal) {
      revealDur = D >= PANEL.reveal + 1.2 ? PANEL.reveal : D;
      parts = [{ src: { kind: 'panels', clips: panelSrc, t0: panelT, reveal: a.reveal.answer }, dur: revealDur }];
      if (D > revealDur) parts.push({ src: a.srcs[0], dur: snap(D - revealDur) });
      hookFrom = t + Math.min(D, revealDur + 2.6);
    } else if (on) {
      parts = [{ src: { kind: 'panels', clips: panelSrc, t0: panelT, intro: Boolean(a.quizAsk) }, dur: D }];
      panelT += D;
    } else parts = splitShots(a.srcs, D);
    // True or False? (captions.js quizGauge): dawa screen par bara likha hai — sawal ki line par caption nahi, aur
    // upar ka hook title paimane aur mohar ke baad
    const tf = (q) => q && q.options?.length === 2 && q.options[0] === 'TRUE' && q.options[1] === 'FALSE';
    const gaugeAsk = !on && tf(a.quizAsk);
    if (!on && tf(a.reveal)) hookFrom = t + Math.min(D, 2.6);
    for (const part of parts) {
      const out = `s${index}_shot_${String(k).padStart(3, '0')}.mp4`;
      jobs.push(Object.assign(await planShot({ dir, src: part.src, dur: part.dur, out, size, zoomIn: k % 2 === 1, index: `s${index}_${k}`, fadeIn: k === 0 && part.src.kind !== 'panels', font: fonts.bold }), { line: tl.length }));
      shots.push(out);
      k++;
    }
    // bare number aur mohar Short mein bhi; shuru ka bara sawal (big) nahi — Short ke upar apna hook title hota hai
    tl.push({ id: a.id, start: t, end: t + D, text_roman: a.text_roman, text_ur: a.text_ur, ...ayahText(a), pop: a.pop, stamp: a.stamp, item: a.item, reveal: a.reveal, quizAsk: a.quizAsk, ...(a.versus ? { versus: a.versus } : {}), ...(a.versusHold ? { versusHold: true } : {}), ...(on ? { panels: { n: panelSrc.length }, ...(a.quizAsk ? { nocap: true } : {}), ...(a.reveal ? { revealDur, capFrom: t + revealDur } : {}) } : gaugeAsk ? { nocap: true } : {}) });
    t += D;
  }
  await runShots(jobs, `Short ${index} ke shots`);
  // khanon ka koi shot na bana (ffmpeg): us ki jagah saada clip lag chuki — likhai bhi purane quiz look par
  if (jobs.some((j) => j.way === 'panels' && j.failed)) {
    log(`short ${index}: KHABARDAR — quiz ke khane nahi bane, quiz rangeen dabbon wale look mein`);
    for (const x of tl) {
      delete x.panels;
      delete x.nocap;
      delete x.revealDur;
      delete x.capFrom;
    }
    hookFrom = 0;
  } else if (panelIds.size) log(`short ${index}: quiz ke chalte khane — ${panelSrc.length} clips (${panelSrc.map((c) => c.name).filter(Boolean).join(', ') || 'options'})`);
  tl.forEach((x, i) => ayahShown(jobs.filter((j) => j.line === i)) && (x.ayah = true)); // ayat ke card wali line par caption nahi
  tl.forEach((x, i) => (x.gap = quietOf(picked[i], x.end - x.start))); // har line ke aakhir ki asli khamoshi (captions.js: l.gap)
  tl.forEach((x, i) => (x.card = cardBox(picked[i].srcs, size))); // naam ke card ka dabba (captions.js popSpot)
  await concatCopy(dir, shots, `s${index}_body.mp4`);
  const ys = [];
  for (const f of shots) ys.push(await meanY(dir, f));
  log(`short ${index}: shots ki roshni (0–255) ${ys.map((y) => (y == null ? '?' : y)).join(', ')}`);
  // akeli Short ka quiz waqfa (lambi video ka render yeh pehle hi bhar chuka hota hai): tik ki awaaz; na bane to khamoshi
  const quizRows = picked.filter((a) => a.stamp?.quiz && !a.afile);
  if (quizRows.length) {
    const tick = await quizSound(dir, Math.max(...quizRows.map(lineDur)), `s${index}_quiz.m4a`).catch((e) => (log('quiz ki tik nahi bani', e.message.slice(0, 200)), ''));
    for (const a of quizRows) a.afile = tick || null;
  }
  if (picked.some((a) => !a.afile) && !fs.existsSync(path.join(dir, 'silence.mp3'))) await F.run(['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100', '-t', '2', ...F.ENC_MP3, 'silence.mp3'], dir);
  const voiceItems = picked.map((a, i) => ({ file: a.afile || 'silence.mp3', D: tl[i].end - tl[i].start, join: Boolean(a.seamNext) && picked[i + 1]?.id === a.seamNext }));
  await voiceTrack(dir, voiceItems, `s${index}_voice.m4a`);
  await mixAudio(dir, { voice: `s${index}_voice.m4a`, music, dur: t, out: `s${index}_mix.m4a`, musicVol: 0.12, lifts: tl.filter((l) => l.stamp).map((l) => [l.start, l.end]), amb: ambOf(brand) });

  // hook title upar (captions.js hookEvents, 2026-12-18: pehle drawtext ki kaali patti) + captions + logo
  const ass = `s${index}_caps.ass`;
  const notes = []; // naam ke card wali line par bara number kahan gaya (captions.js popSpot)
  await write(dir, ass, buildAss(tl, { shorts: true, lang: brand.captions === 'urdu' ? 'urdu' : 'roman', fontBold: fonts.boldFamily, fontUrdu: fonts.urduFamily, fxFont: fonts.fxFamily, fxAnton: fonts.fxAnton, capShort: fonts.capShort, honor: fonts.honor, hook: seg.hook || seg.title || '', hookFrom, notes }));
  for (const x of notes) log(`render (Short ${index}): ${x}`);
  const chain = [`[0:v]subtitles=${ass}:fontsdir=${fonts.dir}[v1]`];
  const args = ['-i', `s${index}_body.mp4`, '-i', `s${index}_mix.m4a`];
  let v = 'v1';
  if (logo) {
    chain.push(await logoLayer(dir, logo, 120, 0.9), `[${v}][lg]overlay=36:36:format=auto[v2]`);
    v = 'v2';
  }
  args.push('-filter_complex', chain.join(';'), '-map', `[${v}]`, '-map', '1:a', '-shortest', ...F.ENC_V(23), ...F.ENC_A, '-movflags', '+faststart', `s${index}_full.mp4`);
  await F.run(args, dir).catch((e) => {
    throw new Error(`captions/hook: ${e.message}`);
  });
  log(`short ${index}: roshni — shots ${await meanY(dir, `s${index}_body.mp4`)}, captions ke baad ${await meanY(dir, `s${index}_full.mp4`)}`);
  if (logo) {
    const diff = await logoStays(dir, { before: `s${index}_body.mp4`, after: `s${index}_full.mp4`, dur: t, crop: '156:156:0:0', tag: `_s${index}` });
    if (diff !== null && diff < LOGO_SEEN) log(`short ${index}: KHABARDAR — logo aakhir mein nahi mila (farq ${diff.toFixed(1)})`);
  }

  const lines = picked.map((a) => a.id);
  const out = `short_${index}.mp4`;
  // end card: brand action wala (normalizeClip: 1080x1920, 30 fps, AAC 44.1k stereo — tab "concat copy" theek jorta hai)
  if (card) {
    try {
      const end = await normalizeClip(dir, card.file, `s${index}_endn.mp4`, size);
      await concatCopy(dir, [`s${index}_full.mp4`, end], out);
      const got = await F.probe(out, dir);
      const want = t + card.dur;
      if (!got.video || !got.audio || got.w !== size.w || got.h !== size.h || Math.abs(got.dur - want) > 0.6) throw new Error(`jori hui file ${got.w}x${got.h}, ${Number(got.dur || 0).toFixed(2)}s (chahiye ${want.toFixed(2)}s)`);
      log(`short ${index}: end card brand wala (${card.dur.toFixed(1)}s) — Short ${got.dur.toFixed(1)}s`);
      return { file: out, duration: want, lines, end: 'brand' };
    } catch (e) {
      log(`short ${index}: KHABARDAR — brand wala end card nahi juda (${String(e.message).slice(0, 240)}) — purana saada card`);
    }
  } else log(`short ${index}: end card saada${brand.shortEndFile ? '' : ' (brand wala card setting mein nahi — Settings → Rebuild intro & outro)'}`);

  // purana saada end card, 3 sec
  const endArgs = ['-f', 'lavfi', '-i', `gradients=s=1080x1920:c0=0x000000:c1=0x0B0B0C:nb_colors=2:speed=0.03:duration=3:rate=${F.FPS}`, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'];
  const ec = [];
  let ev = '0:v';
  if (logo) {
    endArgs.push('-i', logo);
    ec.push('[2:v]scale=340:-1,format=rgba[lg]', `[${ev}][lg]overlay=(W-w)/2:H*0.30[e1]`);
    ev = 'e1';
  }
  ec.push(`[${ev}]${drawText(dir, `s${index}_end1.txt`, endLine, { font: fonts.bold, size: 66, y: 'h*0.56' })},${drawText(dir, `s${index}_end2.txt`, brand.name, { font: fonts.bold, size: 48, y: 'h*0.64', color: GOLD_TEXT })},fade=t=in:st=0:d=0.3,format=yuv420p[e]`);
  endArgs.push('-filter_complex', ec.join(';'), '-map', '[e]', '-map', '1:a', '-t', String(END_SIMPLE), ...F.ENC_V(23), ...F.ENC_A, `s${index}_end.mp4`);
  await F.run(endArgs, dir);
  await concatCopy(dir, [`s${index}_full.mp4`, `s${index}_end.mp4`], out);
  return { file: out, duration: t + END_SIMPLE, lines, end: 'saada' };
}

/** Video ke ek waqt ki tasveer (thumbnail ke liye) */
async function frameAt(dir, video, sec, out) {
  await F.run(['-ss', fx(Math.max(0, sec)), '-i', video, '-frames:v', '1', '-q:v', '2', out], dir);
  return out;
}

module.exports = { renderVideo, renderShort, makeIntro, makeOutro, logoPng, logoMark, frameAt, pickMusic, normalizeClip, quickIntro, splitShots, finalTimes, lineDur, SIZES, GAP, snap, wrap, fetchAssets, fxFont, clipSlow, shotSrc };
// awaaz ke jor (2026-12-14): apni alag line, taake doosri tabdeeliyon se na takraye
Object.assign(module.exports, { setPauses, gapOf, tidyVoice, tidyFilter, tidyOk, bedPlan, PAUSE, TIDY, BED, quietOf, pauseNote, shortTail, mixAudio });
// lafz ke beech kati take ka jor (2026-12-17)
Object.assign(module.exports, { SEAM, edgeQuiet, findSeams, voiceTrack, shotSrc });
// khari tasveer (2026-12-15): apni alag line, taake doosri tabdeeliyon se na takraye
Object.assign(module.exports, { pillarPlan, pillarGraph, cardBox, nameCaption, makeShot, PILLAR });
// naya look (2026-12-18): ayat / hadees / naam ke card, garm rang, ambience, Bismillah
Object.assign(module.exports, { LOOK_KINDS, LOOK_PUSH, lookSpec, lookCard, lookArgs, lookSrc, ayahShown, GRADIENT, WARM, GOLD_TEXT, ambienceMix, ambOf, honorFont, HONOR_FONT, makeBismillah, simpleBismillah, simpleIntro, simpleOutro, BISM_DUR });
// purani / chhoti film beech mein (2026-12-15)
Object.assign(module.exports, { clipPlan, clipGraph, CLIP });
// shots do ek saath (2026-12-18): naqsha (planShot) aur ffmpeg (runShot / runShots) alag
Object.assign(module.exports, { planShot, runShot, runShots, bodyShots, shotJobs, shotProof });
// awaaz ki file na utre (2026-12-14, render/R2): dobara maango, phir bhi zyada khamosh lines hon to render ruk jaye
Object.assign(module.exports, { refetchVoice, voiceHoles, VOICE_RETRY, SILENT_MAX });
// Short ka end card (2026-12-15)
Object.assign(module.exports, { fetchShortEnd, shortCard, SHORT_MAX, END_SIMPLE });
// captions ka font (2026-12-18)
Object.assign(module.exports, { capFonts, CAP_FONTS });

// quiz ke chalte khane (2026-12-22): tests ke liye
Object.assign(module.exports, { panelArgs, PANEL });

// naye janwar ka card (2026-12-25): tests ke liye
Object.assign(module.exports, { cardClips, shotArgs });
