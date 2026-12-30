'use strict';
/**
 * clips.js — the moving clips. Hacky Tips (owner, 2026-12-20): "video mein saare clips honge, images nahi" — every shot
 * of a video is a clip from here; a still picture is never a shot (steps/visuals.js).
 *
 *   stock   — real clips, free licence: Pexels and Pixabay (keys: Settings → Keys). Search only. Every clip then goes
 *             past the AI's eye (steps/visuals.js): 4 frames of the clip in one picture (frameSheet) — no watermark,
 *             nothing unsafe, and it must show what the line says (lib/scenes.js visionPrompt). Never another
 *             creator's video: only these two free-licence libraries.
 *   queries — one Gemini question for the whole video: 3 search terms per line (the exact action, the same thing said
 *             more simply, the room / activity) and what the footage must show (gist).
 *   fal     — AI clip (paid, fal.ai): a 5–6 second clip from an AI picture that passed the eye (Kling 2.5 Turbo Pro or Hailuo-02).
 *             Sirf jab FAL_KEY lagi ho aur Settings → Video → AI clips mein mahana hadd ($) 0 se zyada ho. Har clip ka
 *             kharch bhejne se PEHLE db "aiclips:<YYYY-MM>" mein likha jata hai; hadd se aage ek bhi nahi.
 *   yaad    — "clipused:<id>": yeh stock clip kis video mein lagi. Agli video pehle NAYI clip leti hai; lagi hui clip ki
 *             baari tab jab nayi na bache (malik 2026-12-23: usi janwar par doosri Short / lambi video ban sake).
 * Koi key ya url kabhi log / ghalti ke matn mein nahi jata.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { ENV, MOCK, fetchRetry, errText, hash, sleep, log, pkParts, withTmp } = require('./core');
const { db } = require('./db');

const MAX_SIDE = 1920; // render 1920x1080 / 1080x1920: is se bari file ki zaroorat nahi
const MIN_SIDE = 960;
const MIN_SEC = 4; // is se chhoti clip nahi (shot mein baar baar ghoomti)
const USE_SEC = 14; // line zyada se zyada itni der clip dikhati hai: aankh isi hisse ke frame dekhti hai
const PER_QUERY = 8;
const USED_DAYS = 365;

/* ------------------------------------------------------------------ talash (Pexels / Pixabay) */

const stockOn = () => Boolean(String(ENV.PEXELS_API_KEY || '').trim() || String(ENV.PIXABAY_API_KEY || '').trim());
const longSide = (f) => Math.max(Number(f?.width) || 0, Number(f?.height) || 0);
const fits = (f) => longSide(f) >= MIN_SIDE && longSide(f) <= MAX_SIDE;
const tallOf = (f) => (Number(f?.h ?? f?.height) || 0) > (Number(f?.w ?? f?.width) || 0); // clip = { w, h } (pehle sirf height / width dekhta tha: khari clips lambi video mein aa jati thin)

