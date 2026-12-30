'use strict';
/** Qadam 7 — SEO pack: titles, description (chapters + sources + credits ke saath), tags, thumbnails (3) */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { llmJson } = require('../lib/llm');
const Suggest = require('../lib/suggest'); // log YouTube par kya likhte hain
const T = require('../lib/seotext'); // description, tags, hashtags ka jor
const Titles = require('../lib/seotitles'); // asal phrase sach ho, titles insaan ke likhe hue lagein
const Keep = require('../lib/seokeep'); // video dobara chale to owner ke faisle aur likhai mehfooz rahe
const { checkTitles } = require('../lib/titlecheck'); // title ka wada narration mein poora hai? (2026-12-18)
const Shop = require('../lib/shop'); // "Buy it here": only the owner's own links (Settings → Shop links)
const prompts = require('../lib/prompts');
const { makeThumb, pickScenes, sceneCandidates, realFrames, heroPicks } = require('../lib/thumb');
const { putFile, downloadTo } = require('../lib/files');
const { fetchTo } = require('../lib/stock');
const { byId, playlistOf } = require('../lib/categories');
const { isShort } = require('../lib/state');
const { withTmp, log, ROOT, MOCK } = require('../lib/core');

const tagsWithin = (tags, limit = 450) => {
  const out = [];
  let n = 0;
  for (const t of tags.map((x) => String(x).trim()).filter(Boolean)) {
    if (n + t.length + 1 > limit) break;
    out.push(t);
    n += t.length + 1;
  }
  return out;
};

/** Lafzon ki saada shakal: sirf A–Z aur 0–9, beech mein ek space */
const plainUp = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
/**
 * Thumbnail ke lafz sirf jagah ka naam hon ("MASJID AL-HARAM") to un mein koi kashish nahi (naam patti mein bhi likha
 * hota hai): naam ke saath "KI KAHANI" laga do. Purana "KA RAAZ?" (raaz / khauf ka lehja) is channel par kabhi nahi.
 */
function hookText(text, names = []) {
  return text; // Hacky Tips: thumbnail words stay as written
}
/** Thumbnail ke lafz max harfon ke andar, poore lafzon par (lafz beech se nahi katta: "…JANA MA") */
function cutWords(text, max = 30) {
  const t = String(text || '').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max + 1);
  return (/\s/.test(head) ? head.replace(/\s+\S*$/, '').trim() : '') || t.slice(0, max); // ek hi lamba lafz: harfon par
}

/**
 * Thumbnail ke lafz adab ke saath, ASCII mein ((SAW) / (AS) / (RA)): thumbnail ka font ﷺ nahi likhta. Thumbnail ke lafz
 * aksar BARE harfon mein ("YUSUF KA KHWAB") aur adab bare harfon wala naam nahi pehchanta: pehle Title Case, adab, phir
 * wapas bare harf. 30 harfon mein na samaye to aakhri lafz hatao (honorific kabhi naam se alag nahi katta).
 */
function thumbText(text, ambiguous = new Set(), max = 30) {
  const t = String(text || '').replace(/[^\x20-\x7E]/g, '').replace(/([A-Za-z])\1{2,}/g, '$1$1').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const caps = /[A-Z]/.test(t) && t === t.toUpperCase();
  const words = (caps ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : t).split(' ');
  let out = words.join(' ');
  while (out.length > max && words.length > 1) {
    words.pop();
    out = words.join(' ');
  }
  return cutWords(caps ? out.toUpperCase() : out, max);
}

/**
 * Adab (lib/adab.js) AI ke SEO jawab par: titles, description, "Is video mein", Shorts ke titles, pinned comment, end
 * tease (Roman: ﷺ / (AS) / (RA)), Urdu likhai ki line (صلی اللہ علیہ وسلم …) aur Hindi title / description. Jis video
 * mein usi naam ka koi aur shakhs bhi ho (Muhammad Bin Qasim) us mein naam par sirf "Hazrat" / laqab ke saath (ambiguity).
 */
function withAdab(d) {
  return d; // Hacky Tips: no honorifics
}
function oldAdab(d, video) {
  const r = (t) => t;
  if (Array.isArray(d.titles)) d.titles = d.titles.map(r);
  for (const k of ['description', 'pinned_comment', 'end_tease']) d[k] = r(d[k]);
  if (Array.isArray(d.learn)) d.learn = d.learn.map(r);
  if (Array.isArray(d.shorts)) d.shorts = d.shorts.map((x) => (x && typeof x === 'object' ? { ...x, title: r(x.title), description: r(x.description) } : x));
  return d;
}

// Description ka jor lib/seotext.js mein hai: pehli do lines (jo viewer sab se pehle dekhta hai) → khulasa → "Is video
// mein" → chapters (list wali video mein har cheez ka apna) → subscribe → sources aur licence ke credits → hashtags.
function buildDescription({ d, video, settings, shop = '' }) {
  return T.description({ d, video, settings, shop });
}

/* ------------------------------------------------------------ thumbnail par kis ki tasveer aa sakti hai */

// Cheez ki qism record mein na ho (clip ka tareeqa 6 se pehle ki video): "kahan / kya hai" ke lafz insaan ka pata dete hain
const PERSON = /\b(born|died|scientist|physicist|inventor|engineer|king|queen|emperor|empress|sultan|ruler|president|prime minister|minister|politician|leader|general|soldier|pilot|captain|actor|actress|singer|poet|writer|author|painter|businessman|billionaire|founder|player|cricketer|criminal|killer|murderer|spy|saint|scholar|doctor|explorer|journalist|activist|lawyer|judge|astronaut|mountaineer|commander|admiral|colonel|dictator|governor|senator|mayor|prince|princess|nawab|athlete|boxer|wrestler|footballer|musician|architect|professor|philosopher)\b/i;

/**
 * Video kis cheez ke baare mein hai — sirf usi ki asli tasveer thumbnail par aa sakti hai (daire mein, patti mein, upar
 * naam ki patti mein, AI ke saath bheji jane wali tasveer mein). Asli test (2026-12-14, mausam wali video "Sardi Kahan
 * Gayi?"): dairon mein Imran Khan aur Shehbaz Sharif aa gaye, jin ka zikr ek ek line mein tha. Mausam ki video par
 * siyasatdan ka chehra dekhne wale ko dhoka deta hai (YouTube ki thumbnail policy isi ko "misleading" kehti hai).
 *   cheez  — us ki kam se kam 3 lines hon AUR video ki 10% lines
 *   insaan — video usi ke baare mein ho: video ki 25% lines. Qism visuals.subjects[].kind se (clip ka tareeqa 6);
 *            purane record mein na ho to "where" ke lafzon se (PERSON).
 * wapas: { total, lines(name), isPerson(name), about(name) } — naam lafz ba lafz (do naam ek ginti nahi hote: "Pakistan"
 * aur "2022 Pakistan floods" alag cheezein hain).
 */
