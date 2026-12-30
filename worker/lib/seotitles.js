'use strict';
/**
 * seotitles.js — SEO ke AI jawab ki jaanch: asal phrase SACH ho, aur titles insaan ke likhe hue lagein.
 *
 * Kyun (2026-12-14, pehli asli azmaish, video "Raat 3 Baje Ki Awazein" — ek science ki wazahat):
 *   YouTube ke suggestions mein sab se upar "true horror stories urdu" tha. AI ne usi ko asal phrase bana diya aur
 *   teeno titles mein waise ka waisa chipka diya ("true horror stories urdu - Raat 3 Baje …"). Video kahaniyon ka
 *   majmua nahi: aisa title dekhne wale ko dhoka deta hai (title_check ka qaida: jo narration na de woh wada nahi).
 *
 * Is liye:
 *   1. choosePhrase — suggestion sirf tab asal phrase banta hai jab AI ne khud us ke aage "delivered: true" likha ho
 *      (prompts.seo: har phrase par faisla), us mein video ke apne mauzu ka koi lafz ho, aur woh kisi channel ka naam
 *      na ho. Warna asal phrase AI ki apni imandar wording hai (from: 'ai'), woh bhi na ho to script ka title ('script').
 *   2. pickTitles — title rad hota hai agar: chhote harf se shuru ho; kisi doosre title ke saath 3+ lafz ek saath
 *      dohraye; kisi suggestion ke 4+ lafz (ya 3 lafzon ka poora phrase) chhote huroof mein waise ke waise hon; ya
 *      us phrase ka wada kare jo video nahi deti.
 *   3. settle — teen achhe titles na hon to AI se EK dafa aur (sirf titles); phir bhi kam hon to script ke apne
 *      titles purane andaz mein ("English - Roman Urdu"). Yeh kabhi throw nahi karta: SEO ka qadam is se fail nahi hota.
 */
const { log } = require('./core');

const clean = (s) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
const SPLIT = /[^\p{L}\p{M}\p{N}]+/u;
const words = (s) => clean(s).toLowerCase().split(SPLIT).filter(Boolean); // chhote huroof mein
const asWritten = (s) => clean(s).split(SPLIT).filter(Boolean); // jaise likha gaya (bare / chhote huroof samet)
const runs = (ws, n) => {
  const out = [];
  for (let i = 0; i + n <= ws.length; i++) out.push(ws.slice(i, i + n).join(' '));
  return out;
};

// Aise lafz jo har video par aa sakte hain: in se na "mauzu ek hai" sabit hota hai, na "wada alag hai"
const GENERIC = new Set(('urdu hindi english roman in ki ka ke ko mein main se aur ya par pe tak the a an of on at to for and or is are was were ' +
  'story stories kahani kahaniyan dastan history tareekh tarikh documentary video videos real true truth sach haqeeqat haqiqat facts fact full new latest explained ' +
  'mystery raaz top best most kya hai hain tha thi kyun kyu kaise kaisay kab kahan kaun what why how when who which with from by this that ek aik ' +
  // Islami videos ke aam lafz (har video par aa sakte hain)
  'islam islamic quran hadith hazrat prophet nabi waqia waqiat qissa seerat dua sabaq as ra saw pbuh').split(' '));

/**
 * Clickbait / khauf ke lafz (prompts.js BANNED_WORDS): yeh channel inhe kabhi title mein nahi likhta — "SHOCKING",
 * "Raaz", "Khaufnak", "You Won't Believe". Lafz poora mile tab ("Raazi" nahi).
 */
const BANNED = require('./prompts').BANNED_WORDS.map((b) => words(b));
function clickbaitOf(title) {
  const low = words(title);
  const hit = BANNED.find((b) => b.length && runs(low, b.length).includes(b.join(' ')));
  return hit ? hit.join(' ') : '';
}
const distinct = (s) => words(s).filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w));

/** Do lafz ek hi hain? Barabar, ya ek doosre ka shuru ("awaz" / "awazein"), ya hijjon ka thora farq ("khofnak" / "khaufnak") */
function near(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 2) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length] <= 2;
}