/** Ghalti ka matn bina url / key ke */
async function ask(url, headers, what) {
  let res;
  try {
    res = await fetchRetry(url, { headers: { accept: 'application/json', ...headers }, timeout: 20e3 }, what, 2);
  } catch (e) {
    throw new Error(`${what}: ${String(e.message || e).replace(/key=[^&\s]+/g, 'key=…').slice(0, 160)}`);
  }
  if (!res.ok) {
    const e = new Error(`${what} ${res.status}: ${(await errText(res)).replace(/key=[^&\s]+/g, 'key=…').slice(0, 140)}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

async function pexels(q, { tall = false } = {}) {
  const key = String(ENV.PEXELS_API_KEY || '').trim();
  if (!key) return [];
  const j = await ask(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=${PER_QUERY}&orientation=${tall ? 'portrait' : 'landscape'}&size=medium`, { authorization: key }, 'Pexels');
  return (j.videos || []).map((v) => {
    const files = (v.video_files || []).filter((f) => /mp4/i.test(f.file_type || f.link || '') && f.link);
    const best = files.filter(fits).sort((a, b) => longSide(b) - longSide(a))[0];
    // aankh ke liye chhoti file (jaldi utarti hai): sab se chhoti jo 360 se bari ho
    const peek = files.filter((f) => longSide(f) >= 480).sort((a, b) => longSide(a) - longSide(b))[0] || best;
    return best && { provider: 'Pexels', id: `pexels:${v.id}`, url: best.link, peek: peek?.link || best.link, w: best.width, h: best.height, dur: Number(v.duration) || 0, thumb: v.image || '', credit: v.user?.name || '', page: v.url || '' };
  }).filter(Boolean);
}

// Pixabay: 100 sawal / 60 second — har sawal ke beech waqfa
let pixabayNext = 0;
async function pixabayTurn() {
  const wait = pixabayNext - Date.now();
  pixabayNext = Math.max(Date.now(), pixabayNext) + 700;
  if (wait > 0) await sleep(wait);
}
async function pixabay(q, { page = 1, per = PER_QUERY, id = '' } = {}) {
  const key = String(ENV.PIXABAY_API_KEY || '').trim();
  if (!key) return [];
  await pixabayTurn();
  // page / per: sirf lib/clipfill.js (ek dafa ki gehri talash); aam talash pehla safha, PER_QUERY clips.
  // id: ek khaas clip (malik ne website par dekhi, API ki talash mein nahi aayi — 2026-12-23 black panther); us ki
  // qism (type: film / animation) record par, clipfill sirf film leta hai
  const what = id ? `id=${encodeURIComponent(String(id))}` : `q=${encodeURIComponent(q.slice(0, 100))}&per_page=${per}&page=${page}&safesearch=true&video_type=film`;
  const j = await ask(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&${what}`, {}, 'Pixabay');
  return (j.hits || []).map((h) => {
    const sizes = ['large', 'medium', 'small', 'tiny'].map((k) => h.videos?.[k]).filter((f) => f?.url);
    const best = sizes.filter(fits).sort((a, b) => longSide(b) - longSide(a))[0];
    const peek = sizes.filter((f) => longSide(f) >= 480).sort((a, b) => longSide(a) - longSide(b))[0] || best;
    return best && { provider: 'Pixabay', id: `pixabay:${h.id}`, url: best.url, peek: peek?.url || best.url, w: best.width, h: best.height, dur: Number(h.duration) || 0, thumb: best.thumbnail || h.videos?.tiny?.thumbnail || '', credit: h.user || '', page: h.pageURL || '', tags: String(h.tags || ''), type: String(h.type || '') };
  }).filter(Boolean);
}

/* Wikimedia Commons (malik 2026-12-23: "koi aur jagha jahan sy mil jye … free … monetize mai issue to ni ayega?"):
 * doosri muft library, Pixabay ke BAAD, koi key nahi. Sirf woh licence jo paise kamane wale channel par jaiz hain:
 * CC0, public domain, CC BY (naam description mein: seotext.clipCredits). CC BY-SA, NC, ND, GFDL, "non-free" aur koi
 * pabandi (Restrictions) wali file kabhi nahi. Har clip phir bhi aankh (Gemini) se guzarti hai. Commons ki API ki had
 * kam hai (stock.js ki ghari: bina WIKIMEDIA_UA 9 sawal / minute), is liye yeh talash tab hi hoti hai jab us lafz ki
 * Pixabay clips khatam ho jayein (more: visuals.js clipCand, clipfit.js gather). */
const WM_PROVIDER = 'Wikimedia Commons';
const WM_MIN_SIDE = 640;
const plainText = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
/** extmetadata → { kind: 'cc0' | 'pd' | 'by', name } ya null (jaiz nahi) */
function wmLicence(m = {}) {
  const val = (k) => plainText(m?.[k]?.value);
  if (/^(true|1|yes)$/i.test(val('NonFree')) || val('Restrictions')) return null;
  const all = `${val('LicenseShortName')} | ${val('License')} | ${val('UsageTerms')}`.toLowerCase().replace(/cc-by/g, 'cc by').replace(/-/g, ' ');
  if (/\b(sa|nc|nd)\b|share ?alike|non ?commercial|no ?deriv|gfdl|\bgpl|fair use|non ?free|all rights reserved/.test(all)) return null;
  if (/\bcc0\b|cc zero/.test(all)) return { kind: 'cc0', name: 'CC0' };
  if (/public domain|\bpdm?\b/.test(all)) return { kind: 'pd', name: 'Public domain' };
  const by = /\bcc by (\d(?:\.\d)?)\b/.exec(all);
  if (by) return { kind: 'by', name: `CC BY ${by[1]}` };
  return null;
}
/** Commons ka ek safha (generator=search + videoinfo) → clip ya null */
function wmClip(p) {
  const i = (p?.videoinfo || p?.imageinfo || [])[0];
  if (!i || !p.pageid) return null;
  const lic = wmLicence(i.extmetadata);
  if (!lic) return null;
  const isVideo = (t) => /^video\//i.test(String(t || '')) || /^application\/ogg/i.test(String(t || ''));
  if (!isVideo(i.mime) && String(i.mediatype || '').toUpperCase() !== 'VIDEO') return null;
  const files = [
    ...(i.derivatives || []).filter((d) => d?.src && isVideo(d.type) && d.width && d.height).map((d) => ({ url: d.src, width: Number(d.width), height: Number(d.height) })),
    ...(i.url && isVideo(i.mime) ? [{ url: i.url, width: Number(i.width) || 0, height: Number(i.height) || 0 }] : []),
  ];
  // Commons ki purani janwar videos aksar 640x480 hain (electric eel: 10 mein se 9, 2026-12-23). Yeh aakhri rasta hai
  // (Pixabay ke baad), is liye 640 tak li jati hai — thori dhundli, magar sahi janwar; aankh phir bhi dekhti hai
  const best = files.filter((f) => longSide(f) >= WM_MIN_SIDE && longSide(f) <= MAX_SIDE).sort((a, b) => longSide(b) - longSide(a))[0];
  if (!best) return null;
  const peek = files.filter((f) => longSide(f) >= 480).sort((a, b) => longSide(a) - longSide(b))[0] || best;
  const title = String(p.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ').trim().slice(0, 120);
  const credit = plainText(i.extmetadata?.Artist?.value).slice(0, 80) || 'Unknown author';
  return { provider: WM_PROVIDER, id: `wm:${p.pageid}`, url: best.url, peek: peek.url, w: best.width, h: best.height, dur: Number(i.duration) || 0, thumb: i.thumburl || '', credit, page: i.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`, licence: lic.name, title };
}
async function wikimedia(q) {
  if (MOCK || String(ENV.WIKIMEDIA_CLIPS || '').trim() === '0') return [];
  const Stock = require('./stock');
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=${PER_QUERY * 2}&gsrsearch=${encodeURIComponent(`${String(q).slice(0, 100)} filetype:video`)}&prop=videoinfo&viprop=url%7Csize%7Cmime%7Cmediatype%7Cextmetadata%7Cderivatives&viurlwidth=640`;
  // Commons ki talash kabhi kabhi "Search is currently too busy" deti hai (GitHub ke runner, 2026-12-23): thora ruk kar
  // do dafa aur; phir bhi na chale to ghalti (more() khaali natija yaad NAHI rakhta, agli line phir poochti hai)
  let j = null;
  for (let k = 0; k < 2; k++) {
    if (k) await sleep(4000);
    await Stock.wikimediaTurn();
    j = await Stock.wmJson(url, 'Wikimedia Commons');
    if (!j?.error) break;
  }
  // talash band ("too busy"): janwar ki Commons category ka rasta (Wikidata → P373 → category ki files), talash ke baghair
  if (j?.error) {
    const viaCat = await wmByCategory(q).catch((e) => {
      throw new Error(`Wikimedia Commons: ${String(j.error.info || j.error.code || 'ghalti').slice(0, 100)}; category: ${String(e.message || e).slice(0, 80)}`);
    });
    viaCat.stats = { pages: viaCat.length, lics: {}, note: `talash busy — category se (${viaCat.from || '—'})` };
    return viaCat;
  }
  const pages = [...(j?.query?.pages || [])].sort((a, b) => (a.index || 0) - (b.index || 0));
  const out = pages.map(wmClip).filter(Boolean).slice(0, PER_QUERY);
  // Test connections ke liye: kitne safhe aaye aur un ke licence (kyun rad hue, yeh dekhne ko)
  const lics = {};
  for (const p of pages) {
    const n = plainText((p.videoinfo || p.imageinfo || [])[0]?.extmetadata?.LicenseShortName?.value) || '?';
    lics[n] = (lics[n] || 0) + 1;
  }
  // licence theek magar file rad: kis size ki thi (MIN_SIDE 960 se chhoti?) — Test connections mein dikhta hai
  const small = pages.filter((p) => !wmClip(p) && wmLicence((p.videoinfo || [])[0]?.extmetadata)).map((p) => {
    const i = (p.videoinfo || [])[0] || {};
    return `${i.width}x${i.height}/${(i.derivatives || []).length}d/${String(i.mime || '').replace('video/', '')}`;
  });
  out.stats = { pages: pages.length, lics, small, note: String(j?.error?.info || (j?.warnings ? JSON.stringify(j.warnings) : '')).slice(0, 200) };
  return out;
}
let wmFails = 0;
const WM_VIPROP = 'prop=videoinfo&viprop=url%7Csize%7Cmime%7Cmediatype%7Cextmetadata%7Cderivatives&viurlwidth=640';
const WM_VIDEO_FILE = /\.(webm|ogv|ogg|mp4|mpe?g)$/i;
/**
 * Talash ke baghair: lafz se janwar (Wikidata wbsearchentities — pehle poora lafz, phir pehle 2 lafz, phir pehla), us ki
 * Commons category (P373), category aur us ki "video" wali 2 sub-categories ki video files, un ka videoinfo. ~5–8 sawal.
 */
async function wmByCategory(q) {
  const Stock = require('./stock');
  const ask = async (u) => {
    await Stock.wikimediaTurn();
    const r = await Stock.wmJson(u, 'Wikimedia Commons');
    if (r?.error) throw new Error(String(r.error.info || r.error.code).slice(0, 80));
    return r;
  };
  const words = cleanTerm(q).split(/\s+/).filter(Boolean);
  const tries = [...new Set([words.join(' '), words.slice(0, 2).join(' '), words[0]].filter(Boolean))];
  let cat = '';
  let from = '';
  for (const t of tries) {
    const w = await ask(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=3&search=${encodeURIComponent(t)}`);
    const ids = (w.search || []).map((x) => x.id).filter(Boolean);
    if (!ids.length) continue;
    const e = await ask(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('%7C')}`);
    cat = ids.map((id) => e.entities?.[id]?.claims?.P373?.[0]?.mainsnak?.datavalue?.value || '').find(Boolean) || '';
    if (cat) {
      from = `${t} → ${cat}`;
      break;
    }
  }
  if (!cat) return Object.assign([], { from: '' });
  const members = async (c) => (await ask(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&list=categorymembers&cmlimit=200&cmtype=file%7Csubcat&cmtitle=${encodeURIComponent(`Category:${c}`)}`)).query?.categorymembers || [];
  const top = await members(cat);
  let files = top.filter((x) => x.ns === 6 && WM_VIDEO_FILE.test(x.title)).map((x) => x.title);
  // sub-categories: "video" wali pehle, phir baqi (aquarium, zoo, ...) — naqshe / tasveerein / dhancha nahi; zyada se zyada 4
  const subs = top.filter((x) => x.ns === 14 && !/anatom|illustrat|drawing|map|skelet|fossil|specimen|stamp|logo|art\b|paint|diagram/i.test(x.title));
  for (const sub of [...subs.filter((x) => /video/i.test(x.title)), ...subs.filter((x) => !/video/i.test(x.title))].slice(0, 4)) {
    files.push(...(await members(sub.title.replace(/^Category:/, ''))).filter((x) => x.ns === 6 && WM_VIDEO_FILE.test(x.title)).map((x) => x.title));
  }
  files = [...new Set(files)].slice(0, 25);
  if (!files.length) return Object.assign([], { from });
  const j = await ask(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&titles=${encodeURIComponent(files.join('|'))}&${WM_VIPROP}`);
  const pages = j.query?.pages || [];
  const small = pages.filter((p) => !wmClip(p) && wmLicence((p.videoinfo || [])[0]?.extmetadata)).map((p) => {
    const i = (p.videoinfo || [])[0] || {};
    return `${i.width}x${i.height}/${(i.derivatives || []).length}d`;
  });
  return Object.assign(pages.map(wmClip).filter(Boolean).slice(0, PER_QUERY), { from: `${from} · ${files.length} files`, small });
}

/** Pixabay ki clips khatam: usi lafz ki Commons clips (wohi chhanai: MIN_SEC, shakal). Natija 7 din yaad (db "clipswm:<hash>"). */
async function more(q, { tall = false } = {}) {
  const ck = `clipswm:${hash(`${q}|${tall ? 'tall' : 'wide'}`)}`;
  const hit = await db.get(ck).catch(() => null);
  if (Array.isArray(hit)) return hit;
  // Commons do dafa lagataar na chale to is run mein phir nahi poochte (har nakaam sawal ~10 second rokta hai)
  if (wmFails >= 2) return [];
  let list = [];
  try {
    list = await wikimedia(q);
    wmFails = 0;
  } catch (e) {
    wmFails++;
    log(`clips: Commons "${q}" — ${e.message}${wmFails >= 2 ? ' — is run mein Commons band, sirf Pixabay' : ''}`);
    return [];
  }
  const ok = list.filter((c) => c.dur >= MIN_SEC && (tall || !tallOf(c)));
  const out = tall ? [...ok.filter(tallOf), ...ok.filter((c) => !tallOf(c))] : ok;
  await db.set(ck, out, 7 * 86400).catch(() => {});
  if (out.length) log(`clips: "${q}" — Pixabay ki clips khatam, Wikimedia Commons se ${out.length} (${[...new Set(out.map((c) => c.licence))].join(', ')})`);
  return out;
}

/**
 * Ek talash ki clips: Pexels phir Pixabay, ek doosre mein mila kar (pehli Pexels, pehli Pixabay, …). Chhoti (MIN_SEC)
 * ya ulti shakal ki (lambi video mein khari, Short mein pehle khari) peeche / bahar. Natija 7 din yaad (db "clips:<hash>").
 */
async function search(q, { tall = false } = {}) {
  const ck = `clips:${hash(`${q}|${tall ? 'tall' : 'wide'}`)}`;
  const hit = await db.get(ck).catch(() => null);
  if (Array.isArray(hit)) return hit;
  const lists = [];
  for (const fn of [() => pexels(q, { tall }), () => pixabay(q)]) {
    try {
      lists.push(await fn());
    } catch (e) {
      log(`clips: "${q}" — ${e.message}`);
      lists.push([]);
    }
  }
  const mixed = [];
  for (let i = 0; i < PER_QUERY; i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  const ok = mixed.filter((c) => c.dur >= MIN_SEC && (tall || !tallOf(c)));
  const out = tall ? [...ok.filter(tallOf), ...ok.filter((c) => !tallOf(c))] : ok;
  await db.set(ck, out, 7 * 86400).catch(() => {});
  return out;
}

/**
 * Yeh stock clip kis video mein lagi thi (id) — null = kahin nahi. Jo video delete ho chuki us ki clips azad hain
 * (2026-12-23: delete ki hui octopus Short ne octopus ki clips rok rakhi thin — agli octopus Short ko 7 mein se 2 hi
 * milin aur woh nahi bani). Video ka record parha na ja sake to mehfooz rasta: clip lagi hui hi maani jati hai.
 */
const aliveVideo = new Map(); // video id → record mojood hai? (ek run mein ek hi dafa poochte hain)
const usedBy = async (id) => {
  const key = `clipused:${hash(id)}`;
  const vid = (await db.get(key).catch(() => null)) || null;
  if (!vid) return null;
  if (!aliveVideo.has(vid)) aliveVideo.set(vid, await db.get(`video:${vid}`).then((v) => Boolean(v), () => true));
  if (aliveVideo.get(vid)) return vid;
  db.del(key).catch(() => {});
  return null;
};
const markUsed = (id, videoId) => db.set(`clipused:${hash(id)}`, videoId, USED_DAYS * 86400);

/* ------------------------------------------------------------------ talash ke lafz (ek Gemini sawal) */

const QUERY_SYSTEM = 'You choose stock-footage search terms for an English animal-facts YouTube channel: real wildlife and nature footage of the animal each line is about. Reply with JSON only.';
// a search term with one of these is dropped (unsafe, immodest, or footage we could not use anyway)
const BANNED = /\b(bikini|swimsuit|lingerie|nude|naked|sexy|kiss|kissing|party|nightclub|club|wine|beer|alcohol|whisky|vodka|cocktail|cigarettes?|smoking|vape|casino|gambling|guns?|weapons?|hunting rifle|poach\w*|carcass|blood|gore|fire|flames?|pills?|medicine|syringe|logo|brand|text|celebrity|movie|trailer)\b/i;
const MAX_TERMS = 3; // per line: exact, simpler, wide (the third one is the "loose" search, steps/visuals.js)
const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The question. items: [{ id, roman (what the narrator says), scene (the picture idea) }]; theme: the video's title */
function queryPrompt(items, { theme = '' } = {}) {
  const rows = items.map((x) => `${x.id} — says: "${short(x.roman, 220)}" — picture idea: "${short(x.scene, 200)}"`);
  return [
    'For every line below give three search terms for free stock VIDEO sites (Pexels, Pixabay), and what the footage must show.',
    theme ? `The video: "${short(theme, 120)}".` : '',
    'Search terms (1 to 4 plain English words each, the way people tag stock footage):',
    '- First term: the animal doing what the line says ("cheetah running", "owl turning head", "octopus camouflage", "eagle flying", "lion cubs playing").',
    '- Second term: the animal alone, by its common name ("cheetah", "owl", "octopus"). Use the common name a stock videographer would tag, not the Latin name.',
    '- Third term: the animal group or its habitat, a shot that still suits the line when nothing closer exists ("big cat", "savanna wildlife", "coral reef fish", "rainforest", "birds flying").',
    '- Stock sites have common animals filmed in zoos, safaris and nature: choose what a wildlife videographer would really have filmed. A line without an animal (hook, intro, outro) gets nature footage of the video\'s animals or habitat.',
    '- Never a brand name, a celebrity, a film or show, a cartoon, text or logos, and nothing unsafe (blood, a kill, a carcass, hunting, weapons, fire).',
    'gist: what the footage must show for this line, 4 to 10 plain English words ("a cheetah sprinting across the grass").',
    'Return {"lines":[{"id":"L3","q":["cheetah running","cheetah","savanna wildlife"],"gist":"..."}]} with one entry for every line, same ids.',
    '',
    'Lines:',
    ...rows,
  ].filter((x, i) => x || i > 1).join('\n');
}

/** A search term, cleaned ('' when it is banned or too short) */
function cleanTerm(t) {
  const q = String(t || '').toLowerCase().replace(/[^a-z0-9 '-]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 4).join(' ');
  return q.length >= 3 && !BANNED.test(q) ? q : '';
}
/**
 * The answer → Map(id → { q: [1–3 terms], gist, wide }). A banned term is dropped. wide: the index in q of the third
 * ("room / activity") term when it survived — a clip found by it is judged loosely (steps/visuals.js).
 */
function readQueries(data, items) {
  const ids = new Set(items.map((x) => x.id));
  const out = new Map();
  for (const row of Array.isArray(data?.lines) ? data.lines : []) {
    const id = String(row?.id || '').trim();
    if (!ids.has(id) || out.has(id)) continue;
    const raw = (Array.isArray(row.q) ? row.q : [row.q]).slice(0, MAX_TERMS).map(cleanTerm);
    const q = [...new Set(raw.filter(Boolean))];
    if (!q.length) continue;
    const wide = raw.length === MAX_TERMS && raw[2] ? q.indexOf(raw[2]) : -1;
    out.set(id, { q, gist: short(row.gist, 120), wide: wide > 0 ? wide : -1 });
  }
  return out;
}

/** Talash ke lafz, 40 lines ke guchhon mein (jawab na aaye to woh lines bina stock clip ke) */
async function queries(items, opts = {}, llm = null) {
  const call = llm || require('./llm').llmJson;
  const out = new Map();
  for (let i = 0; i < items.length; i += 40) {
    const part = items.slice(i, i + 40);
    try {
      const res = await call({ kind: 'clipq', system: QUERY_SYSTEM, prompt: queryPrompt(part, opts), temperature: 0.3 });
      for (const [k, v] of readQueries(res.data, part)) out.set(k, v);
    } catch (e) {
      log(`clips: talash ke lafz nahi aaye (${String(e.message || e).slice(0, 160)}) — ${part.length} lines bina stock clip ke`);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ aankh ke liye 4 frame (ffmpeg) */

/**
 * Clip ke 4 frame (jo hissa video mein dikhega, USE_SEC tak) ek 2x2 tasveer mein: { mime, data } (base64 JPEG).
 * c: { url, peek?, dur, w, h }. Runner par ffmpeg; MOCK mein nakli tasveer.
 */
async function frameSheet(c) {
  if (MOCK) return { mime: 'image/png', data: 'iVBORw0KGgo=' };
  const F = require('./ffmpeg');
  return withTmp(async (dir) => {
    await require('./stock').fetchTo(c.peek || c.url, path.join(dir, 'c.mp4')); // Commons ki file: User-Agent ke saath
    const info = await F.probe('c.mp4', dir);
    const dur = Math.max(1, Math.min(info.dur || c.dur || 6, USE_SEC));
    const tall = (info.h || c.h) > (info.w || c.w);
    const [cw, ch] = tall ? [216, 384] : [384, 216];
    const ts = [0.08, 0.36, 0.64, 0.92].map((f) => Math.max(0, Math.min(dur * f, dur - 0.2)));
    const args = ts.flatMap((t) => ['-ss', t.toFixed(2), '-i', 'c.mp4']);
    const cells = ts.map((_, k) => `[${k}:v]scale=${cw}:${ch}:force_original_aspect_ratio=increase,crop=${cw}:${ch},setsar=1[c${k}]`);
    const graph = [...cells, '[c0][c1]hstack=2[t]', '[c2][c3]hstack=2[b]', '[t][b]vstack=2[v]'].join(';');
    await F.run([...args, '-filter_complex', graph, '-map', '[v]', '-frames:v', '1', '-q:v', '4', 'sheet.jpg'], dir);
    return { mime: 'image/jpeg', data: (await fsp.readFile(path.join(dir, 'sheet.jpg'))).toString('base64'), dur: info.dur || c.dur || 0, w: info.w || c.w, h: info.h || c.h };
  });
}

/* ------------------------------------------------------------------ AI clip (fal.ai) */

// Qeematein fal ke apne pages se (2026-12-19): Kling 2.5 Turbo Pro $0.35 / 5 s; Hailuo-02 standard 768p $0.045/s (6 s = $0.27).
// Robot har run mein fal ki pricing API se taza qeemat le leta hai (falPrice); na mile to yahi.
const FAL_MODELS = {
  kling: { id: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video', name: 'Kling 2.5 Turbo Pro', usd: 0.35, secs: 5 },
  hailuo: { id: 'fal-ai/minimax/hailuo-02/standard/image-to-video', name: 'Hailuo-02', usd: 0.27, secs: 6 },
};
const NEG = 'text, letters, watermark, logo, new people appearing, blur, distortion, morphing, extra fingers, extra limbs, low quality';
const falModel = (name) => FAL_MODELS[name] || FAL_MODELS.hailuo;
const falOn = () => Boolean(String(ENV.FAL_KEY || '').trim());

/** The motion prompt: the picture stays as it is, with small natural movement only (the animal keeps its shape) */
function motionPrompt(scene) {
  return `${short(scene, 600)}. Slow, steady camera; small natural movement only (the animal breathes, blinks, turns its head or walks a little; grass, water and light move). Keep the animal's body, face and markings exactly as they are in the picture; no new animal and nothing new appears. No text, no letters.`;
}

