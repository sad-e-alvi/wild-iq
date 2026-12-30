'use strict';
/**
 * list.js — fehrist wali video ("Pakistan ki 5 khaufnak jagahein") ke qaide, ek jagah.
 * Malik, 2026-12-14: "video ke andar batana chahiye no 1 phir no 2 phir 3 … jis se user ko asani se samajh aa jaye".
 *
 * Bunyadi usool: FEHRIST WOH HAI JO AWAAZ BOLTI HAI. Script ki elaan wali lines ("Number aik: …" / "نمبر ایک، …") hi
 * batati hain ke kaun si cheez kis number par hai:
 *   - plan (prompts.js listPlan) har cheez ke hisse ka pehla beat "NUMBER 3: naam" likhta hai (numBeat, listParts);
 *   - likhne wala us beat ko bola hua elaan banata hai; steps/script.js awaaz banne se PEHLE dekhta hai ke har cheez
 *     ka elaan apni jagah aur apne number par hai (announced), warna poori script se ginti hata deta hai;
 *   - screen ke number card (lib/fx.js) sirf wahin bante hain jahan number bola gaya ho, aur sirf tab jab poori
 *     ginti 1 se N tak theek ho (spokenList). AI sirf card par likha jane wala naam deta hai.
 * Zara bhi shak ho to kuch nahi: screen par ghalat number se behtar hai koi number na ho.
 *
 * AAM VIDEO KO KUCH NAHI CHHUTA: ginti sirf plan ke "NUMBER" wale beat se script mein aati hai. Yeh qaida AI ke sawal
 * mein tabhi jata hai jab title waqai cheezein ginta ho (ginti ginti ki jagah par, har title apni zaban mein: mayCount)
 * ya category fehrist ke andaz ki ho (mayList); aam jumla jo "Number" se shuru hota hai ("Number plate se police ko
 * suraagh mila") na elaan mana jata hai na kabhi badla jata hai.
 * ZARA SA BHI TAKRAO = FEHRIST NAHI: title ki ginti, plan ke cheezon wale hisse aur likhi hui script aapas mein na milein
 * to us script se ginti hat jati hai (steps/script.js), aadhi gini hui script kabhi nahi.
 */
const { byId } = require('./categories');

const NO_ITEM = new Set(['hook', 'intro', 'cta', 'recap', 'outro']); // in hisson mein kabhi kisi cheez ka elaan nahi
const ITEM_MIN = 3; // is se kam cheezein = fehrist nahi
const ITEM_MAX = 10;
const SHORT = 10; // itne lafzon tak ki "Number …" line poori ki poori elaan hai (likhne wale ko 3 se 7 lafz kahe gaye hain)

const pick = (table, key) => (Object.hasOwn(table, key) ? table[key] : 0);
/** Hisse ka naam ek hi roop mein ("Body 1" → "body1"): plan ke hisse aur likhi hui lines isi se milayi jati hain */
const sectionKey = (s) => String(s || '').toLowerCase().replace(/[^\w]/g, '');

// Bola hua number → hindsa. Roman Urdu ke aam hijje; "Number one" bhi (Pakistan mein aam bola jata hai).
const ROMAN_NUM = {
  ek: 1, aik: 1, eik: 1, one: 1,
  do: 2, two: 2,
  teen: 3, tin: 3, three: 3,
  chaar: 4, char: 4, chahar: 4, four: 4,
  paanch: 5, panch: 5, five: 5,
  chhe: 6, chhay: 6, chay: 6, che: 6, cheh: 6, chey: 6, chhah: 6, chheh: 6, six: 6,
  saat: 7, sat: 7, seven: 7,
  aath: 8, ath: 8, aat: 8, eight: 8,
  nau: 9, nao: 9, nou: 9, nine: 9,
  das: 10, dus: 10, ten: 10,
  gyarah: 11, gyara: 11, giyarah: 11, giyara: 11, eleven: 11,
  barah: 12, baarah: 12, twelve: 12,
};
const ROMAN_HEAD = new Set(['number', 'numbar', 'nambar']);
// elaan se pehle ka ek jorne wala lafz: "Aur number do: …", "Ab number teen: …"
const ROMAN_FILLER = new Set(['aur', 'ab', 'phir', 'and', 'now', 'next']);

