'use strict';
/**
 * captions.js — captions: ASS (video mein burn, libass Urdu/RTL bhi sambhal leta hai) aur SRT (YouTube par alag track).
 * timeline: [{ start, end, text_roman, text_ur }]
 * Isi ASS file mein video ki "khaas cheezein" bhi banti hain (fxEvents): shuru ka bara sawal, bare number, aur
 * "SACH ya AFSANA" ki mohar. Kya dikhana hai woh lib/fx.js tay karta hai aur timeline ki line par rakh deta hai
 * (big / pop / stamp); yahan sirf un ki shakal aur waqt hai.
 */

const assTime = (s) => {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = (t % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${sec}`;
};
const srtTime = (s) => {
  const t = Math.max(0, s);
  const ms = Math.round((t % 1) * 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};
const clean = (s) => String(s ?? '').replace(/[{}]/g, '').replace(/\\/g, '').replace(/\s+/g, ' ').trim();
// Arabic / Urdu ke harf (ﷺ U+FDFA is mein nahi: woh Roman captions mein apne font se aata hai)
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/* ------------------------------------------------------------ khaas cheezein (lib/fx.js ka naqsha) */

const STAMP_DUR = 3; // mohar wale waqfe ki lambai (sec): sawal → mohar → agli kahani
const STAMP_HIT = 1.1; // waqfe ke andar mohar lagne ka lamha (render.js ki "thud" bhi isi par)
const TAIL = 0.35; // line ke aakhir ki khamoshi jab timeline ki line par apna waqfa (l.gap) na ho (render.js GAP)
/** Line ke aakhir ka waqfa: render.js setPauses wala (l.gap), warna TAIL — lafz aur number awaaz ke saath rahein */
const tailOf = (l) => (typeof l.gap === 'number' ? l.gap : TAIL);
// Fehrist wali video ("5 khaufnak jagahein") ka number card: elaan wali line ke shuru mein
const ITEM_SHOW = 2.4; // card itni der rehta hai (sec); line is se chhoti ho to line jitna
const ITEM_HIT = 0.22; // line ke shuru se number ke apni jagah "lagne" ka lamha (card ki halki awaaz bhi isi par: fx.js itemSoundSpec)

// ASS ke rang ulte likhe jate hain (BGR)
const GOLD = '&H4AD8FF&'; // #FFD84A — Hacky Tips ka peela (brandfx LOOK.light), video par saaf
const WHITE = '&HFFFFFF&';
const RED = '&H303BFF&'; // #FF3B30
const FOREST = '&H2A3B0E&'; // #0E3B2A — naye janwar ke card ka gehra sabz
const LEAF = '&H4F7A1C&'; // #1C7A4F — us ke kinare ka roshan sabz
const GREEN = '&H58D034&'; // #34D058
const BLACK = '&H000000&';
const VS_A = '&H1A7AFF&'; // #FF7A1A — score board: pehla janwar (naranji)
const VS_B = '&HFFC322&'; // #22C3FF — doosra janwar (neela)
const VS_HIT = 1.5; // board aane ke kitni der baad WINNER lagta hai (sec)
const VS_MAX = 8; // board zyada se zyada itni der (sec)

/**
 * Font ke naap, fs ke hisse mein. libass fs ko "ascent + descent" maanta hai, is liye bare huroof fs se kaafi chhote
 * hote hain: Anton mein 0.496 × fs (font file se naapa, 2026-12-09). cap = bare huroof ki unchai, w = ausat harf ki
 * chaurai, mid = huroof ka beech line ke dabbe ke beech se kitna neeche, words = in lafzon ki asli chaurai.
 */
const METRICS = {
  anton: { cap: 0.496, w: 0.27, mid: 0.062, words: { AFSANA: 1.62, SACH: 1.11, TRUE: 1.08, MYTH: 1.22 } },
  other: { cap: 0.524, w: 0.48, mid: 0.023, words: {} },
};
// Anton ke har harf ki chaurai, fs ke hazarwen hisse mein: ' ' (0x20) se '_' (0x5F) tak, font file se naapi (2026-12-14).
// Kone ke tag ki patti likhai ke bilkul barabar isi se banti hai (ausat chaurai se patti kabhi dheeli kabhi tang hoti).
const ANTON_ADV = [
  135, 132, 247, 315, 266, 610, 300, 123, 168, 168, 261, 205, 136, 179, 132, 234, 285, 191, 285, 285, 285, 285, 285, 285, 285, 285, 139, 141, 185, 179, 185, 284,
  499, 280, 276, 274, 285, 237, 230, 280, 288, 131, 269, 272, 229, 430, 287, 281, 272, 285, 275, 266, 228, 273, 271, 411, 279, 257, 237, 183, 234, 183, 273, 211,
];

/* ------------------------------------------------------------ captions ki shakal (2026-12-18) */
/*
 * Malik, 2026-12-18: "subtitle tum khud sai kro abhi bohut bura lg rha aisa rekho jo bohut acha lgy 100x professional
 * jaisy bary chanel krty". Pehle: mota peela Noto Sans, 4 px kaali lakeer, har tukre ke beech 0.05 s ka khala (ek
 * frame ki jhapak). Ab bare channels wali shakal:
 *   lambi video  safed Montserrat Bold, 3 px kaali lakeer + naram kaala saya (alag tah, dhundla), ek line (zarurat ho
 *                to do), 6–8 lafz ka tukra, neeche ki tihai mein beech mein, YouTube ki progress bar se kaafi oopar;
 *                naya tukra 80 ms mein ubharta hai, khala aaye to 80 ms mein jata hai; uchhal nahi.
 *   Short        Montserrat ExtraBold, bare huroof, moti kaali lakeer, 2–4 lafz, frame ke 65–72% par (upar chehre aur
 *                hook ka title, neeche YouTube ke buttons), har tukra 90% se 100% par 80 ms mein "pop".
 *   naam         line ke beech bare harf se shuru hone wala lafz (Switzerland, Sandra, Venona, Arlington Hall) channel
 *                ke sunehre rang (#E2C25A, naya look: brandfx LOOK.light) mein — wohi size, sirf rang.
 *   ehteram     ﷺ, (AS), (RA), (RAH) aur "Sallallahu Alaihi Wasallam" jaise jumle hamesha sunehre, aur un se theek pehle
 *               ke 4 tak bare harf wale lafz (Hazrat Yusuf (AS), Rasool Allah ﷺ) bhi — line ke shuru mein hon tab bhi.
 *               ﷺ Montserrat mein nahi: us par ASS ka \fn<Amiri> (render.js honorFont), phir wapas captions ka font.
 * Font render.js capFonts utarta hai (static files, fontsdir); na mile to purana bold font isi naqshe par.
 */
const CAP_GOLD = '&H4AD8FF&'; // #FFD84A (brandfx LOOK.light; tools/check-look.js dono ko milata hai)
/**
 * Montserrat ke naap (font files se, 2026-12-18): libass font size = OS/2 winAscent + winDescent (1109 + 453 = 1.562 em).
 * cap = bare harf ki unchai, pitch = do lines ka faasla (hhea 1219 / 1562), adv = ' ' (0x20) se '~' (0x7E) tak har harf
 * ki chaurai — sab fs ke hisse mein (adv hazarwen hisse mein). Bold (700) lambi video, ExtraBold (800) Shorts.
 */
const MONT = {
  cap: 0.4481,
  pitch: 0.7804,
  adv: {
    700: [181, 185, 280, 461, 408, 561, 466, 147, 229, 229, 278, 383, 168, 247, 168, 251, 435, 251, 378, 379, 441, 381, 408, 397, 423, 408, 168, 168, 383, 383, 383, 377, 663, 490, 490, 464, 529, 430, 409, 494, 517, 210, 346, 474, 387, 611, 517, 540, 469, 540, 471, 408, 396, 504, 478, 745, 457, 433, 430, 236, 251, 236, 384, 320, 384, 395, 442, 378, 443, 404, 248, 448, 442, 193, 197, 419, 193, 672, 442, 419, 442, 442, 276, 340, 278, 440, 383, 600, 381, 383, 348, 250, 198, 250, 383],
    800: [186, 193, 296, 467, 414, 574, 481, 155, 236, 236, 290, 390, 181, 248, 181, 266, 439, 259, 383, 386, 448, 389, 415, 405, 428, 415, 181, 181, 390, 390, 390, 382, 663, 503, 492, 467, 529, 430, 411, 493, 516, 217, 357, 481, 391, 611, 516, 542, 472, 542, 474, 414, 407, 503, 490, 758, 472, 444, 435, 249, 266, 249, 391, 320, 384, 402, 445, 386, 447, 411, 260, 451, 446, 200, 205, 433, 200, 669, 446, 426, 445, 445, 284, 350, 286, 443, 397, 612, 396, 397, 356, 265, 201, 265, 390],
  },
};
/**
 * Captions ka naqsha. fs = Montserrat ka size; bord = lakeer; glow = saye ki tah (lakeer, dhundlapan, kitna kaala,
 * kitna hata hua); lineMax = ek line ki zyada se zyada chaurai (px); words = tukre mein zyada se zyada lafz.
 * Lambi video: neeche se `bottom` px oopar (line ka dabba wahan khatam). Short: dabba `top` se shuru (H − 688 = 1232,
 * pehle wali do line ki captions ka sira — naam ke card ki patti freeBand isi se), side = Short ke daayein buttons.
 */
const CAP = {
  wide: { fs: 84, weight: 700, bord: 3, glow: { bord: 8, blur: 8, alpha: '60', dx: 2, dy: 3 }, bottom: 118, lineMax: 1300, words: 8, least: 4, fadeIn: 80, side: 120 },
  tall: { fs: 110, weight: 800, bord: 6, glow: { bord: 13, blur: 10, alpha: '50', dx: 3, dy: 5 }, top: 688, lineMax: 820, words: 4, least: 2, fadeIn: 60, pop: 80, side: 60 },
  fadeOut: 80,
  extra: 0.3, // capChunks: ek tukra zyada tabhi jab bant itni behtar ho (jumle / comma par toot)
};
/** Line ka dabba kitna ooncha (px) — Montserrat ho to pitch × fs, purane font mein (Noto: ascent + descent = fs) fs */
const capPitch = (fs, mont) => (mont ? MONT.pitch : 1) * fs;
/** Purane font mein size aisa ke do lines utni hi jagah lein jitni Montserrat ki (freeBand wahi rahe) */
const capSize = (g, mont) => (mont ? g.fs : Math.round(g.fs * MONT.pitch));

/** Captions ki do lines ka dabba, { top, bottom } px (lambi video: neeche se; Short: oopar se) */
function capArea(H, shorts = false) {
  const g = shorts ? CAP.tall : CAP.wide;
  const two = 2 * capPitch(g.fs, true);
  if (shorts) return { top: H - g.top, bottom: Math.round(H - g.top + two) };
  return { top: Math.round(H - g.bottom - two), bottom: H - g.bottom };
}

/** Likhai ki chaurai (px), Montserrat ke naap se (purane font ke liye bhi: woh zara patla hai, is liye hisaab mehfooz) */
function capWidth(str, fs, weight = 700) {
  const adv = MONT.adv[weight] || MONT.adv[700];
  let w = 0;
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    w += c >= 32 && c <= 126 ? adv[c - 32] : c === 0xfdfa ? HONOR_W : 420;
  }
  return (w / 1000) * fs;
}

// Jumle ke beech bare harf se likhe jane wale aam lafz — naam nahi (sunehre nahi hote)
const NOT_NAMES = new Set(['aap', 'ap', 'aapka', 'aapki', 'aapke', 'yeh', 'ye', 'woh', 'wo', 'aur', 'lekin', 'magar', 'phir', 'to', 'tou', 'jab', 'agar', 'kya', 'kyun', 'kyon', 'number', 'subscribe', 'like', 'comment', 'share', 'video', 'videos', 'channel', 'main', 'mein', 'hum', 'ok', 'okay', 'sir', 'mr', 'mrs', 'dr', 'haan', 'han', 'nahi', 'bilkul', 'shayad', 'ab', 'aaj']);
const coreOf = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

/*
 * Ehteram ke alfaaz (naya look): ﷺ (U+FDFA) jis lafz mein bhi ho, "(AS)" "(RA)" "(RAH)" "(SAW)" (aakhir ka , . bhi chalega),
 * aur Roman mein likhe poore jumle (HONOR_PHRASES). Sab hamesha sunehre (Title Case wali rok in par nahi).
 * HONOR_LEAD: in se theek pehle zyada se zyada itne bare harf wale lafz (naam: "Hazrat Yusuf", "Rasool Allah") bhi sunehre.
 */
const SAW = '\uFDFA';
/*
 * ﷺ ka size (2026-12-18 ki pehli selftest: ﷺ bare huroof ki ~60% unchai ka, mushkil se parha jata tha). Wajah: libass
 * font size = OS/2 winAscent + winDescent, aur Amiri ke yeh bohat bare hain (1850 + 910 = 2.76 em; Montserrat 1.562),
 * is liye usi \fs par Amiri ka harf chhota. Amiri-Regular.ttf se naapa: ﷺ advance 1055, yMin -144, yMax 823 (em 1000)
 * → \fs par unchai 0.35 fs, Montserrat ke bare huroof 0.448 fs. HONOR.scale guna bara \fs: nishan ka jism bare huroof
 * jitna (poori unchai 0.56 fs). HONOR_W = chaurai (fs ke hazarwen hisse) isi size par: 1055 / 2760 × 1000 × scale.
 */
const AMIRI = { adv: 1055, top: 823, bottom: -144, win: 2760 };
const HONOR = { scale: 1.6 };
const HONOR_W = Math.round((AMIRI.adv / AMIRI.win) * 1000 * HONOR.scale); // 612 — capWidth
const HONOR_TAG = /^\((?:AS|RA|RAH|SAW|SAWS|SAWW|PBUH)\)[.,!?;:،۔]*$/i;
const HONOR_PHRASES = ['sallallahu alaihi wasallam', 'sallallahu alaihi wa sallam', 'sallallahu alayhi wasallam', 'alaihis salam', 'alaihis salaam', 'alayhis salam', 'alaihissalam', 'radiallahu anhu', 'radi allahu anhu', 'radiallahu anha', 'radi allahu anha', 'radiallahu anhum', 'radi allahu anhum', 'rahmatullah alaih', 'rahmatullahi alaih', 'rahimahullah'].map((p) => p.split(' '));
const HONOR_LEAD = 4;
const ENDS = /[.!?؟:;۔]["'”’)]*$/;
const isHonor = (w) => w.includes(SAW) || HONOR_TAG.test(w);
/** Har lafz ehteram ka hai? (ﷺ, (AS) …, aur poore jumle) */
function honorFlags(words) {
  const f = words.map(isHonor);
  const low = words.map((w) => coreOf(w).toLowerCase());
  for (const p of HONOR_PHRASES) {
    for (let i = 0; i + p.length <= words.length; i++) {
      if (p.every((x, j) => low[i + j] === x)) for (let j = 0; j < p.length; j++) f[i + j] = true;
    }
  }
  return f;
}
/** Ehteram se theek pehle ke naam (HONOR_LEAD tak bare harf wale lafz, pichhle jumle tak nahi) */
function honorLeads(words, honor, most = HONOR_LEAD) {
  const lead = words.map(() => false);
  honor.forEach((h, i) => {
    if (!h || honor[i - 1]) return;
    for (let j = i - 1, n = 0; j >= 0 && n < most; j--, n++) {
      const c = coreOf(words[j]);
      if (!c || !/^\p{Lu}/u.test(c) || NOT_NAMES.has(c.toLowerCase()) || ENDS.test(words[j])) break;
      lead[j] = true;
    }
  });
  return lead;
}

/**
 * Line ke kaun se lafz naam hain (sunehre): bare harf se shuru, kam az kam do harf, line ya jumle (. ! ? : ; ke baad)
 * ka pehla lafz nahi, aur NOT_NAMES mein nahi. AI ne poori line Title Case mein likhi ho (4 ya zyada aur aadhe ya zyada
 * lafz bare harf se) to koi nahi — warna aadhi line sunehri ho jati. Ehteram ke alfaaz aur un se pehle ke naam (honorFlags,
 * honorLeads) hamesha sunehre — un ki ginti Title Case wali rok mein nahi. Wapas har lafz ke liye true / false.
 */
/*
 * Hawala hamesha sunehra (2026-12-19, malik: "ref ko high light krna"): "Surah" / "Surat" aur us ke baad ka naam,
 * hadith ki kitab ("Sahih Bukhari", "Sunan Abu Dawood", "Jami Tirmidhi" …) aur un ke baad 3 lafzon tak ka number
 * ("3:134", "ki hadees number 6114", "No. 1"; 4 lafzon tak) — jumle ke shuru mein bhi, Title Case line mein bhi.
 */
const REF_BOOK = new Set(['bukhari', 'muslim', 'tirmidhi', 'tirmizi', 'tirmazi', 'dawood', 'dawud', 'daud', 'nasai', "nasa'i", 'majah', 'muwatta', 'mishkat']);
const REF_PRE = new Set(['sahih', 'sunan', 'jami', 'abu', 'ibn', 'ibne', 'imam', 'musnad']);
const REF_NUM = /^(\d+(:\d+(-\d+)?)?|no\.?|number|hadees|hadith|ki|ka|ke|ayat|aayat)$/i;
function refFlags(words) {
  const low = words.map((w) => coreOf(w).toLowerCase());
  const f = words.map(() => false);
  const mark = (i) => {
    f[i] = true;
    for (let j = i + 1; j < words.length && j <= i + 4; j++) {
      if (/^\d/.test(low[j]) || REF_NUM.test(low[j])) {
        if (/^\d/.test(low[j])) {
          for (let k = i + 1; k <= j; k++) f[k] = true;
          break;
        }
      } else if (!REF_BOOK.has(low[j]) && !REF_PRE.has(low[j]) && !/^\p{Lu}/u.test(coreOf(words[j]))) break;
    }
  };
  low.forEach((w, i) => {
    if (w === 'surah' || w === 'surat' || w === 'sura') {
      f[i] = true;
      if (words[i + 1] && /^\p{Lu}/u.test(coreOf(words[i + 1]))) mark(i + 1);
    } else if (REF_BOOK.has(w) && (w !== 'muslim' || low[i - 1] === 'sahih')) {
      for (let k = i - 1; k >= 0 && k >= i - 2 && REF_PRE.has(low[k]); k--) f[k] = true;
      mark(i);
    }
  });
  return f;
}

function goldFlags(words) {
  const ref = refFlags(words);
  return goldFlagsBase(words).map((g, i) => g || ref[i]);
}
function goldFlagsBase(words) {
  const honor = honorFlags(words);
  const lead = honorLeads(words, honor);
  let start = true;
  let caps = 0;
  let open = 0;
  const flags = words.map((w, i) => {
    const c = coreOf(w);
    const first = start;
    start = ENDS.test(w);
    if (honor[i] || lead[i]) return false; // neeche apne qaide se
    if (first || !c) return false;
    open++;
    const big = /^\p{Lu}/u.test(c);
    if (big) caps++;
    return big && c.length >= 2 && !NOT_NAMES.has(c.toLowerCase());
  });
  // Title Case wali line: naam nahi, ehteram se pehle sirf do lafz ("Rasool Allah ﷺ")
  if (caps >= 4 && caps * 2 >= open) {
    const near = honorLeads(words, honor, 2);
    return words.map((_, i) => honor[i] || near[i]);
  }
  return flags.map((g, i) => g || honor[i] || lead[i]);
}

/** ﷺ par font badlo (ASS \fn): honor = ﷺ ka font (render.js honorFont, warna "Amiri"), back = captions ka font */
const honorSwitch = (text, honor, back, size) => String(text).split(SAW).join(size ? `{\\fn${honor || 'Amiri'}\\fs${Math.round(size * HONOR.scale)}}${SAW}{\\fn${back}\\fs${size}}` : `{\\fn${honor || 'Amiri'}}${SAW}{\\fn${back}}`);

// Urdu captions ke ehteram ke alfaaz (sunehre): ﷺ aur yeh jumle
const URDU_HONOR = ['صلی اللہ علیہ وآلہ وسلم', 'صلی اللہ علیہ وسلم', 'علیہ السلام', 'علیہا السلام', 'علیہم السلام', 'رضی اللہ تعالیٰ عنہ', 'رضی اللہ عنہ', 'رضی اللہ عنہا', 'رضی اللہ عنہم', 'رحمۃ اللہ علیہ', 'رحمہ اللہ', SAW];
/** Urdu caption: ehteram ke alfaaz sunehre (baqi safed); ﷺ par font ka switch alag (honorSwitch) */
function urduHonor(text) {
  let out = String(text);
  const marks = [];
  URDU_HONOR.forEach((p, k) => {
    out = out.split(p).join(`\u0000${k}\u0001`);
    marks[k] = p;
  });
  return out.replace(/\u0000(\d+)\u0001/g, (_, k) => `{\\1c${CAP_GOLD}}${marks[k]}{\\1c&HFFFFFF&}`);
}

/** Lafzon ki ek line ASS ke text mein: naam sunehre (lafz ke saath laga comma / full stop safed), baqi safed */
function goldText(items) {
  let gold = false;
  let out = '';
  const paint = (want) => {
    if (want !== gold) out += want ? `{\\1c${CAP_GOLD}}` : '{\\1c&HFFFFFF&}';
    gold = want;
  };
  items.forEach((it, i) => {
    if (i) out += ' ';
    if (!it.gold) {
      paint(false);
      out += it.w;
      return;
    }
    // "(AS)" jaisa ehteram: qaus samait sunehra, sirf aakhir ka , . safed
    const [, pre, core, post] = HONOR_TAG.test(it.w) ? /^()(\(.*\))(.*)$/u.exec(it.w) : /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(it.w);
    if (pre) paint(false);
    out += pre;
    paint(true);
    out += core;
    if (post) paint(false);
    out += post;
  });
  paint(false); // agli line (\N) safed se shuru ho
  return out;
}

/**
 * Lafzon ki list ko `k` hisson mein, chaurai mein jitna ho sake barabar. Toot jumle ke aakhir (. ? !) ya comma ke baad
 * pasand; na-pasand: do naamon ke beech (Kuala | Lumpur), aur aisa hissa jo pichhle jumle ke aakhri lafz se shuru ho
 * ("thi, Kuala Lumpur …"); `most` se zyada lafz ka hissa bohat na-pasand. width(a, b) = lafz a se b tak ki chaurai.
 * Wapas har hisse ka pehla index (aur .cost = is bant ka hisaab, capChunks k aur k+1 ko milata hai).
 */
function balanced(items, k, width, most = Infinity) {
  const n = items.length;
  if (k <= 1 || n <= 1) return Object.assign([0], { cost: 0 });
  const target = width(0, n) / k;
  const END = /[.!?؟;:۔]["'”’)]*$/;
  const COMMA = /[,،]["'”’)]*$/;
  // lafz i se pehle toot ka hisaab
  const brk = (i) => (END.test(items[i - 1].w) ? -0.4 : COMMA.test(items[i - 1].w) ? -0.25 : 0) + (items[i - 1].gold && items[i].gold ? 0.5 : 0) + (i < n - 1 && (END.test(items[i].w) || COMMA.test(items[i].w)) ? 0.4 : 0);
  const cost = (a, b) => ((width(a, b) - target) / target) ** 2 + (b - a > most ? 10 : 0);
  // best[j][i]: pehle i lafz j hisson mein
  const best = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
  const from = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let j = 1; j <= k; j++) {
    for (let i = j; i <= n; i++) {
      for (let a = j - 1; a < i; a++) {
        if (best[j - 1][a] === Infinity) continue;
        const c = best[j - 1][a] + cost(a, i) + (a > 0 ? brk(a) : 0);
        if (c < best[j][i] - 1e-9) {
          best[j][i] = c;
          from[j][i] = a;
        }
      }
    }
  }
  const starts = [];
  let i = n;
  for (let j = k; j > 0; j--) {
    starts.unshift(from[j][i]);
    i = from[j][i];
  }
  return Object.assign(starts, { cost: best[k][n] });
}

/**
 * Roman caption ke tukre. Tukron ki ginti: zyada se zyada g.words lafz, aur har tukra ek line (g.lineMax px) mein —
 * jo zyada ho. Tukre chaurai mein barabar (balanced); tukra phir bhi ek line se lamba ho to do barabar lines (\N).
 * Waqt pehle jaisa: bolne ke hisse (start → end) par harfon ki ginti ke hisaab se. Wapas [{ start, end, text, plain,
 * lines, scale }] — text mein naam sunehre, plain (saye ki tah ke liye) bina rang ke; scale < 1 = ek akela lafz hi
 * line se lamba ("Ghulamabad-Shamsabad-…"): poora tukra itna chhota, warna frame se bahar nikal jata.
 */
function capChunks(text, start, end, { g, fs, mont }) {
  const words = clean(text).split(' ').filter(Boolean);
  if (!words.length) return [];
  const flags = goldFlags(words);
  const items = words.map((w, i) => ({ w, gold: flags[i] }));
  const px = (a, b) => capWidth(items.slice(a, b).map((x) => x.w).join(' '), fs, mont ? g.weight : 700);
  const n = items.length;
  const split = (k) => {
    const starts = balanced(items, k, px, g.words);
    return Object.assign(starts.map((a, i) => items.slice(a, starts[i + 1] ?? n)), { cost: starts.cost });
  };
  // jitne tukre zaroori; phir bhi koi tukra ek line se lamba ho to ek aur tukra (jab tak tukre g.least lafz se chhote na hon)
  let k = Math.min(n, Math.max(Math.ceil(n / g.words), Math.ceil(px(0, n) / g.lineMax)));
  let groups = split(k);
  const wide = (grp) => capWidth(grp.map((x) => x.w).join(' '), fs, mont ? g.weight : 700) > g.lineMax;
  while (groups.some(wide) && n / (k + 1) >= g.least) groups = split(++k);
  // ek tukra aur, agar us se toot jumlon / comma par aa jaye ("Aath March do hazaar chaudah, | raat aik baj kar unees
  // minute. | Pilot ne kaha: Good night." — do tukron mein "baj | kar" toot-ta tha)
  if (k > 1 && n / (k + 1) >= g.least) {
    const more = split(k + 1);
    if (!more.some(wide) && more.cost + CAP.extra < groups.cost) groups = more;
  }
  const total = words.join(' ').length || 1;
  const out = [];
  let t = start;
  for (const grp of groups) {
    const share = ((end - start) * grp.map((x) => x.w).join(' ').length) / total;
    const w = (a, b) => capWidth(grp.slice(a, b).map((x) => x.w).join(' '), fs, mont ? g.weight : 700);
    const rows = w(0, grp.length) > g.lineMax && grp.length > 1 ? (([a, b]) => [grp.slice(a, b), grp.slice(b)])(balanced(grp, 2, w)) : [grp];
    const widest = Math.max(...rows.map((r) => w(grp.indexOf(r[0]), grp.indexOf(r[0]) + r.length)));
    out.push({ start: t, end: Math.min(end, t + share), text: rows.map(goldText).join('\\N'), plain: rows.map((r) => r.map((x) => x.w).join(' ')).join('\\N'), lines: rows.length, scale: Math.min(1, g.lineMax / widest) });
    t += share;
  }
  return out;
}

/**
 * Frame ki woh patti jahan bari likhai / naam ka card captions (neeche: do lines ka dabba + 16 px, capArea) aur Short
 * ke hook title (oopar, 0.26H tak; hookEvents ~0.24H par khatam) ko na chhue. Wapas { top, bottom } px.
 */
function freeBand(H, shorts = false) {
  return { top: shorts ? Math.round(H * 0.26) : 24, bottom: capArea(H, shorts).top - 16 };
}

/** Naam ke card wali line par bara number is se chhota ho jaye to nahi dikhate */
const POP_MIN = 0.35;

/**
 * Naam ke card wali line par bare number ki jagah (2026-12-15; selftest mein "40" card ke naam ke oopar likha gaya tha):
 * card (tasveer, naam, sunehri lakeer, chhoti line) aur captions ko na chhue. size = { cap, below }: number ke bare
 * huroof ki unchai aur us ke neeche unit ki jagah (px); card = { top, bottom } (render.js cardBox). Card ke oopar ya
 * neeche ki khaali patti mein se jo zyada jagah de, us ke beech, zarurat ho to chhota (s <= 1).
 * Wapas { y (number ke huroof ka beech), s, where: 'oopar' | 'neeche' } ya null (jagah nahi).
 */
function popSpot({ cap, below = 0 }, card, { H, shorts = false, k = 1 }) {
  const band = freeBand(H, shorts);
  const G = cap + below;
  const pad = 0.04 * G + 10 * k + 10; // 108% tak uchhal (POP) + kinara + saya
  let best = null;
  for (const [where, a, b] of [['oopar', band.top, card.top], ['neeche', card.bottom, band.bottom]]) {
    const s = Math.min(1, (b - a - 2 * pad) / G);
    if (!best || s > best.s) best = { where, s, a, b };
  }
  if (best.s < POP_MIN) return null;
  return { y: (best.a + best.b) / 2 - (best.s * G) / 2 + (best.s * cap) / 2, s: best.s, where: best.where };
}
// render.js (cardPlan) aur tools/check-people.js yahan se lete hain: fxEvents.freeBand … (module.exports ki line nahi
// badli, taake doosri branches ke saath merge mein takraao na ho)
Object.assign(fxEvents, { freeBand, popSpot, POP_MIN, METRICS, capArea });

/** Lambe lafz do lines mein (dono taqreeban barabar), chhote ek mein */
function twoLines(text, max) {
  const words = clean(text).split(' ').filter(Boolean);
  const all = words.join(' ');
  if (all.length <= max || words.length < 2) return [all];
  let best = 1;
  for (let i = 1; i < words.length; i++) {
    const diff = (n) => Math.abs(words.slice(0, n).join(' ').length - words.slice(n).join(' ').length);
    if (diff(i) < diff(best)) best = i;
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

/**
 * Khaas cheezon ke ASS events. timeline ki line par:
 *   big:   "RAAT KO JANA KYUN MANA HAI?"            → poori line ke dauran beech mein bara sawal (cold open)
 *   pop:   { num, unit, share } ya { text, share }  → number us lamhe aata hai jab awaaz use bolti hai (share = line ka hissa 0–1)
 *   stamp: { claim, verdict: 'sach'|'afsana' }      → poora waqfa: "TRUE OR MYTH?" + baat, phir STAMP_HIT par mohar
 *   item:  { n, total, name, sub }                  → fehrist ka number card: elaan wali line ke shuru mein ~2.4 sec (itemCard)
 *   tag:   { n, total, name }                       → jab tak us cheez ki baat ho, upar baayein kone mein "1/5 · NAAM" (itemTags)
 * Tehein (layer): 0 = tasveer ko halka kaala karne wali chadar, 1 = captions, 2–3 = yeh likhai.
 */
const PANEL_HEAD = 300; // quiz ke khanon ke upar ki patti (px, 1080 chaure frame mein) — render.js PANEL.head yahi
const PANEL_HEAD_WIDE = 190; // chauri (lambi) video mein (px, 1080 unche frame mein) — render.js PANEL.headWide yahi
const PANEL_ANSWER = 2.6; // sahi clip poori screen par aane ke baad jawab ki likhai kitni der (sec)
const GAUGE_SHOW = 2.4; // True or False?: jawab ke baad paimana aur mohar kitni der (sec) — render.js hookFrom isi se
function fxEvents(timeline, { W, H, shorts = false, anton = true, notes = null }) {
  const M = anton ? METRICS.anton : METRICS.other;
  // Shorts 1080 chaura hai: likhai zara chhoti, lekin phone par saaf parhi jaye (0.62 par pehle test mein bohat chhoti thi)
  const k = shorts ? 0.85 : 1;
  const cx = W / 2;
  const n = (x) => Math.round(x);
  const out = [];
  // cap: bare huroof ki unchai (px). Lambi likhai maxW ke andar rehne ke liye chhoti ho jati hai.
  const fit = (str, cap, maxW) => Math.min(cap / M.cap, maxW / (M.w * Math.max(1, str.length)));
  // y = huroof ka beech
  const text = (layer, s, e, { y, fs, color, bord, tags = '' }, str) =>
    out.push(`Dialogue: ${layer},${assTime(s)},${assTime(e)},Fx,,0,0,0,,{\\an5\\q2\\pos(${n(cx)},${n(y - M.mid * fs)})\\fs${n(fs)}\\c${color}\\bord${n(bord)}${tags}}${str}`);
  const dim = (s, e, alpha) => out.push(`Dialogue: 0,${assTime(s)},${assTime(e)},Fx,,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\c${BLACK}\\1a&H${alpha}&\\fad(150,150)\\p1}m 0 0 l ${W} 0 ${W} ${H} 0 ${H}{\\p0}`);
  const POP = '\\fscx60\\fscy60\\t(0,120,\\fscx108\\fscy108)\\t(120,220,\\fscx100\\fscy100)\\fad(50,200)';

  /* ---- fehrist wali video: number card (itemCard) aur kone ka tag (itemTags) ---- */
  // put: likhai kisi bhi jagah (x, y = huroof ka beech); slide = itne px neeche se upar aaye
  const put = (layer, s, e, { x = cx, y, fs, color, bord = 0, tags = '', slide = 0 }, str) => {
    const yy = y - M.mid * fs;
    const where = slide ? `\\move(${n(x)},${n(yy + slide)},${n(x)},${n(yy)},0,260)` : `\\pos(${n(x)},${n(yy)})`;
    out.push(`Dialogue: ${layer},${assTime(s)},${assTime(e)},Fx,,0,0,0,,{\\an5\\q2${where}\\fs${n(fs)}\\c${color}\\bord${n(bord)}${tags}}${str}`);
  };
  // wide: likhai ki chaurai (px). Anton mein har harf ka apna naap; doosre font mein ausat se, zara khula (patti se bahar na nikle)
  const wide = (str, fs) => [...str].reduce((a, ch) => a + (anton ? (ANTON_ADV[ch.charCodeAt(0) - 32] ?? M.w * 1000) / 1000 : M.w * 1.12), 0) * fs;
  // shape: bhari hui shakal; raaste ke nuqte (x, y) se naape jate hain (\an7 ke saath 0,0 = \pos)
  const shape = (layer, s, e, { x, y, color, alpha = '00', tags = '' }, path) => out.push(`Dialogue: ${layer},${assTime(s)},${assTime(e)},Fx,,0,0,0,,{\\an7\\pos(${n(x)},${n(y)})\\bord0\\shad0\\c${color}\\1a&H${alpha}&${tags}\\p1}${path}{\\p0}`);
  const rect = (x0, y0, x1, y1) => `m ${n(x0)} ${n(y0)} l ${n(x1)} ${n(y0)} ${n(x1)} ${n(y1)} ${n(x0)} ${n(y1)}`;
  // gol: r = adha qutr; raasta 0..2r (\\an7 ke saath \\pos baen-upar kona)
  const circle = (r) => { const c = r * 0.5523; return `m ${n(r)} 0 b ${n(r + c)} 0 ${n(2 * r)} ${n(r - c)} ${n(2 * r)} ${n(r)} b ${n(2 * r)} ${n(r + c)} ${n(r + c)} ${n(2 * r)} ${n(r)} ${n(2 * r)} b ${n(r - c)} ${n(2 * r)} 0 ${n(r + c)} 0 ${n(r)} b 0 ${n(r - c)} ${n(r - c)} 0 ${n(r)} 0`; };
  const cardEnd = (l) => Math.max(l.start + 0.54, Math.min(l.end - 0.04, l.start + 0.04 + ITEM_SHOW));

  /**
   * Number card: tasveer halki kaali, beech mein bara sunehri "01", us ke neeche khud khinchti patli lakeer, cheez ka
   * naam safed bare huroof mein, chhoti si jagah/saal ki line, aur ginti ki dandiyan (jo ho chuki safed, yeh wali
   * sunehri, baqi madham). Number ITEM_HIT par apni jagah lagta hai; sab kuch card ke aakhir mein ek saath halka ho
   * kar chala jata hai. Captions (neeche) aur logo (upar daayein) se door: poora dhaancha beech ke hisse mein.
   * Shorts mein upar hook ka title hota hai (3 lines tak, ~505px par khatam): wahan card beech se nahi, ek tay shuda
   * lakeer (0.31H = 595px) se neeche latakta hai — number bara aate waqt (140%) bhi 553px se upar nahi jata, aur
   * sab se lamba dhaancha (do line ka naam + chhoti line) 1188px par khatam hota hai, captions (~1230px) se upar.
   * Naam khaali ho (AI ne nahi diya aur elaan mein bhi sirf number tha) to sirf number, lakeer aur dandiyan.
   */
  const itemCard = (l) => {
    const it = l.item;
    const s = l.start + 0.04;
    const e = cardEnd(l);
    const late = (t) => Math.min(t, e - 0.3); // bohat chhoti line par bhi har cheez card ke andar hi shuru ho
    const num = String(it.n).padStart(2, '0');
    const name = clean(it.name);
    const rows = name ? twoLines(name, shorts ? 16 : 28) : [];
    const sub = clean(it.sub);
    const capNum = 250 * k;
    const fsNum = capNum / M.cap;
    const fsName = rows.length ? Math.min(...rows.map((r) => fit(r, 92 * k, W * (shorts ? 0.86 : 0.84)))) : 0;
    const capName = fsName * M.cap;
    const sp = n(8 * k); // chhoti line ke huroof ke beech ki jagah
    const fsSub = sub ? Math.min((38 * k) / M.cap, (W * 0.8 - sp * sub.length) / (M.w * sub.length)) : 0;
    const ruleH = Math.max(4, n(6 * k));
    const tickH = Math.max(4, n(10 * k));
    const g1 = 46 * k; // number → lakeer
    const g2 = 46 * k; // lakeer → naam
    const rowGap = 28 * k;
    const g3 = 36 * k; // naam → chhoti line
    const g4 = 54 * k; // → dandiyan
    const nameH = rows.length ? g2 + rows.length * capName + (rows.length - 1) * rowGap : 0;
    const total = capNum + g1 + ruleH + nameH + (sub ? g3 + fsSub * M.cap : 0) + g4 + tickH;
    let y = shorts ? H * 0.31 : H * 0.44 - total / 2; // dhaanche ka upar ka sira; neeche ki taraf barhta hai
    dim(l.start, e, '6E');
    // 1) number: zara bara aa kar ITEM_HIT par apni jagah lagta hai
    const land = Math.round((ITEM_HIT - 0.04) * 1000);
    put(3, s, e, { y: y + capNum / 2, fs: fsNum, color: GOLD, bord: 3 * k, tags: `\\blur4\\shad0\\fscx140\\fscy140\\t(0,${land},0.6,\\fscx100\\fscy100)\\fad(90,200)` }, num);
    y += capNum + g1;
    // 2) lakeer: beech se dono taraf khinchti hai
    const ruleW = n(210 * k); // aadhi chaurai
    shape(2, late(l.start + ITEM_HIT - 0.04), e, { x: cx, y: y + ruleH / 2, color: GOLD, tags: '\\fscx3\\t(0,300,0.6,\\fscx100)\\fad(0,200)' }, rect(-ruleW, -ruleH / 2, ruleW, ruleH / 2));
    y += ruleH + (rows.length ? g2 : 0);
    // 3) naam (lamba ho to Shorts mein do lines), phir jagah/saal ki chhoti line
    rows.forEach((r, i) => {
      put(2, late(l.start + ITEM_HIT + 0.08 + i * 0.09), e, { y: y + capName / 2, fs: fsName, color: WHITE, bord: 3 * k, slide: 18 * k, tags: '\\blur2\\shad0\\fad(200,200)' }, r);
      y += capName + (i < rows.length - 1 ? rowGap : 0);
    });
    if (sub) {
      y += g3;
      put(2, late(l.start + ITEM_HIT + 0.24), e, { y: y + (fsSub * M.cap) / 2, fs: fsSub, color: GOLD, bord: 2 * k, tags: `\\fsp${sp}\\blur2\\shad0\\fad(220,200)` }, sub);
      y += fsSub * M.cap;
    }
    y += g4;
    // 4) ginti ki dandiyan
    const count = Math.max(it.total || 0, it.n);
    const tw = n(44 * k);
    const gap = n(14 * k);
    const x0 = cx - (count * tw + (count - 1) * gap) / 2;
    const ticks = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, j) => rect((from + j) * (tw + gap), 0, (from + j) * (tw + gap) + tw, tickH)).join(' ');
    const tAt = late(l.start + ITEM_HIT + 0.34);
    const groups = [[0, it.n - 1, WHITE, '33'], [it.n - 1, it.n, GOLD, '00'], [it.n, count, WHITE, '99']];
    for (const [from, to, color, alpha] of groups) if (to > from) shape(2, tAt, e, { x: x0, y, color, alpha, tags: '\\fad(220,200)' }, ticks(from, to));
  };

  /**
   * Naye janwar ka card (l.item.full, sirf lambi video; malik 2026-12-24/25: "pura screen pr kch aye", phir saade sabz card
   * par "bohut simple card hy … professional bnao", phir sabz patti wala bhi pasand nahi aaya: "jisy log attract hon"). Ab film
   * ke title jaisa: usi janwar ki chalti clip POORI screen par (render.js src.side: zara bari, janwar daayein; quiz ho to
   * dhundli, src.mystery), upar neeche cinema ki kaali pattiyan, baayein narm saya, tirchhi chip, bara khokhla sunehri
   * number, naam neeche se ubharta hua, ginti, aur neeche sunehri lakeer jo card ki lambai mein bharti hai. Aate aur jate
   * teen rang ka tirchha parda theek us lamhe screen dhaanpta hai jab tasveer badalti hai.
   */
  const nextCard = (l) => {
    const it = l.item;
    const count = Math.max(it.total || 0, it.n);
    const [s, e] = [l.start, l.end];
    const len = Math.round((e - s) * 1000);
    const poly = (pts) => `m ${pts.map(([x, y], i) => `${i === 1 ? 'l ' : ''}${n(x)} ${n(y)}`).join(' ')}`;
    // parda: teen tirchhi pattiyan (safed kinara, sunehri, sabz); beech ka lamha (at) = poori screen dhaki hui
    const LEAN = 300; // tirchhapan (px, poori unchai par)
    const wipe = (at) => {
      for (const [layer, extra, color] of [[8, 480, WHITE], [9, 340, GOLD], [10, 90, FOREST]]) {
        const w = W + LEAN + 2 * extra;
        const mid = -extra - LEAN;
        const a = Math.max(0, at - 0.24);
        const far = W + LEAN + extra + 40;
        out.push(`Dialogue: ${layer},${assTime(a)},${assTime(at + 0.24)},Fx,,0,0,0,,{\\an7\\move(${n(mid - far)},0,${n(mid + far)},0)\\bord0\\shad0\\c${color}\\p1}${poly([[LEAN, 0], [LEAN + w, 0], [w, H], [0, H]])}{\\p0}`);
      }
    };
    wipe(s);
    wipe(e);
    const go = s + 0.22; // parda hat chuka: yahan se card ki cheezein
    // parda hat-te hi halki safed chamak
    shape(6, s + 0.2, Math.min(e, s + 0.55), { x: 0, y: 0, color: WHITE, alpha: '80', tags: '\\fad(0,300)' }, rect(0, 0, W, H));
    // cinema ki do kaali pattiyan (upar, neeche) andar aati hain; neeche wali par sunehri lakeer card ki lambai mein bharti hai
    const BAR = 96;
    const bar = (y0, y1) => out.push(`Dialogue: 5,${assTime(s)},${assTime(e)},Fx,,0,0,0,,{\\an7\\move(0,${n(y0)},0,${n(y1)},180,460)\\bord0\\shad0\\c${BLACK}\\p1}${rect(0, 0, W, BAR)}{\\p0}`);
    bar(-BAR, 0);
    bar(H, H - BAR);
    shape(6, Math.min(go + 0.25, e - 0.4), e, { x: 0, y: H - BAR - 6, color: GOLD, tags: `\\fscx0\\t(0,${Math.max(300, len - 470)},\\fscx100)` }, rect(0, 0, W, 6));
    // baayein taraf narm kaala saya: likhai har clip par parhi jaye, clip phir bhi poori screen par
    shape(4, s, e, { x: 0, y: 0, color: BLACK, alpha: '58', tags: '\\blur60' }, rect(-400, -300, 980, H + 300));
    // likhai: sab baayein se seedh mein
    const X = 100;
    const left = (layer, t, { y, fs, color, tags = '', bord = 0, slide = 0, x = X, sp = 0 }, str) => put(layer, Math.min(t, e - 0.4), e, { x: x + (wide(str, fs) + sp * str.length) / 2, y, fs, color, bord, slide, tags: `\\shad0${sp ? `\\fsp${sp}` : ''}${tags}` }, str);
    // 1) tirchhi sunehri chip + ginti
    const chip = it.hide ? 'CAN YOU GUESS?' : it.n === 1 ? 'FIRST UP' : it.n === count ? 'LAST ONE' : 'UP NEXT';
    const fsChip = 34 / M.cap;
    const cw = wide(chip, fsChip) + 26 * 2;
    shape(6, go, e, { x: X, y: 128, color: GOLD, tags: '\\fscx0\\t(0,180,\\fscx100)' }, poly([[16, 0], [cw + 16, 0], [cw, 62], [0, 62]]));
    left(7, go + 0.1, { x: X + 8 + 26, y: 159, fs: fsChip, color: FOREST, tags: '\\fad(120,0)' }, chip);
    left(7, go + 0.2, { x: X + cw + 44, y: 159, fs: 30 / M.cap, color: WHITE, sp: 6, tags: '\\fad(200,0)' }, `ANIMAL ${it.n} OF ${count}`);
    // 2) bara khokhla sunehri number: zor se aa kar lagta hai, phir aahista barhta rehta hai
    const num = String(it.n).padStart(2, '0');
    const fsNum = 400 / M.cap;
    left(7, go + 0.05, { y: 420, fs: fsNum, color: GOLD, bord: 8, tags: `\\1a&HFF&\\3c${GOLD}\\fscx140\\fscy140\\t(0,190,0.6,\\fscx100\\fscy100)\\t(190,${len},\\fscx105\\fscy105)\\fad(80,0)` }, num);
    // 3) naam: bara safed, neeche se ek na-dikhne wali lakeer ke peechhe se upar aata hai (har line apni baari)
    const name = clean(it.name);
    const rows = name ? twoLines(name, 14) : [];
    let y = rows.length > 1 ? 668 : 700; // pehli line ka upar ka sira
    if (rows.length) {
      const fsN = Math.min((rows.length > 1 ? 108 : 150) / M.cap, ...rows.map((r) => 1000 / wide(r, 1)));
      const cap = fsN * M.cap;
      rows.forEach((r, i) => {
        const mask = `\\clip(0,${n(y - 10)},${W},${n(y + cap + 12)})`;
        const t = go + 0.16 + i * 0.1;
        left(6, t, { x: X + 5, y: y + cap / 2 + 6, fs: fsN, color: BLACK, slide: cap * 1.2, tags: `${mask}\\1a&H60&\\blur10` }, r);
        left(7, t, { y: y + cap / 2, fs: fsN, color: WHITE, slide: cap * 1.2, tags: mask }, r);
        y += cap + 30;
      });
    }
    // 4) ginti ki patti
    const gap = 12;
    const tw = (520 - gap * (count - 1)) / count;
    for (let i = 0; i < count; i++) shape(6, go + 0.3, e, { x: X + i * (tw + gap), y: y - 2, color: i < it.n ? GOLD : WHITE, alpha: i < it.n - 1 ? '60' : i < it.n ? '00' : 'A8', tags: '\\fad(180,0)' }, rect(0, 0, tw, 12));
    // "Guess the Animal": dhundli clip par bara sawaliya nishan, dharakta hua
    if (it.hide) {
      const q = { x: 1440, y: H / 2, fs: 520 / M.cap };
      put(6, go + 0.12, e, { ...q, color: BLACK, tags: '\\shad0\\1a&H60&\\blur24\\fad(150,0)' }, '?');
      put(7, go + 0.12, e, { ...q, color: GOLD, tags: '\\shad0\\fscx40\\fscy40\\t(0,180,\\fscx112\\fscy112)\\t(180,300,\\fscx100\\fscy100)\\t(900,1200,\\fscx107\\fscy107)\\t(1200,1500,\\fscx100\\fscy100)\\fad(80,0)' }, '?');
    }
  };

  /**
   * Kone ka tag (sirf lambi video; Shorts mein upar baayein logo hota hai): sunehri dabbe mein "1/5", us se juri
   * kaali patti par naam. Card ke jate hi aata hai aur us cheez ki aakhri line tak rehta hai (mohar ke waqfe par bhi:
   * mohar ka sawal 140px se neeche hai, tag 112px par khatam). Saath saath ki lines ka ek hi event banta hai.
   */
  const itemTags = () => {
    const runs = [];
    let run = null;
    for (const l of timeline) {
      // quiz ke chalte khane (16:9): sawal upar ki patti par likha hai — us dauran kone ka tag nahi (selftest 2026-12-23:
      // tag sawal ke lafzon par chadh gaya tha). Jawab ki line par tag khane hatne ke baad (capFrom) wapas aata hai.
      const t = l.panels && !l.revealDur ? null : l.tag;
      const from = l.panels && l.revealDur ? Math.min(l.end, Number(l.capFrom) || l.start) : l.start;
      if (t && run && run.n === t.n && run.name === t.name && Math.abs(run.end - from) < 0.02) run.end = l.end;
      else {
        run = t ? { ...t, start: l.item?.full ? l.end : l.item ? cardEnd(l) - 0.15 : from, end: l.end } : null;
        if (run) runs.push(run);
      }
    }
    const FADE = '\\fad(250,250)';
    const x0 = 56;
    const y0 = 48;
    const barH = 64;
    const pad = 22;
    for (const r of runs) {
      if (r.end - r.start < 0.3) continue;
      const label = `${r.n}/${r.total}`;
      const name = clean(r.name);
      const fsL = 32 / M.cap;
      const fsN = Math.min(38 / M.cap, (W * 0.36) / Math.max(1, wide(name, 1)));
      const chipW = n(Math.max(88, wide(label, fsL) + 2 * pad));
      const plateW = n(wide(name, fsN) + 2 * pad);
      const yc = y0 + barH / 2;
      // sunehri dabba + us se juri kaali patti (halki shaffaf): likhai har tasveer par parhi jaye, bina moti lakeer ke
      shape(2, r.start, r.end, { x: x0, y: y0, color: GOLD, tags: FADE }, rect(0, 0, chipW, barH));
      put(3, r.start, r.end, { x: x0 + chipW / 2, y: yc, fs: fsL, color: BLACK, tags: `\\shad0${FADE}` }, label);
      if (!name) continue; // naam nahi: sirf "1/5" ka dabba
      shape(2, r.start, r.end, { x: x0 + chipW, y: y0, color: BLACK, alpha: '5C', tags: FADE }, rect(0, 0, plateW, barH));
      put(3, r.start, r.end, { x: x0 + chipW + plateW / 2, y: yc, fs: fsN, color: WHITE, tags: `\\shad0${FADE}` }, name);
    }
  };

  /**
   * Quiz ka card (lib/segments.js, fx.js): teen haalat —
   *   ask:    sawal wali line par (awaaz sawal aur options parhti hai): upar chhota sunehri "WILD IQ QUIZ", sawal safed,
   *           neeche 2-3 options ke dabbe (A / B / C).
   *   wait:   3 second ka waqfa (awaaz nahi, har second tik): wohi card + bari sunehri ulti ginti 3-2-1.
   *   reveal: jawab wali line ke shuru mein ~2.2 sec: sahi option sunehra dabba (kaale huroof), baqi madham.
   * Lambi video: options ek qatar mein (16:9); Short: ek ke neeche ek (upar hook ka title 0.24H tak). Sab captions se
   * upar (lambi video 0.62H tak, Short 0.62H tak); ulti ginti sirf waqfe mein jab caption hota hi nahi.
   */
  const quizCard = (l, mode) => {
    const qz = mode === 'wait' ? l.stamp.quiz : mode === 'ask' ? l.quizAsk : l.reveal;
    if (!qz || !Array.isArray(qz.options) || qz.options.length < 2) return;
    // 2026-12-22 (malik: "log attract hon", "alag alag design"): har qism ka apna rang — Quiz sona, Guess the Animal
    // hara, Who Wins? laal (beech mein VS), True or False? neela. Jawab par sahi dabba HARA + ✓ (bara hota hai), ghalat
    // LAAL + ✗ (madham). Ulti ginti ek ghere mein jo har second khali hota hai; ginti ke waqt "COMMENT YOUR ANSWER!".
    const head = clean(qz.head || 'WILD IQ QUIZ');
    const ACC = { 'GUESS THE ANIMAL': '&H84DC3D&', 'WHO WINS?': '&H5C3BFF&', 'TRUE OR FALSE?': '&HFFA63E&' }[head] || GOLD;
    const RIGHT = '&H5ECC2E&'; // #2ECC5E
    const WRONG = '&H3B3BE6&'; // #E63B3B
    const s = l.start + (mode === 'ask' ? 0.05 : 0);
    const e = mode === 'reveal' ? Math.max(s + 0.6, Math.min(l.end - 0.05, l.start + 2.4)) : l.end;
    const fin = mode === 'ask' ? 150 : 0;
    const fout = mode === 'reveal' ? 220 : 0;
    const FAD = fin || fout ? `\\fad(${fin},${fout})` : '';
    shape(0, s, e, { x: 0, y: 0, color: BLACK, alpha: '70', tags: FAD }, rect(0, 0, W, H));
    const top = shorts ? H * 0.285 : H * 0.12;
    // sar-e-unwaan: rang wali patti par kaale huroof (har qism ka apna rang)
    const fh = fit(head, 40 * k, W * 0.7);
    const hw = Math.min(W * 0.8, wide(head, fh) + 56 * k);
    const hh = 64 * k;
    shape(1, s, e, { x: cx - hw / 2, y: top - hh / 2, color: ACC, alpha: '00', tags: FAD }, rect(0, 0, hw, hh));
    put(2, s, e, { y: top, fs: fh, color: BLACK, bord: 0, tags: `\\fsp${n(4 * k)}\\shad0${FAD}` }, head);
    const rows = twoLines(clean(qz.q), shorts ? 20 : 34);
    const fq = Math.min(...rows.map((r) => fit(r, 74 * k, W * 0.86)));
    const stepQ = fq * M.cap + 30 * k;
    const yq = top + hh / 2 + 36 * k + (fq * M.cap) / 2;
    rows.forEach((r, i) => put(2, s, e, { y: yq + i * stepQ, fs: fq, color: WHITE, bord: 7 * k, tags: `\\shad${n(4 * k)}${mode === 'ask' ? POP : FAD}` }, r));
    const qEnd = yq + (rows.length - 1) * stepQ + (fq * M.cap) / 2;
    const opts = qz.options.map((o, i) => `${'ABC'[i]}  ${clean(o)}`);
    const many = opts.length;
    const vs = head === 'WHO WINS?' && many === 2;
    const bh = 96 * k;
    const gap = vs ? 70 * k : 26 * k;
    const boxes = shorts && !vs
      ? opts.map((o, i) => ({ o, x0: W * 0.1, x1: W * 0.9, y0: qEnd + 54 * k + i * (bh + gap) }))
      : opts.map((o, i) => {
        const bw = (W * 0.84 - gap * (many - 1)) / many;
        const x0 = W * 0.08 + i * (bw + gap);
        return { o, x0, x1: x0 + bw, y0: qEnd + 60 * k };
      });
    const maxW = (b) => (b.x1 - b.x0) * (mode === 'reveal' ? 0.7 : 0.86);
    const fo = Math.min(...boxes.map((b) => fit(b.o, 48 * k, maxW(b))));
    // ✓ aur ✗: code se bani shaklein (font ke nishan har font mein nahi hote); sz = dabbe ki unchai ka hissa
    const tick = (sz) => [[0, 0.55], [0.18, 0.37], [0.38, 0.57], [0.82, 0.13], [1, 0.31], [0.38, 0.93]];
    const cross = () => [[[0.15, 0], [1, 0.85], [0.85, 1], [0, 0.15]], [[0.85, 0], [1, 0.15], [0.15, 1], [0, 0.85]]];
    const poly = (pts, sz) => `m ${pts.map(([a, b], i) => `${n(a * sz)} ${n(b * sz)}${i === 0 ? ' l' : ''}`).join(' ')}`;
    boxes.forEach((b, i) => {
      const right = i === qz.answer;
      const shown = mode === 'reveal';
      const bs = mode === 'ask' ? s + 0.25 + i * 0.12 : s; // ask: dabbe ek ek kar ke
      const grow = shown && right ? `\\fscx92\\fscy92\\t(0,180,\\fscx104\\fscy104)\\t(180,300,\\fscx100\\fscy100)${FAD}` : '';
      const tags = mode === 'ask' ? '\\fad(120,0)' : grow || FAD;
      const fill = shown ? (right ? RIGHT : WRONG) : BLACK;
      const alpha = shown ? (right ? '00' : '90') : '38';
      shape(2, bs, e, { x: b.x0, y: b.y0, color: fill, alpha, tags }, rect(0, 0, b.x1 - b.x0, bh));
      if (!shown) shape(2, bs, e, { x: b.x0, y: b.y0, color: ACC, alpha: '00', tags }, rect(0, 0, Math.max(6, n(10 * k)), bh)); // rang ki khari patti baen
      const color = shown ? (right ? WHITE : '&HB4B4B4&') : WHITE;
      const tx = shown ? b.x0 + (b.x1 - b.x0) * 0.44 : (b.x0 + b.x1) / 2;
      put(3, bs, e, { x: tx, y: b.y0 + bh / 2, fs: fo, color, bord: shown && right ? 0 : 3 * k, tags: `\\shad0${tags}` }, b.o);
      if (shown) {
        const sz = bh * 0.52;
        const mx = b.x1 - sz - bh * 0.3;
        const my = b.y0 + (bh - sz) / 2;
        if (right) shape(4, bs, e, { x: mx, y: my, color: WHITE, alpha: '00', tags: `\\fscx40\\fscy40\\t(60,260,\\fscx100\\fscy100)${FAD}` }, poly(tick(), sz));
        else for (const c of cross()) shape(4, bs, e, { x: mx, y: my, color: '&HE6E6E6&', alpha: '30', tags: FAD }, poly(c, sz));
      }
    });
    if (vs) {
      // Who Wins?: dono dabbon ke beech gol "VS"
      const vx = (boxes[0].x1 + boxes[1].x0) / 2;
      const vy = boxes[0].y0 + bh / 2;
      const r = 46 * k;
      shape(3, s, e, { x: vx - r, y: vy - r, color: ACC, alpha: '00', tags: FAD }, circle(r));
      put(4, s, e, { x: vx, y: vy, fs: fit('VS', 34 * k, r * 1.5), color: WHITE, bord: 0, tags: `\\shad0${FAD}` }, 'VS');
    }
    if (mode === 'wait') {
      const last = boxes[boxes.length - 1];
      // "COMMENT YOUR ANSWER!" — ginti ke waqt (tab caption nahi hota)
      const tag = 'COMMENT YOUR ANSWER!';
      const ft = fit(tag, 30 * k, W * 0.6);
      const tw = wide(tag, ft) + 48 * k;
      const th = 52 * k;
      const ty = last.y0 + bh + 34 * k;
      shape(2, s, e, { x: cx - tw / 2, y: ty, color: '&H3300FF&', alpha: '00', tags: '\\fad(120,0)' }, rect(0, 0, tw, th));
      put(3, s, e, { y: ty + th / 2, fs: ft, color: WHITE, bord: 0, tags: '\\shad0\\fad(120,0)' }, tag);
      // ulti ginti ek ghere mein: 24 nuqte, har lamhe kuch bujh jate hain (ghera khali hota hai); beech mein 3-2-1
      const R = 96 * k;
      const yc = Math.min(H * (shorts ? 0.78 : 0.84), ty + th + 40 * k + R);
      shape(2, s, e, { x: cx - R * 0.8, y: yc - R * 0.8, color: BLACK, alpha: '40' }, circle(R * 0.8));
      const dots = 24;
      for (let i = 0; i < dots; i++) {
        const ang = (Math.PI * 2 * i) / dots - Math.PI / 2;
        const off = s + ((e - s) * (dots - i)) / dots; // aakhri nuqta sab se pehle bujhta hai
        const d = 7 * k;
        shape(3, s, Math.max(s + 0.05, off), { x: cx + R * Math.cos(ang) - d, y: yc + R * Math.sin(ang) - d, color: ACC, alpha: '00' }, circle(d));
      }
      const per = Math.max(0.5, (e - s) / 3);
      [3, 2, 1].forEach((d, i) => {
        const a = s + i * per;
        put(4, a, Math.min(e, a + per), { y: yc, fs: (110 * k) / M.cap, color: WHITE, bord: 6 * k, tags: `\\shad${n(4 * k)}\\fscx150\\fscy150\\t(0,140,\\fscx100\\fscy100)` }, String(d));
      });
    }
  };
  /* ---- quiz ke naye andaaz ki mushtarik shaklein (markaz par bani: pos = markaz, scale wahin se) ---- */
  const QK = 0.5523;
  const circleC = (r) => { const c = r * QK; return `m ${n(r)} 0 b ${n(r)} ${n(c)} ${n(c)} ${n(r)} 0 ${n(r)} b ${n(-c)} ${n(r)} ${n(-r)} ${n(c)} ${n(-r)} 0 b ${n(-r)} ${n(-c)} ${n(-c)} ${n(-r)} 0 ${n(-r)} b ${n(c)} ${n(-r)} ${n(r)} ${n(-c)} ${n(r)} 0`; };
  const rectC = (a, b) => `m ${n(-a)} ${n(-b)} l ${n(a)} ${n(-b)} ${n(a)} ${n(b)} ${n(-a)} ${n(b)}`;
  const tickC = (z) => `m ${n(-z)} 0 l ${n(-0.65 * z)} ${n(-0.35 * z)} ${n(-0.3 * z)} 0 ${n(0.65 * z)} ${n(-0.95 * z)} ${n(z)} ${n(-0.6 * z)} ${n(-0.3 * z)} ${n(0.7 * z)}`;
  const frameOf = (layer, a, b, x, y, w, h, th, color, tags = '') => {
    shape(layer, a, b, { x, y, color, tags }, rect(0, 0, w, th));
    shape(layer, a, b, { x, y: y + h - th, color, tags }, rect(0, 0, w, th));
    shape(layer, a, b, { x, y: y + th, color, tags }, rect(0, 0, th, h - 2 * th));
    shape(layer, a, b, { x: x + w - th, y: y + th, color, tags }, rect(0, 0, th, h - 2 * th));
  };
  const POP0 = POP.replace('\\fad(50,200)', '\\fad(50,0)');

  /**
   * Quiz ke chalte khane (render.js panels; malik 2026-12-22: "quiz ho chalta hua clips"): options likhai ke dabbe
   * nahi, 2-3 chalti clips. Video: upar patti (sawal), neeche barabar khane — khari video (Short) mein upar neeche
   * (patti PANEL_HEAD px), chauri (lambi video) mein saath saath (patti PANEL_HEAD_WIDE px). Yahan sirf likhai aur nishan:
   *   ask:    patti par qism ka naam + sawal, har khane par A / B / C aur naam (khana andar aane ke baad).
   *   wait:   wohi + ghat-ti hui patti (3 sec), bara 3-2-1, "COMMENT A, B OR C!", har second khanon ki kinaar chamakti hai.
   *   reveal: pehle l.revealDur sec khane (ghalat par laal kaat, sahi par hara chaukhta + tick), phir sahi clip poori
   *           screen par: "B IS CORRECT", bara naam, chhoti baat (quiz.fact) aur rangeen kaghaz.
   */
  const quizPanels = (l, mode) => {
    const qz = mode === 'wait' ? l.stamp.quiz : mode === 'ask' ? l.quizAsk : l.reveal;
    if (!qz || !Array.isArray(qz.options) || qz.options.length < 2) return;
    const N = qz.options.length;
    const tall = H > W;
    const u = tall ? W / 1080 : H / 1080;
    const head = clean(qz.head || 'WILD IQ QUIZ');
    const ACC = { 'GUESS THE ANIMAL': '&H84DC3D&', 'WHO WINS?': '&H5C3BFF&', 'TRUE OR FALSE?': '&HFFA63E&' }[head] || GOLD;
    const RIGHT = '&H5ECC2E&'; // #2ECC5E
    const WRONG = '&H3B3BE6&'; // #E63B3B
    const H0 = (tall ? PANEL_HEAD : PANEL_HEAD_WIDE) * u;
    const bw = tall ? W : W / N; // khane ki chaurai
    const bh = tall ? (H - H0) / N : H - H0; // khane ki unchai
    const box = (k2) => (tall ? { x: 0, y: H0 + k2 * bh } : { x: k2 * bw, y: H0 });
    const s = l.start;
    const e = mode === 'reveal' ? Math.min(l.end, s + (l.revealDur || 1.1)) : l.end;
    const IN = mode === 'ask' ? '\\fad(140,0)' : '';
    // --- patti: qism ka naam + sawal (khari: do lines, doosri qism ke rang mein; chauri: ek line)
    const chipH = (tall ? 62 : 48) * u;
    const chipY = (tall ? 30 : 12) * u;
    const fh = fit(head, (tall ? 30 : 24) * u, W * 0.6);
    const hw = wide(head, fh) + 56 * u;
    shape(2, s, e, { x: cx - hw / 2, y: chipY, color: ACC, tags: IN }, rect(0, 0, hw, chipH));
    put(3, s, e, { y: chipY + chipH / 2, fs: fh, color: BLACK, tags: `\\shad0\\fsp${n(3 * u)}${IN}` }, head);
    const rows = twoLines(clean(qz.q), tall ? 18 : 60);
    const capQ = (tall ? (rows.length > 1 ? 72 : 92) : 70) * u;
    const fq = Math.min(...rows.map((r) => fit(r, capQ, W * 0.92)));
    const y1 = (tall ? (rows.length > 1 ? 150 : 190) : 116) * u;
    rows.forEach((r, k2) => put(3, s + (mode === 'ask' ? 0.12 + k2 * 0.1 : 0), e, { y: y1 + k2 * (capQ + 22 * u), fs: fq, color: k2 || !tall ? (tall ? ACC : WHITE) : WHITE, bord: 6 * u, tags: `\\shad${n(4 * u)}${mode === 'ask' ? POP0 : ''}` }, r));
    // --- ghat-ti patti (wait): 3 second mein baen taraf simat-ti hai
    const barH = (tall ? 20 : 14) * u;
    const by = H0 - barH;
    if (mode !== 'reveal') shape(1, s, e, { x: 0, y: by, color: WHITE, alpha: 'D0' }, rect(0, 0, W, barH));
    if (mode === 'ask') shape(2, s, e, { x: 0, y: by, color: ACC, tags: IN }, rect(0, 0, W, barH));
    if (mode === 'wait') shape(2, s, e, { x: 0, y: by, color: ACC, tags: `\\fscx100\\t(0,${n((e - s) * 1000)},\\fscx0)` }, rect(0, 0, W, barH));
    if (!tall) shape(1, s, e, { x: 0, y: H0 - 4 * u, color: WHITE }, rect(0, 0, W, 8 * u));
    // --- har khana: safed lakeer, neeche baen nishan (A / B / C) aur naam
    qz.options.forEach((o, k2) => {
      const b = box(k2);
      const right = k2 === qz.answer;
      const shown = mode === 'reveal';
      const t = mode === 'ask' ? Math.min(e - 0.2, s + 0.5 + k2 * 0.14) : s; // khana andar aa chuka ho (render.js PANEL.in)
      const fadeL = mode === 'ask' ? '\\fad(80,0)' : '';
      const dim = shown && !right ? '\\1a&H90&' : '';
      if (tall) shape(1, s, e, { x: 0, y: b.y - 4 * u, color: WHITE }, rect(0, 0, W, 8 * u));
      else if (k2) shape(1, s, e, { x: b.x - 4 * u, y: H0, color: WHITE }, rect(0, 0, 8 * u, bh));
      const ly = b.y + bh - 92 * u; // nishan aur naam ka beech
      const lx = b.x + (tall ? 92 : 78) * u;
      shape(2, t, e, { x: lx, y: ly, color: shown && right ? RIGHT : ACC, tags: `${dim}${fadeL}` }, circleC(58 * u));
      put(3, t, e, { x: lx, y: ly, fs: (56 * u) / M.cap, color: shown && right ? WHITE : BLACK, tags: `\\shad0${dim}${mode === 'ask' ? POP0 : ''}` }, 'ABC'[k2]);
      const name = clean(o);
      const fn = fit(name, 62 * u, tall ? W * 0.56 : bw - 230 * u);
      const nw = wide(name, fn) + 44 * u;
      shape(2, t, e, { x: lx + 78 * u, y: ly - 48 * u, color: BLACK, alpha: shown && !right ? 'A0' : '30', tags: fadeL }, rect(0, 0, nw, 96 * u));
      put(3, t, e, { x: lx + 78 * u + nw / 2, y: ly, fs: fn, color: WHITE, tags: `\\shad0${dim}${mode === 'ask' ? POP0 : ''}` }, name);
    });
    if (mode === 'wait') {
      // bara 3-2-1 (har second, aa kar madham), khanon ki kinaar ki jhalak, aur "COMMENT …" ki parchi
      const per = Math.max(0.5, (e - s) / 3);
      [3, 2, 1].forEach((d, k2) => {
        const a = s + k2 * per;
        const b = Math.min(e, a + per);
        put(5, a, b, { y: H0 + (H - H0) * 0.44, fs: ((tall ? 430 : 380) * u) / M.cap, color: WHITE, bord: 12 * u, tags: `\\shad0\\fscx170\\fscy170\\t(0,130,\\fscx100\\fscy100)\\fad(0,${n(per * 520)})` }, String(d));
        qz.options.forEach((_, k3) => frameOf(4, a, Math.min(e, a + 0.7), box(k3).x, box(k3).y, bw, bh, 14 * u, ACC, '\\fad(0,600)'));
      });
      const tag = N === 2 ? 'COMMENT A OR B!' : 'COMMENT A, B OR C!';
      const ft = fit(tag, 34 * u, W * 0.66);
      const tw = wide(tag, ft) + 60 * u;
      const ty = tall ? H0 + (N - 1) * bh : H0 + 70 * u; // khari: aakhri do khanon ke jor par; chauri: khanon ke upar wale hisse mein
      const ROT = `\\frz3\\org(${n(cx)},${n(ty)})`;
      shape(4, s + 0.15, e, { x: cx, y: ty, color: WHITE, tags: `${ROT}\\fad(120,0)` }, rectC(tw / 2, 44 * u));
      put(5, s + 0.15, e, { y: ty, fs: ft, color: BLACK, tags: `\\shad0${ROT}\\fad(120,0)` }, tag);
    }
    if (mode === 'reveal') {
      const POPM = '\\fscx240\\fscy240\\t(0,140,\\fscx100\\fscy100)';
      shape(6, s, Math.min(e, s + 0.45), { x: 0, y: 0, color: WHITE, alpha: '20', tags: '\\fad(0,380)' }, rect(0, 0, W, H)); // safed jhalak
      qz.options.forEach((_, k2) => {
        const b = box(k2);
        const mx = tall ? W - 330 * u : b.x + bw / 2;
        const my = tall ? b.y + bh / 2 : b.y + bh * 0.4;
        if (k2 === qz.answer) {
          frameOf(4, s, e, b.x, b.y, bw, bh, 18 * u, RIGHT);
          shape(4, s + 0.05, e, { x: mx, y: my, color: WHITE, tags: POPM }, circleC(106 * u));
          shape(5, s + 0.05, e, { x: mx, y: my, color: RIGHT, tags: POPM }, circleC(92 * u));
          shape(6, s + 0.05, e, { x: mx, y: my + 8 * u, color: WHITE, tags: POPM }, tickC(58 * u));
        } else for (const a of [45, -45]) shape(5, s + 0.05, e, { x: mx, y: my, color: WRONG, tags: `\\frz${a}\\bord${n(6 * u)}\\3c${BLACK}${POPM}` }, rectC(118 * u, 24 * u));
      });
      // --- sahi clip poori screen par: "B IS CORRECT", bara naam, chhoti baat, rangeen kaghaz
      const a0 = e;
      const a1 = Math.min(l.end - 0.05, a0 + PANEL_ANSWER);
      if (a1 > a0 + 0.5) {
        const pill = `${'ABC'[qz.answer]} IS CORRECT`;
        const fp = fit(pill, 34 * u, W * 0.6);
        const pw = wide(pill, fp) + 60 * u;
        const py = H * (tall ? 0.165 : 0.14);
        shape(3, a0, a1, { x: cx - pw / 2, y: py, color: RIGHT, tags: '\\fad(80,200)' }, rect(0, 0, pw, 84 * u));
        put(4, a0, a1, { y: py + 42 * u, fs: fp, color: WHITE, tags: '\\shad0\\fad(80,200)' }, pill);
        const name = clean(qz.options[qz.answer]);
        const fb = fit(name, (tall ? 210 : 180) * u, W * (tall ? 0.88 : 0.7));
        const ny = py + 128 * u + (fb * M.cap) / 2;
        put(4, a0 + 0.08, a1, { y: ny, fs: fb, color: WHITE, bord: 12 * u, tags: `\\shad${n(8 * u)}\\fscx250\\fscy250\\t(0,150,\\fscx100\\fscy100)\\fad(30,200)` }, name);
        if (qz.fact) {
          const fct = clean(qz.fact);
          const ff = fit(fct, (tall ? 78 : 66) * u, W * (tall ? 0.8 : 0.6));
          const fw = wide(fct, ff) + 64 * u;
          const fy = ny + (fb * M.cap) / 2 + (tall ? 112 : 96) * u; // parchi ka beech
          const ROT = `\\frz3\\org(${n(cx)},${n(fy)})`;
          shape(3, a0 + 0.35, a1, { x: cx, y: fy, color: ACC, tags: `${ROT}\\fad(60,200)` }, rectC(fw / 2, (tall ? 62 : 54) * u));
          put(4, a0 + 0.35, a1, { y: fy, fs: ff, color: BLACK, tags: `\\shad0${ROT}\\fad(60,200)` }, fct);
        }
        const cols = [GOLD, RIGHT, '&H5C3BFF&', '&HFFA63E&', WHITE, '&H007AFF&'];
        for (let k2 = 0; k2 < 40; k2++) {
          const x0 = (W * ((k2 * 53) % 100)) / 100;
          const dx = (((k2 * 37) % 300) - 150) * u;
          const t0 = a0 + ((k2 * 7) % 10) * 0.035;
          const t1 = Math.min(l.end, t0 + 1.5 + ((k2 * 13) % 10) * 0.09);
          const r0 = (k2 * 47) % 360;
          out.push(`Dialogue: 5,${assTime(t0)},${assTime(t1)},Fx,,0,0,0,,{\\an7\\move(${n(x0)},${n(-80 * u)},${n(x0 + dx)},${n(H + 80 * u)})\\bord0\\shad0\\c${cols[k2 % cols.length]}\\frz${r0}\\t(\\frz${r0 + (k2 % 2 ? 720 : -720)})\\p1}${rectC(13 * u, 20 * u)}{\\p0}`);
        }
      }
    }
  };

  /**
   * True or False? ka apna andaaz (malik 2026-12-23: "Short ka 4 wala complete karo", phir lambi video): line ki apni
   * clip chalti rehti hai (koi alag clip nahi), us par halki kaali chadar aur:
   *   ask:    qism ka naam, dawa bari likhai mein, aadha gol paimana (baen hara TRUE, daen laal FALSE), sui seedhi.
   *   wait:   sui 3 second jhoolti hai, patti ghat-ti hai, paimane mein 3-2-1, "COMMENT TRUE OR FALSE!".
   *   reveal: pehle GAUGE_SHOW sec — sui sahi taraf rukti hai, sahi dabba ubharta hai, dawe par tirchhi mohar
   *           ("TRUE!" hari / "FALSE!" laal). Phir sab halka ho kar chala jata hai.
   * Khari video (Short): sab ek qatar mein upar se neeche. Chauri (lambi): dawa baen, paimana daen. Dono mein sab
   * kuch captions ki jagah se upar: jawab ki line ka caption saath chalta hai.
   */
  const quizGauge = (l, mode) => {
    const qz = mode === 'wait' ? l.stamp.quiz : mode === 'ask' ? l.quizAsk : l.reveal;
    if (!qz || !Array.isArray(qz.options) || qz.options.length !== 2) return;
    const tall = H > W;
    const u = tall ? W / 1080 : H / 1080;
    const head = clean(qz.head || 'TRUE OR FALSE?');
    const ACC = '&HFFA63E&'; // #3EA6FF
    const YES = '&H5ECC2E&'; // #2ECC5E
    const NO = '&H3B3BE6&'; // #E63B3B
    // naap: sx = dawe ka beech (x), gx / gy = paimane ka markaz
    const G = tall
      ? { sx: cx, chip: 250, bar: 322, barW: 600, q1: 420, q1one: 480, capQ: 96, qW: W * 0.9, wrap: 20, tag: 690, gx: cx, gy: 1010, R: 250, r: 170, pillDx: 235, pillY: 1110, pillW: 203, pillH: 68, num: 150, numCap: 190 }
      : { sx: W * 0.31, chip: 190, bar: 258, barW: 560, q1: 370, q1one: 420, capQ: 84, qW: W * 0.52, wrap: 22, tag: 650, gx: W * 0.76, gy: 640, R: 230, r: 156, pillDx: 200, pillY: 740, pillW: 176, pillH: 58, num: 138, numCap: 170 };
    const s = l.start;
    const e = mode === 'reveal' ? Math.min(l.end, s + GAUGE_SHOW) : l.end;
    const IN = mode === 'ask' ? '\\fad(140,0)' : mode === 'reveal' ? '\\fad(0,220)' : '';
    // chauthai chhalla (paimane ka aadha): sgn = -1 baen, +1 daen; markaz (0,0) neeche beech mein
    const quarter = (sgn, R, r) => `m ${n(sgn * R)} 0 b ${n(sgn * R)} ${n(-QK * R)} ${n(sgn * QK * R)} ${n(-R)} 0 ${n(-R)} l 0 ${n(-r)} b ${n(sgn * QK * r)} ${n(-r)} ${n(sgn * r)} ${n(-QK * r)} ${n(sgn * r)} 0`;
    shape(0, s, e, { x: 0, y: 0, color: BLACK, alpha: '78', tags: IN }, rect(0, 0, W, H)); // chadar
    // --- qism ka naam aur dawa
    const fh = fit(head, 30 * u, W * 0.6);
    const hw = wide(head, fh) + 56 * u;
    shape(2, s, e, { x: G.sx - hw / 2, y: G.chip * u, color: ACC, tags: IN }, rect(0, 0, hw, 62 * u));
    put(3, s, e, { x: G.sx, y: (G.chip + 31) * u, fs: fh, color: BLACK, tags: `\\shad0\\fsp${n(3 * u)}${IN}` }, head);
    const rows = twoLines(clean(qz.q), G.wrap);
    const capQ = G.capQ * u;
    const fq = Math.min(...rows.map((r) => fit(r, capQ, G.qW)));
    const y1 = (rows.length > 1 ? G.q1 : G.q1one) * u;
    const said = mode === 'reveal' ? '\\1a&H90&\\3a&H90&' : '';
    rows.forEach((r, k2) => put(3, s + (mode === 'ask' ? 0.12 + k2 * 0.1 : 0), e, { x: G.sx, y: y1 + k2 * (capQ + 24 * u), fs: fq, color: k2 ? ACC : WHITE, bord: 7 * u, tags: `\\shad${n(4 * u)}${said}${mode === 'ask' ? POP0 : IN}` }, r));
    const qMid = y1 + ((rows.length - 1) * (capQ + 24 * u)) / 2; // dawe ka beech (mohar yahin)
    // --- ghat-ti patti (naam ke neeche)
    const bx = G.sx - (G.barW / 2) * u;
    const bw = G.barW * u;
    if (mode !== 'reveal') shape(1, s, e, { x: bx, y: G.bar * u, color: WHITE, alpha: 'C0', tags: IN }, rect(0, 0, bw, 14 * u));
    if (mode === 'ask') shape(2, s, e, { x: bx, y: G.bar * u, color: ACC, tags: IN }, rect(0, 0, bw, 14 * u));
    if (mode === 'wait') shape(2, s, e, { x: bx, y: G.bar * u, color: ACC, tags: `\\fscx100\\t(0,${n((e - s) * 1000)},\\fscx0)` }, rect(0, 0, bw, 14 * u));
    // --- paimana: baen hara, daen laal, upar safed nishan; sui markaz se
    const gy = G.gy * u;
    const R = G.R * u;
    const r = G.r * u;
    shape(2, s, e, { x: G.gx, y: gy, color: YES, tags: IN }, quarter(-1, R, r));
    shape(2, s, e, { x: G.gx, y: gy, color: NO, tags: IN }, quarter(1, R, r));
    shape(3, s, e, { x: G.gx, y: gy - (R + r) / 2, color: WHITE, tags: IN }, rectC(7 * u, (R - r) / 2 + 8 * u));
    const ms = Math.max(600, (e - s) * 1000);
    const swing = mode === 'wait'
      ? `\\frz0\\t(0,${n(ms * 0.125)},\\frz50)\\t(${n(ms * 0.125)},${n(ms * 0.375)},\\frz-50)\\t(${n(ms * 0.375)},${n(ms * 0.625)},\\frz50)\\t(${n(ms * 0.625)},${n(ms * 0.875)},\\frz-50)\\t(${n(ms * 0.875)},${n(ms)},\\frz0)`
      : mode === 'reveal' ? `\\frz0\\t(0,170,\\frz${qz.answer === 0 ? 58 : -58})` : '\\frz0';
    const needle = R * 0.86;
    shape(4, s, e, { x: G.gx, y: gy, color: WHITE, tags: `\\bord${n(5 * u)}\\3c${BLACK}${swing}${IN}` }, `m ${n(-11 * u)} 0 l ${n(-11 * u)} ${n(-needle)} ${n(11 * u)} ${n(-needle)} ${n(11 * u)} 0`);
    shape(5, s, e, { x: G.gx, y: gy, color: WHITE, tags: `\\bord${n(6 * u)}\\3c${BLACK}${IN}` }, circleC(40 * u));
    // --- do dabbe: TRUE (baen, hara) aur FALSE (daen, laal)
    qz.options.forEach((o, k2) => {
      const px = G.gx + (k2 ? G.pillDx : -G.pillDx) * u;
      const py = G.pillY * u;
      const right = k2 === qz.answer;
      const shown = mode === 'reveal';
      const t = mode === 'ask' ? Math.min(e - 0.2, s + 0.45 + k2 * 0.14) : s;
      const grow = shown && right ? '\\t(0,180,\\fscx113\\fscy113)' : '';
      const a = shown && !right ? 'A0' : '00';
      shape(2, t, e, { x: px, y: py, color: WHITE, alpha: a, tags: `${grow}${mode === 'ask' ? '\\fad(80,0)' : IN}` }, rectC(G.pillW * u, G.pillH * u));
      shape(3, t, e, { x: px, y: py, color: k2 ? NO : YES, alpha: a, tags: `${grow}${mode === 'ask' ? '\\fad(80,0)' : IN}` }, rectC((G.pillW - 8) * u, (G.pillH - 8) * u));
      put(4, t, e, { x: px, y: py, fs: fit(clean(o), (G.pillH - 6) * u, (G.pillW * 2 - 76) * u), color: WHITE, tags: `\\shad0${shown && !right ? '\\1a&HA0&' : ''}${grow}${mode === 'ask' ? POP0 : IN}` }, clean(o));
    });
    if (mode === 'wait') {
      const per = Math.max(0.5, (e - s) / 3);
      [3, 2, 1].forEach((d, k2) => {
        const a = s + k2 * per;
        put(6, a, Math.min(e, a + per), { x: G.gx, y: gy - G.num * u, fs: (G.numCap * u) / M.cap, color: WHITE, bord: 10 * u, tags: `\\shad0\\fscx170\\fscy170\\t(0,130,\\fscx100\\fscy100)\\fad(0,${n(per * 520)})` }, String(d));
      });
      const tag = 'COMMENT TRUE OR FALSE!';
      const ft = fit(tag, 32 * u, tall ? W * 0.7 : W * 0.4);
      const tw = wide(tag, ft) + 60 * u;
      const ty = G.tag * u;
      const ROT = `\\frz3\\org(${n(G.sx)},${n(ty)})`;
      shape(4, s + 0.15, e, { x: G.sx, y: ty, color: WHITE, tags: `${ROT}\\fad(120,0)` }, rectC(tw / 2, 40 * u));
      put(5, s + 0.15, e, { x: G.sx, y: ty, fs: ft, color: BLACK, tags: `\\shad0${ROT}\\fad(120,0)` }, tag);
    }
    if (mode === 'reveal') {
      // safed jhalak, phir dawe par tirchhi mohar
      shape(7, s, Math.min(e, s + 0.45), { x: 0, y: 0, color: WHITE, alpha: '20', tags: '\\fad(0,380)' }, rect(0, 0, W, H));
      const word = qz.answer === 0 ? 'TRUE!' : 'FALSE!';
      const col = qz.answer === 0 ? YES : NO;
      const fw = fit(word, (tall ? 200 : 170) * u, G.qW * 0.8);
      const ww = wide(word, fw) / 2 + 70 * u;
      const wh = (fw * M.cap) / 2 + 52 * u;
      const ROT = `\\frz8\\org(${n(G.sx)},${n(qMid)})`;
      const hit = s + 0.2;
      shape(5, hit, e, { x: G.sx, y: qMid, color: BLACK, alpha: '40', tags: `${ROT}\\fad(40,220)` }, rectC(ww, wh));
      const th = 18 * u;
      const c0 = Math.cos((8 * Math.PI) / 180);
      const s0 = Math.sin((8 * Math.PI) / 180);
      // chaukhte ki char pattiyan: har ek apne markaz par 8 darje ghoomi hui, mohar ke markaz ke gird apni jagah
      for (const [dx, dy, a, b] of [[0, -wh + th / 2, ww, th / 2], [0, wh - th / 2, ww, th / 2], [-ww + th / 2, 0, th / 2, wh], [ww - th / 2, 0, th / 2, wh]]) {
        shape(6, hit, e, { x: G.sx + dx * c0 + dy * s0, y: qMid - dx * s0 + dy * c0, color: col, tags: '\\frz8\\fad(40,220)' }, rectC(a, b));
      }
      put(6, hit, e, { x: G.sx, y: qMid, fs: fw, color: col, bord: 6 * u, tags: `\\shad0${ROT}\\fscx260\\fscy260\\t(0,130,\\fscx100\\fscy100)\\fad(30,220)` }, word);
    }
  };

  /**
   * "Kaun jeetega?" ka score board (sirf Short, l.versus = segments.cleanVersus). Upar wale title ke neeche ek kaali
   * patti: kya naapa ja raha hai, phir do qatarein — naam, number aur ek dandi jo apne number ke hisab se bharti hai
   * (bara number = poori dandi). VS_HIT par jeetne wale ke naam ke saath sabz "WINNER" lagta hai aur haarne wali qatar
   * madham ho jati hai. Board agli line (l.versusHold) tak rehta hai, VS_MAX se zyada nahi; is dauran bara number (pop)
   * nahi aata (wohi jagah). Wapas: board ka aakhri lamha, ya 0 (jagah / waqt nahi).
   */
  const versusBoard = (l, until) => {
    const v = l.versus;
    const s = l.start + 0.05;
    const e = Math.min(until - 0.05, s + VS_MAX);
    if (!shorts || !v?.a || !v?.b || e - s < 2.2) return 0;
    const x0 = 70;
    const w = W - 140;
    const pad = 34;
    const top = n(H * 0.272);
    const rowH = 150;
    const h = 100 + rowH * 2 + 16;
    const FADE = '\\fad(160,220)';
    shape(1, s, e, { x: x0, y: top, color: BLACK, alpha: '48', tags: FADE }, rect(0, 0, w, h));
    shape(2, s, e, { x: x0, y: top, color: GOLD, tags: FADE }, rect(0, 0, w, 8));
    const head = clean(v.what) ? `WHO WINS: ${clean(v.what)}` : 'WHO WINS?';
    put(3, s + 0.05, e, { y: top + 56, fs: fit(head, 36, w * 0.86), color: WHITE, bord: 0, tags: `\\fsp3${FADE}` }, head);
    const tw = w - pad * 2;
    const big = Math.max(v.a.num, v.b.num);
    const hit = Math.min(s + VS_HIT, e - 0.6);
    [['a', v.a, VS_A], ['b', v.b, VS_B]].forEach(([key, o, col], i) => {
      const y = top + 100 + i * rowH;
      const xl = x0 + pad;
      const win = v.winner === key;
      const at = s + 0.2 + i * 0.3;
      const name = clean(o.name);
      const val = clean(o.value);
      const fn = fit(name, 54, tw * 0.4);
      const fv = fit(val, 54, tw * 0.32);
      put(3, at, e, { x: xl + wide(name, fn) / 2, y: y + 32, fs: fn, color: WHITE, bord: 0, tags: FADE }, name);
      put(3, at, e, { x: xl + tw - wide(val, fv) / 2, y: y + 32, fs: fv, color: col, bord: 0, tags: FADE }, val);
      shape(2, s, e, { x: xl, y: y + 78, color: WHITE, alpha: 'C8', tags: FADE }, rect(0, 0, tw, 38));
      const ms = n((at - s) * 1000);
      shape(3, s, e, { x: xl, y: y + 78, color: col, tags: `\\fscx0\\t(${ms},${ms + 650},\\fscx100)\\fad(0,220)` }, rect(0, 0, Math.max(tw * 0.14, (tw * o.num) / big), 38));
      if (win) {
        const fw = fit('WINNER', 32, 220);
        const cw = wide('WINNER', fw) + 36;
        const cxw = xl + wide(name, fn) + 26 + cw / 2;
        shape(4, hit, e, { x: cxw - cw / 2, y: y + 2, color: GREEN, tags: '\\fad(60,220)' }, rect(0, 0, cw, 60));
        put(5, hit, e, { x: cxw, y: y + 32, fs: fw, color: BLACK, bord: 0, tags: '\\fscx170\\fscy170\\t(0,120,\\fscx100\\fscy100)\\fad(40,220)' }, 'WINNER');
      } else {
        shape(6, hit, e, { x: x0, y: y - 6, color: BLACK, alpha: '70', tags: '\\fad(200,220)' }, rect(0, 0, w, rowH));
      }
    });
    return e;
  };

  let vsUntil = 0; // score board is lamhe tak hai: us dauran bara number nahi
  for (const [li, l] of timeline.entries()) {
    if (l.versus) vsUntil = versusBoard(l, timeline[li + 1]?.versusHold ? timeline[li + 1].end : l.end);
    if (l.item?.full && !shorts) nextCard(l);
    else if (l.item) itemCard(l); // card apni line par akela: us line ka bara number (pop) nahi dikhta
    if (l.big) {
      const rows = twoLines(l.big, shorts ? 18 : 26);
      const fs = Math.min(...rows.map((r) => fit(r, 108 * k, W * 0.86)));
      const step = fs * M.cap + 44 * k;
      const y0 = H * 0.4 - ((rows.length - 1) * step) / 2;
      dim(l.start, l.end, '99');
      rows.forEach((r, i) => text(2, l.start + 0.15 + i * 0.12, l.end - 0.05, { y: y0 + i * step, fs, color: i ? GOLD : WHITE, bord: 8 * k, tags: `\\shad${n(5 * k)}${POP}` }, r));
    }
    if (l.pop && !l.item && !(l.start < vsUntil)) {
      const p = l.pop;
      const spoken = Math.max(0.5, l.end - l.start - tailOf(l));
      // number bolne se zara pehle aaye, aur kam se kam ~1.7 sec dikhe
      let at = l.start + (p.share == null ? 0.1 : p.share) * spoken - 0.2;
      at = Math.max(l.start + 0.05, Math.min(at, l.end - 1.7));
      const end = Math.max(at + 0.5, Math.min(l.end - 0.05, at + 2.6));
      let y = H * (shorts ? 0.4 : 0.37);
      let sc = 1; // naam ke card wali line par chhota (popSpot)
      let skip = false;
      if (l.card) {
        const cap = (p.num ? fit(clean(p.num), 190 * k, W * 0.8) : fit(clean(p.text || ''), 88 * k, W * 0.84)) * M.cap;
        const below = p.num && p.unit ? 36 * k + fit(clean(p.unit), 72 * k, W * 0.8) * M.cap : 0;
        const spot = popSpot({ cap, below }, l.card, { H, shorts, k });
        const what = `${l.id}: bara number "${clean(p.num ? [p.num, p.unit].filter(Boolean).join(' ') : p.text || '')}" naam ke card par`;
        if (notes) notes.push(spot ? `${what} — card ke ${spot.where}, ${Math.round(spot.s * 100)}% size` : `${what} — jagah nahi, nahi dikhaya`);
        if (spot) [y, sc] = [p.num ? spot.y : spot.y - 30 * k, spot.s];
        else skip = true;
      }
      if (skip) {
        // card ke naam / tasveer par likhne se behtar hai number na ho
      } else if (p.num) {
        const num = clean(p.num);
        const fs = fit(num, 190 * k, W * 0.8) * sc;
        text(2, at, end, { y, fs, color: GOLD, bord: 9 * k * sc, tags: `\\shad${n(6 * k * sc)}${POP}` }, num);
        if (p.unit) {
          const unit = clean(p.unit);
          const fu = fit(unit, 72 * k, W * 0.8) * sc;
          text(2, at + 0.08, end, { y: y + (fs * M.cap) / 2 + 36 * k * sc + (fu * M.cap) / 2, fs: fu, color: WHITE, bord: 6 * k * sc, tags: `\\shad${n(4 * k * sc)}${POP}` }, unit);
        }
      } else if (p.text) {
        const str = clean(p.text);
        text(2, at, end, { y: y + 30 * k, fs: fit(str, 88 * k, W * 0.84) * sc, color: WHITE, bord: 8 * k * sc, tags: `\\shad${n(5 * k * sc)}${POP}` }, str);
      }
    }
    // chalte khane (l.panels, sirf Short) ya purane rangeen dabbe
    const tf = (q) => q && q.options?.length === 2 && q.options[0] === 'TRUE' && q.options[1] === 'FALSE';
    const quizShow = l.panels ? quizPanels : tf(l.quizAsk || l.reveal || l.stamp?.quiz) ? quizGauge : quizCard;
    if (l.quizAsk) quizShow(l, 'ask');
    if (l.reveal) quizShow(l, 'reveal');
    if (l.stamp?.quiz) quizShow(l, 'wait');
    if (l.stamp && !l.stamp.quiz && !l.stamp.next) {
      const s = l.start;
      const e = l.end;
      const hit = Math.min(s + STAMP_HIT, e - 0.8);
      const sach = l.stamp.verdict === 'sach';
      const word = sach ? 'TRUE' : 'MYTH'; // angrezi channel (data mein verdict ab bhi 'sach' / 'afsana')
      const col = sach ? GREEN : RED;
      dim(s, e, '50');
      const head = 'TRUE OR MYTH?';
      text(2, s + 0.1, e, { y: H * (shorts ? 0.3 : 0.15), fs: fit(head, 44 * k, W * 0.8), color: WHITE, bord: 5 * k, tags: `\\fsp${n(6 * k)}\\shad${n(3 * k)}\\fad(150,150)` }, head);
      const rows = twoLines(l.stamp.claim, shorts ? 20 : 30);
      const fc = Math.min(...rows.map((r) => fit(r, 84 * k, W * 0.86)));
      const step = fc * M.cap + 38 * k;
      const yc = H * (shorts ? 0.37 : 0.31);
      rows.forEach((r, i) => text(2, s + 0.3 + i * 0.1, e, { y: yc + i * step, fs: fc, color: GOLD, bord: 8 * k, tags: `\\shad${n(5 * k)}${POP.replace('\\fad(50,200)', '\\fad(50,150)')}` }, r));
      // mohar: do lakeeron wala chaukhta + lafz, zara tirchha; bara ho kar ek jhatke mein apni jagah lagta hai
      const cy = H * (shorts ? 0.53 : 0.67) + (rows.length - 1) * step * 0.5;
      const fs = (150 * k) / M.cap;
      const hw = n(((M.words[word] || M.w * word.length) * fs) / 2 + 78 * k);
      const hh = n((fs * M.cap) / 2 + 56 * k);
      const box = (a, b, dir) => (dir > 0 ? `m ${-a} ${-b} l ${a} ${-b} ${a} ${b} ${-a} ${b}` : `m ${-a} ${-b} l ${-a} ${b} ${a} ${b} ${a} ${-b}`);
      const t1 = n(16 * k);
      const g = n(11 * k);
      const t2 = Math.max(2, n(5 * k));
      const ring = [box(hw, hh, 1), box(hw - t1, hh - t1, -1), box(hw - t1 - g, hh - t1 - g, 1), box(hw - t1 - g - t2, hh - t1 - g - t2, -1)].join(' ');
      const SLAM = `\\frz7\\org(${n(cx)},${n(cy)})\\fscx260\\fscy260\\t(0,110,\\fscx100\\fscy100)\\fad(30,150)`;
      out.push(`Dialogue: 2,${assTime(hit)},${assTime(e)},Fx,,0,0,0,,{\\an7\\pos(${n(cx)},${n(cy)})\\bord${Math.max(1, n(2 * k))}\\shad0\\c${col}\\3c${BLACK}${SLAM}\\p1}${ring}{\\p0}`);
      text(3, hit, e, { y: cy, fs, color: col, bord: Math.max(1, 2 * k), tags: `\\shad0${SLAM}` }, word);
    }
  }
  if (!shorts) itemTags();
  return out;
}

/**
 * Short ka hook title, upar (2026-12-18). Malik ne akeli Short "DHAKA KI AKHRI FLIGHT?" (20261217-08bb) ka screenshot
 * bheja: "ya bhi is trha acha ni lg rha" — chhote safed huroof kaali patti par, kone mein logo ke saath (drawtext ki
 * lines baayein se chalti thin). Ab channel ki bari likhai ki zubaan: Anton ke bare huroof, har line beech mein, safed
 * + moti kaali lakeer + naram saya; do lines hon to doosri (sawal / asal baat) sunehri, ek line ho to aakhri lafz;
 * neeche chhoti sunehri lakeer jo beech se khulti hai. Zyada se zyada do lines. Jagah: huroof 0.118H (227 px) se —
 * logo (36–156 px) aur YouTube ke apne upar wale buttons se neeche, frame ke sire se door — aur lakeer samait 0.24H se
 * pehle khatam: naam ka card / bara number (freeBand 0.26H se), mohar ka sawal (0.3H) aur captions (0.64H) neeche.
 * anton = false: aam bold font (METRICS.other). end = Short ki lines kab khatam (end card se pehle).
 */
const HOOK = { top: 0.118, cap: 84, maxW: 0.84, gap: 26, rule: { w: 70, h: 6, gap: 28 }, bord: 7, bottom: 0.24 };
function antonWidth(str, fs, anton = true) {
  return [...str].reduce((a, ch) => a + (anton ? (ANTON_ADV[ch.charCodeAt(0) - 32] ?? METRICS.anton.w * 1000) / 1000 : METRICS.other.w * 1.12), 0) * fs;
}
function hookEvents(hook, { W, H, anton = true, end, from = 0 }) {
  const str = clean(hook).toUpperCase();
  if (!str || !(end - from > 0.3)) return []; // from: quiz ke khane aur jawab ki likhai ke baad (wahi jagah)
  const M = anton ? METRICS.anton : METRICS.other;
  const n = (x) => Math.round(x);
  const rows = twoLines(str, 16);
  // ek size dono lines ka: sab se lambi line chaurai mein aaye; neeche ki had (0.24H) mein do lines aur lakeer na samayein to chhota
  const fixed = (rows.length - 1) * HOOK.gap + HOOK.rule.gap + HOOK.rule.h; // lines ke beech + lakeer
  const room = H * (HOOK.bottom - HOOK.top) - fixed;
  const fs = Math.min(HOOK.cap / M.cap, room / (rows.length * M.cap), ...rows.map((r) => (W * HOOK.maxW) / Math.max(1, antonWidth(r, 1, anton))));
  const cap = fs * M.cap;
  const cx = W / 2;
  const top = H * HOOK.top;
  const out = [];
  const POP_IN = '\\fscx70\\fscy70\\t(0,140,\\fscx104\\fscy104)\\t(140,240,\\fscx100\\fscy100)\\fad(80,200)';
  rows.forEach((r, i) => {
    const s = from + 0.1 + i * 0.12;
    const y = top + i * (cap + HOOK.gap) + cap / 2 - M.mid * fs; // \an5: dabbe ka beech; huroof ka beech y par
    // rang: do lines → doosri sunehri; ek line → aakhri lafz sunehri (ek hi lafz ho to woh)
    const words = r.split(' ');
    const body = rows.length > 1 ? (i ? `{\\1c${CAP_GOLD}}${r}` : r) : words.length > 1 ? `${words.slice(0, -1).join(' ')} {\\1c${CAP_GOLD}}${words[words.length - 1]}` : `{\\1c${CAP_GOLD}}${r}`;
    const at = (dx, dy) => `\\an5\\q2\\pos(${n(cx + dx)},${n(y + dy)})\\fs${n(fs)}`;
    // pehle saye ki tah (dhundli moti kaali lakeer, zara neeche-daayein, andar se khaali), phir safed likhai
    out.push(`Dialogue: 2,${assTime(s)},${assTime(end)},Fx,,0,0,0,,{${at(3, 5)}\\bord${HOOK.bord * 2}\\blur10\\shad0\\1a&HFF&\\3c&H000000&\\3a&H50&${POP_IN}}${r}`);
    out.push(`Dialogue: 2,${assTime(s)},${assTime(end)},Fx,,0,0,0,,{${at(0, 0)}\\1c&HFFFFFF&\\3c&H000000&\\bord${HOOK.bord}\\shad0\\blur0.6${POP_IN}}${body}`);
  });
  const ry = top + rows.length * cap + (rows.length - 1) * HOOK.gap + HOOK.rule.gap;
  const w = HOOK.rule.w;
  out.push(`Dialogue: 2,${assTime(from + 0.1 + rows.length * 0.12 + 0.1)},${assTime(end)},Fx,,0,0,0,,{\\an7\\pos(${n(cx)},${n(ry)})\\bord0\\shad0\\c${CAP_GOLD}\\fscx3\\t(0,300,0.6,\\fscx100)\\fad(0,200)\\p1}m ${-w} 0 l ${w} 0 ${w} ${HOOK.rule.h} ${-w} ${HOOK.rule.h}{\\p0}`);
  return out;
}

/**
 * ASS file ka text. opts: { w, h, lang:'roman'|'urdu'|'none', shorts:boolean, fontBold, fontUrdu, fx:boolean (default true),
 * fxFont (bare lafzon ka font, "Anton"), fxAnton:boolean, capLong / capShort: { family, weight } (captions ka Montserrat,
 * render.js capFonts; na ho to fontBold purane naap par), hook (sirf Short: upar ka title, hookEvents), honor (ﷺ ka font,
 * render.js honorFont; na ho to "Amiri") }. Timeline ki line par ayah: true (ayat ka card) ho to us par caption nahi.
 */
function buildAss(timeline, opts) {
  const shorts = Boolean(opts.shorts);
  const urdu = opts.lang === 'urdu';
  const W = opts.w || (shorts ? 1080 : 1920);
  const H = opts.h || (shorts ? 1920 : 1080);
  const fxFont = opts.fxFont || opts.fontBold || 'Noto Sans';
  const anton = Boolean(opts.fxAnton);
  // captions (2026-12-18, "captions ki shakal" oopar): Roman → Montserrat (na ho to fontBold) safed; Urdu → Nastaliq safed
  const g = shorts ? CAP.tall : CAP.wide;
  const cf = shorts ? opts.capShort : opts.capLong;
  const mont = Boolean(cf?.family);
  const fs = capSize(g, mont);
  const capFamily = mont ? cf.family : opts.fontBold || 'Noto Sans';
  const urduFamily = opts.fontUrdu || 'Noto Nastaliq Urdu';
  const capStyle = `Style: Cap,${capFamily},${fs},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,${mont ? cf.weight || g.weight : -1},0,0,0,100,100,0,0,1,${g.bord},0,2,${g.side},${g.side},${shorts ? 520 : g.bottom},1`;
  // Urdu (Nastaliq): ek line ek caption, pehle wali jagah (lambi video neeche se 118 px, Short 520 px), safed + lakeer + saya
  const urduStyle = `Style: CapU,${urduFamily},${shorts ? 78 : 58},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,${shorts ? 4 : 3},1.5,2,${g.side},${g.side},${shorts ? 520 : g.bottom},1`;
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${urdu ? urduStyle : capStyle}
Style: Fx,${fxFont},100,&H00FFFFFF,&H000000FF,&H00000000,&H78000000,${anton ? 0 : -1},0,0,0,100,100,0,0,1,8,4,5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const caps = [];
  for (const l of opts.lang === 'none' ? [] : timeline) {
    const text = urdu ? l.text_ur : l.text_roman;
    // ayat ke card wali line (render.js tl.ayah): Arabic aur tarjuma card par hain — caption nahi. Ayat ki line ka
    // text_roman Arabic hai (lib/deen.js): Roman captions ke font mein Arabic kabhi nahi (card na bane tab bhi)
    if (!text || l.ayah || l.nocap || (l.item?.full && !opts.shorts) || (!urdu && (l.arabic || ARABIC.test(text)))) continue; // nocap: quiz ka sawal patti par likha hai
    // tukron ka waqt bolne wale hisse par (line ke baad ka waqfa nikaal kar); aakhri tukra waqfe mein bhi screen par rahe
    const voiceEnd = typeof l.gap === 'number' ? Math.max(l.start + 0.3, l.end - l.gap) : l.end;
    const parts = urdu ? [{ start: l.start, end: l.end, text: urduHonor(clean(text)), lines: 1 }] : capChunks(text, l.start, voiceEnd, { g, fs, mont });
    // ﷺ par font ka switch (\fn<Amiri>) dono tahon mein (saya aur likhai), phir wapas captions ka font
    for (const p of parts) {
      p.text = honorSwitch(p.text, opts.honor, urdu ? urduFamily : capFamily, urdu ? null : fs); // Nastaliq ke apne win naap bhi bare: Urdu mein wohi size
      if (p.plain) p.plain = honorSwitch(p.plain, opts.honor, capFamily, fs);
    }
    if (parts.length) parts[parts.length - 1].end = l.end;
    // capFrom (render.js): jawab ki line ke pehle second quiz ke khane screen par hain — caption un ke naam par na chadhe
    const from = Number(l.capFrom) || 0;
    caps.push(...(from ? parts.filter((p) => p.end > from + 0.05).map((p) => (p.start < from ? { ...p, start: from } : p)) : parts));
  }
  // Tukre ek doosre se jure: pichhla wahin khatam jahan agla shuru (pehle 0.05 s ka khala tha — har tukre par ek frame
  // ki jhapak). Kam az kam 0.3 s, lekin agle se aage kabhi nahi (\pos wali do likhai ek doosre par na chadhein).
  // Peeche khala ho (mohar ka waqfa, aakhri line) to 80 ms mein halka ho kar jata hai.
  caps.forEach((c, i) => {
    const next = caps[i + 1];
    let e = Math.max(c.start + 0.3, c.end);
    if (next && next.start > c.start) e = Math.min(e, next.start);
    c.end = e;
    c.out = !next || next.start - e > 0.02 ? CAP.fadeOut : 0;
  });
  const n = (x) => Math.round(x);
  const ev = [];
  for (const c of caps) {
    const when = `${assTime(c.start)},${assTime(c.end)}`;
    if (urdu) {
      ev.push(`Dialogue: 1,${when},CapU,,0,0,0,,{\\blur0.8\\fad(80,${c.out})}${c.text}`);
      continue;
    }
    // lambi video: neeche beech mein (\an2, dabbe ka neeche ka sira); Short: dabba capArea.top se, beech se "pop" (\an5)
    const x = W / 2;
    const y = shorts ? H - g.top + (c.lines * capPitch(fs, mont)) / 2 : H - g.bottom;
    const an = shorts ? 5 : 2;
    const k = Math.floor(100 * (c.scale ?? 1)); // akela lamba lafz: tukra chhota (capChunks scale)
    const fit = k < 100 ? `\\fscx${k}\\fscy${k}` : '';
    const anim = shorts ? `\\fscx${Math.round(0.9 * k)}\\fscy${Math.round(0.9 * k)}\\t(0,${g.pop},\\fscx${k}\\fscy${k})\\fad(${g.fadeIn},${c.out})` : `${fit}\\fad(${g.fadeIn},${c.out})`;
    const glow = g.glow;
    // saye ki tah (dhundli moti kaali lakeer, zara neeche-daayein; bharai shaffaf) aur us ke oopar safed likhai + kaali lakeer
    ev.push(`Dialogue: 1,${when},Cap,,0,0,0,,{\\an${an}\\pos(${n(x + glow.dx)},${n(y + glow.dy)})\\bord${glow.bord}\\blur${glow.blur}\\shad0\\1a&HFF&\\3a&H${glow.alpha}&${anim}}${c.plain}`);
    ev.push(`Dialogue: 1,${when},Cap,,0,0,0,,{\\an${an}\\pos(${n(x)},${n(y)})\\blur0.6${anim}}${c.text}`);
  }
  // ayat ke card wali line par khaas cheezein bhi nahi (card poora frame hai)
  if (opts.fx !== false) ev.push(...fxEvents(timeline.filter((l) => !l.ayah), { W, H, shorts, anton, notes: opts.notes || null }));
  // Short ka hook title (upar): captions band hon tab bhi
  if (shorts && opts.hook) ev.push(...hookEvents(opts.hook, { W, H, anton, end: timeline.length ? timeline[timeline.length - 1].end : 0, from: opts.hookFrom || 0 }));
  return head + ev.join('\n') + '\n';
}

/**
 * YouTube ke liye SRT. lang 'urdu' / 'roman': line ki apni likhai. lang 'hindi': text = { L1: 'हिंदी …' } (lib/hindi.js);
 * lines wohi jo Urdu file mein (jin ki text_ur hai), wohi number aur wohi waqt — koi line na ho to '' (Hindi file nahi).
 * Ayat ki line (timeline par arabic: render.js): har file mein wohi Arabic, harf ba harf (malik 2026-12-19: "ayat har
 * jagah arabic mai same copy") — Urdu / Hindi tarjuma ya Roman likhai nahi.
 */
function buildSrt(timeline, lang = 'urdu', text = null) {
  const rows = timeline.filter((l) => l.arabic || (lang === 'roman' ? l.text_roman : l.text_ur));
  const say = (l) => clean(l.arabic || (lang === 'hindi' ? text?.[l.id] : lang === 'urdu' ? l.text_ur : l.text_roman));
  if (lang === 'hindi' && (!rows.length || rows.some((l) => !say(l)))) return '';
  return rows.map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${say(l)}\n`).join('\n');
}

