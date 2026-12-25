'use strict';
/**
 * stock.js — asli jagah ki asli photo (Wikimedia Commons) aur Wikimedia ke links (package B, 2026-12-18).
 *
 * Sad e Alvi mein insaan ki tasveerein aur Archive / NASA / Commons ki filmein NAHI (CLAUDE.md deeni usool 1). Asli chalti
 * clips (Pexels / Pixabay, 2026-12-19) lib/clips.js mein hain — har clip AI ki aankh se. Yahan sirf:
 *   placePhotos — "place" line (Makkah, Madinah, Ghaar-e-Hira…) ki asli PHOTO: sirf jagah ke naam se talash, chauri,
 *                 CC / Public domain, painting / drawing / miniature / manuscript / naqsha / portrait nahi. Har photo phir
 *                 bhi AI ki aankh (vision) se guzarti hai (visuals.js) — koi chehra / insaan saamne nahi.
 *   Wikimedia ki ghari (wikimediaTurn), fetchTo / wmThumb / wmDownloads (render aur thumbnails ke liye), socialFile.
 * Natija 30 din cache (db "stock2:<hash>") taake Wikimedia ke sawal kam rahein.
 */
const { ENV, MOCK, fetchRetry, hash, sleep } = require('./core');
const { db } = require('./db');

// Wikimedia ko pehchan: channel ka public link (malik 2026-12-23: 'haan'). Bina link ke Commons ki talash 'too busy' deti thi.
const UA = 'WildIQ/1.0 (https://www.youtube.com/@WildIQ; free stock clips and photos)';
const MAX_W = 1920;