// Urdu ke lafz. AI kabhi Arabi huroof likh deta hai (Arabi yeh / kaaf / heh) aur zer-zabar laga deta hai: sab ko Urdu
// ke ek hi roop mein laya jata hai taake "ایک" har tarah likha ho, pehchana jaye. Huroof yahan code point se hain
// (0x064A, 0x0649 = Arabi yeh; 0x0643 = Arabi kaaf; 0x0647 = Arabi heh; 0x0640 = kashida) taake file mein na-nazar
// aane wale huroof na hon.
const cc = (...codes) => new RegExp(`[${codes.map((c) => String.fromCodePoint(c)).join('')}]`, 'g');
const YEH = String.fromCodePoint(0x06cc);
const KAAF = String.fromCodePoint(0x06a9);
const HEH = String.fromCodePoint(0x06c1);
const normUrdu = (w) =>
  String(w ?? '')
    .normalize('NFC')
    .replace(/\p{Mn}/gu, '')
    .replace(cc(0x0640), '')
    .replace(cc(0x064a, 0x0649), YEH)
    .replace(cc(0x0643), KAAF)
    .replace(cc(0x0647), HEH);
const URDU_HEAD = normUrdu('نمبر');
const URDU_FILLER = new Set(['اور', 'اب', 'پھر'].map(normUrdu));
const URDU_NUM = Object.fromEntries(
  Object.entries({
    'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'چھے': 6, 'چھہ': 6, 'سات': 7, 'آٹھ': 8, 'اٹھ': 8, 'نو': 9, 'دس': 10, 'گیارہ': 11, 'بارہ': 12,
    'ون': 1, 'ٹو': 2, 'تھری': 3, 'فور': 4, 'فائیو': 5, 'سکس': 6, 'سیون': 7, 'ایٹ': 8, 'نائن': 9, 'ٹین': 10,
  }).map(([k, v]) => [normUrdu(k), v]),
);

/** "5" ya Urdu / Arabi hindse (0x06F0–0x06F9, 0x0660–0x0669) → 5; do hindson tak; warna 0 */
function smallInt(w) {
  const d = [...String(w || '')]
    .map((c) => {
      const k = c.codePointAt(0);
      if (k >= 0x06f0 && k <= 0x06f9) return k - 0x06f0;
      if (k >= 0x0660 && k <= 0x0669) return k - 0x0660;
      return c;
    })
    .join('');
  return /^\d{1,2}$/.test(d) ? Number(d) : 0;
}

// asli likhai ke lafz apni jagah ke saath: huroof, hindse aur un par lage zer-zabar; baqi sab lafzon ke beech ki jagah
const rawWords = (s) => [...String(s ?? '').matchAll(/[\p{L}\p{N}\p{M}]+/gu)];

/**
 * Ek likhai (roman ya Urdu) ke shuru mein elaan ka sira: [aur / ab / phir] + "Number" + number ka lafz.
 * Wapas null, ya { n, cut, sep, rest }:
 *   n    = number (0 = lafz pehchana nahi gaya)
 *   cut  = asli likhai mein woh jagah jahan sira aur us ke baad ke nishan khatam hote hain: wahan se cheez ka naam
 *   sep  = number ke lafz ke foran baad ":" / "،" / "," / dash hai (likhne wale ko yahi shakal sikhayi gayi hai)
 *   rest = sire ke baad ke lafz
 */
function headOf(text, norm, isHead, isFiller, numOf) {
  const src = String(text ?? '');
  const ws = rawWords(src);
  const w = ws.map((m) => norm(m[0]));
  const h = isHead(w[0]) ? 0 : isFiller(w[0]) && isHead(w[1]) ? 1 : -1;
  if (h < 0 || !ws[h + 1]) return null;
  const end = ws[h + 1].index + ws[h + 1][0].length;
  const after = src.slice(end);
  return { n: numOf(w[h + 1]), cut: end + /^[\s\p{P}]*/u.exec(after)[0].length, sep: /^\s*[:,،\-–—]/.test(after), rest: w.slice(h + 2) };
}

