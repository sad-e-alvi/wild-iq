'use strict';
/**
 * seokeep.js — video dobara chale to owner ke faisle aur haath ki likhai mehfooz rahe (koi AI, koi net nahi).
 *
 * Masla (2026-12-14, dashboard ke button dabate hue mila): seo ka qadam har dafa naye titles, chosen_title: 0, nayi
 * description aur chosen_thumb deta tha. Owner ne title badla, description theek ki, doosra thumbnail chuna — phir
 * "Replace clip", "Re-render" ya "Redo voice" dabaya to sab wapas robot wala ho gaya.
 *
 * Qaida (steps/seo.js seoStep isi par chalta hai):
 *   1. Script wohi hai aur "Redo SEO" nahi maanga gaya → AI se dobara poochha hi nahi jata, thumbnails nahi bantin.
 *      Titles, chuna hua title aur thumbnail, tags, hashtags wahi rehte hain. Sirf woh badalta hai jo dobara render se
 *      waqai badalta hai: description ke chapters ke waqt aur credits, doosri zuban ki description, Shorts ka matn.
 *      Description owner ki likhi hui ho to us ka matn rehta hai; us ke andar sirf chapters ki lines aur credits ki
 *      lines taza hoti hain (refreshDescription).
 *   2. "Redo SEO" (make from seo) → robot naye titles, naya matn aur naye thumbnails banata hai, magar owner ka haath
 *      se likha hua title aur description rehte hain aur log mein likha jata hai (carry). Chuna hua title wohi rehta
 *      hai jab woh owner ka likha hua ho; chuna hua thumbnail wohi number jab tak us number ka thumbnail maujood ho.
 *   3. Script badal gayi ("Rewrite script") → sab kuch naya.
 *
 * "Script wohi hai" ka nishan: lib/fx.js keyOf — wohi nishan jo video ke andar ki khaas cheezon ka naqsha
 * (render.fx.key) istemal karta hai; seo.key mein rakha jata hai (akeli Short ka seo bhi yahi karta hai).
 *
 * Owner ki likhai kaise pehchani jati hai: seo ke saath robot ka apna matn bhi rakha jata hai — seo.auto_titles[]
 * aur seo.auto_description. Jo title / description us se alag hai woh owner ka hai (alag se koi nishan nahi: yahi ek
 * sach hai, dashboard bhi yahi mila kar dekhe). Robot ka matn wapas chahiye: POST /api/videos/:id/choose
 * { reset: 'title' | 'description' }; description ke liye us ka khana khaali kar ke Save bhi yahi karta hai (beforeEdit).
 * AI ke jawab ke zaroori hisse seo.ai mein rehte hain, taake description dobara jori ja sake aur AI se na poochhna pare.
 *
 * Purana record (jis par key / ai nahi): us ke titles aur description jaise hain waise rehte hain; description ke
 * chapters ke waqt aur credits ki lines taza hoti hain. Us par "script wohi hai" tab tak mana jata hai jab tak script
 * pichhli mukammal run (ready_at) ke baad na likhi gayi ho.
 */
const T = require('./seotext');

const isStr = (x) => typeof x === 'string';
/** Script ka nishan: wohi jo lib/fx.js ka naqsha istemal karta hai (lines ke lafz badlein to nishan badalta hai) */
const scriptKey = (video) => require('./fx').keyOf(video?.script?.lines || []);

// AI ke jawab ke woh hisse jin se description, doosri zuban ka matn aur Shorts ka matn dobara jorte hain
const AI_KEEP = ['description', 'line_urdu', 'learn', 'hashtags', 'shorts', 'hindi_title', 'hindi_description', 'hindi', 'english_title', 'english_description', 'english', 'hindi_dropped', 'tr'];
const clip = (x, deep = 0) => {
  if (isStr(x)) return x.slice(0, 6000);
  if (Array.isArray(x)) return deep > 3 ? [] : x.slice(0, 12).map((y) => clip(y, deep + 1));
  if (x && typeof x === 'object') return deep > 3 ? null : Object.fromEntries(Object.entries(x).slice(0, 12).map(([k, v]) => [k, clip(v, deep + 1)]));
  return x;
};
/** AI ke jawab d ka woh hissa jo record par rakha jata hai (seo.ai) */
function aiOf(d) {
  const out = {};
  for (const k of AI_KEEP) if (d && d[k] != null && d[k] !== '') out[k] = clip(d[k]);
  return out;
}