function subjectBars(video) {
  const total = Math.max(1, (video.script?.lines || []).length || (video.visuals?.lines || []).length);
  const tagged = new Map(); // record mein ginti na ho to lines se
  for (const v of video.visuals?.lines || []) if (v?.subject) tagged.set(plainUp(v.subject), (tagged.get(plainUp(v.subject)) || 0) + 1);
  const info = new Map();
  for (const s of video.visuals?.subjects || []) {
    if (!s?.name) continue;
    const kind = String(s.kind || '').toLowerCase();
    const n = s.lines === undefined || s.lines === null || s.lines === '' ? NaN : Number(s.lines);
    info.set(plainUp(s.name), { lines: Number.isFinite(n) ? n : tagged.get(plainUp(s.name)) || 0, person: kind ? kind === 'person' : PERSON.test(String(s.where || '')) });
  }
  const of = (name) => info.get(plainUp(name));
  return {
    total,
    lines: (name) => of(name)?.lines || 0,
    isPerson: (name) => Boolean(of(name)?.person),
    about: (name) => {
      const x = of(name);
      return Boolean(x) && x.lines >= 3 && x.lines / total >= (x.person ? 0.25 : 0.1);
    },
  };
}

/* ------------------------------------------------------------ ginti wali video (list) */

/**
 * Video ke apne title (SEO ke titles se pehle ke): script ka, phir idea ke. Script ne title badla ho (title_changed:
 * research ne idea ka dawa nahi mana) to idea ke title nahi — un ki ginti ("7 ajeeb qanoon") woh video nahi deti
 * (lib/seotitles.js aur lib/suggest.js bhi yahi karte hain).
 */
const ownTitles = (video) => {
  const s = video.script || {};
  return [s.title_working, ...(s.title_changed && s.title_working ? [] : [video.idea?.title_roman, video.idea?.title_en])];
};

// Title ka woh number jo ginti nahi: us ke baad waqt / miqdar / mahine ka lafz ("3 AM", "7 din", "20 crore", "14 August") ya us se pehle naam ("Apollo 13")
const UNIT_AFTER = new Set(
  'am pm baje saal sal saalon year years din dino day days ghante ghanta ghanton hour hours minute minutes min second seconds sec mahine mahina month months hafte hafta week weeks sadi century km kilometer kilometre meter metre feet foot ft mile miles inch crore lakh lac hazar hazaar million billion trillion arab percent feesad fisad rupay rupaye rupees rs dollar dollars ton kg kilo degree degrees january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'.split(' '),
);
const NAME_BEFORE = new Set('apollo flight boeing airbus area part episode ep chapter season sector block phase mission route highway channel class level number no war version model type gen iphone galaxy'.split(' '));
// Jorne wale lafz: ginti ke foran baad in mein se koi aaye to number kisi naam ka hissa hai ("Chandrayaan 3 Ka Raaz");
// title se thumbnail ke lafz lete waqt (afterCount) bhi inhi par rukte hain
const CONNECT = new Set('JO JIN JIS JINHEIN JAHAN JAB KE KI KA KO MEIN SE PAR NE TAK BAAD PEHLE AUR YA HAI HAIN THA THI KYA KYUN KAISE KAB KAHAN KAUN KIS IN OF THE THAT WHERE WHICH WHO YOU AND OR FOR TO FROM AT ON BY IS ARE WAS WERE WITH'.split(' '));

/**
 * Title mein list ki ginti: "Pakistan ki 5 khaufnak jagahein" → 5; na ho to 0. 3 se 25 tak ka akela number jis ke baad
 * woh cheez aaye jo gini ja rahi hai ("5 Khaufnak Jagahein"), ya jis se pehle "Top" ho. Ginti nahi: waqt, miqdar ya
 * tareekh ("3 AM", "20 crore", "14 August", "9/11", "5th"), naam ka hissa ("Apollo 13", "MH 17", "F-16", "MH370",
 * "Chandrayaan 3 Ka Raaz"), "5-Star". want di ho aur kisi title mein wohi number ho to wohi (video ki fehrist ki
 * lambai), warna pehla. Shak ho to 0: ghalat bara number thumbnail par sab se buri ghalti hai, aam naqsha nahi.
 */
function titleCount(titles, want = 0) {
  const found = [];
  for (const t of titles) {
    const s = String(t || '');
    const mixed = /[a-z]/.test(s); // poora title bare harfon mein ho to "MH 17" wala qaida nahi lagta
    for (const m of s.matchAll(/\d+/g)) {
      const n = Number(m[0]);
      const head = s.slice(0, m.index);
      const tail = s.slice(m.index + m[0].length);
      if (m[0].length > 2 || n < 3 || n > 25) continue;
      if (/\w$|\d[./:,-]$/.test(head) || /^(?:\w|[./:,-]\d|[%°])/.test(tail)) continue;
      const before = (/([A-Za-z]+)[\s-]*$/.exec(head) || [])[1] || '';
      const after = (/^\s*([A-Za-z]+)/.exec(tail) || [])[1] || '';
      if (UNIT_AFTER.has(after.toLowerCase()) || NAME_BEFORE.has(before.toLowerCase())) continue;
      if (before.toLowerCase() !== 'top') {
        if (mixed && /^[A-Z]{1,4}$/.test(before)) continue; // "MH 17", "F-16": bare harfon ka code
        if (!after || CONNECT.has(after.toUpperCase())) continue; // ginti ke baad gini jane wali cheez nahi
      }
      found.push(n);
    }
  }
  return (want && found.includes(want) ? want : found[0]) || 0;
}

/** Do naam ek hi cheez ke? Barabar, ya ek ke sab lafz doosre mein ("Lahore Fort" aur "Sheesh Mahal Lahore Fort"; ek lafz ka naam sirf lamba ho to: "Titanic") */
function sameThing(a, b) {
  const A = plainUp(a).split(' ').filter(Boolean);
  const B = plainUp(b).split(' ').filter(Boolean);
  if (!A.length || !B.length) return false;
  if (A.join(' ') === B.join(' ')) return true;
  const [s, l] = A.length <= B.length ? [A, B] : [B, A];
  return (s.length >= 2 || s[0].length >= 6) && s.every((w) => l.includes(w));
}

/**
 * Ginti wali video (list) ki pehchan. wapas: null, ya { count, by, items: [{ n, name, subject, names, lines }] }:
 *   by 'items' — video ke andar ki fehrist (render.fx.items, lib/fx.js: [{ line, n, name, sub }]) 3 ya zyada cheezon
 *                ki ho. Har cheez ka asli number (n) maloom hai; us ka subject = us ki lines (elaan se agli cheez ke
 *                elaan tak) par sab se zyada aane wali asli cheez, na ho to naam se milti hui.
 *   by 'title' — fehrist nahi bani: title mein ginti ho aur video mein 3 ya zyada asli cheezein (visuals.subjects)
 *                hon. Kis ka kaun sa number hai maloom nahi (n: null): thumbnail par pattiyon ke number nahi lagte.
 * count = thumbnail ka bara number: title wala (dekhne wale se wada wohi hai), na ho to fehrist ki lambai.
 * names = us cheez ke sab naam (tasveer dhoondne ke liye); lines = us ki script lines.
 * Insaan (subjectBars): fehrist ki cheez ka subject sirf tab jab woh cheez khud wohi insaan ho (naam mile) — kisi jagah
 * ke hisse mein siyasatdan ka zikr us jagah ki tasveer nahi. Title wale raaste par cheez wohi jis ki 3 ya zyada lines
 * hon, aur insaan sirf jab video ki 25% lines us ki hon.
 * Akeli Short (record par kind: 'short') kabhi ginti wali video nahi: us ki thumbnail banti hi nahi (steps/short.js seo),
 * chahe us ke title mein ginti ho ("5 ajeeb qanoon") aur us mein teen asli cheezein hon.
 */