/**
 * Kya yeh line kisi cheez ka elaan hai ("Number aik: Kot Diji ka qila." / "نمبر ایک، کوٹ ڈیجی کا قلعہ۔", shuru mein
 * "Aur" / "Ab" / "Phir" ho to bhi)? Roman aur Urdu dono likhai dekhi jati hain (awaaz Urdu parhti hai, captions roman).
 * Wapas: null (elaan nahi) ya { n, rest, short, sep, cut, why }:
 *   n     = bola hua number; 0 jab line elaan jaisi hai lekin number pehchana nahi gaya ya roman aur Urdu alag kehte hain
 *   rest  = number ke baad ke roman lafz (cheez ka naam; AI naam na de to card par yahi)
 *   short = line SHORT lafzon tak ki hai, yani sirf elaan (script sirf aisi line ko elaan qubool karti hai)
 *   sep   = number ke lafz ke foran baad ":" / "،" / "," / dash hai: sikhayi hui shakal ("Number aik: …"). Is ke baghair
 *           line aam jumla bhi ho sakti hai ("Number ek dushman America tha.")
 *   cut   = { roman, urdu }: har likhai mein woh jagah jahan se cheez ka naam shuru hota hai (-1 = us likhai mein sira nahi)
 * Number ka lafz pehchana na jaye to line elaan jaisi sirf tab hai jab chhoti ho AUR us lafz ke baad nishan ho
 * ("Number terah: Hiran Minar." haan; "Number plate zaroori hai." aur "Number plate se police ko suraagh mila." nahi).
 */
function announced(l) {
  if (!l) return null;
  const ro = headOf(l.text_roman, (w) => w.toLowerCase(), (w) => ROMAN_HEAD.has(w), (w) => ROMAN_FILLER.has(w), (w) => pick(ROMAN_NUM, w) || smallInt(w));
  // Hacky Tips: the voice text (text_ur) is English too — then it is read with the same English/Roman rules
  const latin = !/[\u0600-\u06FF]/.test(String(l.text_ur || ''));
  const ur = latin
    ? headOf(l.text_ur, (w) => w.toLowerCase(), (w) => ROMAN_HEAD.has(w), (w) => ROMAN_FILLER.has(w), (w) => pick(ROMAN_NUM, w) || smallInt(w))
    : headOf(l.text_ur, normUrdu, (w) => w === URDU_HEAD, (w) => URDU_FILLER.has(w), (w) => pick(URDU_NUM, w) || smallInt(w));
  if (!ro && !ur) return null;
  const short = (rawWords(l.text_roman).length || rawWords(l.text_ur).length) <= SHORT;
  const sep = Boolean((ro && ro.sep) || (ur && ur.sep));
  const rest = ro ? ro.rest.join(' ') : '';
  const cut = { roman: ro ? ro.cut : -1, urdu: ur ? ur.cut : -1 };
  const rn = ro ? ro.n : 0;
  const un = ur ? ur.n : 0;
  if (rn && un && rn !== un) return { n: 0, rest, short, sep, cut, why: `roman mein number ${rn} hai aur Urdu mein ${un}` };
  if (rn || un) return { n: un || rn, rest, short, sep, cut, why: '' };
  return short && sep ? { n: 0, rest: '', short, sep, cut, why: `number samajh nahi aaya ("${String(l.text_roman || l.text_ur || '').slice(0, 40)}")` } : null;
}

/** Elaanon ki ek qatar theek ginti hai ya nahi: '' = theek (har number pehchana gaya, 1 se ek ek barhte hain, 3 se 10), warna wajah */
function runFault(list) {
  const dim = list.find((x) => !x.n);
  if (dim) return `${dim.l.id} elaan jaisi line hai lekin ${dim.why}`;
  const off = list.findIndex((x, k) => x.n !== k + 1);
  if (off >= 0) return `${list[off].l.id} par number ${list[off].n} bola gaya, ${off + 1} aana tha (ginti 1 se shuru ho kar ek ek barhti hai)`;
  if (list.length < ITEM_MIN || list.length > ITEM_MAX) return `${list.length} elaan hain; fehrist ${ITEM_MIN} se ${ITEM_MAX} cheezon ki hoti hai`;
  return '';
}