/** YouTube description ke chapters: "0:00 Label" (pehla hamesha 0:00) */
function chaptersText(chapters, timeline, introDur = 0) {
  const at = (id) => timeline.find((l) => l.id === id)?.start ?? 0;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const rows = chapters.map((c) => ({ t: at(c.line) + introDur, label: c.label })).sort((a, b) => a.t - b.t);
  if (!rows.length) return '';
  rows[0].t = 0;
  // YouTube: har chapter kam se kam 10 sec
  const out = [];
  for (const r of rows) if (!out.length || r.t - out[out.length - 1].t >= 10) out.push(r);
  return out.map((r) => `${fmt(r.t)} ${r.label}`).join('\n');
}

module.exports = { buildAss, buildSrt, chaptersText, fxEvents, twoLines, assTime, srtTime, STAMP_DUR, STAMP_HIT, ITEM_SHOW, ITEM_HIT };
// captions ki shakal aur Short ka hook title (2026-12-18): apni alag line, taake doosri tabdeeliyon se na takraye
Object.assign(module.exports, { CAP, MONT, CAP_GOLD, HOOK, capArea, capWidth, capChunks, goldFlags, goldText, balanced, hookEvents, antonWidth });
// naya look (2026-12-18): ehteram ke alfaaz sunehre, ﷺ ka font, channel ka sunehra
Object.assign(module.exports, { GOLD, SAW, AMIRI, HONOR, HONOR_W, HONOR_TAG, HONOR_PHRASES, HONOR_LEAD, honorFlags, honorLeads, honorSwitch, urduHonor, URDU_HONOR });