function listInfo(video, titles = []) {
  if (isShort(video)) return null;
  const own = [...ownTitles(video), ...titles];
  const bars = subjectBars(video);
  const subjects = (video.visuals?.subjects || []).filter((s) => s && s.name);
  const fx = (Array.isArray(video.render?.fx?.items) ? video.render.fx.items : [])
    .map((x) => ({ line: String(x?.line || ''), n: Number(x?.n), name: String(x?.name || '').trim() }))
    .filter((x) => Number.isInteger(x.n) && x.n >= 1 && x.name);
  if (fx.length >= 3) {
    const lines = video.script?.lines || [];
    const at = new Map(lines.map((l, i) => [l.id, i]));
    const subjectOf = new Map((video.visuals?.lines || []).map((v) => [v.id, String(v.subject || '').trim()]));
    const starts = fx.map((x) => (at.has(x.line) ? at.get(x.line) : -1));
    const items = fx.map((x, k) => {
      const ids = [];
      if (starts[k] >= 0) {
        const next = Math.min(lines.length, ...starts.filter((s) => s > starts[k]));
        for (let j = starts[k]; j < next && !(j > starts[k] && lines[j].section === 'outro'); j++) ids.push(lines[j].id);
      }
      const tally = new Map();
      for (const id of ids) {
        const sub = subjectOf.get(id);
        if (sub && !(bars.isPerson(sub) && !sameThing(sub, x.name))) tally.set(sub, (tally.get(sub) || 0) + 1);
      }
      const subject = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] || subjects.find((s) => sameThing(s.name, x.name))?.name || '';
      const names = subject ? [...new Set([subject, ...subjects.filter((s) => sameThing(s.name, subject)).map((s) => s.name)])] : [];
      return { n: x.n, name: x.name, subject, names, lines: ids };
    });
    return { count: titleCount(own, items.length) || items.length, by: 'items', items };
  }
  const count = titleCount(own);
  if (!count) return null;
  const all = []; // ek hi cheez ke do naam ek ginti
  for (const s of subjects.filter((x) => Number(x.lines) > 0)) {
    const g = all.find((x) => x.names.some((nm) => sameThing(nm, s.name)));
    if (g) {
      g.lines += Number(s.lines);
      g.names.push(s.name);
      g.person = g.person || bars.isPerson(s.name);
    } else all.push({ name: s.name, names: [s.name], lines: Number(s.lines), person: bars.isPerson(s.name), at: all.length });
  }
  // list ki cheez wohi jis par video waqai baat karti hai: ek do lines mein aane wala naam (ya siyasatdan) list ki cheez nahi
  const groups = all.filter((g) => g.lines >= 3 && (!g.person || g.lines / bars.total >= 0.25));
  // ginti cheezon se bohat zyada ho ("12 log" wali khabar jis mein 3 jaghon ka zikr hai) to yeh list nahi — siwaye top-10 andaz ki category ke
  if (groups.length < 3 || (byId(video.idea?.category).style !== 'top10' && count > groups.length * 2)) return null;
  const keep = [...groups].sort((a, b) => b.lines - a.lines).slice(0, count).sort((a, b) => a.at - b.at);
  const linesOf = (names) => (video.visuals?.lines || []).filter((v) => names.some((nm) => plainUp(nm) === plainUp(v.subject))).map((v) => v.id);
  return { count, by: 'title', items: keep.map((g) => ({ n: null, name: g.name, subject: g.name, names: g.names, lines: linesOf(g.names) })) };
}

/** Title ke woh lafz jo ginti ke foran baad aate hain: "Pakistan Ki 5 Khaufnak Jagahein - …" → "KHAUFNAK JAGAHEIN" (3 tak, jorne wale lafz par ruk kar) */
function afterCount(titles, count) {
  for (const t of titles) {
    const m = new RegExp(`(?:^|[^\\w])${Number(count)}\\s+([^|:?!()\\[\\]\\-–—,.]+)`).exec(String(t || ''));
    const out = [];
    // "10 Sab Se Zehreelay Janwar": "SE" jorne wala lafz hai, us par rukte to sirf "SAB" bachta — shuru ka "SAB SE" hata do
    for (const w of m ? plainUp(m[1]).replace(/^SAB SE /, '').split(' ').filter(Boolean) : []) {
      if (out.length >= 3 || (out.length && CONNECT.has(w))) break;
      out.push(w);
    }
    if (out.length) return out.join(' ');
  }
  return '';
}

/**
 * List wali thumbnail ke lafz. Bara number alag chhapta hai, is liye lafzon mein se ginti aur shuru ka "TOP" nikal
 * jata hai ("TOP 5 KHAUFNAK JAGAHEIN" → "KHAUFNAK JAGAHEIN"). Kuch na bache, lafz sirf kisi cheez ka naam hon
 * (hookText ka "… KI KAHANI" bhi), ya 4 se zyada lafz hon (number ke saath chhote par jate hain), to title ke woh lafz
 * jo ginti ke baad aate hain; title mein bhi na hon to pehle 4 lafz.
 */
function listWords(text, count, titles = [], names = []) {
  const words = String(text || '').toUpperCase().trim().split(/\s+/).filter(Boolean).filter((w, i) => w.replace(/[^A-Z0-9]/g, '') !== String(count) && !(i === 0 && w === 'TOP'));
  const out = words.join(' ');
  const copied = prompts.LIST_EXAMPLES.some((x) => plainUp(x) === plainUp(out)); // prompt ki misal hi jawab ban gayi
  const bare = !plainUp(out) || copied || words.length > 4 || names.some((n) => plainUp(n) && [plainUp(n), `${plainUp(n)} KI KAHANI`].includes(plainUp(out)));
  return (bare ? afterCount(titles, count) : out) || (copied ? '' : words.slice(0, 4).join(' ')) || 'DEKHIYE';
}