/**
 * Script mein boli hui fehrist: { items: [{ line, n, rest }], shaped, clean, why }.
 * items sirf tab jab poori ginti theek ho: har elaan pehchana gaya, number 1 se shuru ho kar ek ek barhte hain, aur 3
 * se 10 cheezein. Warna items khaali aur why mein wajah. shaped = elaan jaisi lines ki ginti (0 = yeh video fehrist
 * hai hi nahi); clean = un mein se sikhayi hui shakal wali ("Number aik: …", nishan ke saath) — script ne waqai ginne
 * ki koshish ki ya nahi, is se pata chalta hai.
 * Hook / taaruf / subscribe wali line / ikhtitam ki lines dekhi hi nahi jatin: wahan "Number paanch aap ke hosh ura
 * dega" jaisi line jhalak ya sawal hai, kisi cheez ka elaan nahi.
 * "Number ek dushman America tha." jaisa aam jumla (number ke baad nishan nahi) fehrist nahi torta: sikhayi hui shakal
 * wale elaan akele poori theek ginti banate hon aur aisa koi jumla us ginti se AAGE ka number na bole (warna woh agli
 * cheez ka bina nishan ka elaan ho sakta hai aur "x/N" ka N ghalat hota), to fehrist wohi elaan hain.
 */
function spokenList(lines) {
  const found = [];
  for (const l of lines || []) {
    if (NO_ITEM.has(sectionKey(l?.section))) continue;
    const a = announced(l);
    if (a) found.push({ l, ...a });
  }
  const clean = found.filter((x) => x.sep);
  const none = (why) => ({ items: [], shaped: found.length, clean: clean.length, why });
  if (!found.length) return none('');
  let run = found;
  let why = runFault(found);
  if (why && clean.length < found.length && !runFault(clean) && found.every((x) => x.sep || (x.n && x.n <= clean.length))) {
    run = clean;
    why = '';
  }
  if (why) return none(why);
  // awaaz text_ur parhti hai: jis elaan ka number sirf roman (captions) mein hai, Urdu mein nahi, us par card aata jahan
  // awaaz koi number nahi bolti — aisi ginti fehrist hi nahi (teesra jaiza F8)
  const mute = run.find((x) => x.cut.urdu < 0);
  if (mute) return none(`${mute.l.id} ka elaan sirf roman mein hai, Urdu (jo awaaz parhti hai) "نمبر" se shuru nahi hoti`);
  // rest sirf chhote elaan ka (wahan woh cheez ka naam hai); lambe jumle ke lafz card par naam nahi ban sakte
  return { items: run.map((x) => ({ line: x.l.id, n: x.n, rest: x.short ? x.rest : '' })), shaped: found.length, clean: clean.length, why: '' };
}

/**
 * Kya yeh line kisi cheez ka QUBOOL HUA elaan hai — woh shakal jo likhne wale ko sikhayi gayi: apne hisse ki pehli
 * line, chhoti (SHORT lafz tak), number ka lafz pehchana gaya (n diya ho to wohi number) aur us ke foran baad nishan
 * ("Number aik: …" / "نمبر ایک، …"). Fehrist chhootne par sira ("Number aik:") sirf aisi line se kat-ta hai
 * (steps/script.js unnumber): "Number do par hai Mohenjo-daro." jaisa aam jumla kabhi nahi toot-ta.
 */
function isAnnouncement(l, first, n = 0) {
  if (!l || !first || NO_ITEM.has(sectionKey(l.section))) return false;
  const a = announced(l);
  return Boolean(a && a.n && (!n || a.n === n) && a.short && a.sep);
}

