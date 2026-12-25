'use strict';
/**
 * lib/photofill.js — EK DAFA ka kaam, sirf haath se (workflow action "photos": --video, --line, --topic = janwar).
 * Malik 2026-12-23: Amazon video 20261223-b3d5 ke electric eel hisse (L58–L76) ki koi clip nahi mili aur AI clip ke
 * paise nahi — "bs isi ko complete k liye images laga rhy … next bar images use ni krni". Is liye: dashboard par koi
 * button nahi, aur visuals / clipfit kabhi khud tasveer nahi lagate (videos = moving clips, malik ka faisla 2026-12-20).
 *
 * Wikimedia Commons ki ASLI photos: Wikidata → janwar ki category (P373) aur us ki kuch sub-categories (naqshe /
 * dhancha / museum nahi), sirf CC0 / public domain / CC BY (clips.js wmLicence — SA / NC / ND kabhi nahi), lambi taraf
 * kam az kam 1200 px. Har photo Gemini ki aankh dekhti hai: asli photo, ZINDA janwar saaf, koi likhai / chehra nahi.
 * Har line par ek photo (kind 'image': render.js photoMove ki halki zoom / pan), saath wali lines par alag photo.
 * CC BY ka credit description mein (seotext.clipCredits: source + licence + title + author + page).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { log, sleep, UserError } = require('./core');

const MIN_SIDE = 1200;
const MAX_FILES = 60;
const ASK_N = 6; // aankh ko ek sawal mein itni photos
const SUB_SKIP = /anatom|illustrat|drawing|map|skelet|fossil|specimen|stamp|logo|art\b|paint|diagram|video|museum|preserv|dead|book|plate/i;
const TITLE_SKIP = /\b(skelet\w*|specimens?|preserved|museum|dead|fossil\w*|anatom\w*|dissect\w*|x-?ray|radiograph\w*|plates?|scan|page|book|text|label|poster|cartoon|icon)\b/i;

const longSide = (p) => Math.max(Number(p.w) || 0, Number(p.h) || 0);

/** Commons se photos ki fehrist (abhi aankh ke baghair). term: "electric eel" ya seedha "Category:Electrophorus electricus" */
async function findPhotos(term) {
  const Stock = require('./stock');
  const C = require('./clips');
  const ask = async (u) => {
    await Stock.wikimediaTurn();
    const r = await Stock.wmJson(u, 'Wikimedia Commons');
    if (r?.error) throw new Error(String(r.error.info || r.error.code).slice(0, 80));
    return r;
  };
  let cat = /^category:/i.test(term) ? term.replace(/^category:/i, '').trim() : '';
  if (!cat) {
    const w = await ask(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&type=item&limit=3&search=${encodeURIComponent(term)}`);
    const ids = (w.search || []).map((x) => x.id).filter(Boolean);
    if (ids.length) {
      const e = await ask(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${ids.join('%7C')}`);
      cat = ids.map((id) => e.entities?.[id]?.claims?.P373?.[0]?.mainsnak?.datavalue?.value || '').find(Boolean) || '';
    }
  }
  if (!cat) throw new UserError(`"${term}" ki Commons category nahi mili.`);
  const members = async (c) => (await ask(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&list=categorymembers&cmlimit=300&cmtype=file%7Csubcat&cmtitle=${encodeURIComponent(`Category:${c}`)}`)).query?.categorymembers || [];
  const isPic = (t) => /\.(jpe?g|png|webp)$/i.test(t);
  const top = await members(cat);
  const files = top.filter((x) => x.ns === 6 && isPic(x.title)).map((x) => x.title);
  const subs = top.filter((x) => x.ns === 14 && !SUB_SKIP.test(x.title)).slice(0, 6);
  for (const s of subs) files.push(...(await members(s.title.replace(/^Category:/, ''))).filter((x) => x.ns === 6 && isPic(x.title)).map((x) => x.title));
  const titles = [...new Set(files)].filter((t) => !TITLE_SKIP.test(t.replace(/[_-]/g, ' ')) && !Stock.ART.test(t.replace(/[_-]/g, ' ')) && !Stock.NOT_PHOTO.test(t.replace(/[_-]/g, ' '))).slice(0, MAX_FILES);
  log(`photos: Commons "${cat}" — ${files.length} files (${subs.length} sub-categories), naam se theek ${titles.length}`);
  const out = [];
  const why = { licence: 0, small: 0, type: 0 };
  for (let i = 0; i < titles.length; i += 40) {
    const part = titles.slice(i, i + 40);
    const j = await ask(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&titles=${encodeURIComponent(part.join('|'))}&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1920&iiextmetadatafilter=Artist%7CLicenseShortName%7CLicense%7CUsageTerms%7CNonFree%7CRestrictions`);
    for (const p of j.query?.pages || []) {
      const ii = (p.imageinfo || [])[0];
      if (!ii || !p.pageid) continue;
      if (!/^image\/(jpeg|png|webp)$/i.test(String(ii.mime || ''))) {
        why.type++;
        continue;
      }
      const lic = C.wmLicence(ii.extmetadata);
      if (!lic) {
        why.licence++;
        continue;
      }
      const w = Number(ii.width) || 0;
      const h = Number(ii.height) || 0;
      if (Math.max(w, h) < MIN_SIDE) {
        why.small++;
        continue;
      }
      const tw = Number(ii.thumbwidth) || w;
      const th = Number(ii.thumbheight) || h;
      const author = String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Unknown author';
      out.push({
        id: `wmimg:${p.pageid}`,
        url: ii.thumburl || ii.url,
        w: tw,
        h: th,
        licence: lic.name,
        title: String(p.title || '').replace(/^File:/i, '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/_/g, ' ').trim().slice(0, 120),
        author,
        page: ii.descriptionurl || `https://commons.wikimedia.org/?curid=${p.pageid}`,
      });
    }
  }
  log(`photos: ${out.length} photos licence + size se theek (licence se rad ${why.licence}, chhoti ${why.small}, qism ${why.type})`);
  return out;
}