/**
 * Teen thumbnails banata aur storage mein rakhta hai. wapas: { thumbs, kept } (kept: kuch bhi na bana to keep ke pichhle thumbnails).
 * Naya roop (package C): har thumbnail par video ka ek AI manzar poori screen par (jo video mein pehle se hai —
 * visuals.lines[].shots, kind 'image', ai: true; NAYI AI tasveer nahi banti), code se likha chhota title, har thumbnail
 * par wahi sabz-sunehri frame, logo aur channel ka naam (settings.channel.name). Teen shaklein: lafz neeche-baayein /
 * beech mein / upar-baayein, teeno par alag manzar (lib/thumb.js pickScenes: pehla hook line ka). Manzar na ho (ya utre
 * nahi, ya MOCK) to saada sabz-sunehri geometric pas-e-manzar. Koi chehra / asli insaan ki tasveer / laal daira nahi.
 * Yahan ki koi nakaami video nahi rokti: jo thumbnail na ban sake woh chhoot jati hai.
 * texts: teen hook lafz; keep: pichhle thumbnails (makeSeo deta hai); titles, scenes, info ab kaam nahi aate.
 */
async function makeThumbs({ video, settings, texts, keep = [], dry = false }) {
  const thumbs = [];
  await withTmp(async (dir) => {
    // HERO roop (2026-12-23, malik ne asli roop bhi rad kiya): har thumbnail EK janwar — AI us ka sab se hairan kun sach do
    // tukron mein likhta hai, Gemini ki aankh us ki clips se chehre wala frame aur sar ka dabba chunti hai (lib/thumb.js
    // heroPicks). Jo thumbnail is tarah na ban sake woh asli roop mein (realFrames), woh bhi nahi to purane poster.
    const heroes = await heroPicks(video, dir).catch((e) => (log('thumb hero', String(e.message).slice(0, 200)), []));
    const real = heroes.length >= 3 ? [] : await realFrames(video, dir).catch((e) => (log('thumb frames', e.message), []));
    const picks = pickScenes(sceneCandidates(video));
    const files = new Map(); // url → utri hui file ('' = nahi utri)
    const get = async (url) => {
      if (!files.has(url)) {
        const file = path.join(dir, `scene_${files.size}${/\.png(\?|$)/i.test(url) ? '.png' : '.jpg'}`);
        files.set(url, await fetchTo(url, file).then(() => file).catch((e) => (log('thumb scene', e.message), '')));
      }
      return files.get(url);
    };
    let logo = '';
    const localLogo = ['logo.png', 'logo.jpg', 'logo.svg'].map((f) => path.join(ROOT, 'brand', f)).find((f) => fs.existsSync(f));
    if (settings.channel.logo_url) logo = await downloadTo(settings.channel.logo_url, path.join(dir, 'logo' + (/\.svg/i.test(settings.channel.logo_url) ? '.svg' : '.png'))).catch(() => '');
    if (!logo && localLogo) logo = localLogo;
    const how = [];
    for (let i = 0; i < 3; i++) {
      const out = path.join(dir, `thumb_${i}.jpg`);
      const hp = heroes[i] || null;
      const text = hp ? hp.text : texts[i];
      const pick = picks[i];
      const fr = hp ? { file: hp.file, line: hp.line, clip: hp.clip, w: hp.w, mean: hp.mean, score: hp.quality } : real.length ? real[i % real.length] : null;
      try {
        const scene = fr ? fr.file : pick ? await get(pick.url) : '';
        await makeThumb({ scene, text, variant: i, name: settings.channel.name, logoFile: logo, out, ...(hp ? { hero: hp } : {}) });
        // dry (run.js "thumbsdry"): sirf artifact mein, storage / record / YouTube ko haath nahi
        const url = dry ? '' : await putFile(`videos/${video.id}/thumb-${i + 1}.jpg`, `file:${out}`, 'image/jpeg', { version: true });
        // GitHub par: run ke artifact "thumbnails" mein bhi (dekhne ke liye, record se alag)
        if (process.env.GITHUB_ACTIONS) {
          const keep = path.join(ROOT, '.tmp', 'thumbs');
          fs.mkdirSync(keep, { recursive: true });
          fs.copyFileSync(out, path.join(keep, `${video.id}-${i + 1}.jpg`));
        }
        thumbs.push({ url, text, variant: i, layout: hp?.used ? 'hero' : 'real', photos: [], ...(hp?.used ? { lines: hp.lines, animal: hp.animal } : {}), ...(fr ? { scene: fr.line, clip: fr.clip } : scene ? { scene: pick.line, ref: pick.url } : {}) });
        how.push(`${i + 1}: ${hp?.used ? `HERO ${hp.animal}, ` : ''}${fr ? `asli clip ${fr.line} (${fr.w}px, roshni ${fr.mean}, saaf ${Math.round(fr.score * 10) / 10})${fr.hook ? ' hook' : ''}` : scene ? `poster ${pick.line}` : 'saada pas-e-manzar'} "${text}"`);
      } catch (e) {
        log('thumb', i, e.message);
      }
    }
    log(`seo: thumbnails (${heroes.length ? 'HERO' : 'asli'} roop) — ${how.join(' | ') || 'koi nahi bani'}`);
  });
  // teeno nahi baneen (sharp / storage ki ghalti) aur pichhle thumbnails hain: wohi rahein, khaali record se behtar
  const old = keep.filter((t) => t?.url); // (nakli / khaali records nahi)
  if (!thumbs.length && old.length) {
    log(`seo: thumbnails nahi ban sakin — pichhle ${old.length} rakhe gaye`);
    return { thumbs: [...keep], kept: true };
  }
  return { thumbs, kept: false };
}

// Hashtag ka teesra lafz (prompts.seo ka qaida: mauzu · video ki qism · mauzu ka aam shoba), category ke mood se
const BROAD = { horror: 'Horror', dark: 'Mystery', suspense: 'Mystery', tech: 'Technology', calm: 'Wildlife', curious: 'Wildlife' };

/**
 * AI ke SEO jawab ki jagah sirf script se (scriptOnly: AI ka jawab nahi aaya, ya kisi kaam ka nahi): koi AI line nahi.
 * description = script ka wada (script.promise; baqi — chapters, subscribe, credits — code jorta hai); tags = woh
 * cheezein jin ke baare mein video hai (subjectBars, zyada lines wali pehle); hashtags prompt ke qaide par: mauzu,
 * #AnimalFacts, mauzu ka aam shoba. Titles Titles.settle script ke titles se banata hai (scriptTitles).
 */
function scriptAnswer(video) {
  const bars = subjectBars(video);
  const names = [...new Set((video.visuals?.subjects || []).map((s) => String(s?.name || '').trim()).filter((n) => n && bars.about(n)))].sort((a, b) => bars.lines(b) - bars.lines(a));
  const topic = names[0] || Titles.scriptPhrase(video).split(' ').slice(0, 2).join(' ');
  return {
    description: String(video.script?.promise || '').trim(),
    tags: names.slice(0, 5),
    hashtags: [T.hashtag(T.titleCase(topic)), '#AnimalFacts', `#${BROAD[byId(video.idea?.category).mood] || 'Facts'}`].filter(Boolean),
  };
}