/** Plan ka beat "NUMBER 3: Hiran Minar" → { n: 3, name: 'Hiran Minar' }; warna null */
function numBeat(beat) {
  const m = /^\s*number\s*#?\s*(\d{1,2})\s*[:.\-–—]\s*(.*)$/i.exec(String(beat ?? ''));
  return m ? { n: Number(m[1]), name: m[2].trim() } : null;
}

/** Plan ke woh hisse jin ka pehla beat "NUMBER n: naam" hai: [{ i (hisse ka number), section, n, name }]; khaali = fehrist nahi */
function listParts(plan) {
  const out = [];
  (plan?.parts || []).forEach((p, i) => {
    const b = numBeat(p?.beats?.[0]);
    if (b) out.push({ i, section: p.section, n: b.n, name: b.name });
  });
  return out;
}

/* ------------------------------------------------------------ title ki ginti */

// title mein ginti ka lafz: sirf woh hijje jin ka koi aur aam matlab nahi ("char", "che", "sat" jaan boojh kar nahi).
// Har zaban ke lafz alag: fehrist ke qaide ka faisla (mayCount) Roman lafz sirf Roman title mein dekhta hai aur English
// lafz sirf English title mein ("The Teen Who Vanished" ka "Teen" teen nahi).
const COUNT_ROMAN = { teen: 3, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10 };
const COUNT_EN = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT_WORD = { ...COUNT_ROMAN, ...COUNT_EN };
// ginti wahan hoti hai jahan title shuru ho, ya in lafzon ke foran baad ("Top 10 …", "Pakistan ki 5 …", "The 7 …", "Woh 7 …")
const COUNT_BEFORE = new Set(['top', 'ki', 'ke', 'ka', 'kay', 'the', 'woh', 'wo', 'yeh', 'ye']);
// number ke baad yeh lafz ho to woh ginti nahi, muddat / waqt / naap hai ("20 saal baad", "Raat 3 baje", "30 meter")
const UNITS = new Set([
  'saal', 'sal', 'saalon', 'din', 'dino', 'dinon', 'baje', 'bajay', 'ghante', 'ghanta', 'ghanton', 'minute', 'minutes', 'mint', 'second', 'seconds',
  'mahine', 'mahina', 'mahino', 'hafte', 'hafta', 'sadi', 'km', 'kilometer', 'meter', 'metre', 'feet', 'foot', 'ft', 'mile', 'miles', 'kg', 'kilo', 'ton',
  'lakh', 'crore', 'karor', 'arab', 'hazar', 'hazaar', 'million', 'billion', 'percent', 'feesad', 'rupay', 'rupees', 'dollar', 'dollars', 'degree', 'degrees',
  'am', 'pm', 'year', 'years', 'day', 'days', 'hour', 'hours', 'month', 'months', 'week', 'weeks', 'century', 'centuries',
  // waqt aur naap ke kuch aur lafz ("Teen raatein …", "Ten Thousand Years …", "Saat saala bachi", "3 o'clock")
  'baras', 'raat', 'raaten', 'raatein', 'raaton', 'night', 'nights', 'saala', 'sala', 'bajkar', 'o', 'oclock', 'sau', 'hundred', 'thousand',
  'inch', 'inches', 'meters', 'metres', 'kilometers', 'kilometres', 'minutes', 'mins', 'secs', 'hrs', 'yards', 'acres', 'kilograms', 'tons',
]);

/**
 * Title ke akele number jo ginti ho sakte hain (3 se 30): "5 Khaufnak Jagahein" ka 5, "Top 10 …" ka 10. Saal (1947),
 * bara number (239, 72), waqt ("1:19"), ashariya ("3.5"), tareekh ("9/11") aur naam ka hissa (MH370, F-16, COVID-19,
 * 7-Up) nahi. Wapas: regex ke milap (index ke saath).
 */
function countMarks(title) {
  return [...String(title ?? '').matchAll(/(?<![A-Za-z0-9.,:\-\/])\d{1,2}(?![A-Za-z0-9]|[.,:]\d|[\-\/][A-Za-z0-9])/g)].filter((m) => Number(m[0]) >= 3 && Number(m[0]) <= 30);
}