/** Purana record (seo.key nahi): script pichhli mukammal run ke baad likhi gayi ho to rakha hua SEO purani script ka hai */
function scriptAfterReady(video) {
  const written = Date.parse(video?.steps?.script?.at || '');
  const ready = Date.parse(video?.ready_at || '');
  return Number.isFinite(written) && Number.isFinite(ready) && written > ready;
}

/**
 * Is run mein kya karna hai. opts (run.js make se): redo = "Redo SEO" maanga gaya (make from seo), scriptNew = isi run
 * mein script dobara likhi gayi. wapas: { old, key, same, redo } — same = rakha hua SEO isi script ka hai.
 */
function plan(video, { redo = false, scriptNew = false } = {}) {
  const old = Array.isArray(video?.seo?.titles) && video.seo.titles.length ? video.seo : null;
  const key = scriptKey(video);
  let same = Boolean(old) && !scriptNew;
  if (same) same = old.key ? old.key === key : !scriptAfterReady(video);
  return { old, key, same, redo: Boolean(redo) };
}

/** Robot ke abhi bane hue seo par: script ka nishan, AI ke jawab ke zaroori hisse aur robot ka apna matn rakh do */
function stamp(seo, { d, video } = {}) {
  seo.key = scriptKey(video);
  seo.ai = aiOf(d);
  seo.auto_titles = [...(Array.isArray(seo.titles) ? seo.titles : [])];
  seo.auto_description = isStr(seo.description) ? seo.description : '';
  return seo;
}

/** Owner ne kya likha (robot ke matn se alag): { titles: { number: matn }, description: matn | null } */
function ownerEdits(seo) {
  const out = { titles: {}, description: null };
  if (!seo) return out;
  (Array.isArray(seo.titles) ? seo.titles : []).forEach((t, i) => {
    if (isStr(t) && t.trim() && isStr(seo.auto_titles?.[i]) && seo.auto_titles[i] !== t) out.titles[i] = t;
  });
  if (isStr(seo.description) && seo.description.trim() && isStr(seo.auto_description) && seo.auto_description !== seo.description) out.description = seo.description;
  return out;
}