/**
 * Naya SEO. opts (seoStep / run.js seoOrKeep se):
 *   fallback — SEO ka asal AI sawal na chale (har model 429 / masroof / atka — 2026-12-08 ko yahi hua tha — ya jawab
 *              object hi nahi, ya us mein asal hissa koi nahi) to ghalti upar nahi jati: poora SEO sirf script se banta
 *              hai (scriptAnswer), seo.by = 'fallback', log mein ek KHABARDAR line. Thumbnails phir bhi apne raaston se
 *              bante hain. Baad ka "Redo SEO" (ya agli dobara chalti run, seoStep) use AI wale SEO se badal deta hai.
 *              fallback nahi → ghalti upar (script wohi ho to seoStep / run.js seoOrKeep pichhla SEO rakhte hain).
 *              fallback = pehli dafa ya script badli (seoStep yahi bhejta hai): is liye pichhle thumbnails kabhi nahi rehte.
 *   ai: false — AI se aur YouTube ke suggestions se poochha hi nahi jata (run.js seoOrKeep ka aakhri sahara); why = kyun.
 *   ownerTitles — owner ke haath se likhe hue title ke number (0 se; seoStep "Redo SEO" par deta hai): seoStep baad mein
 *              unhein wapas rakhta hai (Keep.carry), is liye title ke mel ki jaanch (lib/titlecheck.js) un par nahi hoti.
 *              (Naam ownTitles nahi: woh isi file ka function hai — video ke apne titles — jo ginti wali video par chalta hai.)
 */