/**
 * Title mein jo kuch ginti ho sakta hai: akele number (countMarks) aur ginti ke lafz ("Paanch", "Seven").
 * Wapas [{ at, text, value, sure }] — sure = yeh waqai cheezon ki ginti lagti hai: title ka pehla lafz hai ya
 * "top / ki / ke / ka / the / woh / yeh …" ke foran baad, AUR us ke baad koi naap ka lafz nahi (saal, din, baje, km …).
 * "Apollo 13", "Raat 3 baje", "20 saal baad" sure nahi; "Top 10 …", "Pakistan Ki 5 …", "Paanch Khaufnak …" sure hain.
 * lang: 'roman' = sirf Roman ginti ke lafz, 'en' = sirf English, na diya jaye to dono (hindse har zaban mein).
 */
function titleCounts(title, lang) {
  const t = String(title ?? '');
  const words = lang === 'roman' ? COUNT_ROMAN : lang === 'en' ? COUNT_EN : COUNT_WORD;
  const out = [];
  const add = (at, text, value) => {
    const prev = (/([A-Za-z0-9]+)[^A-Za-z0-9]*$/.exec(t.slice(0, at)) || [])[1];
    const next = (/^[^A-Za-z0-9]*([A-Za-z0-9]+)/.exec(t.slice(at + text.length)) || [])[1];
    out.push({ at, text, value, sure: (!prev || COUNT_BEFORE.has(prev.toLowerCase())) && !(next && UNITS.has(next.toLowerCase())) });
  };
  for (const m of countMarks(t)) add(m.index, m[0], Number(m[0]));
  for (const m of t.matchAll(/[A-Za-z]+/g)) {
    const value = pick(words, m[0].toLowerCase());
    if (value) add(m.index, m[0], value);
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Kya title waqai cheezein ginta hai? Sirf tab jab ginti GINTI KI JAGAH par ho (titleCounts ka "sure": title ka pehla
 * lafz, ya top / ki / ke / the / woh … ke foran baad, aur aage naap ka lafz nahi), aur har title apni zaban mein
 * dekha jaye: Roman ginti ke lafz sirf Roman title mein, English sirf English title mein (hindse dono mein).
 * "Raat 3 baje", "Night 3 AM Noises", "20 saal baad", "Woh tsunami jo 30 meter …", "Apollo 13 ke raaz", "Seven Hours …",
 * "Top Secret …", "The Teen Who …" kuch nahi ginte: un ke sawal harf ba harf wohi rehte hain jo fehrist se pehle the.
 * Jo asli fehrist yeh chhor de ("Duniya ki sab se khaufnak 5 jagahein") woh aam video banti hai — kuch nahi tootta.
 * Sirf yeh tay karta hai ke fehrist ka qaida AI ke sawal mein jaye ya nahi; fehrist hai ya nahi, yeh us qaide ke
 * mutabiq plan batata hai ("3 dost jo pahar par phans gaye" yahan haan hai, plan ke qaide mein nahi).
 */
function mayCount(roman, en) {
  return titleCounts(roman, 'roman').some((c) => c.sure) || titleCounts(en, 'en').some((c) => c.sure);
}

/**
 * Kya is video ke sawalon mein fehrist ka qaida jana chahiye? Sirf jab category fehrist ke andaz ki ho (style "top10":
 * Islamic General Knowledge, Islamic Inventions — wahan ginti ka har hukm isi qaide se aata hai, andaz ke jumle mein
 * koi nahi). Kahani, seerat, dastavez ya masail ki video kabhi numbered list nahi banti, chahe title kuch ginta ho
 * ("Hazrat Yusuf (AS) ke 3 khwab": ek hi kahani) — Sad e Alvi, 2026-12-18. Jis video ke liye yeh nahi, us ke plan /
 * write / ek-sawal wale sawal mein fehrist ka koi lafz nahi jata.
 */
function mayList(idea) {
  return byId(idea?.category).style === 'top10';
}

module.exports = { announced, isAnnouncement, spokenList, numBeat, listParts, mayCount, mayList, countMarks, titleCounts, sectionKey, NO_ITEM, ITEM_MIN, ITEM_MAX, SHORT };
