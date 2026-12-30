'use strict';
/**
 * seotext.js — SEO ke lafzon ko jorna aur saaf karna (koi AI, koi net nahi: sirf hisaab).
 *
 * AI (prompts.seo) lafz deta hai; yahan un se woh cheezein banti hain jo owner YouTube Studio mein paste karta hai:
 * description (pehli lines + khulasa + "Is video mein" + chapters + credits + hashtags), tags (hadd ke andar,
 * zaroori pehle), hashtags, Hindi ka title/description, aur record par "search_terms" (title kyun chuna gaya).
 */
const { chaptersText } = require('./captions');

/**
 * YouTube ki hadden — har ek ka zariya (YouTube ke apne safhe, 2026-12-14 ko parhe gaye; support.google.com/youtube/answer/…):
 *   title 100 huroof, description 5,000; dono mein < aur > nahi aate ........ 57407 (aur API reference "videos")
 *   tags: kul 500 huroof — tags ke beech ka faasla ginti mein hai, space wala tag quotes samet gina jata hai (+2);
 *         100 se lambe, ek harf wale aur dohraye hue tags YouTube khud gira deta hai
 *         ..................................................... developers.google.com/youtube/v3/docs/videos
 *   tags ka kaam: ghalat / mukhtalif hijjon ko pakarna, baqi "minimal role" ... 146402, 141805
 *   hashtags: description ke hashtags mein se 3 tak title ke paas dikhte hain; 60 se zyada hon to sab nazar-andaz;
 *             hashtag mein space nahi ......................................... 6390658
 *   chapters: pehla waqt 00:00, kam se kam 3, har ek kam se kam 10 second; channel ko "Advanced features" milne
 *             ke baad bante hain .............................................. 9884579
 *   description ki pehli lines woh hain jo viewer pehle dekhta hai; 1-2 asal lafz title aur description dono mein;
 *             keywords ki list ya dohraye hue jumle mana ...................... 12948449, 146402, 6390658
 * "_keep" = jahan yeh code rokta hai. Tags jaan boojh kar chhote rakhe jate hain (300): YouTube ke apne lafzon mein
 * tags "not important" hain, in ka kaam sirf hijjon ko pakarna hai — lambi list ka koi faida nahi.
 */
const LIMITS = {
  title: 100,
  description: 5000,
  description_keep: 4900,
  tags: 500,
  tags_keep: 300,
  tag_max: 100,
  hashtags_shown: 3,
  hashtags_max: 60,
  chapters_min: 3,
  chapter_min_sec: 10,
};

