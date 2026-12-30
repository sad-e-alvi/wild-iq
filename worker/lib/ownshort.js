'use strict';
/**
 * lib/ownshort.js — malik ki apni likhi hui Short (2026-12-29: "bna do, mainy is trha ki he script deni jo tumko bheji hy").
 * Malik kisi AI se bani hui script poori ki poori paste karta hai: title, Style, Duration, Hook, Main story, Ending
 * question, "AI ke liye important instruction", "Meri advice". Yahan CODE (AI nahi) alag karta hai:
 *   lines    jo narrator bolega: malik ke lafz, waise hi, ek jumla = ek line
 *   notes    clips ke liye hidayat (instruction / advice / visual): kabhi bole nahi jate, clips chunne mein kaam aate hain
 *   skipped  Style, Duration, hashtags waghera: na bole jate hain na kahin lagte hain
 * API ka preview (api/index.js own/preview) aur robot (steps/short.js writeOwn) dono yahi chalate hain, is liye malik ko
 * dabane se pehle jo lines dikhti hain robot wohi bolta hai.
 */
const MAX_CHARS = 6000;
const MIN_WORDS = 25;
const MIN_LINES = 3;
const MAX_LINES = 14;
const MAX_SPOKEN = 50; // second: render.js / short.js MAX_SEC 52 se kam, warna bani hui awaaz ki lines katti hain
const WPS = 2.6; // steps/short.js wala andaza
const GAP = 0.35;
const END = 3;
const LONG_LINE = 20; // is se lambe jumle do lines mein (lafz wahi)

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const count = (s) => (String(s || '').match(/[A-Za-z0-9][A-Za-z0-9'’.,-]*/g) || []).length;

/** Emoji, markdown, bullet, "0–3 sec:" hata kar ek sitar */
const TIME = /^[([]?\s*(?:\d{1,2}:\d{2}\s*(?:(?:[-–—]|to)\s*\d{1,2}:\d{2})?|\d{1,3}\s*(?:[-–—]|to)\s*\d{1,3}\s*(?:seconds?|secs?|s)\b|\d{1,3}\s*(?:seconds?|secs?|s)(?=\s*[)\]:]))\s*[)\]]?\s*[:\-–—]?\s*/i;
function tidy(row) {
  return squash(String(row || '')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu, ' ')
    .replace(/[*`]+|__+/g, '')
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*>\s*/, '')
    .replace(/^\s*(?:[-•▪►➤–—]|\d{1,2}[.)])\s+/, ''))
    .replace(TIME, '');
}

/** Heading ka matlab: { to: hook | body | outro | note | skip | title | screen } ya null (yeh heading nahi, bolne ki baat hai) */
function kindOf(label) {
  const t = squash(String(label || '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\d+\s*[-–—]\s*\d+\s*(?:s|secs?|seconds?)\b/gi, ' ').replace(/["“”]/g, '')).toLowerCase().replace(/[\s:–—-]+$/, '');
  if (!t || t.split(' ').length > 8) return null;
  const is = (re) => re.test(t);
  if (is(/^(?:hook text|(?:on[- ]?screen|screen|overlay) text|text on (?:the )?screen|overlay|text overlay)$/)) return 'screen';
  if (is(/^(?:(?:youtube|video|short|shorts|seo|best) )*(?:title|topic|unwan)$/)) return 'title';
  if (is(/\b(?:instructions?|notes?|advice|mashwara|hidayat|visuals?|footage|clips?|b-?roll|camera|editing|music|sfx|sound effects?|ai ke liye|for (?:the )?ai|prompt|recommendations?)\b/)) return 'note';
  if (is(/^(?:(?:video|short|shorts|narration|voice|voiceover|target|total|estimated) )*(?:style|niche|category|genre|series|duration|length|lambai|format|platform|language|zaban|tone|mood|hash ?tags?|tags?|keywords?|caption|description|thumbnail|thumbnail text|channel|aspect ratio|resolution|word count|audience)$/)) return 'skip';
  if (is(/^(?:the )?(?:opening )?(?:hook|opening|intro|introduction|first line|opening line)(?: line)?$/)) return 'hook';
  if (is(/^(?:the )?(?:ending|end|outro|cta|call to action|closing|conclusion|final|last|aakhri)(?: (?:question|line|sawal|hook|cta))*$/) || is(/^(?:question|sawal|engagement question|comment question)$/)) return 'outro';
  if (is(/^(?:the )?(?:(?:english|full|complete|final|short|video|main|voice ?over|spoken) )*(?:script|narration|narrator|voice ?over|vo|story|kahani|body|content|main point|facts?|main|middle|twist|explanation|reveal|comparison|payoff)(?: \d{1,2})?$/)) return 'body';
  if (is(/^(?:scene|part|line|point|fact|hissa|shot|section) ?#?\d{1,2}$/)) return 'body';
  return null;
}

/** Sitar → { to, rest } jab heading ho. Colon ke baghair heading sirf poori sitar ho ("English script (AI ko dein)"). */
function headingOf(row) {
  const m = /^([^:：]{2,80}?)\s*[:：]\s*(.*)$/.exec(row);
  if (m) {
    const to = kindOf(m[1]);
    return to ? { to, rest: m[2] } : null;
  }
  if (/[.!?…,]["”]?$/.test(row) || count(row) > 8) return null;
  const to = kindOf(row);
  // colon ke baghair sirf bilkul saaf heading (nahi to "Look at the camera" jaisa jumla hidayat ban jata)
  return to && to !== 'note' && to !== 'skip' ? { to, rest: '' } : null;
}

/** Shuru aur aakhir ke quotes (malik ki script mein poora hissa quotes mein hota hai) */
function unquote(s) {
  let t = squash(s).replace(/^["“”«»]+\s*/, '').replace(/\s*["“”«»]+$/, '');
  if (((t.match(/["“”]/g) || []).length) % 2) t = t.replace(/["“”]/g, '');
  return squash(t);
}

const ABBR = /\b(?:Dr|Mr|Mrs|Ms|St|vs|etc|approx|No|U\.S|e\.g|i\.e)\.$/i;
/** Paragraph → jumle (lafz aur nishan wahi) */
function sentences(text) {
  const out = [];
  let from = 0;
  const re = /[.!?…]+["”')\]]*\s+(?=["“'(]?[A-Z0-9])/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    const piece = text.slice(from, end).trim();
    if (ABBR.test(piece)) continue;
    out.push(piece);
    from = end;
  }
  const last = text.slice(from).trim();
  if (last) out.push(last);
  return out;
}

/** Bohat lamba jumla: beech ke qareeb wale comma / dash / "and, but, because" par do lines */
function halves(s) {
  if (count(s) <= LONG_LINE) return [s];
  const cuts = [];
  const re = /[,;:–—]\s+|\s+(?=(?:and|but|because|so|while|which|when|even)\s)/gi;
  let m;
  while ((m = re.exec(s))) {
    const at = m.index + m[0].length;
    const a = s.slice(0, at).trim();
    const b = s.slice(at).trim();
    if (count(a) >= 5 && count(b) >= 5) cuts.push([a, b]);
  }
  if (!cuts.length) return [s];
  cuts.sort((x, y) => Math.abs(count(x[0]) - count(x[1])) - Math.abs(count(y[0]) - count(y[1])));
  return cuts[0];
}

/** Chhote tukre ("Wow!") saath wale jumle ke saath; had se zyada lines ho to sab se chhoti do saath */
function group(rows) {
  const out = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.p === r.p && last.section === r.section && (count(last.text) < 4 || count(r.text) < 4) && count(last.text) + count(r.text) <= 18) last.text = `${last.text} ${r.text}`;
    else out.push({ ...r });
  }
  while (out.length > MAX_LINES) {
    let k = -1;
    for (let i = 0; i + 1 < out.length; i++) {
      const n = count(out[i].text) + count(out[i + 1].text);
      if (out[i].section === out[i + 1].section && n <= LONG_LINE && (k < 0 || n < count(out[k].text) + count(out[k + 1].text))) k = i;
    }
    if (k < 0) break;
    out.splice(k, 2, { ...out[k], text: `${out[k].text} ${out[k + 1].text}` });
  }
  return out;
}

/** Hook mein quiz ho ("Three hearts in one body! Guess the animal: a shark, an octopus or a jellyfish?"): sawal pehli line mein hi */
function quizFirst(rows) {
  const [a, b] = rows;
  if (b && a.section === 'hook' && b.section === 'hook' && /\bor\b[^?]*\?["”]?$/i.test(b.text) && count(a.text) + count(b.text) <= 24) return [{ ...a, text: `${a.text} ${b.text}` }, ...rows.slice(2)];
  return rows;
}

const cutTitle = (s) => squash(unquote(tidy(s)).replace(/[<>#]/g, '')).slice(0, 120);

/**
 * Poori paste → { title, lines: [{ section, text }], notes, skipped, screen, words, seconds, why }.
 * why = malik ko dikhne wala jumla jab is se Short nahi ban sakti ('' = theek).
 */
function parseOwn(raw, titleIn = '') {
  const src = String(raw || '').replace(/\r/g, '').slice(0, MAX_CHARS + 1);
  const rows = src.split('\n').map((x) => ({ text: tidy(x), blank: !x.trim() }));
  const speaks = (to) => ['hook', 'body', 'outro'].includes(to);
  // koi "Hook / Main story / Script" heading hai? To us se pehle ki likhai (title, Style) boli nahi jati
  const headed = rows.some((r) => r.text && speaks(headingOf(r.text)?.to));
  let mode = headed ? 'pre' : 'body';
  let spoken = mode; // bolne wala aakhri hissa: script ke beech ki ek sitar ki hidayat ke baad wapas yahin
  let ended = false;
  let title = cutTitle(titleIn);
  let screen = '';
  let p = 0;
  const said = [];
  const notes = [];
  const skipped = [];
  const add = (to, text) => {
    if (!text) return;
    if (to === 'note') notes.push(unquote(text));
    else if (to === 'skip') skipped.push(text);
    else if (to === 'title') title = title || cutTitle(text);
    else if (to === 'screen') screen = screen || unquote(text);
    else if (to === 'pre') {
      if (!title) title = cutTitle(text);
      else if (cutTitle(text).toLowerCase() !== title.toLowerCase()) skipped.push(text);
    } else {
      // [close-up of the crow] = hidayat, bola nahi jata; poori sitar brackets mein ho to bhi
      const whole = /^\((.*)\)$/.exec(text);
      if (whole) return void notes.push(squash(whole[1]));
      const clean = unquote(text.replace(/\[([^\]]*)\]/g, (_, x) => (notes.push(squash(x)), ' ')));
      if (/[\p{L}\p{N}]/u.test(clean)) said.push({ section: to, text: clean, p });
    }
  };
  for (const r of rows) {
    if (r.blank) {
      p++;
      continue;
    }
    if (!r.text || /^[-=_~.\s]+$/.test(r.text)) continue;
    if (/^(?:#[\p{L}\p{N}_]+[\s,]*)+$/u.test(r.text)) {
      skipped.push(r.text);
      continue;
    }
    const h = headingOf(r.text);
    if (h) {
      p++;
      if (speaks(h.to)) {
        mode = spoken = h.to;
        if (h.to === 'outro') ended = true;
      } else if (!h.rest) mode = h.to; // baat neeche ki sitron mein hai
      else if (ended) mode = h.to === 'note' ? 'note' : 'skip'; // script khatam: is ke neeche ka kuch bola nahi jata
      else mode = spoken; // script ke beech ki ek sitar ("Visual: …"): neeche phir script
      if (h.rest) add(h.to, h.rest);
      continue;
    }
    // title malik ne upar khane mein bhi likha ho aur yahan bhi: dobara nahi bola jata
    if (!said.length && mode !== 'pre' && title && cutTitle(r.text).toLowerCase() === title.toLowerCase() && !/[?]$/.test(r.text)) continue;
    add(mode, r.text);
    if (mode === 'title' || mode === 'screen') mode = spoken;
  }

  const pieces = quizFirst(group(said.flatMap((x) => sentences(x.text).flatMap(halves).map((text) => ({ section: x.section, text, p: x.p })))));
  const lines = pieces.map(({ section, text }) => ({ section, text }));
  if (lines.length) {
    lines[0].section = 'hook';
    lines.forEach((l, i) => {
      if (i && l.section === 'hook' && !headed) l.section = 'body';
    });
    if (lines.length > 1 && /\?["”]?$/.test(lines[lines.length - 1].text)) lines[lines.length - 1].section = 'outro';
  }
  const words = lines.reduce((n, l) => n + count(l.text), 0);
  const spokenSec = words / WPS + lines.length * GAP;
  if (!title && lines.length) title = cutTitle(lines[0].text);
  const most = Math.floor((MAX_SPOKEN - lines.length * GAP) * WPS);
  const why = !src.trim() ? 'Script likhein ya paste karein.'
    : src.length > MAX_CHARS ? `Yeh Short ke liye bohat lambi hai (had ${MAX_CHARS} harf).`
    : !lines.length ? 'Is mein bolne wali script nahi mili. "Hook:" aur "Main story:" ke neeche English script likhein.'
    : words < MIN_WORDS || lines.length < MIN_LINES ? `Script bohat chhoti hai: bolne ke sirf ${words} lafz, ${lines.length} lines. Kam se kam ${MIN_WORDS} lafz aur ${MIN_LINES} lines chahiye.`
    : spokenSec > MAX_SPOKEN ? `Script Short ke liye lambi hai: ${words} lafz (~${Math.round(spokenSec)} second). Taqreeban ${Math.max(5, words - most)} lafz kam karein.`
    : lines.some((l) => /[^\x00-\x7F‘’“”–—…°£€éèáàíóúñüöäçÉ½¼¾×²³]/.test(l.text)) ? 'Script mein angrezi ke ilawa huroof hain. Bolne wali script sirf English mein likhein.'
    : '';
  return { title, lines, notes: squash(notes.filter(Boolean).join(' ')).slice(0, 700), skipped: skipped.slice(0, 12).map((x) => x.slice(0, 160)), screen: screen.slice(0, 60), words, seconds: Math.round(spokenSec + END), why };
}

module.exports = { parseOwn, kindOf, headingOf, sentences, halves, count, MAX_CHARS, MAX_SPOKEN };