async function makeSeo(video, settings, { fallback = false, ai = true, why = '', ownerTitles = [] } = {}) {
  // Akeli Short (kind: 'short') ka apna upload text hai: ek title, do lines, hashtags — thumbnail nahi, teen titles nahi
  // (steps/short.js seo). run.js use wahin bhejta hai; koi aur rasta ghalti se yahan le aaye to bhi Short ko lambi video
  // wala SEO aur thumbnails na milen (us ka badla hua title / description bhi wahin mehfooz rehta hai).
  if (isShort(video)) return require('./short').seo(video, settings);
  // Log is mauzu ko YouTube par kin lafzon mein dhoondte hain + milte julte channels ke kaun se titles chale (lib/suggest.js:
  // muft, bina key; kuch na mile to bhi SEO banta hai). prompts.seo yeh jawab Suggest.promptFor(idea) se khud leta hai.
  const search = ai ? await Suggest.searchTerms(video, settings) : null;
  // ginti wali video? Thumbnail ke lafz aur naqsha isi se (titles se pehle: prompt ko chahiye). Pehchan na ho sake to aam thumbnails.
  let list = null;
  try {
    list = listInfo(video);
  } catch (e) {
    log(`seo: ginti wali video ki pehchan nahi ho saki (${e.message}) — aam thumbnails`);
  }
  let d = null;
  let err = ai ? null : new Error(why || 'AI se poochha nahi gaya');
  if (ai) {
    try {
      // hindiNames: Hindi subtitles ke sawal ki naamon ki likhai (render.hindi.names, lib/hindi.js) — na ho to sawal pehle jaisa
      ({ data: d } = await llmJson({ kind: 'seo', system: prompts.system(settings.channel), prompt: prompts.seo({ idea: video.idea, script: video.script, channel: settings.channel, list }), temperature: 0.8 }));
    } catch (e) {
      err = e;
    }
    if (!err && (!d || typeof d !== 'object' || Array.isArray(d))) err = new Error(`AI ka SEO jawab kisi kaam ka nahi (${Array.isArray(d) ? 'list' : d === null ? 'null' : typeof d})`);
    // object hai magar asal hissa koi nahi ({} ya { seo: { … } } — JSON ki shakal bheji nahi jati, llm.js sirf JSON mangta
    // hai): titles, description, thumbnail ke lafz sab ghaib. Is se bana SEO bhi AI ke baghair hota, bas "fallback" na kehlata.
    else if (!err && !(Array.isArray(d.titles) && d.titles.length) && !(typeof d.description === 'string' && d.description.trim()) && !(Array.isArray(d.thumb_texts) && d.thumb_texts.length)) err = new Error('AI ka SEO jawab kisi kaam ka nahi (khaali / ghalat shakal)');
  }
  const scriptOnly = Boolean(err);
  if (scriptOnly) {
    if (!fallback) throw err;
    d = scriptAnswer(video);
    log(`seo: KHABARDAR — SEO ka AI jawab nahi mila (${String(err.message || err).slice(0, 200)}) — titles, description, tags aur hashtags sirf script se bane (seo.by = fallback, koi AI line nahi); "Redo SEO" se AI wala SEO banega`);
  }
  // d.main_phrase aur d.titles jaanch kar theek (kharab hon to AI se ek dafa aur, phir script ke titles; sirf script se: seedha script ke titles)
  await Titles.settle(d, { video, settings, search, ask: scriptOnly ? null : llmJson });
  // title ka wada narration mein? (lib/titlecheck.js: ek AI sawal; ginti aur kya gina gaya, naam, jagah, asal dawa —
  // 20261217-b356 "5 … Laws" jab ke video 5 court cases sunati hai). Sirf AI wale SEO par, owner ke likhe hue titles
  // chhor kar; koi ghalti = titles jaise the.
  if (!scriptOnly) await checkTitles(d, { video, list, skip: ownerTitles, ask: llmJson });
  withAdab(d, video);
  const titles = (d.titles || []).map((t) => String(t).replace(/[<>]/g, '').trim().slice(0, 100)).filter(Boolean).slice(0, 3);
  if (!titles.length) titles.push(video.script.title_working || video.idea.title_roman);
  log(`seo: titles — ${titles.join(' | ')}`);
  // ek harf teen dafa = AI ki typing ki ghalti ("TAREEEKHI"): do kar do. Lafz / manzar object ki shakal mein aayein
  // ({ text } ya { recipe, scene }): un ka matn (titleText), "[object Object]" kabhi thumbnail par nahi
  // adab ASCII mein ((SAW) / (AS) / (RA)), BARE harfon wale lafzon par bhi: thumbText
  const thumbAmbiguous = new Set();
  const thumbTexts = (Array.isArray(d.thumb_texts) ? d.thumb_texts : []).map((t) => thumbText(Titles.titleText(t), thumbAmbiguous)).filter(Boolean);
  // AI ne teen se kam lafz diye: video ke apne title ke pehle teen lafz; ginti wali video par title ke woh lafz jo ginti ke baad aate hain
  const spare = list ? listWords('', list.count, ownTitles(video)) : (video.script?.title_working || video.idea.title_roman || 'DEKHO').split(' ').slice(0, 3).join(' ').toUpperCase();
  while (thumbTexts.length < 3) thumbTexts.push(thumbText(spare, thumbAmbiguous) || spare);
  const placeNames = (video.visuals?.subjects || []).map((x) => x.name);
  thumbTexts.forEach((t, i) => (thumbTexts[i] = hookText(t, placeNames)));
  // SEO ka sawal ab manzar (thumb_scenes) nahi maangta (2026-12-18): thumbnails video ki apni tasveeron se. Purana jawab
  // (ya imtihan) de to bhi makeThumbs tak jata hai; package C ke makeThumbs ke baad yeh line hat sakti hai.
  const thumbScenes = (Array.isArray(d.thumb_scenes) ? d.thumb_scenes : []).map((t) => Titles.titleText(t).replace(/\s+/g, ' ').trim().slice(0, 560));

  // Thumbnails (makeThumbs): har thumbnail kai tasveeron se — ginti wali video par list ki cheezein + bara number, baqi par
  // bari tasveer + daire mein doosri cheez — video ki apni tasveerein (manzar / asli jagah), phir frames.
  // Thumbnails ki koi ghalti video nahi rokti: titles aur description phir bhi bante hain, pichhle thumbnails (hon to) rehte hain.
  // Pichhle thumbnails sirf isi script ke reh sakte hain: fallback = pehli dafa ya script badli (seoStep / run.js) — tab
  // rakhe hue thumbnails purani script ke hook aur manzar dikhate, is liye kabhi nahi. Aur un mein se woh bhi nahi jin
  // par "Replace clip" se hatayi hui tasveer hai (remakeWhy ne isi wajah se naya SEO maanga ho to woh dobara na aaye).
  const gone = removedPhotos(video);
  const keep = fallback ? [] : (Array.isArray(video.seo?.thumbnails) ? video.seo.thumbnails : []).filter((t) => t && !showsRemoved(t, gone));
  let thumbs = [];
  let keptThumbs = false;
  try {
    ({ thumbs, kept: keptThumbs } = await makeThumbs({ video, settings, titles, texts: thumbTexts, scenes: thumbScenes, info: list, keep }));
  } catch (e) {
    thumbs = [...keep];
    keptThumbs = thumbs.length > 0;
    log(`seo: thumbnails nahi ban sakin (${e.message})${keptThumbs ? ` — pichhle ${thumbs.length} rakhe gaye` : ''}`);
  }

  if (!thumbs.length && MOCK) thumbTexts.slice(0, 3).forEach((text, i) => thumbs.push({ url: '', text, variant: i, mock: true }));
  // shop links of the products used (only the owner's library; missing ones are listed for the owner)
  const shop = await Shop.forVideo(video).catch((e) => (log('seo: shop links nahi aaye —', e.message), { used: [], missing: [], pk_only: [], block: '', pinned: '' }));
  if (shop.used.length || shop.missing.length) log(`seo: shop links — ${shop.used.length} lage (${shop.used.map((u) => u.name).join(', ') || '—'}), link nahi: ${shop.missing.join(', ') || '—'}`);
  const seo = {
    titles,
    chosen_title: 0,
    description: buildDescription({ d, video, settings, shop: shop.block }),
    shop: { used: shop.used, missing: shop.missing, pk_only: shop.pk_only || [] },
    shop_block: shop.block,
    tags: tagsWithin([...(d.tags || []), settings.channel.name.toLowerCase()]),
    hashtags: (d.hashtags || []).slice(0, 3),
    playlist: playlistOf(video.idea.category) || String(d.playlist || byId(video.idea.category).label).slice(0, 60), // pakki paanch mein se (categories.js)
    pinned_comment: [String(d.pinned_comment || video.script.comment_question || '').slice(0, 400), shop.pinned].filter(Boolean).join('\n\n'),
    thumbnails: thumbs,
    // rakhe hue thumbnails mein chuna hua wohi thumbnail (hatayi hui tasveer wala nikla ho to number khisak jata hai)
    chosen_thumb: keptThumbs ? Math.max(0, thumbs.indexOf(video.seo?.thumbnails?.[video.seo?.chosen_thumb || 0])) : 0,
    shorts: shortTexts(d, video, titles[0]),
    end_tease: String(d.end_tease || '').slice(0, 120),
    category_id: '15', // Pets & Animals (Wild IQ, 2026-12-22)
  };
  // Professional SEO ke hisse (lib/seotext.js): tags zaroori pehle aur hadd ke andar, saaf hashtags, chuna hua phrase
  // aur YouTube ke suggestions (search_terms), "Is video mein" ki list, doosri zubanon ke title. Purane naam wahi rehte hain.
  // AI ke diye hue Urdu / Hindi likhai ke naam bhi YouTube se poochh lo: record par saboot ke log kis likhai mein dhoondte hain
  // doosri zubanon ke title + description (ek AI sawal; na aaye to sirf English — video nahi rukti)
  if (!scriptOnly) d.tr = await translateSeo({ titles, d }).catch((e) => (log(`seo: doosri zubanon ka tarjuma nahi aaya (${String(e.message || e).slice(0, 140)}) — sirf English`), null));
  const typed = search ? await Suggest.addScripts(search, { urdu: d.topic_urdu, hindi: d.topic_hindi }) : search;
  Object.assign(seo, T.proFields({ d, video, settings, search: typed }));
  if (scriptOnly) seo.by = 'fallback'; // AI ke baghair, sirf script se (makeSeo opts.fallback): agla run / "Redo SEO" ise badal deta hai
  // Robot ka apna matn, script ka nishan aur AI ke jawab ke zaroori hisse record par (lib/seokeep.js): agli dafa owner ki
  // likhai robot ke matn se alag pehchani jaye, aur dobara render par description AI se poochhe baghair jori ja sake
  Keep.stamp(seo, { d, video });
  const sc = seo.search_terms.scripts;
  log(`seo: phrase "${seo.search_terms.main || '—'}" (${seo.search_terms.from}) · suggestions: Latin ${sc.latin}, Urdu likhai ${sc.urdu}, Hindi likhai ${sc.hindi}`);
  for (const line of T.report(seo, { d, video })) log(line); // run ke log se hi description, tags, chapters aur Hindi title parkhe ja sakein
  log(`seo: ${titles.length} titles, ${seo.tags.length} tags, ${thumbs.length} thumbs`);
  return seo;
}

const TR_SYSTEM = 'You translate YouTube titles and descriptions of an English animal-facts channel for viewers in other countries. Write naturally, with the words people of that language really type into YouTube search. Reply with JSON only.';
/**
 * Titles aur description ke pehle hisse ka tarjuma T.TR_LANGS mein (2026-12-21). Wapas { es: { titles, description }, … };
 * T.translations likhai jaanch kar description mein chapters / credits / hashtags jorta hai.
 */