/** Aankh ka sawal (Gemini vision): har photo par { ok, quality, why } */
function eyePrompt(term, n) {
  return `These are ${n} photos for a wildlife documentary about the ${term}. For EACH picture answer honestly and strictly:
- real: true only for a real photograph (not a drawing, painting, diagram, map, book scan, poster or logo)
- animal: true only if a LIVING ${term} is clearly the main subject (not another fish or animal, not dead, not a preserved museum specimen, not a skeleton, not just a tank or a sign)
- text: true if any words, labels, signs, watermarks or captions are visible in the picture
- people: true if a human face is clearly visible
- quality: 1 to 10 (sharp, well lit, the animal fills a good part of the frame = high)
Reply as JSON only: {"verdicts":[{"n":0,"real":true,"animal":true,"text":false,"people":false,"quality":7,"why":"a few words"}]} with one entry per picture, where n is the picture number.`;
}

async function geminiEye(items, term) {
  const { llmJson } = require('./llm');
  const parts = items.flatMap((x, n) => [{ text: `Picture ${n}:` }, { image: x.img }]);
  return (await llmJson({ kind: 'vision', system: 'You check photos for a family-friendly wildlife documentary. Be strict: when unsure, say false.', prompt: eyePrompt(term, items.length), parts, temperature: 0 })).data;
}