/** Video ke apne mauzu ke lafz: us ke titles, hisson ke naam aur asli cheezon ke naam (idea ka title sirf jab script ne title na badla ho) */
function vocabulary(video) {
  const s = video?.script || {};
  const idea = video?.idea || {};
  const own = [s.title_working, s.title_en];
  if (!s.title_changed || !own.some(Boolean)) own.push(idea.title_roman, idea.title_en);
  own.push(...(s.chapters || []).map((c) => c?.label), ...(video?.visuals?.subjects || []).map((x) => x?.name));
  return [...new Set(own.flatMap(distinct))];
}
const shares = (phrase, vocab) => distinct(phrase).some((w) => vocab.some((v) => near(w, v)));

/** AI ke faisle: phrase ka number → { delivered, why } (prompts.seo ka "phrases") */
function verdicts(d, count) {
  const out = new Map();
  for (const p of Array.isArray(d?.phrases) ? d.phrases : []) {
    const n = Number(p?.n);
    if (!Number.isInteger(n) || n < 1 || n > count) continue;
    out.set(n, { delivered: p.delivered === true || /^(true|yes)$/i.test(String(p.delivered)), why: clean(p.why).slice(0, 80) });
  }
  return out;
}

/** Script ka apna phrase (aakhri sahara): Roman Urdu title ka pehla hissa, chhote huroof mein */
function scriptPhrase(video) {
  const t = clean(video?.script?.title_working || video?.idea?.title_roman || video?.script?.title_en || video?.idea?.title_en);
  const head = t.split(/\s*[?!:|–—]\s*|\s+-\s+/).map(clean).find((c) => c.split(' ').length >= 2) || t;
  return words(head).slice(0, 5).join(' ');
}

/**
 * Asal phrase. wapas: { main, from: 'youtube' | 'ai' | 'script', pick, delivered[], refused[], rejected: { text, why } | null }
 *   delivered = woh suggestions jin par AI ne "video yeh deti hai" kaha; refused = jin par "nahi deti";
 *   rejected  = AI ka chuna hua phrase jo yahan rad hua (aur kyun).
 */
function choosePhrase({ d, search, video, settings }) {
  const found = (search?.found || []).map((f) => clean(f?.text).toLowerCase());
  const v = verdicts(d, found.length);
  const vocab = vocabulary(video);
  const names = [settings?.channel?.name, ...(search?.competitors || []).map((c) => c?.channel)].map((x) => words(x).join(' ')).filter(Boolean);
  const isName = (t) => names.some((n) => ` ${words(t).join(' ')} `.includes(` ${n} `));
  // wajah angrezi mein: log mein bhi jati hai aur dobara poochhne wale prompt mein bhi
  const fault = (n) => (!v.get(n)?.delivered ? 'the model did not mark it as delivered by this video' : isName(found[n - 1]) ? "it is a channel's name" : !shares(found[n - 1], vocab) ? "none of the video's own topic words is in it" : '');
  const own = clean(d?.topic_phrase).toLowerCase();
  const said = clean(d?.main_phrase).toLowerCase(); // purani shakal ka jawab (ya AI ne phir bhi likh diya ho)
  let pick = Number(d?.main_pick);
  if (!Number.isInteger(pick) || pick < 1 || pick > found.length) pick = said ? found.indexOf(said) + 1 : 0;
  const delivered = found.filter((t, i) => v.get(i + 1)?.delivered);
  const refused = found.filter((t, i) => v.has(i + 1) && !v.get(i + 1).delivered);
  const rejected = pick && fault(pick) ? { text: found[pick - 1], why: fault(pick) } : null;
  // AI ka chuna hua pehle; woh rad ho to koi aur suggestion jise AI ne "deti hai" kaha aur jo yahan ki shartein poori kare
  const order = [...(pick ? [pick] : []), ...found.map((t, i) => i + 1).filter((n) => n !== pick && v.get(n)?.delivered)];
  const good = order.find((n) => !fault(n));
  if (good) return { main: found[good - 1], from: 'youtube', pick: good, delivered, refused, rejected };
  // AI ki apni imandar wording: jo phrase rad hua, ya jise AI ne khud "nahi deti" kaha, woh yahan bhi nahi chalta
  const bad = new Set([...(rejected ? [rejected.text] : []), ...refused]);
  for (const cand of [own, found.includes(said) ? '' : said]) {
    const n = words(cand).length;
    if (cand && n >= 1 && n <= 7 && !bad.has(cand) && !isName(cand)) return { main: cand.slice(0, 80), from: 'ai', pick: 0, delivered, refused, rejected };
  }
  return { main: scriptPhrase(video), from: 'script', pick: 0, delivered, refused, rejected };
}