function falInput(m, image_url, prompt) {
  if (m === FAL_MODELS.hailuo) return { image_url, prompt, duration: '6', resolution: '768P', prompt_optimizer: false };
  return { image_url, prompt, duration: '5', negative_prompt: NEG, cfg_scale: 0.5 };
}

const falAuth = () => ({ authorization: `Key ${String(ENV.FAL_KEY || '').trim()}` });
function falFail(status, text) {
  const t = String(text || '').slice(0, 200);
  const e = new Error(`fal.ai ${status}: ${t}`);
  e.status = status;
  // key ghalat / ijazat nahi / balance khatam: is run mein aur koi AI clip nahi (tasveerein wohi rehti hain)
  e.stop = status === 401 || status === 403 || status === 402 || /balance|credit|locked|exhausted|insufficient/i.test(t);
  return e;
}

/** fal ki taza qeemat (ek clip, $). Na mile to table wali. */
async function falPrice(name) {
  const m = falModel(name);
  try {
    const j = await ask(`https://api.fal.ai/v1/models/pricing?endpoint_id=${encodeURIComponent(m.id)}`, falAuth(), 'fal.ai pricing');
    const p = (j.prices || []).find((x) => x.endpoint_id === m.id) || (j.prices || [])[0];
    const unit = Number(p?.unit_price);
    if (!(unit > 0) || (p.currency && p.currency !== 'USD')) return m.usd;
    const usd = /second/i.test(String(p.unit || '')) ? unit * m.secs : unit;
    return usd > 0 && usd < 5 ? Math.round(usd * 1000) / 1000 : m.usd;
  } catch {
    return m.usd;
  }
}