async function translateSeo({ titles, d, ask = llmJson }) {
  const desc = String(Array.isArray(d?.description) ? d.description.join('\n') : d?.description || '').slice(0, 900);
  const langs = Object.entries(T.TR_LANGS);
  const prompt = [
    `Translate these YouTube titles and this description into: ${langs.map(([c, n]) => `${n} (${c})`).join(', ')}.`,
    'Rules:',
    '- Keep every number and the meaning exactly; never add a promise that is not in the English.',
    '- Each title at most 90 characters, natural and searchable in that language (Hindi in Devanagari, Arabic in Arabic script).',
    '- No brand names, no hashtags, no links, no emojis.',
    '- The description: the same lines, translated, short and clear.',
    `Titles (keep this order): ${JSON.stringify(titles)}`,
    `Description: ${JSON.stringify(desc)}`,
    `Return {${langs.map(([c]) => `"${c}":{"titles":["..."],"description":"..."}`).join(',')}}.`,
  ].join('\n');
  const { data } = await ask({ kind: 'seotr', system: TR_SYSTEM, prompt, temperature: 0.3 });
  const out = {};
  for (const [c] of langs) {
    const t = data?.[c];
    if (t && typeof t === 'object' && Array.isArray(t.titles) && t.titles.length) out[c] = { titles: t.titles.slice(0, 3).map((x) => String(x || '').slice(0, 120)), description: String(t.description || '').slice(0, 1200) };
  }
  log(`seo: tarjuma — ${Object.keys(out).join(', ') || 'koi zuban nahi'}`);
  return Object.keys(out).length ? out : null;
}

// Cut Short: lambi video ki CC BY clips ka credit (kaun si clip Short ke hisse mein aayi, yeh yahan maloom nahi: sab — zyada naam likhna jaiz hai, kam nahi)
const cutClipCredits = (video) => {
  const c = require('../lib/seotext').clipCredits(video.visuals);
  return c.length ? `\nClips (Wikimedia Commons):\n${c.join('\n').slice(0, 1200)}` : '';
};

/** Lambi video ke saath bane Shorts ka title aur description (d = AI ka jawab; title = lambi video ka title) */
function shortTexts(d, video, title) {
  return (video.render?.shorts || []).map((s, i) => ({
    title: String(d?.shorts?.[i]?.title || `${s.title_roman} #Shorts`).slice(0, 100),
    description: `${String(d?.shorts?.[i]?.description || 'Full video on the channel.').slice(0, 300)}\n${title}${video.render?.music_credit ? `\n${video.render.music_credit}` : ''}${cutClipCredits(video)}\n#Shorts ${(d?.hashtags || []).slice(0, 2).join(' ')}`,
  }));
}

/**
 * Script wohi hai aur naya SEO nahi maanga gaya (Replace clip, Re-render, Redo voice): AI se kuch nahi poochha jata aur
 * koi thumbnail nahi banti. Titles, chuna hua title aur thumbnail, tags, hashtags wahi rehte hain; sirf woh badalta hai
 * jo dobara render se badalta hai — description ke chapters ke waqt aur credits, doosri zuban ki description, Shorts ka
 * matn. Robot ki description AI ke rakhe hue jawab (seo.ai) se dobara jurti hai; owner ki likhi hui description ka matn
 * rehta hai aur us ke andar sirf chapters / credits ki lines taza hoti hain (lib/seokeep.js refreshDescription).
 * Purana record (seo.ai nahi): rakha hua matn hi, usi tarah taza. keep = Keep.plan ka jawab.
 */
function refreshSeo(video, settings, { old, key }) {
  const seo = Keep.remember({ ...old, key }); // purana record: robot ka matn = jo ab likha hai
  const d = old.ai && typeof old.ai === 'object' ? old.ai : null;
  const mine = Keep.ownerEdits(seo);
  const titles = Array.isArray(seo.titles) ? seo.titles : [];
  seo.chosen_title = Math.max(0, Math.min(titles.length - 1, Number(old.chosen_title) || 0));
  // jis thumbnail par "Replace clip" se hatayi hui tasveer hai woh nahi rehta (seoStep: naya SEO na ban saka to yahan
  // aata hai); chuna hua wohi thumbnail, woh nikla ho to wohi number (ya aakhri)
  const was = Array.isArray(old.thumbnails) ? old.thumbnails : [];
  const gone = removedPhotos(video);
  seo.thumbnails = was.filter((t) => !showsRemoved(t, gone));
  const pick = seo.thumbnails.indexOf(was[Number(old.chosen_thumb) || 0]);
  seo.chosen_thumb = pick >= 0 ? pick : Math.max(0, Math.min(seo.thumbnails.length - 1, Number(old.chosen_thumb) || 0));
  if (seo.thumbnails.length < was.length) log(`seo: ${was.length - seo.thumbnails.length} thumbnail hata diya — us par woh tasveer thi jo "Replace clip" se hatayi gayi`);
  const title = titles[seo.chosen_title] || titles[0] || '';
  if (d) {
    seo.auto_description = buildDescription({ d, video, settings, shop: old.shop_block || '' });
    seo.translations = T.translations({ d, video, settings });
    seo.shorts = shortTexts(d, video, title);
  } else {
    // robot ka apna matn (auto_description, doosri zuban ki description: owner in mein se kisi ko nahi likhta) — us ke
    // chapters robot ke hain (oldAuto = wohi matn): ginti badli ho to bhi nayi chapter lines, purane naam naye waqt par nahi
    seo.auto_description = Keep.refreshDescription(seo.auto_description, { video, oldAuto: seo.auto_description }).text;
    if (old.translations) seo.translations = Object.fromEntries(Object.entries(old.translations).map(([k, t]) => [k, typeof t?.description === 'string' ? { ...t, description: Keep.refreshDescription(t.description, { video, oldAuto: t.description }).text } : t]));
    // Shorts: rakha hua matn, magar "Music:" ki line is render ke music ki (Shorts usi track par bante hain; CC BY credit
    // lazmi) aur title wali line chuna hua title; jo Short ab bani hai aur us ka matn nahi, us ka saada matn
    const credit = String(video.render?.music_credit || '');
    seo.shorts = shortTexts({ hashtags: old.hashtags }, video, title).map((s, i) => (old.shorts?.[i]?.title ? { ...old.shorts[i], description: Keep.shortLines(old.shorts[i].description, { olds: old.titles || [], title, credit }) } : s));
  }
  let how = d ? 'robot ki, AI ke rakhe hue jawab se dobara jori (naye chapters aur credits)' : 'rakhi hui (purana record), chapters ke waqt aur credits taza';
  if (mine.description != null) {
    const r = Keep.refreshDescription(mine.description, { video, oldAuto: old.auto_description });
    seo.description = r.text;
    how = `owner ki likhi hui rakhi gayi — ${r.changed.join('; ') || 'chapters aur credits wahi hain'}`;
  } else seo.description = seo.auto_description;
  const own = Object.keys(mine.titles).map((n) => Number(n) + 1);
  log(`seo: script wohi hai — AI se dobara nahi poochha, titles aur thumbnails wahi. Chuna hua title ${seo.chosen_title + 1}: "${title}"${own.length ? ` · owner ke likhe hue title: ${own.join(', ')}` : ''} · thumbnail ${seo.chosen_thumb + 1}/${(seo.thumbnails || []).length}`);
  log(`seo: description (${seo.description.length}) — ${how}`.slice(0, 360));
  log(T.report(seo, { d: d || {}, video })[3]); // chapters, naye waqt ke saath
  return seo;
}