// Wikimedia ki API ki ghari. Jagah ki photo ki talash (placePhotos, neeche) ISI se chalti hai — doosri ghari kabhi nahi
// banani, warna dono mil kar had se nikal jati hain.
//   - Ek saath kai sawal par 429 (zyada sawal) deta hai — ek ek kar ke, beech mein waqfa (2026-12-08).
//   - 2026 se Wikimedia ki apni had, tamam Wikimedia sites par ek saath (mediawiki.org/wiki/Wikimedia_APIs/Rate_limits):
//     "Requests with no identifying characteristics other than IP address" = 10 sawal / minute; "a compliant User-Agent
//     header" (jis mein "contact information such as an email or full URL" ho) = 200 / minute.
//   - WIKIMEDIA_UA (owner ka apna User-Agent, us ke apne contact ke saath) laga ho to wohi jata hai aur raftaar tez; na
//     laga ho to aam User-Agent aur dheemi raftaar: kisi bhi 60 second mein 9 sawal. Contact ki tafseel yahan khud kabhi
//     nahi likhni (owner hi de sakta hai).
const WM_PACE = { plain: { perMin: 9, gap: 1000 }, known: { perMin: 100, gap: 400 } };
const wmOwnUA = () => String(ENV.WIKIMEDIA_UA || '').replace(/[^\x20-\x7e]+/g, ' ').trim().slice(0, 200); // header mein sirf saada huroof
const wikimediaUA = () => wmOwnUA() || UA;
/** WIKIMEDIA_UA mein waqai contact hai (email ya poora link)? Sirf tab tez raftaar: naam bhar ka User-Agent "pehchan" nahi. */
const wikimediaKnown = () => /[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/[^\s/]+\.[^\s/]+/.test(wmOwnUA());
const wm = { sent: [], line: Promise.resolve(), hold: 0, now: () => Date.now(), sleep };
/**
 * Wikimedia API ki baari: poora hone ke foran baad sawal bhejo. Baariyan usi tarteeb mein milti hain jis mein mangi gayin,
 * do baariyon ke beech `gap`, aur kisi bhi 60 second mein `perMin` se zyada nahi (pehle chand sawal jaldi, phir intezar).
 */
function wikimediaTurn() {
  const turn = wm.line.then(async () => {
    const { perMin, gap } = wikimediaKnown() ? WM_PACE.known : WM_PACE.plain;
    for (;;) {
      const now = wm.now();
      // computer ki ghari peeche chali jaye (waqt ki durusti) to "aane wale waqt" ke nishaan run ko ghanton rok dete: unhein bhula do
      while (wm.sent.length && wm.sent[wm.sent.length - 1] > now) wm.sent.pop();
      if (wm.hold - now > 60e3) wm.hold = now + 60e3;
      while (wm.sent.length && now - wm.sent[0] >= 60e3) wm.sent.shift();
      const n = wm.sent.length;
      const wait = Math.max(n ? wm.sent[n - 1] + gap - now : 0, n >= perMin ? wm.sent[n - perMin] + 60e3 - now : 0, wm.hold - now);
      if (wait <= 0) break;
      await wm.sleep(wait);
    }
    wm.sent.push(wm.now());
  });
  wm.line = turn.catch(() => {});
  return turn;
}
/** 429 ke baad (Retry-After): itne ms tak koi Wikimedia sawal nahi — zyada se zyada 60 second, taake video na ruke */
function wikimediaHold(ms) {
  wm.hold = Math.max(wm.hold, wm.now() + Math.min(60e3, Math.max(0, Number(ms) || 0)));
}
wikimediaTurn.clock = wm; // tools/check.js yahan nakli ghari lagata hai (now, sleep)

async function json(url, headers = {}, what = 'Stock') {
  if (WM_API.test(url)) return wmJson(url, what); // Wikimedia (en.wikipedia, wikidata, commons): ghari ke saath (wmJson, neeche)
  const res = await fetchRetry(url, { headers: { 'user-agent': UA, ...headers }, timeout: 20e3 }, what, 3);
  if (!res.ok) throw new Error(`${what} ${res.status}`);
  return res.json();
}

// Is run mein Wikimedia ki API ke sawal (2026-12-15, cliptest: 13:21–13:25 mein ~40 "stock Wikimedia 429 / Wikidata 429"):
// kitne gaye, ghari ne kitna roka (ghari sirf wm.sleep se rukti hai — wahi gina jata hai), kitni dafa 429 / 503 aaya.
// visuals.js qadam ke aakhir mein ek line log karta hai (wikimediaStats).
const wmRun = { asks: 0, waitMs: 0, limited: 0 };
const clockSleep = wm.sleep;
wm.sleep = (ms) => {
  wmRun.waitMs += Math.max(0, Number(ms) || 0);
  return clockSleep(ms);
};
const WM_API = /^https:\/\/([a-z0-9-]+\.)*(wikipedia|wikimedia|wikidata)\.org\/w\/api\.php/;
/** Retry-After: second ("30") ya tareekh, ms mein; na ho / samajh na aaye to 5 second (Wikimedia: "wait at least five seconds") */
function retryAfterMs(res) {
  const v = String(res.headers?.get?.('retry-after') || '').trim();
  const sec = /^\d+$/.test(v) ? Number(v) : Math.ceil((Date.parse(v) - Date.now()) / 1000);
  return (sec > 0 ? sec : 5) * 1000;
}
/**
 * Wikimedia ki API ka ek sawal. Bulane wala apni baari (wikimediaTurn) pehle le chuka hota hai. Ek hi fetch (fetchRetry ki
 * apni dobara koshish ghari ke bahar hoti thi aur Retry-After nahi maanti thi); 429 / 503 par Retry-After jitna poori
 * ghari ko roko (wikimediaHold), phir nayi baari le kar ek dafa aur; doosri dafa bhi aaye to fail (zakheera cache nahi hota).
 */
async function wmJson(url, what) {
  for (let tries = 0; ; tries++) {
    if (tries) await wikimediaTurn();
    wmRun.asks++;
    const res = await fetchRetry(url, { headers: { 'user-agent': wikimediaUA(), accept: 'application/json' }, timeout: 20e3 }, what, 1);
    if (res.status === 429 || res.status === 503) {
      wmRun.limited++;
      wikimediaHold(retryAfterMs(res));
      if (!tries) continue;
    }
    if (!res.ok) throw new Error(`${what} ${res.status}`);
    return res.json();
  }
}

/** Clip / tasveer utaaro. Wikimedia ki tasveer ke liye tayyar size pehle, asal file aakhir mein (wmDownloads). */
async function fetchTo(url, file) {
  let last;
  for (const u of wmDownloads(url)) {
    try {
      return await require('./files').downloadTo(u, file, { 'user-agent': UA });
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

// Asli jagah ki photo mein yeh nahi chahiye (file ke naam se).
const NOT_PHOTO = /\b(map|plan|logo|diagrams?|locator|flag|coat of arms|charts?|graph|icon|symbol|seal|emblem|signature|stamp|banknote|coin|screenshot|chain of command|organi[sz]ation(al)? charts?|org charts?|flow ?charts?|organigram\w*)\b/i;
const THUMB_W = 500; // Wikimedia ke apne tayyar size: 500, 960, 1280, 1920

const isWm = (url) => /^https:\/\/upload\.wikimedia\.org\//.test(String(url || ''));

/**
 * Wikimedia ki tasveer ka chhota size (AI ko dikhane ke liye). Asal file ka link ho to thumb wala link bana do.
 * Asal file ke link ke aakhir mein "?utm_…" hota hai (1920 se chhoti tasveerein): woh hata kar. Doosri sites ka link waisa hi.
 */
function wmThumb(url, px = THUMB_W, w = 0) {
  if (!isWm(url)) return url;
  const clean = String(url).split('?')[0];
  // w: tasveer ki asal chaurai maloom ho aur px se kam (purani chhoti tasveer, 2026-12-15): bara thumb Wikimedia nahi banata, asal file hi
  if (w > 0 && w <= px && !/\/thumb\//.test(clean)) return clean;
  if (/\/\d+px-[^/]+$/.test(clean)) return clean.replace(/\/\d+px-([^/]+)$/, `/${px}px-$1`);
  const m = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/([0-9a-f]\/[0-9a-f]{2})\/([^/]+)$/.exec(clean);
  return m ? `${m[1]}/thumb/${m[2]}/${m[3]}/${px}px-${m[3]}` : url;
}

/**
 * Render ke waqt Wikimedia ki tasveer utaarne ke links, behtar pehle. Asal file (1920 se chhoti tasveerein) par
 * Wikimedia 429 deta hai (2026-12-08: 7 tasveerein nahi utri), tayyar size (1920 / 1280 / 960) par nahi — is liye
 * pehle tayyar size, asal file sab se aakhir mein. Tasveer mangi gayi chaurai se chhoti ho to woh link fail hota hai
 * aur agla aazmaya jata hai. Record mein link wahi rehta hai (tasveer ki pehchan), sirf download ka rasta badalta hai.
 */
function wmDownloads(url) {
  if (!isWm(url)) return [url];
  const clean = String(url).split('?')[0];
  // video ki file: transcode ya asal file hi — "1280px-<naam>.webm" jaisa koi size nahi hota
  if (/\/transcoded\//.test(clean) || /\.(webm|ogv|ogg|mp4|mpe?g|mov)$/i.test(clean)) return [url];
  const cur = Number((/\/(\d+)px-[^/]+$/.exec(clean) || [])[1]) || 0;
  const list = (cur ? [cur, ...[1280, 960].filter((s) => s < cur)] : [1280, 960]).map((px) => wmThumb(clean, px));
  if (!cur) list.push(url);
  return [...new Set(list)];
}

// Emoji, ya naam ke aakhir mein qausain mein social media ki media id: 15 harf (A-Z a-z 0-9 - _) jin mein chhote / bare
// harf aur hindse baar baar badalte hon ("(HAAuZHqXMAA-dwZ)"). "(Philadelphia_PA)" jaisa aam naam (15 harf) id nahi.
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
const charKind = (ch) => (/[A-Z]/.test(ch) ? 'A' : /[a-z]/.test(ch) ? 'a' : /[0-9]/.test(ch) ? '0' : '');
function socialFile(title) {
  const t = String(title || '').replace(/[©®™]/g, '');
  if (EMOJI.test(t)) return true;
  const id = /\(([A-Za-z0-9_-]{15})\)\s*(\.[a-z0-9]{3,4}){0,2}$/i.exec(t)?.[1];
  if (!id) return false;
  let flips = 0;
  for (let i = 1; i < id.length; i++) if (charKind(id[i]) && charKind(id[i - 1]) && charKind(id[i]) !== charKind(id[i - 1])) flips++;
  return flips >= 3;
}

// Purane records ki clip ka hissa ('<link>#t=8'): file ek, shuru ka second alag (render.js)
const clipFile = (url) => String(url || '').split('#')[0];
const clipStart = (url) => Number(/#t=(\d+(?:\.\d+)?)/.exec(String(url || ''))?.[1]) || 0;

/** keep(): natija cache mein rakhna hai ya nahi (adhoora ho to nahi) */
async function cached(key, fn, keep = () => true) {
  const k = `stock2:${hash(key)}`;
  const hit = await db.get(k).catch(() => null);
  if (Array.isArray(hit) && hit.length) return hit;
  const val = await fn();
  if (val?.length && keep()) await db.set(k, val, 30 * 86400).catch(() => {});
  return val;
}

/* ------------------------------------------------------------------ jagah ki asli photo ("place" line) */

const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*';
const II = `prop=imageinfo&iiprop=url|size|mime|extmetadata&iiextmetadatafilter=LicenseShortName|Artist|NonFree|ImageDescription|Categories&iiurlwidth=${MAX_W}`;
const pagesOf = (j) => Object.values(j?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
// Photo nahi, banayi hui cheez (file ka naam, bayan ya category): painting, drawing, miniature, manuscript, likhai…
const ART = /\b(paintings?|painted|drawings?|drawn|miniatures?|manuscripts?|engravings?|engraved|etchings?|lithographs?|illustrations?|illustrated|sketch(es)?|watercolou?rs?|frescos?|frescoes|artworks?|calligraph\w*|inscriptions?|folios?|codex|postcards?|posters?|renders?|rendering|3d|reconstructions?|models?|replicas?|cartoons?|clip ?art|vector|icons?)\b/i;
// Insaan saamne (talash sirf jagah ki hai): portrait, selfie, aadmi / aurat / bachche, shaadi
const PERSON = /\b(portraits?|selfies?|man|men|woman|women|girls?|boys?|child|children|kids?|family|families|faces?|posing|bride|groom|wedding)\b/i;
const isWide = (w, h) => w >= 1000 && w / (h || 1) >= 1.15 && w / (h || 1) <= 2.6;
const flat = (s) => ` ${String(s || '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
// Naam ke aam lafz (har jagah hote hain) — in ka milna kaafi nahi
const PLAIN = new Set('the of and in at de la el al an ar as ash az near from seen view top mount mt jabal jebel masjid mosque cave ghar city town old great holy valley plain'.split(' '));
// Ek hi jagah ke do hijje (script "Makkah", Commons "Mecca")
const ALIAS = { makkah: 'mecca', makka: 'mecca', mecca: 'makkah', madinah: 'medina', madina: 'medina', medina: 'madinah', quds: 'jerusalem', jerusalem: 'quds', taif: 'ta if', uhud: 'ohod', hira: 'hiraa' };
/** Jagah ke naam (pehla hissa: comma / near / in se pehle) ke khaas lafz: "Masjid al-Haram, Mecca" → haram; khaas na hon to sab */
function placeWords(place) {
  const all = flat(String(place || '').split(/,|\s(?:near|in|outside|at)\s/i)[0]).trim().split(' ').filter((w) => w.length >= 3);
  const own = all.filter((w) => !PLAIN.has(w));
  return own.length ? own : all;
}
/** Photo isi jagah ki hai? Naam ke sab khaas lafz (ya un ka doosra hijja) file ke naam / bayan / category mein */
function named(place, text) {
  const t = flat(text);
  const words = placeWords(place);
  return words.length > 0 && words.every((w) => t.includes(` ${w} `) || (ALIAS[w] && t.includes(` ${ALIAS[w]} `)));
}

/** Commons ke ek natije se photo — ya null (license, shakal, painting / insaan, naam) */
function placePhoto(p, place) {
  const ii = p?.imageinfo?.[0];
  if (!ii) return null;
  const meta = (k) => String(ii.extmetadata?.[k]?.value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const lic = meta('LicenseShortName');
  if (!/\bcc\b|\bcc[- ]|public domain|\bpd\b/i.test(lic) || /^true$/i.test(meta('NonFree'))) return null;
  if (!/^image\/(jpeg|png)$/i.test(ii.mime || '')) return null;
  if (!isWide(ii.width || 0, ii.height || 0)) return null;
  const title = String(p.title || '').replace(/^File:/i, '').replace(/_/g, ' ');
  const name = title.replace(/\.[a-z0-9]{3,4}$/i, '').replace(/-+/g, ' ');
  const about = `${name} ${meta('ImageDescription').slice(0, 400)}`;
  const cats = meta('Categories').replace(/\|/g, ' ; ');
  if (socialFile(title) || NOT_PHOTO.test(name) || ART.test(`${about} ${cats}`) || PERSON.test(about)) return null;
  if (!named(place, `${about} ${cats}`)) return null;
  const artist = meta('Artist').slice(0, 60);
  const big = ii.thumburl || ii.url;
  return { kind: 'image', url: big, w: Math.min(ii.width, MAX_W), h: Math.round(ii.height * Math.min(1, MAX_W / ii.width)), thumb: wmThumb(big), title, source: 'Wikimedia Commons', credit: `${artist}${artist ? ', ' : ''}${lic}`, page: ii.descriptionurl || '' };
}

/**
 * "place" line ki asli photos (sab se milti julti pehle, n tak). Talash SIRF jagah ke naam se — koi shakhs, koi waqia nahi.
 * Wikimedia na chale to Error (visuals.js phir jagah ki AI tasveer door se banata hai).
 */
async function placePhotos(place, { n = 4 } = {}) {
  if (MOCK) return require('./mock').placePhotos(place);
  const q = String(place || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!q) return [];
  return cached(`place1:${q.toLowerCase()}`, () => searchPlaces(q, n));
}
/** Commons ka ek sawal (cache ke baghair; tools/check-scenes.js isi ko nakli fetch par chalata hai) */
async function searchPlaces(q, n = 4) {
  await wikimediaTurn();
  const j = await json(`${COMMONS}&generator=search&gsrsearch=${encodeURIComponent(`filetype:bitmap ${q}`)}&gsrnamespace=6&gsrlimit=20&${II}`, {}, 'Wikimedia');
  return pagesOf(j).map((p) => placePhoto(p, q)).filter(Boolean).slice(0, n);
}

/** Purana steps/seo.js (package C) ise bulata hai: stock photo ab nahi hoti — hamesha null */
async function findPhoto() {
  return null;
}

module.exports = {
  placePhotos, searchPlaces, placePhoto, placeWords, findPhoto, ART, NOT_PHOTO,
  wikimediaTurn, wikimediaHold, wikimediaUA, wikimediaKnown, wmJson, wikimediaStats: () => ({ ...wmRun }),
  wmThumb, wmDownloads, fetchTo, isWm, socialFile, clipFile, clipStart,
};