const SCRIPT = /[\p{Script=Arabic}\p{Script=Devanagari}]/u; // Urdu ya Hindi likhai
const one = (s) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
const lines = (s) => String(s ?? '').replace(/[<>]/g, '').replace(/\r/g, '').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
const list = (a, n, max = 80) => (Array.isArray(a) ? a : []).map(one).filter(Boolean).map((x) => x.slice(0, max)).slice(0, n);
const join = (a) => a.filter(Boolean).join('\n\n');
/** n huroof tak, lafz ke beech se nahi kaat-ta */
const cutWords = (s, n) => (s.length > n ? s.slice(0, Math.max(0, n)).replace(/\s+\S*$/, '') : s);
const uniq = (a) => {
  const seen = new Set();
  return a.filter((x) => {
    const k = x.toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
/** "KOT DIJI FORT" → "Kot Diji Fort"; hindse wala lafz ("MH370") waisa hi rehta hai */
const titleCase = (s) => one(s).split(' ').map((w) => (/\d/.test(w) ? w : w.toLowerCase().replace(/(^|[-(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))).join(' ');

/** "#Mystery" jaisa saaf hashtag: # ke baad sirf huroof / hindse / _ (kisi bhi likhai ke), 30 tak, space nahi */
function hashtag(s) {
  const t = one(s).replace(/^#+/, '').replace(/[^\p{L}\p{M}\p{N}_]+/gu, '');
  return t ? `#${t.slice(0, 30)}` : '';
}
/** Teen hashtags (itne hi title ke paas dikhte hain) */
function hashtags(d, n = LIMITS.hashtags_shown) {
  return uniq((Array.isArray(d?.hashtags) ? d.hashtags : []).map(hashtag).filter((h) => h && !/^#shorts$/i.test(h))).slice(0, n);
}

/** Ek tag: comma tags ko alag karta hai is liye nikal do; # nahi; 60 huroof tak; ek harf wala tag YouTube gira deta hai */
const tag = (s) => {
  const t = one(s).replace(/[,#"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  return t.length > 1 ? t : '';
};
/** YouTube ki ginti: tag ke huroof + agle tag se pehle ka faasla; tag mein space ho to do quotes aur */
const tagCost = (t) => t.length + 1 + (/\s/.test(t) ? 2 : 0);

/**
 * Tags: chhoti list, zaroori pehle (hadd par aakhri wale katte hain). YouTube ke mutabiq tags ka asal kaam mukhtalif
 * hijjon ko pakarna hai, is liye: asal phrase → us ke doosre hijje → Urdu / Hindi likhai (naam + us likhai mein
 * YouTube ke dikhaye hue asli phrases) → doosre asli phrases → AI ke tags (angrezi naam, cheezon ke naam, video ki
 * qism) → video ki asli cheezon ke naam. Channel ka naam hamesha aakhir mein: us ki jagah pehle se rakhi jati hai.
 */
function tags({ d, video, settings, search, limit = LIMITS.tags_keep }) {
  // video ki asli cheezein, zyada lines wali pehle, sirf woh jin par video kam se kam 3 lines baat karti hai: ek line mein
  // aane wala naam (mausam ki video mein siyasatdan) tag nahi banta. lines record mein ginti hai (visuals.js), purani shakal list
  const count = (x) => (Array.isArray(x?.lines) ? x.lines.length : Number(x?.lines) || 0);
  const subjects = (video?.visuals?.subjects || []).filter((x) => x?.name && count(x) >= 3).sort((a, b) => count(b) - count(a)).map((x) => x.name);
  const channel = tag(settings?.channel?.name);
  const typed = (search?.found || []).map((f) => f?.text).filter((t) => SCRIPT.test(t || '')).slice(0, 3);
  const real = d?.checked?.phrase?.delivered || []; // America ki asli searches jin ka jawab yeh video hai
  const all = uniq([d?.main_phrase, ...real.slice(0, 6), ...list(d?.spellings, 6), d?.topic_urdu, d?.topic_hindi, ...typed, ...list(d?.secondary_phrases, 3), ...list(d?.tags, 8), ...subjects.slice(0, 3)].map(tag).filter(Boolean)).filter((t) => t.toLowerCase() !== channel.toLowerCase());
  const out = [];
  let n = channel ? tagCost(channel) : 0;
  for (const t of all) {
    if (n + tagCost(t) > limit) continue; // yeh nahi aata to shayad agla chhota aa jaye
    out.push(t);
    n += tagCost(t);
  }
  if (channel) out.push(channel);
  return out;
}

/**
 * Chapters ki list [{ line, label }]: script ke chapters. List wali video (render.fx.items: [{ line, n, name, sub }],
 * 3 ya zyada) mein har cheez ka apna chapter "1. Kot Diji Fort (Khairpur)" us line par jahan us ka elaan hota hai;
 * fehrist ke beech ke (aur us se bilkul jure hue, ya usi naam ke) script wale chapters hat jate hain, fehrist se
 * pehle aur baad wale (shuruaat, aakhri baat) rehte hain.
 */
function chapterList(video) {
  const ids = (video?.script?.lines || []).map((l) => l.id);
  const at = (id) => ids.indexOf(id);
  const rows = (video?.script?.chapters || []).filter((c) => c?.line && c.label && (!ids.length || at(c.line) >= 0)).map((c) => ({ line: c.line, label: one(c.label).slice(0, 60) }));
  const items = (video?.render?.fx?.items || []).filter((it) => it?.line && it.name && at(it.line) >= 0);
  if (items.length < 3) return rows;
  // Naam: video ki asli cheezon (visuals.subjects) mein ho to wahi hijje; sirf bare huroof mein ho to "Kot Diji Fort" jaisa
  const known = (video?.visuals?.subjects || []).map((x) => one(x?.name)).filter(Boolean);
  const nice = (name) => known.find((k) => k.toLowerCase() === one(name).toLowerCase()) || (/\p{Ll}/u.test(name) ? one(name) : titleCase(name));
  const plain = (s) => one(s).toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  const sameHead = (a, b) => {
    const [s, l] = [plain(a), plain(b)].sort((x, y) => x.length - y.length);
    return s.length > 0 && s.every((w) => l.includes(w));
  };
  const spots = items.map((it) => at(it.line));
  const [first, last] = [Math.min(...spots), Math.max(...spots)];
  const kept = rows.filter((r) => (at(r.line) < first - 1 || at(r.line) > last + 2) && !items.some((it) => sameHead(it.name, r.label)));
  const own = items.map((it, i) => ({ line: it.line, label: `${it.n ?? i + 1}. ${nice(it.name)}${it.sub ? ` (${nice(it.sub).slice(0, 24)})` : ''}`.slice(0, 60) }));
  return [...kept, ...own].sort((a, b) => at(a.line) - at(b.line));
}

/**
 * Chapters ka text, YouTube ke qaide par: "00:00 …" se shuru, har line "mm:ss naam", kam se kam 3 (warna khaali:
 * teen se kam waqt YouTube par chapters nahi bante). Waqt na hon (purana record) to render ka bana hua text.
 */
function chaptersBlock(video) {
  const tl = video?.render?.timeline;
  let txt = Array.isArray(tl) && tl.length ? chaptersText(chapterList(video), tl, 0) : '';
  if (!txt) txt = String(video?.render?.chapters || '');
  const rows = txt.split('\n').map((l) => ascii(one(l))).filter(Boolean).map((l) => l.replace(/^(\d):/, '0$1:'));
  return rows.length >= LIMITS.chapters_min ? rows.join('\n') : '';
}

/**
 * Roman Urdu ko saada huroof mein: "Lehreiñ" → "Lehrein", tirchhe quotes aur lambi dash seedhe. Script ke chapter ke
 * naam mein kabhi kabhi aise nishan aa jate hain; description mein chapters saade huroof mein chhapte hain.
 * Sirf Latin huroof badalte hain: Urdu / Hindi likhai jaisi hai waisi rehti hai.
 */
function ascii(s) {
  const odd = { ß: 'ss', æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', œ: 'oe', Œ: 'OE', ı: 'i' };
  return String(s ?? '').normalize('NFC')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/\P{ASCII}/gu, (c) => (/\p{Script=Latin}/u.test(c) ? odd[c] ?? c.normalize('NFD').replace(/\p{M}+/gu, '') : c));
}

// kept for old callers (this channel has no Quran / holy-picture lines)
const QURAN_CREDIT = '';
const NO_HOLY_PICTURE = '';
const AI_CLIPS_NOTE = 'Some clips in this video are AI-generated to show a step.';
const AI_PICTURES_NOTE = 'Some pictures in this video are AI-generated to show a step.';

/**
 * CC BY clips (Wikimedia Commons) of the video: one line each, "Title" by Author, CC BY 4.0, page — the licence asks
 * for the name, the licence and a link. Every place a clip can sit: the lines' shots, the long video's quiz clips
 * (visuals.quizzes) and a Short's quiz clips (visuals.quiz.clips). CC0 / public domain need no credit.
 */
function clipCredits(visuals) {
  const all = [
    ...(visuals?.lines || []).flatMap((l) => l?.shots || []),
    ...Object.values(visuals?.quizzes || {}).flatMap((x) => (Array.isArray(x) ? x : [])),
    ...(visuals?.quiz?.clips || []),
  ];
  const seen = new Set();
  const out = [];
  for (const x of all) {
    if (!x || x.source !== 'Wikimedia Commons' || !/^CC BY\b/i.test(String(x.licence || ''))) continue;
    const k = x.clip_id || x.id || x.page || x.url;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(`"${String(x.title || 'Video').slice(0, 100)}" by ${String(x.author || 'Unknown author').slice(0, 80)}, ${x.licence}${x.page ? `, ${x.page}` : ''}`);
  }
  return out;
}

/**
 * Credits and sources that are never cut: the research sources (where each hack comes from), stock footage credits,
 * Wikimedia photo credits (licence terms), the AI-made note, a music credit.
 */
function creditsBlock({ video }) {
  const parts = [];
  const links = (video?.research?.sources || []).map((s) => (typeof s === 'string' ? s : s?.url || s?.title || '')).filter(Boolean).slice(0, 6);
  if (links.length) parts.push(`Sources:\n${links.join('\n')}`);
  const footage = video?.visuals?.sources || [];
  if (footage.length) parts.push(`Footage: ${footage.join(', ')}`);
  const photos = (video?.visuals?.photo_credits || []).map((c) => String(c || '').trim()).filter(Boolean);
  const shown = [];
  let used = 0;
  for (const c of photos) {
    if (used + c.length + 3 > 1400) break;
    shown.push(c);
    used += c.length + 3;
  }
  if (shown.length) parts.push(`Photos (Wikimedia Commons): ${shown.join(' · ')}`);
  const clips = clipCredits(video?.visuals);
  if (clips.length) parts.push(`Clips (Wikimedia Commons):\n${clips.join('\n').slice(0, 1500)}`); // CC BY: naam, licence, link lazmi
  const aiShots = (video?.visuals?.lines || []).flatMap((l) => (l?.shots || []).filter((x) => x?.ai));
  if (aiShots.length) parts.push(aiShots.some((x) => x.kind === 'video') ? AI_CLIPS_NOTE : AI_PICTURES_NOTE);
  if (video?.render?.music_credit) parts.push(video.render.music_credit); // CC BY: credit required
  return parts.join('\n').replace(/[<>]/g, '');
}

/** Channel ka link, Settings → Channel ke handle se ("sadealvi" bhi "@sadealvi" samjha jata hai) */
function channelLink(settings) {
  const h = one(settings?.channel?.handle).replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').replace(/\s+/g, '');
  if (!h) return '';
  return `https://youtube.com/${/^(@|channel\/|c\/|user\/)/i.test(h) ? h : `@${h}`}`;
}

/**
 * Hisson ko jor kar hadd ke andar rakhna. Tarteeb: prose → rest (chapters waghera) → tail (credits + hashtags).
 * Lamba ho to pehle prose katta hai; tail (licence ke credits aur hashtags) kabhi nahi katta.
 */
function fit(prose, rest, tail) {
  const room = LIMITS.description_keep - (tail ? tail.length + 2 : 0);
  const fixed = join(rest);
  const over = join([prose, fixed]).length - room;
  let top = join([over > 0 ? cutWords(prose, prose.length - over) : prose, fixed]);
  if (top.length > room) top = cutWords(top, room);
  return join([top, tail]);
}

/**
 * Poori description. Tarteeb:
 *   AI ki likhi lines (pehli do = jo viewer sab se pehle dekhta hai) → Urdu likhai ki ek line → "Is video mein" →
 *   chapters → subscribe → sources aur credits → hashtags.
 */
function description({ d, video, settings, shop = '' }) {
  const said = cutWords(lines(d?.description), 1500);
  const learn = list(d?.learn, 6, 90);
  const linkTo = channelLink(settings);
  // the shop block (lib/shop.js: only the owner's own links + the disclosure) comes right after the first lines and is never cut
  const rest = [shop, learn.length ? `In this video:\n${learn.map((x) => `• ${x}`).join('\n')}` : '', chaptersBlock(video), linkTo ? `Subscribe for more animal facts: ${linkTo}` : 'Subscribe for more animal facts.'];
  return fit(said, rest, join([creditsBlock({ video }), hashtags(d).join(' ')]));
}

/**
 * Doosri zuban ka title + description (YouTube Studio → Subtitles → video → ADD LANGUAGE → "Title and description";
 * YouTube: tarjuma shuda title aur description us zuban ke viewers ki search mein dikh sakte hain — 2780526, 6289575).
 * AI ne diya ho aur sahi likhai mein ho tabhi. Description mein chapters aur licence ke credits bhi hote hain, kyun ke
 * us zuban ke viewer ko asal description ki jagah yahi dikhti hai.
 */
// 2026-12-21 (malik: "title description baki language mai bhi"): YouTube par sab se bari zubanein jahan life hacks dekhe jate hain
const TR_LANGS = { es: 'Spanish', pt: 'Portuguese', hi: 'Hindi', ar: 'Arabic', id: 'Indonesian' };
// har zuban ki apni likhai (Hindi Devanagari, Arabic Arabi); baqi Latin
const TR_SCRIPT = { hi: /\p{Script=Devanagari}/u, ar: /\p{Script=Arabic}/u, es: /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u, pt: /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u, id: /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u };
function translations({ d, video, settings }) {
  const out = {};
  const linkTo = channelLink(settings);
  const tail = join([creditsBlock({ video }), hashtags(d).join(' ')]);
  for (const code of Object.keys(TR_LANGS)) {
    const t = d?.tr?.[code];
    if (!t || typeof t !== 'object') continue;
    const titles = (Array.isArray(t.titles) ? t.titles : [t.title]).map((x) => cutWords(one(x), LIMITS.title)).filter((x) => x && TR_SCRIPT[code].test(x));
    if (!titles.length) continue;
    const said = cutWords(lines(t.description), 900);
    out[code] = { title: titles[0], titles, description: fit(said, [chaptersBlock(video), linkTo ? `Subscribe: ${linkTo}` : ''], tail) };
  }
  return out;
}
/**
 * AI ka diya hua tarjuma { title, description }, jis shakal mein bhi aaye: seedhe fields ("hindi_title",
 * "hindi_description": prompt yahi mangta hai), ya purani shakal { hindi: { title, description } }, ya sirf ek string.
 */
function given(d, name) {
  const str = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' && typeof (x.text ?? x.title) === 'string' ? x.text ?? x.title : '');
  const nested = d?.[name];
  return {
    title: str(d?.[`${name}_title`]) || (typeof nested === 'string' ? nested : str(nested?.title)),
    description: str(d?.[`${name}_description`]) || str(nested?.description),
  };
}
/** Hindi title khaali kyun hai ('' = khaali nahi): log ke liye, taake pata chale AI ne nahi diya ya safai ne hataya */
function hindiWhy(d) {
  if (d?.hindi_dropped) return 'hata diya: AI ka pehla title rad hua tha aur yeh usi ka tarjuma tha';
  const t = one(given(d, 'hindi').title);
  if (!t) return d && ('hindi_title' in d || 'hindi' in d) ? 'AI ne khaali chhora' : 'AI ne diya hi nahi';
  return /\p{Script=Devanagari}/u.test(t) ? '' : `AI ne Hindi likhai mein nahi likha: "${t.slice(0, 50)}"`;
}

/** Record par: kaun sa phrase chuna gaya aur YouTube ne kya dikhaya (owner dekh sake ke title kyun aisa hai) */
function searchTerms({ d, search }) {
  const main = one(d?.main_phrase).toLowerCase().slice(0, 80);
  const ph = d?.checked?.phrase; // lib/seotitles.js ki jaanch (sach wala phrase)
  return {
    main,
    // youtube = YouTube ka suggestion jise AI ne "video yeh deti hai" kaha aur jaanch mein paas hua; ai = AI ki apni wording; script = script ka title
    from: ph?.from || (main && (search?.found || []).some((f) => f.text === main) ? 'youtube' : 'ai'),
    delivered: ph?.delivered || [], // woh suggestions jin par AI ne kaha "video yeh deti hai"
    rejected: ph?.rejected || null, // AI ka chuna hua phrase jo rad hua: { text, why }
    secondary: uniq(list(d?.secondary_phrases, 6)),
    spellings: uniq(list(d?.spellings, 8)),
    urdu: one(d?.topic_urdu).slice(0, 60),
    hindi: one(d?.topic_hindi).slice(0, 60),
    found: (search?.found || []).map((f) => ({ text: f.text, seed: f.seed, pos: f.pos })),
    asked: search?.asked || 0,
    failed: search?.failed || 0,
    scripts: search?.scripts || { latin: 0, urdu: 0, hindi: 0 },
    competitors: (search?.competitors || []).slice(0, 5),
    at: search?.at || new Date().toISOString(),
  };
}

/**
 * makeSeo ke bane hue seo par woh hisse jo yahan bante hain (purane naam wahi, naye fields saath):
 * tags, hashtags, search_terms, learn, translations, title_notes (titles ki jaanch mein kya hua).
 */
function proFields({ d, video, settings, search }) {
  return {
    tags: tags({ d, video, settings, search }),
    hashtags: hashtags(d),
    search_terms: searchTerms({ d, search }),
    learn: list(d?.learn, 5, 90),
    translations: translations({ d, video, settings }),
    title_notes: d?.checked?.titles || null, // { asked: 1|2, by: ['ai'|'retry'|'script'], rejected: [{ title, why }] }
  };
}

/**
 * Log ki lines jin se ek asli run ka SEO us ke log se hi parkha ja sake (dashboard ke baghair): description ki pehli
 * do lines, Urdu ka jumla, "Is video mein", chapters, tags tarteeb se, hashtags, Hindi title. Har line 300 ke aas paas
 * kat-ti hai (tags wali line poori aa sake is liye hadd 360).
 */
function report(seo, { d, video } = {}) {
  const cut = (s) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > 360 ? `${t.slice(0, 359)}…` : t;
  };
  const top = String(seo?.description || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2);
  const tg = seo?.tags || [];
  const chars = tg.reduce((n, t) => n + tagCost(t), 0);
  const ch = chaptersBlock(video).split('\n').filter(Boolean);
  return [
    `seo: description (${String(seo?.description || '').length}) — 1: ${top[0] || '—'}`,
    `seo: description — 2: ${top[1] || '—'}`,
    `seo: urdu — ${one(d?.line_urdu) || '—'} · is video mein — ${(seo?.learn || []).join(' | ') || '—'}`,
    `seo: chapters (${ch.length}) — ${ch.join(' | ') || '—'}`,
    `seo: tags (${tg.length}, ${chars}/${LIMITS.tags}) — ${tg.join(', ') || '—'}`,
    `seo: hashtags — ${(seo?.hashtags || []).join(' ') || '—'} · hindi — ${seo?.translations?.hi?.title || `— (${hindiWhy(d) || 'title nahi bana'})`}`,
  ].map(cut);
}

module.exports = { clipCredits, QURAN_CREDIT, NO_HOLY_PICTURE, AI_CLIPS_NOTE, LIMITS, description, tags, tagCost, hashtags, hashtag, chapterList, chaptersBlock, creditsBlock, channelLink, translations, TR_LANGS, hindiWhy, searchTerms, proFields, report, titleCase, ascii };
