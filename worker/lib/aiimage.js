'use strict';
/**
 * aiimage.js — Cloudflare Workers AI (FLUX.2 klein) se video ke manzar (package B "AI pictures", 2026-12-18).
 *
 * MUFT, card nahi chahiye. Rozana 10,000 "neurons" muft (00:00 UTC = subah 5 baje PKT par dobara). Secrets:
 * CF_ACCOUNT_ID + CF_AI_TOKEN (dono chahiye; robot inhein Keys page / db se leta hai — kabhi print nahi hotin).
 * Docs: developers.cloudflare.com/workers-ai/models/flux-2-klein-4b · …/platform/pricing · …/platform/errors
 *
 * drawScene: ek manzar, 1024x576, sirf sasta model (klein-4b ≈ 59 neurons, upar ki had ≈ 104). Ek video ≈ 40–70
 * tasveerein ≈ 2,400–4,100 neurons.
 * Roz ka hisaab (ledger): db "cf-neurons:<UTC din>" = us din bani har tasveer ke andaze ka jor (video ke manzar aur
 * "Test connections" dono). Had CF_DAY_NEURONS (default 9,500 — 10,000 se thora neeche, kyunke andaza hai). Agli tasveer
 * had se guzre to woh nahi banti: capError (UserError 429, wait: 'neurons', until: agla 00:00 UTC) — bani hui
 * tasveerein mehfooz rehti hain aur agle din wahin se kaam chalta hai.
 *
 * Thumbnails (lead, 2026-12-18): video ki apni manzar wali tasveerein (visuals ke shots, ai: true) dobara istemal hoti
 * hain — thumbnail ke liye AI ka alag sawal nahi. Is liye canDraw / drawImage band hain (purane steps/seo.js ke liye
 * naam wahi rehte hain; woh canDraw dekh kar hi AI bulata hai).
 */
const { ENV, MOCK, UserError, log, sleep } = require('./core');
const { db } = require('./db');

const csv = (s, def) => String(s || def).split(',').map((x) => x.trim()).filter(Boolean);
// Sirf steps/check.js ("Test connections" ki purani paid Google key wali qatar) ke liye: tasveer Gemini se ab nahi banti
const MODELS = csv(ENV.GEMINI_IMAGE_MODELS, 'gemini-3.1-flash-image,gemini-2.5-flash-image');
const CF_MODELS = csv(ENV.CF_IMAGE_MODELS, '@cf/black-forest-labs/flux-2-klein-4b,@cf/black-forest-labs/flux-2-klein-9b');
const CF_TEST_MODEL = '@cf/black-forest-labs/flux-2-klein-4b'; // sab se sasta: "Test connections" ki chhoti tasveer
const CF_REF_MAX = 504; // saath jane wali tasveer: "input images must be smaller than 512x512"
const BUSY_WAIT_MS = MOCK ? 0 : 8000; // "capacity temporarily exceeded, please try again"
const WIDE = { width: 1280, height: 720 };
const SCENE = { width: 1024, height: 576 }; // video ka manzar (render 1280x720 par bara karta hai)
const SCENE_TOP = 120; // ek manzar ki upar ki had (poore tukre): is se mehnga model manzar ke liye nahi (9b ≈ 1,550)
const CF_MIN = 256; // FLUX.2 klein: 256–1920, 16 ke hisaab se (changelog 2026-01-15)
const CF_MAX = 1920;
/**
 * Neurons ka andaza, tasveer ke raqbe ke hisaab se (pricing page, 2026-12): klein-4b — banne wali tasveer 26.05 fi
 * 512x512 tukra, saath jane wali tasveer 5.37; 9b ke number CLAUDE.md ke. whole: har adhoora tukra poora (upar ki had).
 */
const CF_RATE = { 'flux-2-klein-4b': { out: 26.05, ref: 5.37 }, 'flux-2-klein-9b': { out: 387, ref: 180 } };
const RUN_MAX = Number(ENV.CF_RUN_NEURONS) || 1200; // purane seo.js ke hisaab ke liye (thumbnail AI ab band hai)
function neurons(model, width, height, withRef = false, whole = false) {
  const rate = CF_RATE[String(model || '').split('/').pop()] || CF_RATE['flux-2-klein-9b']; // anjaan model: mehnga samjho
  const tiles = whole ? Math.ceil(width / 512) * Math.ceil(height / 512) : (width * height) / (512 * 512);
  return Math.round(rate.out * tiles + (withRef ? rate.ref : 0));
}