const TIME = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s+\S/; // "00:40 Naam"
// Credits ki woh lines jo clips / music badalne se badalti hain (lib/seotext.js creditsBlock inhi shaklon mein likhta hai)
const CREDIT = [
  { name: 'footage', is: (l) => /^Footage: /.test(l) },
  { name: 'photos', is: (l) => /^Photos \(Wikimedia Commons\): /.test(l) },
  { name: 'music', is: (l) => /^Music: /.test(l) },
];
/** Lines mein chapters ka pehla hissa (teen ya zyada lagataar "mm:ss naam"): [shuru, aakhir) ya null */
function timesRun(rows) {
  for (let i = 0; i < rows.length; i++) {
    if (!TIME.test(rows[i])) continue;
    let j = i;
    while (j < rows.length && TIME.test(rows[j])) j++;
    if (j - i >= 3) return [i, j];
    i = j;
  }
  return null;
}
/** Nayi credit line kahan jaye: credits ki aakhri line ke baad → "Sources:" ke hisse ke baad → aakhir ke hashtags se pehle → aakhir mein */
function creditSpot(rows) {
  let last = -1;
  rows.forEach((l, n) => {
    if (CREDIT.some((k) => k.is(l))) last = n;
  });
  if (last < 0) {
    const s = rows.findIndex((l) => /^Sources:\s*$/.test(l));
    if (s >= 0) {
      last = s;
      while (last + 1 < rows.length && rows[last + 1].trim() && !/^#\S/.test(rows[last + 1])) last++;
    }
  }
  if (last >= 0) return { at: last + 1, put: (now) => [now] };
  let end = rows.length;
  while (end > 0 && !rows[end - 1].trim()) end--;
  let tags = end;
  while (tags > 0 && /^#\S/.test(rows[tags - 1].trim())) tags--;
  if (tags < end) return { at: tags, put: (now) => [now, ''] };
  return { at: end, put: (now) => (end > 0 ? ['', now] : [now]) };
}

/**
 * Rakhi hui description (owner ki likhi hui, ya purane record ki) ke andar sirf woh lines taza karo jo dobara render se
 * badalti hain; baqi matn ko haath nahi lagta.
 *   chapters: lines robot ki hon (robot ke pichhle matn jaisi) to nayi lines; warna ginti wohi ho to naam jaise likhe
 *             hain waise, sirf waqt naye; ginti bhi alag ho to nahi chhedte (owner ne apne chapters likhe hain).
 *   credits : "Footage:", "Photos (Wikimedia Commons):" aur "Music:" ki line nayi; jis ki ab zaroorat nahi woh hat
 *             jati hai; jo line pehle thi hi nahi aur ab zaroori hai (naya photo, naya music) woh credits ke saath jur
 *             jati hai. Jo line robot ke pichhle matn mein thi aur owner ne khud hatayi, woh wapas nahi aati.
 *   hadd    : koi tabdeeli description ko 4,900 huroof se lamba kare to woh tabdeeli nahi hoti (owner ka matn nahi katta).
 * oldAuto = robot ki pichhli description (na ho: purana record). wapas: { text, changed: [kya hua, log ke liye] }
 */
function refreshDescription(text, { video, oldAuto } = {}) {
  let rows = String(text ?? '').split('\n');
  const before = isStr(oldAuto) ? oldAuto.split('\n') : null;
  const changed = [];
  const max = Math.max(T.LIMITS.description_keep, rows.join('\n').length);
  const put = (next, note) => {
    if (next.join('\n').length > max) return void changed.push(`${note}: nahi (description ${T.LIMITS.description_keep} huroof se lambi ho jati)`);
    rows = next;
    changed.push(note);
  };
  const fresh = T.chaptersBlock(video).split('\n').filter(Boolean);
  const at = timesRun(rows);
  if (at && fresh.length) {
    const mine = rows.slice(at[0], at[1]);
    const was = before ? timesRun(before) : null;
    const robots = Boolean(was) && before.slice(was[0], was[1]).join('\n') === mine.join('\n');
    const next = robots ? fresh : mine.length === fresh.length ? mine.map((l, i) => l.replace(/^\s*\S+/, fresh[i].split(' ')[0])) : null;
    if (!next) changed.push('chapters nahi chhede (ginti alag hai: owner ke apne likhe hue)');
    else if (next.join('\n') !== mine.join('\n')) put([...rows.slice(0, at[0]), ...next, ...rows.slice(at[1])], robots ? 'chapters' : 'chapters ke waqt');
  }
  const credits = T.creditsBlock({ video }).split('\n');
  for (const k of CREDIT) {
    const now = credits.find(k.is) || '';
    const i = rows.findIndex(k.is);
    if (i >= 0 && now) {
      if (rows[i] !== now) put(rows.map((l, n) => (n === i ? now : l)), `${k.name} ka credit`);
    } else if (i >= 0) {
      put(rows.filter((l, n) => n !== i), `${k.name} ka credit hataya (ab zaroorat nahi)`);
    } else if (now && before && before.some(k.is)) {
      changed.push(`${k.name} ka credit owner ne hataya hua hai: wapas nahi jora`);
    } else if (now) {
      const spot = creditSpot(rows);
      put([...rows.slice(0, spot.at), ...spot.put(now), ...rows.slice(spot.at)], `${k.name} ka credit (nayi line)`);
    }
  }
  return { text: rows.join('\n'), changed };
}

/**
 * Lambi video ke saath bane Short ki rakhi hui description (steps/seo.js shortTexts: "<matn>\n<lambi video ka
 * title>\n<Music: …>\n#Shorts …") mein sirf woh lines taza karo jo baad mein badalti hain:
 *   title  — jo line `olds` (pichhle titles) mein se kisi ke barabar ho woh ab `title` (abhi chuna hua title)
 *   credit — diya ho (string): "Music:" ki line yeh credit; khaali ho to line hat jati hai; line thi hi nahi aur credit
 *            hai to "#Shorts" wali line se pehle jurti hai (music ka CC BY credit lazmi hai). undefined = chhedo mat.
 * Baqi matn jaisa hai waisa.
 */
function shortLines(text, { olds = [], title = '', credit } = {}) {
  const was = new Set((Array.isArray(olds) ? olds : [...olds]).filter((t) => isStr(t) && t.trim()));
  let had = false;
  const rows = String(text ?? '').split('\n').flatMap((l) => {
    if (isStr(credit) && /^Music: /.test(l)) {
      had = true;
      return credit ? [credit] : [];
    }
    return title && was.has(l) ? [title] : [l];
  });
  if (isStr(credit) && credit && !had) {
    const at = rows.findIndex((l) => /^#Shorts\b/.test(l));
    rows.splice(at >= 0 ? at : rows.length, 0, credit);
  }
  return rows.join('\n');
}

/**
 * "Redo SEO": robot ke naye seo par owner ka haath se likha hua title / description wapas rakh do (pichhle seo `old` se,
 * jo isi script ka hai) aur chunao bhi: chuna hua title wohi number jab woh owner ka likha hua ho, warna wohi matn naye
 * titles mein mile to woh, warna pehla; chuna hua thumbnail wohi number jab tak us number ka thumbnail maujood ho (woh
 * pichhla thumbnail hi naye seo mein rakha gaya ho to wohi thumbnail, us ka number jo bhi ho).
 * seo par stamp() ho chuka ho (auto_titles / auto_description = robot ka naya matn). wapas: kya kya rakha gaya (log ke liye).
 */
function carry(seo, old, { video } = {}) {
  const kept = [];
  const e = ownerEdits(old);
  for (const [n, text] of Object.entries(e.titles)) {
    const i = Number(n);
    if (i > 2) continue;
    while (seo.titles.length <= i) {
      const t = seo.titles[seo.titles.length - 1] || text;
      seo.titles.push(t);
      seo.auto_titles.push(t);
    }
    seo.titles[i] = text;
    kept.push(`title ${i + 1}`);
  }
  if (e.description != null) {
    seo.description = refreshDescription(e.description, { video, oldAuto: old.auto_description }).text;
    kept.push('description');
  }
  const was = old.chosen_title || 0;
  seo.chosen_title = e.titles[was] != null && was < seo.titles.length ? was : Math.max(0, seo.titles.indexOf(old.titles?.[was]));
  // pichhla thumbnail hi rakha gaya ho (AI aaj kam tasveerein bana saka): wohi thumbnail, chahe us ka number khisak gaya ho
  const pick = Array.isArray(old.thumbnails) ? old.thumbnails[old.chosen_thumb || 0] : null;
  const same = pick?.url ? (seo.thumbnails || []).findIndex((t) => t?.url === pick.url) : -1;
  seo.chosen_thumb = same >= 0 ? same : (old.chosen_thumb || 0) < (seo.thumbnails || []).length ? old.chosen_thumb || 0 : 0;
  return kept;
}

/**
 * Robot ka matn yaad rakh lo (auto_titles / auto_description), agar record par pehle se nahi: purane record par jo ab
 * likha hai wohi robot ka mana jata hai (us se pehle ki likhai pehchani nahi ja sakti).
 */
function remember(seo) {
  if (!seo || typeof seo !== 'object') return seo;
  if (!Array.isArray(seo.auto_titles)) seo.auto_titles = [...(Array.isArray(seo.titles) ? seo.titles : [])];
  if (!isStr(seo.auto_description)) seo.auto_description = isStr(seo.description) ? seo.description : '';
  return seo;
}

/**
 * Dashboard ka "choose" route (api/index.js), owner ke likhne se PEHLE:
 *   - robot ka matn yaad rakh lo (remember);
 *   - robot ka matn wapas: body.reset = 'title' | 'description' (ya dono ki list); description ke liye khaali
 *     description bhi (khana khaali kar ke Save). Khaali description ki jagah body mein robot ka matn rakh diya jata
 *     hai, taake route ki agli line khaali na likhe. Khaali title par kuch nahi hota (route use pehle hi nahi maanta:
 *     dashboard khaali title save nahi karta), is liye title ke liye sirf reset.
 * Title us number par wapas aata hai jo is request ke baad chuna hua hoga (body.title_index, warna chosen_title).
 */
function beforeEdit(seo, body) {
  if (!seo || typeof seo !== 'object') return;
  remember(seo);
  const titles = Array.isArray(seo.titles) ? seo.titles : [];
  if (!body || typeof body !== 'object') return;
  const reset = new Set([].concat(body.reset ?? []).map(String));
  const blank = (x) => isStr(x) && !x.trim();
  if (blank(body.description)) reset.add('description');
  if (reset.has('title')) {
    const i = body.title_index != null ? Math.max(0, Math.min(titles.length - 1, Number(body.title_index) || 0)) : seo.chosen_title || 0;
    if (isStr(seo.auto_titles[i]) && seo.auto_titles[i] && i < titles.length) titles[i] = seo.auto_titles[i];
  }
  if (reset.has('description') && seo.auto_description) {
    seo.description = seo.auto_description;
    if (blank(body.description)) body.description = seo.auto_description;
  }
}

module.exports = { plan, stamp, remember, ownerEdits, carry, refreshDescription, shortLines, beforeEdit, aiOf, scriptKey, timesRun, AI_KEEP };