/**
 * Woh wade jo title mein nahi aa sakte: rad hua phrase aur woh suggestions jin par AI ne "video yeh nahi deti" kaha —
 * dum ke aam lafz ("… urdu", "… stories") hata kar, kam se kam do lafz. Jis phrase ke sab khaas lafz video ke apne
 * mauzu ke hain ("raat 3 baje") woh mana nahi hota: woh video ke apne lafz hain.
 */
function bannedRuns({ refused = [], rejected = null, vocab = [] }) {
  const out = [];
  for (const text of [...(rejected ? [rejected.text] : []), ...refused]) {
    let ws = words(text);
    while (ws.length > 2 && GENERIC.has(ws[ws.length - 1])) ws = ws.slice(0, -1);
    const special = ws.filter((w) => !GENERIC.has(w) && !/^\d+$/.test(w));
    if (ws.length < 2 || !special.length || special.every((w) => vocab.some((x) => near(w, x)))) continue;
    if (!out.some((o) => o.join(' ') === ws.join(' '))) out.push(ws);
  }
  return out;
}

/**
 * AI ka diya hua title → saada matn. Asli run (2026-12-14) mein AI ne titles objects ki shakal mein diye
 * ({ title, angle }), aur String(object) = "[object Object]" teeno ko rad karwa gaya. String ho to wohi; object ho to
 * us ka title / text / value / headline, warna us ka sab se lamba string field (angle ka label chhota hota hai).
 */
function titleText(x) {
  if (typeof x === 'string') return clean(x);
  if (Array.isArray(x)) return clean(x.find((v) => typeof v === 'string' && v.trim()) || '');
  if (x && typeof x === 'object') {
    for (const k of ['title', 'text', 'value', 'headline']) if (typeof x[k] === 'string' && x[k].trim()) return clean(x[k]);
    return clean(Object.values(x).filter((v) => typeof v === 'string').sort((a, b) => b.length - a.length)[0] || '');
  }
  return '';
}

// Roman Urdu ke woh lafz jo angrezi ke lafz nahi (grammar ke lafz + bohat aam lafz): jis hisse mein in mein se koi ho
// woh Roman Urdu ka hissa hai. Jaan boojh kar nahi: main, to, the, is, in, do, us, hi, log, tab, din, kam, jab, koi, pe
// (yeh angrezi mein bhi lafz hain).
const URDU = new Set(('ki ka ke ko mein se par aur ya hai hain tha thi kya kyun kyu kyon kaise kaisay kab kahan kaun jo woh wo yeh ye ek aik nahi nahin bhi tak ne ho ' +
  'hota hoti hote hua hui hue hoga hogi gaya gayi gaye raha rahi rahe kar karta karti karte kiya wala wali wale apna apni apne sab kuch kisi kis phir abhi sirf bohat bahut zyada ' +
  'andar bahar upar neeche peeche saath baad pehle liye raat sach jhoot raaz kahani dastan asli asal poori poora aakhri pehla pehli khofnak khaufnak ajeeb sawal jawab lekin magar agar toh ' +
  'jahan wahan yahan kaisa kaisi kitna kitni kitne hona chahiye sakta sakti sakte duniya insaan zindagi maut har aaj kal aap tum mera meri hamara hamari unka unki iska iski kyunke warna ' +
  'jaisa jaisi aisa aisi itna itni wajah haqeeqat sachai sunai deti deta dete aati aata aate gayab ghayab').split(' '));
/** Title ke hisse: " - " ya " | " par (lambi dash bhi) */
const parts = (t) => clean(t).split(/\s+[-–—|]\s+/).map((x) => x.trim()).filter(Boolean);
/** Is hisse mein Roman Urdu ka koi lafz hai? (poora bare huroof wala lafz nahi ginta: "SE", "KO" mukhaffaf ho sakte hain) */
const hasUrdu = (part) => asWritten(part).some((w) => !(w.length > 1 && w === w.toUpperCase()) && URDU.has(w.toLowerCase()));