/** Photo utaar kar aankh ke liye chhoti (512 px JPEG) */
async function peek(p, dir, i) {
  const file = path.join(dir, `p${i}.img`);
  await require('./stock').fetchTo(p.url, file);
  const buf = fs.readFileSync(file);
  try {
    const out = await require('sharp')(buf).resize(512, 512, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
    return { mime: 'image/jpeg', data: out.toString('base64') };
  } catch {
    return { mime: 'image/jpeg', data: buf.toString('base64') };
  }
}

/**
 * Photos dhoondo, aankh se dikhao, theek wali ki tarteeb (pehle chauri, phir quality). io (tests): { find, eye, peek }.
 * Wapas: theek photos [{ …, quality, why }]
 */
async function goodPhotos(term, io = {}) {
  const list = await (io.find || findPhotos)(term);
  if (!list.length) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photos-'));
  const seen = [];
  try {
    for (let i = 0; i < list.length; i++) {
      try {
        const img = await (io.peek || peek)(list[i], dir, i);
        seen.push({ ...list[i], img });
      } catch (e) {
        log(`photos: ${list[i].title} nahi utri (${String(e.message || e).slice(0, 80)})`);
      }
      if (!io.peek) await sleep(250); // upload.wikimedia.org: ek ek kar ke
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const ok = [];
  for (let i = 0; i < seen.length; i += ASK_N) {
    const group = seen.slice(i, i + ASK_N);
    let data = null;
    for (let k = 0; k < 2 && !data; k++) {
      try {
        data = await (io.eye || geminiEye)(group, term);
      } catch (e) {
        log(`photos: aankh ka jawab nahi (${String(e.message || e).slice(0, 100)})${k ? '' : ' — dobara'}`);
        if (!io.eye) await sleep(5000);
      }
    }
    if (!data) throw new UserError('Photos ki jaanch (Gemini) nahi chali — bina jaanch ke koi photo video mein nahi lagti. Video waisi hi hai.');
    const verdicts = Array.isArray(data?.verdicts) ? data.verdicts : [];
    group.forEach((p, n) => {
      const v = verdicts.find((x) => Number(x?.n) === n) || {};
      const quality = Number(v.quality) || 0;
      const good = v.real === true && v.animal === true && v.text !== true && v.people !== true && quality >= 5;
      log(`photos: ${good ? 'theek' : 'rad'} (${quality}/10) "${p.title}" — ${String(v.why || '').slice(0, 80)}`);
      if (good) {
        const { img, ...rest } = p;
        ok.push({ ...rest, quality, why: String(v.why || '').slice(0, 120) });
      }
    });
  }
  const wide = (p) => (p.w / (p.h || 1) >= 1.2 ? 1 : 0);
  return ok.sort((a, b) => wide(b) - wide(a) || b.quality - a.quality);
}

/** Har line ko ek photo (saath wali lines par alag): Map(lineId → photo) */
function assign(ids, photos) {
  const out = new Map();
  ids.forEach((id, i) => out.set(id, photos[i % photos.length]));
  return out;
}

/** Record par likhna (S.patchVideo ke andar). Purana shot rejected mein (Replace clip ki tarah). */
function apply(v, ids, photos, term, at = new Date().toISOString()) {
  const map = assign(ids, photos);
  let n = 0;
  for (const l of v.visuals?.lines || []) {
    const p = map.get(l.id);
    if (!p) continue;
    const shot = { kind: 'image', url: p.url, source: 'Wikimedia Commons', credit: `Wikimedia Commons / ${p.author}`, page: p.page, licence: p.licence, title: p.title, author: p.author, w: p.w, h: p.h, clip_id: p.id, photo: true, ...(p.w / (p.h || 1) < 1.2 ? { fit: 'pillar' } : {}) };
    l.rejected = [...new Set([...(l.rejected || []), l.url, ...(l.shots || []).map((s) => s.url)].filter(Boolean))];
    Object.assign(l, { kind: 'image', url: p.url, poster: p.url, source: 'Wikimedia Commons', credit: shot.credit, page: p.page, picked: 'photo' });
    l.shots = [shot];
    n++;
  }
  if (v.visuals) {
    v.visuals.sources = [...new Set([...(v.visuals.sources || []), 'Wikimedia Commons'])];
    v.visuals.photo_fill = { at, term, lines: ids, photos: new Set([...map.values()].map((p) => p.id)).size };
  }
  return n;
}

module.exports = { findPhotos, goodPhotos, assign, apply, eyePrompt, MIN_SIDE };