/** Keys page ka test (paisa nahi lagta): key se fal ki pricing API */
async function falTest(name) {
  const m = falModel(name);
  const j = await ask(`https://api.fal.ai/v1/models/pricing?endpoint_id=${encodeURIComponent(m.id)}`, falAuth(), 'fal.ai');
  const p = (j.prices || [])[0];
  return p ? `$${p.unit_price}/${p.unit}` : 'qeemat nahi mili';
}

/**
 * Tasveer (buf, JPEG) → AI clip. Wapas { buf (mp4), model, secs }. Phenkta hai: falFail (e.stop = is run mein aur nahi).
 * Tasveer data URI mein jati hai (fal docs: "Models also accept base64-encoded data URIs"); 1024 px JPEG ≈ 100 KB.
 */
async function falClip({ buf, prompt, model = 'hailuo', waitMs = 9 * 60e3 }) {
  const m = falModel(model);
  let img = buf;
  try {
    img = await require('sharp')(buf).resize(1280, 1280, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    /* sharp na ho to jaisi hai */
  }
  const body = JSON.stringify(falInput(m, `data:image/jpeg;base64,${img.toString('base64')}`, prompt));
  const sub = await fetchRetry(`https://queue.fal.run/${m.id}`, { method: 'POST', headers: { ...falAuth(), 'content-type': 'application/json' }, body, timeout: 60e3 }, 'fal.ai', 1);
  if (!sub.ok) throw Object.assign(falFail(sub.status, await errText(sub)), { unsent: true }); // qataar mein laga hi nahi: kharch wapas
  const job = await sub.json();
  if (!job?.status_url || !job?.response_url) throw falFail(502, 'jawab mein status_url nahi');
  const until = Date.now() + waitMs;
  for (;;) {
    await sleep(6000);
    const st = await fetchRetry(job.status_url, { headers: falAuth(), timeout: 20e3 }, 'fal.ai', 2).catch(() => null);
    const s = st?.ok ? await st.json().catch(() => null) : null;
    if (s?.status === 'COMPLETED') {
      if (s.error) throw falFail(422, `${s.error_type || 'error'}: ${s.error}`);
      break;
    }
    if (st && [401, 403].includes(st.status)) throw falFail(st.status, await errText(st));
    if (Date.now() > until) {
      if (job.cancel_url) await fetchRetry(job.cancel_url, { method: 'PUT', headers: falAuth(), timeout: 15e3 }, 'fal.ai', 1).catch(() => {});
      throw falFail(504, `clip ${Math.round(waitMs / 60e3)} minute mein nahi bani`);
    }
  }
  const r = await fetchRetry(job.response_url, { headers: falAuth(), timeout: 30e3 }, 'fal.ai', 2);
  if (!r.ok) throw falFail(r.status, await errText(r));
  const out = await r.json();
  const url = out?.video?.url;
  if (!url) throw falFail(502, 'jawab mein video nahi');
  const v = await fetchRetry(url, { timeout: 180e3 }, 'fal.ai video', 2);
  if (!v.ok) throw falFail(v.status, 'video utri nahi');
  const file = Buffer.from(await v.arrayBuffer());
  if (file.length < 10e3) throw falFail(502, `video adhoori (${file.length} bytes)`);
  return { buf: file, model: m.id, name: m.name, secs: m.secs };
}

/* ------------------------------------------------------------------ mahana kharch (AI clips) */

const monthOf = (d = new Date()) => pkParts(d).date.slice(0, 7);
const spendKey = (month = monthOf()) => `aiclips:${month}`;
let spendLine = Promise.resolve();
/** Is mahine AI clips par kitne $ (andaza: har bheji hui clip ki qeemat) */
async function monthSpend(month = monthOf()) {
  const v = await db.get(spendKey(month)).catch(() => null);
  return { month, usd: Math.round((Number(v?.usd) || 0) * 1000) / 1000, clips: Number(v?.clips) || 0 };
}
/**
 * Hadd ke andar ho to kharch pehle likho, phir clip bhejo. Wapas true = bhej sakte ho. Ek ke baad ek (do clips ek saath
 * hadd ke aakhri dollar par na guzrein).
 */
function reserve(usd, cap) {
  const turn = spendLine.then(async () => {
    const cur = await monthSpend();
    if (!(cap > 0) || cur.usd + usd > cap + 1e-9) return false;
    await db.set(spendKey(cur.month), { usd: Math.round((cur.usd + usd) * 1000) / 1000, clips: cur.clips + 1, at: new Date().toISOString() }, 400 * 86400);
    return true;
  });
  spendLine = turn.catch(() => {});
  return turn;
}
/** Bheji na ja saki clip ka kharch wapas (sirf jab fal ne qataar mein liya hi nahi: e.unsent) */
function refund(usd) {
  const turn = spendLine.then(async () => {
    const cur = await monthSpend();
    await db.set(spendKey(cur.month), { usd: Math.max(0, Math.round((cur.usd - usd) * 1000) / 1000), clips: Math.max(0, cur.clips - 1), at: new Date().toISOString() }, 400 * 86400);
  });
  spendLine = turn.catch(() => {});
  return turn;
}

/**
 * Settings → Video ki AI clips wali hadd (saaf ki hui). Default (2026-12-19, malik: "8 min ki video par kharcha kam aaye
 * lekin video bohat achhi bane"): lambi video 8, Short 3, Hailuo-02 (6 s, $0.27) — 8 minute ki video par ≈ $2.2.
 */
function aiSettings(settings, isShort) {
  const a = settings?.clips || {};
  const n = (v, d, max) => Math.max(0, Math.min(max, Math.round(Number(v ?? d)) || 0));
  return {
    month_usd: Math.max(0, Math.min(500, Number(a.ai_month_usd) || 0)),
    cap: isShort ? n(a.ai_per_short, 3, 12) : n(a.ai_per_video, 8, 60),
    model: FAL_MODELS[a.ai_model] ? a.ai_model : 'hailuo',
  };
}

module.exports = { stockOn, search, more, wikimedia, wmByCategory, wmLicence, wmClip, WM_PROVIDER, pexels, pixabay, usedBy, markUsed, queries, queryPrompt, readQueries, cleanTerm, frameSheet, falOn, falClip, falPrice, falTest, motionPrompt, FAL_MODELS, monthOf, monthSpend, reserve, refund, aiSettings, USE_SEC, MIN_SEC, QUERY_SYSTEM };