/**
 * Ek title ki apni kharabi ('' = theek). ctx: { found: [suggestions], banned: [[lafz]] }.
 * Aakhri jaanch channel ka andaz hai: har title ke do hisse, " - " ya " | " se jure — ek Roman Urdu, ek angrezi
 * ("Sardi Kahan Gayi? - Why Pakistan's Winter is Shrinking"). Jo jaancha ja sakta hai wohi jaancha jata hai: jor ka
 * nishan ho; kisi hisse mein (do ya zyada lafzon wale) Roman Urdu ka lafz ho; aur koi doosra hissa aisa ho jis mein
 * Roman Urdu ka koi lafz na ho (use angrezi mana jata hai — yeh nahi jaancha jata ke woh waqai angrezi hai).
 */
function titleFault(title, ctx = {}) {
  const t = clean(title);
  const w = asWritten(t);
  if (w.length < 2) return 'too short';
  if (/^\p{Ll}/u.test(w.find((x) => /\p{L}/u.test(x)) || '')) return 'starts with a lower-case letter';
  for (const f of ctx.found || []) {
    const fw = words(f);
    if (fw.length < 3) continue;
    const n = Math.min(4, fw.length);
    const pasted = runs(w, n).find((r) => runs(fw, n).includes(r)); // jaise likha gaya: chhote huroof mein waisa hi
    if (pasted) return `a search phrase pasted in as it was typed ("${pasted}")`;
  }
  const low = words(t);
  for (const b of ctx.banned || []) if (runs(low, b.length).includes(b.join(' '))) return `promises "${b.join(' ')}", which this video does not deliver`;
  // Hacky Tips: one simple English title (no Roman Urdu part)
  if (t.length > 100) return 'longer than 100 characters';
  const bait = clickbaitOf(t);
  if (bait) return `uses the clickbait word "${bait}" (an honest facts channel never does)`;
  return '';
}