/**
 * SEO ka qadam jaisa run.js chalata hai — owner ke faisle aur likhai dobara chalne par mehfooz (lib/seokeep.js):
 *   script wohi + naya SEO nahi maanga (Replace clip, Re-render, Redo voice) → refreshSeo: AI nahi, thumbnails nahi —
 *     siwaye remakeWhy ke (SEO sirf script se bana tha / koi thumbnail nahi / thumbnail par hatayi hui tasveer): tab
 *     "Redo SEO" wala rasta; woh naya SEO na bane (AI nakam) to phir bhi refreshSeo
 *   script wohi + "Redo SEO" (opts.redo)  → naya SEO (makeSeo), phir owner ka likha hua title / description aur chunao wapas
 *   pehli dafa, ya script badal gayi      → sab naya (makeSeo); AI na chale to sirf script se (fallback), pichhla nahi
 * opts = { redo, scriptNew } (run.js make). makeSeo khud hamesha naya SEO banata hai.
 */
async function seoStep(video, settings, opts = {}) {
  if (video?.kind === 'short') return makeSeo(video, settings); // akeli Short ka apna rasta: us ka seo apni likhai khud rakhta hai
  const keep = Keep.plan(video, opts);
  const again = keep.same && !keep.redo ? remakeWhy(keep.old, video) : '';
  if (keep.same && !keep.redo && !again) return refreshSeo(video, settings, keep);
  if (again) log(`seo: script wohi hai, phir bhi naya SEO — ${again} (owner ka likha hua title / description aur chunao rehte hain)`);
  // pehli dafa ya script badli: AI na chale to SEO sirf script se (makeSeo fallback) — video "failed" nahi hoti, aur
  // pichhli script ka SEO nahi rehta. "Redo SEO" par ghalti upar: run.js seoOrKeep pichhla SEO jaisa tha rakhta hai
  // (render nahi badla). remakeWhy wala naya SEO na bane: rakha hua SEO refreshSeo se taza — is run ka render naya hai
  // (music ka CC BY credit, chapters ke waqt, Shorts ka matn us ke hisaab se), aur hatayi hui tasveer wala thumbnail nahi.
  let seo;
  try {
    // owner ke likhe hue title (isi script ke): carry unhein wapas rakhta hai — title ke mel ki jaanch un par nahi
    const ownerTitles = keep.same ? Object.keys(Keep.ownerEdits(keep.old).titles).map(Number) : [];
    seo = await makeSeo(video, settings, { fallback: !keep.same, ownerTitles });
  } catch (e) {
    if (!again) throw e;
    log(`seo: naya SEO nahi bana (${String(e?.message || e).slice(0, 200)}) — rakha hua SEO taza kiya (chapters ke waqt, credits, Shorts ka matn)`);
    return refreshSeo(video, settings, keep);
  }
  if (!keep.old) return seo;
  if (!keep.same) {
    log('seo: script badal gayi hai — titles, description aur thumbnails sab naye (pichhle faisle purani script ke the)');
    return seo;
  }
  const kept = Keep.carry(seo, keep.old, { video });
  seo.shorts = shortTexts(seo.ai, video, seo.titles[seo.chosen_title] || seo.titles[0]);
  const what = keep.redo ? '"Redo SEO"' : 'naya SEO';
  log(kept.length
    ? `seo: ${what} — owner ka haath se likha hua ${kept.join(', ')} rakha gaya; robot ka naya matn saath rakha hai (auto_titles / auto_description: description ka khana khaali kar ke Save karne se, title "reset" se wapas aata hai). Chuna hua title ${seo.chosen_title + 1}, thumbnail ${seo.chosen_thumb + 1}`
    : `seo: ${what} — naye titles aur description (owner ki koi likhai nahi thi). Chuna hua title ${seo.chosen_title + 1}, thumbnail ${seo.chosen_thumb + 1}`);
  return seo;
}

/**
 * Script wohi hai aur "Redo SEO" nahi maanga, phir bhi rakha hua SEO kaafi nahi ('' = kaafi hai, refreshSeo):
 *   - woh AI ke baghair sirf script se bana tha (seo.by = 'fallback'): ab AI se poora SEO
 *   - us ki koi thumbnail nahi (sab nakaam hui thin): refreshSeo thumbnails banata hi nahi
 *   - kisi thumbnail par woh tasveer hai jo owner ne "Replace clip" se hata di aur jo ab video mein kahin nahi
 *     (removedPhotos) — daire / patti ki asli tasveer (photos) ya AI manzar ke saath bheji gayi asli tasveer (ref).
 *     Thumbnail sirf usi ki ho jis ke baare mein video hai (qaida 11); hatayi hui ghalat tasveer us par nahi rehni chahiye.
 * Naya SEO makeSeo se, phir carry: owner ka likha hua title / description aur chunao wapas.
 */
function remakeWhy(old, video) {
  if (old?.by === 'fallback') return 'pichhla SEO AI ke baghair (sirf script se) bana tha';
  const thumbs = Array.isArray(old?.thumbnails) ? old.thumbnails : [];
  if (!thumbs.length) return 'pichhli dafa koi thumbnail nahi bani thi';
  const gone = removedPhotos(video);
  const bad = thumbs.findIndex((t) => showsRemoved(t, gone));
  return bad >= 0 ? `thumbnail ${bad + 1} par woh tasveer thi jo "Replace clip" se hatayi gayi` : '';
}

/**
 * "Replace clip" se hatayi hui tasveerein jo ab video mein kahin nahi. visuals.lines[].rejected ek hi line ka hai
 * (visuals.js rejectedOf): wohi tasveer usi cheez ki doosri line par dobara chuni ja sakti hai — tab woh video ki jaiz
 * tasveer hai aur thumbnail par reh sakti hai. Sirf jo screen par kahin nahi woh "hatayi hui" hai; warna har agli
 * Re-render / Replace clip / Redo voice SEO dobara banwati (robot ke naye titles, chuna hua robot title pehle par).
 */
function removedPhotos(video) {
  const lines = Array.isArray(video?.visuals?.lines) ? video.visuals.lines : [];
  const live = new Set(lines.flatMap((l) => [l?.url, ...(Array.isArray(l?.shots) ? l.shots : []).map((s) => s?.url)]).filter(Boolean));
  return new Set(lines.flatMap((l) => (Array.isArray(l?.rejected) ? l.rejected : [])).filter((u) => u && !live.has(u)));
}

/** Thumbnail par hatayi hui tasveer hai? daire / patti ki asli tasveer (photos) ya AI manzar ke saath bheji gayi (ref) */
function showsRemoved(t, gone) {
  return gone.size > 0 && [...(Array.isArray(t?.photos) ? t.photos : []), t?.ref].some((u) => u && gone.has(u));
}

module.exports = { withAdab, makeSeo, seoStep, refreshSeo, shortTexts, makeThumbs, buildDescription, hookText, cutWords, thumbText, listInfo, listWords, titleCount, subjectBars, remakeWhy, removedPhotos, translateSeo };