const cfReady = () => Boolean(String(ENV.CF_ACCOUNT_ID || '').trim() && String(ENV.CF_AI_TOKEN || '').trim());
const off = { cf: '' }; // is run mein Cloudflare band hone ki wajah (quota / key): dobara nahi poochte
const dead = new Set(); // models jo is account par hain hi nahi
const spent = { n: 0, top: 0, pics: 0, wideOnly: false, full: false }; // purane seo.js ka hisaab (yahan kuch nahi badalta)
const newRun = () => Object.assign(spent, { n: 0, top: 0, pics: 0, wideOnly: false, full: false });
// Thumbnails ab video ki apni tasveerein lete hain: AI ka alag sawal nahi (upar dekhein)
const canDraw = () => false;
const canDrawFree = () => false;
const whyOff = () => off.cf;
async function drawImage() {
  return null;
}

/* ------------------------------------------------------------------ Cloudflare ka sawal */

/** Jawab mein se tasveer (Buffer) — na ho to null */
function cfImage(json) {
  const b = json?.result?.image || json?.image;
  return typeof b === 'string' && b.length > 100 ? Buffer.from(b, 'base64') : null;
}

/**
 * Nakaam jawab ki qisam (codes: developers.cloudflare.com/workers-ai/platform/errors, 2026-12-08):
 *   quota — aaj ka muft hissa khatam (3036)                    → aaj Cloudflare band
 *   model — yeh model is account ko nahi milta (5007, 3042, 5035, 5018, 3041, 5016, 5028, 404) → agla model
 *   auth  — token / account id ghalat (401, 403, 10000, 7003, 3023) → is run mein band
 *   busy  — masroof / der (3040, 3007, 3008, 408, 5xx)        → thori der baad dobara
 *   input — bheji hui cheez manzoor nahi (400, 413)
 */
function cfWhy(r) {
  const m = String(r.msg || '');
  if (/\b3036\b|daily free allocation/i.test(m)) return { kind: 'quota', text: 'Cloudflare ka aaj ka muft hissa khatam (10,000 neurons). Subah 5 baje (PKT) dobara shuru hota hai.' };
  if (r.status === 404 || r.status === 410 || /\b(5007|3042|5035|5018|3041|5016|5028)\b|no such model|model name is invalid|workers paid plan/i.test(m)) return { kind: 'model', text: `yeh model nahi mila / is account ko nahi milta (${r.status} ${m.slice(0, 160)})` };
  if (r.status === 401 || r.status === 403 || /\b(10000|7003|3023)\b|authentication|could not route|unauthorized/i.test(m)) return { kind: 'auth', text: `Cloudflare ki key nahi chali — CF_ACCOUNT_ID aur CF_AI_TOKEN (Workers AI ki ijazat) check karein (${r.status} ${m.slice(0, 120)}).` };
  if (!r.status || r.status === 408 || r.status === 429 || r.status >= 500 || /\b(3040|3007|3008)\b|capacity/i.test(m)) return { kind: 'busy', text: `Cloudflare masroof hai (${r.status} ${m.slice(0, 120)})` };
  if (r.status === 400 || r.status === 413) return { kind: 'input', text: `${r.status} ${m}` };
  return { kind: 'other', text: `${r.status} ${m}` };
}