// Title ke andar yeh lafz chhote likhe jate hain ("Freud and Jung", "Raat 3 Baje ki Awaaz"); hisse ka pehla lafz jaisa hai
const SMALL = new Set(['and', 'the', 'of', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'or']);
/** Chhoti si safai: andar ke chhote lafz chhote huroof mein, taake "And Why" ya "Of The" na aaye */
function tidyTitle(title) {
  let start = true; // title ya us ke hisse ka pehla lafz (" - ", " | ", ":", "?", "!" ke baad)
  return clean(title).split(/(\s+)/).map((tok) => {
    if (!tok.trim()) return tok;
    const m = /^([^\p{L}\p{N}]*)([\p{L}\p{M}\p{N}'’]+)(.*)$/u.exec(tok);
    let out = tok;
    if (m && !start && SMALL.has(m[2].toLowerCase())) out = m[1] + m[2].toLowerCase() + m[3];
    start = !m || /[:?!|–—-]$/.test(tok);
    return out;
  }).join('');
}

/** Do titles mein ek saath dohraye hue 3 lafz ('' = koi nahi) */
function sharedRun(a, b, n = 3) {
  const A = new Set(runs(words(a), n));
  return runs(words(b), n).find((r) => A.has(r)) || '';
}

/**
 * Candidates mein se (tarteeb se) teen tak achhe titles. cands: [{ title, by, trusted }] — title string ya object
 * (titleText); trusted (script ke apne titles) par sirf "pehle se maujood" ki jaanch. have = pehle se chune hue.
 * wapas: { kept: [{ title, by }], rejected: [{ title, why }] } — rad hue title apne asli lafzon ke saath.
 */
function pickTitles(cands, ctx, have = [], { allowShared = false } = {}) {
  const kept = [...have];
  const rejected = [];
  for (const c of cands) {
    if (kept.length >= 3) break;
    const t = titleText(c?.title).slice(0, 100).trim();
    if (!t || kept.some((k) => k.title.toLowerCase() === t.toLowerCase())) continue;
    const other = allowShared ? null : kept.find((k) => sharedRun(k.title, t));
    const why = (c.trusted ? '' : titleFault(t, ctx)) || (other ? `repeats three words in a row from another title ("${sharedRun(other.title, t)}")` : '');
    if (why) rejected.push({ title: t, why });
    else kept.push({ title: t, by: c.by });
  }
  return { kept, rejected };
}

/**
 * Script ke apne titles, channel ke andaz mein: "English - Roman Urdu", phir "Roman Urdu | English", phir akela Roman,
 * phir akela English (akele wale sirf tab jab do hisson wale kam parein).
 */
function scriptTitles(video) {
  const s = video?.script || {};
  const idea = video?.idea || {};
  const roman = clean(s.title_working || idea.title_roman);
  const en = clean(s.title_en || (s.title_changed ? '' : idea.title_en));
  const cap = (t) => t.replace(/^([^\p{L}]*)(\p{Ll})/u, (m, a, b) => a + b.toUpperCase());
  const out = [];
  if (roman) out.push(roman);
  if (en) out.push(en);
  return [...new Set(out.map(cap))];
}

/**
 * Jo wada video nahi deti (rad hua phrase, ya woh suggestions jin par AI ne "nahi deti" kaha) woh jawab ke baqi hisson
 * se bhi nikalta hai — AI ne poora jawab usi ghalat phrase par likha hota hai:
 *   doosre phrases / tags / hijje / "Is video mein": jis mein woh wada ho woh item hat jata hai
 *   description: jis line mein woh wada ho woh line hat jati hai (sab hat jayen to script ka apna wada)
 *   hashtags: "#TrueHorrorStories" jaisa hashtag hat jata hai
 *   Hindi title: SIRF jab AI ka pehla title (jis ka woh tarjuma hai) ghalat wade ya chipke hue phrase ki wajah se rad
 *                hua ho — tab d.hindi_dropped lag jata hai (log mein wajah). Achha Hindi title kabhi nahi hat-ta.
 * Description ka pehla harf bara kar deta hai (chhote huroof mein chipka hua phrase jumle ki tarah nahi lagta).
 * wapas: kya kya hataya (log ke liye).
 */
function scrub(d, { phrase, banned = [], video, badTitles = [], firstTitle = '' }) {
  const dropped = [];
  const exact = new Set([...(phrase.rejected ? [phrase.rejected.text] : []), ...phrase.refused].filter((t) => words(t).length >= 2));
  const bad = (text) => {
    const low = words(text);
    return exact.has(low.join(' ')) || banned.some((b) => runs(low, b.length).includes(b.join(' ')));
  };
  for (const key of ['secondary_phrases', 'tags', 'spellings', 'learn']) {
    if (!Array.isArray(d[key])) continue;
    const keep = d[key].filter((x) => !bad(x));
    if (keep.length !== d[key].length) dropped.push(`${key} ${d[key].length - keep.length}`);
    d[key] = keep;
  }
  if (Array.isArray(d.hashtags)) {
    const keep = d.hashtags.filter((h) => !banned.some((b) => clean(h).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').includes(b.join(''))));
    if (keep.length !== d.hashtags.length) dropped.push(`hashtags ${d.hashtags.length - keep.length}`);
    d.hashtags = keep;
  }
  if (typeof d.description === 'string') {
    const rows = d.description.split('\n');
    const keep = rows.filter((l) => !l.trim() || !bad(l));
    if (keep.length !== rows.length) dropped.push(`description ki ${rows.length - keep.length} line`);
    const text = keep.join('\n').trim() || clean(video?.script?.promise);
    d.description = text.replace(/^([^\p{L}\p{N}]*)(\p{Ll})/u, (m, a, b) => a + b.toUpperCase());
  }
  const hasHindi = d.hindi_title || d.hindi_description || d.hindi;
  if (hasHindi && firstTitle && badTitles.some((r) => r.title === firstTitle && /^(promises|a search phrase)/.test(r.why))) {
    delete d.hindi;
    delete d.hindi_title;
    delete d.hindi_description;
    d.hindi_dropped = true;
    dropped.push('Hindi title (pehle title ka tarjuma tha, jo rad hua)');
  }
  return dropped;
}

/**
 * AI ka jawab `d` wahin theek karta hai: d.main_phrase (sach wala), d.titles (teen strings, jaanche aur saaf kiye hue),
 * baqi hisson se ghalat wada (scrub) aur d.checked (kya hua: record aur log ke liye). ask = llmJson (titles ek dafa aur
 * mangne ke liye; na ho to seedha script ke titles).
 */
async function settle(d, { video, settings, search, ask } = {}) {
  if (!d || typeof d !== 'object') return d;
  try {
    const phrase = choosePhrase({ d, search, video, settings });
    const ctx = { found: (search?.found || []).map((f) => clean(f?.text).toLowerCase()), banned: bannedRuns({ ...phrase, vocab: vocabulary(video) }) };
    const given = Array.isArray(d.titles) ? d.titles : [];
    let { kept, rejected } = pickTitles(given.map((title) => ({ title, by: 'ai' })), ctx);
    let asked = 1;
    if (kept.length < 3 && typeof ask === 'function' && video?.script) {
      asked = 2;
      try {
        const prompts = require('./prompts');
        const { data } = await ask({ kind: 'seo', system: prompts.system(settings?.channel || {}), prompt: prompts.seo.retitle({ idea: video.idea || {}, script: video.script, channel: settings?.channel || {}, main: phrase.main, kept: kept.map((k) => k.title), rejected }), temperature: 0.7 });
        const again = pickTitles((Array.isArray(data?.titles) ? data.titles : []).map((title) => ({ title, by: 'retry' })), ctx, kept);
        kept = again.kept;
        rejected = [...rejected, ...again.rejected];
      } catch (e) {
        log(`seo: titles dobara nahi ban sake (${String(e?.message || e).slice(0, 160)}) — script ke titles`);
      }
    }
    if (kept.length < 3) {
      const own = scriptTitles(video).map((title) => ({ title, by: 'script', trusted: true }));
      kept = pickTitles(own, ctx, kept).kept; // pehle woh jo kisi chune hue title ke lafz na dohrayein
      if (kept.length < 3) kept = pickTitles(own, ctx, kept, { allowShared: true }).kept;
    }
    d.main_phrase = phrase.main;
    const dropped = scrub(d, { phrase, banned: ctx.banned, video, badTitles: rejected, firstTitle: titleText(given[0]).slice(0, 100).trim() });
    d.titles = kept.length ? kept.map((k) => tidyTitle(k.title)) : given.map(titleText).filter(Boolean); // hamesha strings
    // ctx: wohi jaanch jo titles par chali — lib/titlecheck.js ki tabdeeli bhi isi se jaanchi jati hai (record par nahi jata)
    d.checked = { phrase: { from: phrase.from, delivered: phrase.delivered, refused: phrase.refused, rejected: phrase.rejected }, titles: { asked, by: kept.map((k) => k.by), rejected: rejected.slice(0, 8) }, ctx };
    log(`seo: phrase check — "${phrase.main}" (${phrase.from === 'youtube' ? 'YouTube ka suggestion, video yeh deti hai' : phrase.from === 'ai' ? 'AI ki apni wording' : 'script ka title'})${phrase.rejected ? ` · rad: "${phrase.rejected.text}" — ${phrase.rejected.why}` : ''} · suggestions: ${phrase.delivered.length} video deti hai${phrase.delivered.length ? ` (${phrase.delivered.slice(0, 4).join(' | ')})` : ''}, ${phrase.refused.length} nahi deti`.slice(0, 700));
    if (dropped.length) log(`seo: jo wada video nahi deti woh baqi jawab se bhi hataya — ${dropped.join(', ')}`.slice(0, 500));
    if (rejected.length || asked > 1) log(`seo: titles check — ${rejected.length} rad${asked > 1 ? ', AI se ek dafa aur poochha' : ''}; ab: ${kept.map((k) => k.by).join(', ') || 'koi nahi'}${rejected.length ? ` · ${rejected.slice(0, 6).map((r) => `"${r.title.slice(0, 90)}" (${r.why.slice(0, 90)})`).join(' | ')}` : ''}`.slice(0, 1400));
  } catch (e) {
    log(`seo: phrase / titles ki jaanch nahi ho saki (${String(e?.message || e).slice(0, 160)})`);
    if (Array.isArray(d.titles)) d.titles = d.titles.map(titleText).filter(Boolean); // phir bhi "[object Object]" kabhi title na bane
  }
  return d;
}

module.exports = { clickbaitOf, settle, choosePhrase, bannedRuns, titleFault, titleText, tidyTitle, sharedRun, pickTitles, scriptTitles, scriptPhrase, vocabulary, verdicts, near, GENERIC, URDU };