/** ref { mime, data (base64) } → { mime, buf } itni chhoti ke Cloudflare le le (tools/probe-image.js) */
async function smallRef(ref) {
  const buf = Buffer.from(ref.data, 'base64');
  try {
    return { mime: 'image/jpeg', buf: await require('sharp')(buf).rotate().resize(CF_REF_MAX, CF_REF_MAX, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer() };
  } catch {
    return { mime: ref.mime || 'image/jpeg', buf };
  }
}

/** Ek sawal. ref: { mime, buf } ya null. wapas: { status, img (Buffer | null), msg } */
async function cfAsk(model, { prompt, ref = null, width = 1280, height = 720 }) {
  const form = new FormData(); // FLUX.2 sirf multipart leta hai, chahe sirf prompt ho
  form.append('prompt', prompt);
  form.append('width', String(width));
  form.append('height', String(height));
  if (ref) form.append('input_image_0', new Blob([ref.buf], { type: ref.mime }), 'ref.jpg');
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(String(ENV.CF_ACCOUNT_ID).trim())}/ai/run/${model}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${String(ENV.CF_AI_TOKEN).trim()}` },
    body: form,
    signal: AbortSignal.timeout(150e3),
  });
  const raw = Buffer.from(await res.arrayBuffer());
  if (res.ok && /^image\//i.test(String(res.headers.get('content-type') || ''))) return { status: res.status, img: raw, msg: '' };
  const text = raw.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* json nahi */
  }
  const errs = (json?.errors || []).map((e) => `${e.code || ''} ${e.message || ''}`.trim()).filter(Boolean).join('; ');
  return { status: res.status, img: res.ok ? cfImage(json) : null, msg: String(errs || (res.ok ? 'jawab mein tasveer nahi' : text)).replace(/\s+/g, ' ').slice(0, 400) };
}

const fit16 = (n) => Math.min(CF_MAX, Math.max(CF_MIN, Math.round((Number(n) || 0) / 16) * 16));

/* ------------------------------------------------------------------ roz ka hisaab (ledger) */

const dayKey = (t = Date.now()) => `cf-neurons:${new Date(t).toISOString().slice(0, 10)}`;
/** Agla 00:00 UTC (ISO) — jab muft hissa dobara milta hai (5 baje PKT) */
function nextReset(t = Date.now()) {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}
const dayCap = () => Math.max(0, Number(ENV.CF_DAY_NEURONS) || 9500);
const day = { key: '', n: 0, held: 0, full: '', line: Promise.resolve() };
/** Hisaab ek waqt mein ek (2–3 tasveerein saath banti hain) */
function inLine(fn) {
  const p = day.line.then(fn);
  day.line = p.catch(() => {});
  return p;
}
async function readDay() {
  const k = dayKey();
  if (day.key !== k) Object.assign(day, { key: k, n: 0, held: 0, full: '' });
  const x = await db.get(k).catch(() => null);
  day.n = Math.max(day.n, Number(x?.n) || 0); // doosre run (usi din) ka kharch bhi
  return day.n;
}
/** Sirf tools/check-scenes.js: din ka hisaab yaad-dasht se bhula do (db ki chabi check khud wapas rakhta hai) */
const dayReset = () => Object.assign(day, { key: '', n: 0, held: 0, full: '' });
/** Aaj ab tak: { used, cap, left, until } */
async function dayInfo() {
  const used = await inLine(readDay);
  return { used, cap: dayCap(), left: Math.max(0, dayCap() - used - day.held), until: nextReset() };
}
/** Agli tasveer ki jagah rakho (had ke andar ho to true) */
function reserve(cost) {
  return inLine(async () => {
    const used = await readDay();
    if (day.full === day.key || used + day.held + cost > dayCap()) return false;
    day.held += cost;
    return true;
  });
}
/** Sawal poora: rakhi hui jagah chhoro; tasveer bani ho to din ke hisaab mein likho */
function settle(cost, made, held = true) {
  return inLine(async () => {
    if (held) day.held = Math.max(0, day.held - cost);
    if (!made) return;
    const k = dayKey();
    const x = (await db.get(k).catch(() => null)) || {};
    const next = { n: Math.max(Number(x.n) || 0, day.key === k ? day.n : 0) + cost, pics: (Number(x.pics) || 0) + 1 };
    if (day.key !== k) Object.assign(day, { key: k, held: 0, full: '' });
    day.n = next.n;
    await db.set(k, next, 4 * 86400).catch((e) => log(`ai tasveer: neurons ka hisaab db mein nahi likha gaya — ${e.message}`));
  });
}
/** "Aaj ka muft hissa khatam" — bulane wala bani hui tasveerein rakh kar qadam rokta hai, agle din wahin se */
function capError(why = '') {
  const e = new UserError(`${why || `Cloudflare ka aaj ka muft hissa khatam (had ${dayCap().toLocaleString('en-US')} neurons).`} Jo tasveerein ban chuki hain woh mehfooz hain — baqi tasveerein kal subah 5 baje (PKT) ke baad, video wahin se aage chalegi.`, 429);
  return Object.assign(e, { wait: 'neurons', until: nextReset(), cap: true });
}

/* ------------------------------------------------------------------ video ka manzar */

const sceneModels = (w, h) => CF_MODELS.filter((m) => !dead.has(m) && neurons(m, w, h, false, true) <= SCENE_TOP);
/** Manzar ka model (cache ki chabi ke liye): sab se pehla sasta model */
const sceneModel = () => (sceneModels(SCENE.width, SCENE.height)[0] || CF_TEST_MODEL).split('/').pop();

/**
 * Ek manzar. prompt: scenes.js ka mehfooz prompt (andaaz samet). Wapas: { buf, model, neurons, width, height } ya
 * null (yeh tasveer nahi bani — masroof / input; bulane wala doosra raasta leta hai).
 * Phenkta hai: capError (aaj ka hissa khatam), UserError 428 (keys nahi), 401 (key ghalat), 503 (sasta model nahi).
 */
async function drawScene({ prompt, width = SCENE.width, height = SCENE.height }) {
  if (!cfReady()) throw new UserError('Cloudflare ki keys (CF_ACCOUNT_ID + CF_AI_TOKEN) nahi lagin — AI tasveerein nahi ban saktin. Dashboard → Keys mein lagayein.', 428);
  const w = fit16(width);
  const h = fit16(height);
  for (const model of sceneModels(w, h)) {
    if (off.cf) throw day.full === day.key ? capError(off.cf) : new UserError(off.cf, 401);
    const name = model.split('/').pop();
    const cost = neurons(model, w, h);
    if (!(await reserve(cost))) throw capError();
    let r = { status: 0, img: null, msg: '' };
    try {
      for (let t = 0; t < 3; t++) {
        try {
          r = await cfAsk(model, { prompt, width: w, height: h });
        } catch (e) {
          r = { status: 0, img: null, msg: e.message }; // network / waqt khatam: masroof jaisa
        }
        if (r.img || cfWhy(r).kind !== 'busy') break;
        if (t < 2) await sleep(BUSY_WAIT_MS * (t + 1));
      }
    } finally {
      await settle(cost, Boolean(r.img));
    }
    if (r.img) return { buf: r.img, model: name, neurons: cost, width: w, height: h };
    const why = cfWhy(r);
    if (why.kind === 'quota') {
      off.cf = why.text;
      day.full = dayKey();
      throw capError(why.text);
    }
    if (why.kind === 'auth') {
      off.cf = why.text;
      throw new UserError(why.text, 401);
    }
    log(`ai tasveer: ${name} → ${why.text}`);
    if (why.kind === 'model') {
      dead.add(model);
      continue;
    }
    return null;
  }
  throw new UserError(`Cloudflare ka sasta tasveer model (${CF_MODELS.map((m) => m.split('/').pop()).join(', ')} mein se ${SCENE_TOP} neurons tak ka) is account par nahi chala — mehnga model din ka muft hissa kha jata hai, is liye tasveerein nahi banin.`, 503);
}

/** "Test connections": sab se saste model se ek chhoti tasveer (≈7 neurons — din ke hisaab mein bhi). Nakaami par Error. */
async function cfTest() {
  const r = await cfAsk(CF_TEST_MODEL, { prompt: 'A red apple on a wooden table, photo.', width: 256, height: 256 });
  if (!r.img) throw new Error(cfWhy(r).text);
  await settle(neurons(CF_TEST_MODEL, 256, 256), true, false);
  return { model: CF_TEST_MODEL.split('/').pop(), kb: Math.round(r.img.length / 1024) };
}

/* ------------------------------------------------------------------ tools/probe-image.js ke liye */

const LOOK = require('./scenes').LOOK; // the channel's one look: a bright clean modern home, realistic photo
/** Probe ka prompt (FLUX "yeh na banao" nahi samajhta: sirf woh likha hai jo chahiye) */
function fluxPrompt({ scene, subject = '', hasRef = false }) {
  const s = String(scene || '').trim().replace(/[.\s]*$/, '.');
  return hasRef ? `Turn this photo of ${subject || 'the place'} into a calm cinematic scene: ${s} Keep the same ${subject || 'building'} from the photo, clearly recognisable. ${LOOK}` : `${s} ${LOOK}`;
}

/**
 * Manzar kis asli cheez ka hai: subjects ([{ name }]) mein se woh jis ke naam ke sab lafz manzar mein hon (purana seo.js).
 * Kai milein to sab se lamba naam. Koi na mile to ''.
 */
function sceneSubject(scene, subjects = []) {
  const s = ` ${String(scene || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const words = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 2);
  return subjects.map((x) => ({ name: x.name, w: words(x.name) })).filter((x) => x.w.length && x.w.every((w) => s.includes(` ${w} `))).sort((a, b) => b.w.length - a.w.length)[0]?.name || '';
}

/*
 * A spare thumbnail scene sentence (Hacky Tips, 2026-12-21): a tidy home scene, nothing else — no face, no writing, no
 * scare. The live thumbnails take their picture from the video itself (lib/thumb.js sceneCandidates: the clips' own
 * posters); these sentences are only for tools/probe-image.js and old callers. Every sentence passes
 * scenes.sanitize (strict: no people words) first.
 */
const LIGHT = { sad: 'in soft grey window light', calm: 'in soft early morning light', warm: 'in warm evening light', hopeful: 'in bright morning sunlight', serious: 'in clean even daylight', dramatic: 'with strong side light from a window' };
const RECIPES = [
  (light) => `A tidy kitchen counter with a few everyday things neatly laid out ${light}`,
  (light) => `A neat shelf of folded towels and storage baskets in a clean laundry corner ${light}`,
  (light) => `A clean wooden desk with a small plant and neatly arranged tools ${light}`,
];
const lightOf = (mood) => LIGHT[String(mood || '').toLowerCase()] || LIGHT.hopeful;
function safeScene(scene, i) {
  const s = require('./scenes').sanitize(scene, { strict: true });
  return s || RECIPES[Math.abs(Number(i) || 0) % RECIPES.length](LIGHT.hopeful);
}
/** The thing's name only when it is still whole after the clean-up (a person / unsafe word in it = the plain scene) */
function placeOf(subject) {
  const raw = String(subject || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const s = require('./scenes').sanitize(raw, { strict: true }).replace(/\.$/, '');
  return s && s.toLowerCase().includes(raw.toLowerCase().replace(/\.$/, '')) ? raw : '';
}
/** The big thumbnail scene: { subject (the thing), mood, i } → sentence (the title never goes into a prompt) */
function defaultScene({ subject = '', mood = '', i = 0 } = {}) {
  const light = lightOf(mood);
  const k = Math.abs(Number(i) || 0) % RECIPES.length;
  const place = placeOf(subject);
  return safeScene(place ? `${place} in a tidy home ${light}` : RECIPES[k](light), k);
}
/** A list thumbnail's small panel: the same thing, each panel in a different light */
function panelScene({ subject = '', mood = '', i = 0 } = {}) {
  const lights = [lightOf(mood), LIGHT.warm, LIGHT.calm, LIGHT.serious];
  const light = lights[Math.abs(Number(i) || 0) % lights.length];
  const place = placeOf(subject);
  return safeScene(place ? `${place} in a tidy home ${light}` : RECIPES[Math.abs(Number(i) || 0) % RECIPES.length](light), i);
}

module.exports = {
  defaultScene, panelScene,
  drawScene, sceneModel, dayInfo, dayReset, dayKey, dayCap, nextReset, capError, SCENE,
  drawImage, canDraw, canDrawFree, whyOff, newRun, spent, RUN_MAX, WIDE, sceneSubject,
  MODELS, CF_MODELS, cfReady, cfAsk, cfTest, cfImage, cfWhy, smallRef, fluxPrompt, off, neurons,
};
